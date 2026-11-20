"""
Custom DRF authentication backend — Firebase ID token verification.

Flow:
  1. Read Authorization: Bearer <firebase_id_token> from the request header.
  2. Verify the token using firebase_admin.auth.verify_id_token().
  3. Auto-provision a Django User if one does not exist yet (cold-start provisioning).
     The provisioned user gets set_unusable_password() because Firebase is the
     single source of truth for credentials.
  4. Resolve the role from `UserAuthMap` (one indexed lookup by firebase_uid).
     On cache hit, skip the Firebase claim → DB-fallback chain entirely and skip
     the Django Group sync when the cached role already matches. On cache miss,
     resolve via _extract_role(), persist to UserAuthMap, and run group sync.
     Admin role changes through the UI must update UserAuthMap synchronously
     (see Phase 2 — role-mutation views).

Usage in settings.py:
  REST_FRAMEWORK = {
      'DEFAULT_AUTHENTICATION_CLASSES': ['authentication.FirebaseAuthentication'],
      ...
  }
"""

from __future__ import annotations

from firebase_admin import auth as firebase_auth
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed
from django.conf import settings
from django.contrib.auth.models import User, Group
from django.core import signing


# ─── Role → Django Group / staff flag mapping ────────────────────────────────

_ROLE_TO_GROUP: dict[str, str] = {
    'STUDENT':   'Student',
    'TUTOR':     'Tutor',
    'HOD':       'HOD',
    'PRINCIPAL': 'Principal',
    'REGISTRAR': 'Registrar',
    'ADMIN':     'Admin',
    'PARENT':    'Parent',   # read-only parent/guardian access
}

_STAFF_ROLES = frozenset({'ADMIN', 'HOD', 'PRINCIPAL', 'REGISTRAR', 'TUTOR'})
_FIREBASE_CLOCK_SKEW_SECONDS = 60
_LOCAL_TOKEN_SALT = 'uniflow.local-password-auth'


# ─── Authentication class ─────────────────────────────────────────────────────

class FirebaseAuthentication(BaseAuthentication):
    """
    Authenticate via a Firebase ID token supplied as a Bearer token.
    Returns a (django_user, decoded_token) tuple on success, or None if no
    Bearer token is present (allowing other authenticators to run).
    """

    def authenticate(self, request):
        auth_header = request.META.get('HTTP_AUTHORIZATION', '')
        if not auth_header.startswith('Bearer '):
            return None  # Let other auth classes handle the request

        id_token = auth_header[7:].strip()
        if not id_token:
            return None

        try:
            decoded = firebase_auth.verify_id_token(
                id_token,
                clock_skew_seconds=_FIREBASE_CLOCK_SKEW_SECONDS,
            )
        except firebase_auth.ExpiredIdTokenError:
            raise AuthenticationFailed('Firebase token has expired. Please sign in again.')
        except firebase_auth.RevokedIdTokenError:
            raise AuthenticationFailed('Firebase token has been revoked. Please sign in again.')
        except firebase_auth.InvalidIdTokenError as exc:
            raise AuthenticationFailed(f'Invalid Firebase token: {exc}')
        except Exception as exc:
            raise AuthenticationFailed(f'Firebase authentication failed: {exc}')

        uid = decoded['uid']
        email = decoded.get('email', f'{uid}@firebase.internal')
        display_name = decoded.get('name', '')

        # Cold-start auto-provisioning: create Django user if not present.
        user, created = User.objects.get_or_create(
            username=uid,
            defaults={
                'email': email,
                'first_name': display_name[:30],
            },
        )

        if not user.is_active:
            raise AuthenticationFailed('Account is inactive.')

        if created:
            # Firebase is the single auth source — Django passwords must never be
            # used directly.  set_unusable_password prevents accidental login via
            # Django's own auth backend.
            user.set_unusable_password()
            user.save(update_fields=['password'])

        # Role resolution: UserAuthMap cache first (one indexed lookup by uid).
        # On cache miss, fall back to the full _extract_role() chain (Firebase
        # claim → email inference → DB lookup), then persist for next time.
        from api.models import UserAuthMap

        cached = UserAuthMap.objects.filter(firebase_uid=uid).only(
            'id', 'role', 'user_id'
        ).first()
        if cached and cached.role:
            role = cached.role.upper()
            cache_hit = True
            # Backfill the FK lazily for rows imported before the column existed.
            if cached.user_id is None:
                UserAuthMap.objects.filter(pk=cached.pk).update(user=user)
        else:
            role = _extract_role(decoded, user)
            cache_hit = False
            UserAuthMap.objects.update_or_create(
                firebase_uid=uid,
                defaults={'user': user, 'role': role, 'email': email or ''},
            )

        # Sync Django Group + is_staff flags only on cache miss (first login or
        # role change). Cached hits skip this entirely — `_assign_role` already
        # only writes when state differs, but skipping the call avoids three
        # ORM queries (group lookup + groups.values_list + flags compare).
        if not cache_hit:
            _assign_role(user, role)

        return (user, decoded)

    def authenticate_header(self, request):
        return 'Bearer realm="UniFlow API"'


class LocalDevTokenAuthentication(BaseAuthentication):
    """
    Development/E2E fallback for local browser testing when Firebase Auth is
    unreachable. Disabled unless LOCAL_PASSWORD_AUTH_ENABLED is true.
    """

    def authenticate(self, request):
        if not getattr(settings, 'LOCAL_PASSWORD_AUTH_ENABLED', False):
            return None

        auth_header = request.META.get('HTTP_AUTHORIZATION', '')
        if not auth_header.startswith('Bearer local:'):
            return None

        token = auth_header[len('Bearer local:'):].strip()
        if not token:
            return None

        try:
            data = signing.loads(
                token,
                salt=_LOCAL_TOKEN_SALT,
                max_age=60 * 60 * 12,
            )
        except signing.SignatureExpired:
            raise AuthenticationFailed('Local session has expired. Please sign in again.')
        except signing.BadSignature:
            raise AuthenticationFailed('Invalid local session token.')

        username = data.get('username')
        if not username:
            raise AuthenticationFailed('Invalid local session token.')

        try:
            user = User.objects.get(username=username)
        except User.DoesNotExist:
            raise AuthenticationFailed('Local session user no longer exists.')

        if not user.is_active:
            raise AuthenticationFailed('Account is inactive.')

        role = data.get('role') or _resolve_role_from_db(username, user.email or '', user, 'STUDENT')
        _assign_role(user, role, sync_claims=False)
        return (user, {'local': True, 'role': role})


def make_local_dev_token(user: User, role: str) -> str:
    return signing.dumps(
        {'username': user.username, 'role': role},
        salt=_LOCAL_TOKEN_SALT,
    )


# ─── Helpers ─────────────────────────────────────────────────────────────────

def _resolve_role_from_db(uid: str, email: str, user: User, fallback: str) -> str:
    """
    Look up the user's role from UserAuthMap or StaffProfile when Firebase
    claims / email inference return STUDENT but the user may actually be staff.
    Email inference can misclassify staff (e.g. j.oconnell@ doesn't contain 'hod').
    """
    from api.models import UserAuthMap, StaffProfile
    from django.db.models import Q

    try:
        auth_map = UserAuthMap.objects.filter(
            Q(firebase_uid=uid) | Q(email__iexact=email)
        ).values('role').first()
        if auth_map and auth_map['role']:
            return auth_map['role'].upper()
    except Exception:
        pass

    try:
        staff = user.staff_profile
        if staff and staff.role:
            return staff.role.upper()
    except Exception:
        pass

    return fallback


def _extract_role(decoded: dict, user: User | None = None) -> str:
    """
    Extract the role from the decoded Firebase token.
    Priority: custom 'role' claim > nested 'claims' dict > DB provisioning.

    Email-substring inference was removed (Codex round-5 F20) because an
    attacker-controlled local-part like 'admin-student@…' would auto-promote
    to ADMIN. Real staff are provisioned via UserAuthMap/StaffProfile and
    resolved through _resolve_role_from_db; unknown emails default to STUDENT.
    """
    role = decoded.get('role')
    if role:
        return str(role).upper()

    claims = decoded.get('claims') or {}
    role = claims.get('role')
    if role:
        return str(role).upper()

    email: str = decoded.get('email', '')
    if user is not None:
        return _resolve_role_from_db(decoded.get('uid', ''), email, user, 'STUDENT')
    return 'STUDENT'


def _assign_role(user: User, role: str, sync_claims: bool = True) -> None:
    """
    Idempotently sync the user's Django group and privilege flags to match the
    given UniFlow role.

    Called on every authentication (not only on first provisioning) so that:
    - Roles changed in Firebase take effect on the next API request.
    - No manual Django admin action is needed after a role change.

    Efficiency: flags and group membership are only written to the database if
    they differ from the current values.
    """
    role = (role or 'STUDENT').upper()
    expected_is_staff = role in _STAFF_ROLES
    expected_is_superuser = role == 'ADMIN'
    group_name = _ROLE_TO_GROUP.get(role, 'Student')

    # Only persist if privilege flags changed
    update_fields: list[str] = []
    if user.is_staff != expected_is_staff:
        user.is_staff = expected_is_staff
        update_fields.append('is_staff')
    if user.is_superuser != expected_is_superuser:
        user.is_superuser = expected_is_superuser
        update_fields.append('is_superuser')
    if update_fields:
        user.save(update_fields=update_fields)

    # Only update M2M group membership if current groups differ from expected.
    # Note: user-level permission overrides (user.user_permissions) are preserved
    # across group changes — they are a separate M2M and are not affected by
    # groups.set().
    group, _ = Group.objects.get_or_create(name=group_name)
    current_group_names = set(user.groups.values_list('name', flat=True))
    if current_group_names != {group_name}:
        user.groups.set([group])

    if not sync_claims:
        return

    # Sync Firebase custom claims so Storage rules can check role without
    # querying Firestore (storage rules lack document-read capability).
    try:
        import firebase_admin.auth as _fba
        _fba.update_user(user.username, custom_claims={'role': role})
    except Exception:
        pass

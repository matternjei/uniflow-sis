"""
Custom DRF authentication backend — Firebase ID token verification.

Flow:
  1. Read Authorization: Bearer <firebase_id_token> from the request header.
  2. Verify the token using firebase_admin.auth.verify_id_token().
  3. Auto-provision a Django User if one does not exist yet (cold-start provisioning).
     The provisioned user gets set_unusable_password() because Firebase is the
     single source of truth for credentials.
  4. On EVERY authenticated request (not just the first), sync the Firebase role
     claim to Django Groups and is_staff/is_superuser flags so that role changes
     in Firebase propagate to Django on the next API call without any manual sync.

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
from django.contrib.auth.models import User, Group


# ─── Role → Django Group / staff flag mapping ────────────────────────────────

_ROLE_TO_GROUP: dict[str, str] = {
    'STUDENT':   'Student',
    'TUTOR':     'Tutor',
    'HOD':       'HOD',
    'REGISTRAR': 'Registrar',
    'ADMIN':     'Admin',
    'PARENT':    'Parent',   # read-only parent/guardian access
}

_STAFF_ROLES = frozenset({'ADMIN', 'HOD', 'REGISTRAR', 'TUTOR'})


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
            decoded = firebase_auth.verify_id_token(id_token)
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

        if created:
            # Firebase is the single auth source — Django passwords must never be
            # used directly.  set_unusable_password prevents accidental login via
            # Django's own auth backend.
            user.set_unusable_password()
            user.save(update_fields=['password'])

        # Always sync role on every authenticated request (not just on creation).
        # This ensures Firebase role changes take effect on the next API call
        # without requiring any out-of-band Django admin action.
        role = _extract_role(decoded)
        _assign_role(user, role)

        return (user, decoded)

    def authenticate_header(self, request):
        return 'Bearer realm="UniFlow API"'


# ─── Helpers ─────────────────────────────────────────────────────────────────

def _extract_role(decoded: dict) -> str:
    """
    Extract the role from the decoded Firebase token.
    Priority: custom 'role' claim > 'claims' dict > email-domain inference.
    """
    # Direct claim (set via Firebase Admin SDK custom claims)
    role = decoded.get('role')
    if role:
        return str(role).upper()

    # Nested claims dict (some apps store claims nested)
    claims = decoded.get('claims') or {}
    role = claims.get('role')
    if role:
        return str(role).upper()

    # Fallback: infer from email domain
    email: str = decoded.get('email', '')
    if 'admin' in email.lower():
        return 'ADMIN'
    if 'hod' in email.lower():
        return 'HOD'
    if 'registrar' in email.lower():
        return 'REGISTRAR'
    if 'staff' in email.lower() or 'tutor' in email.lower():
        return 'TUTOR'
    return 'STUDENT'


def _assign_role(user: User, role: str) -> None:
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

    # Only update M2M group membership if current groups differ from expected
    group, _ = Group.objects.get_or_create(name=group_name)
    current_group_names = set(user.groups.values_list('name', flat=True))
    if current_group_names != {group_name}:
        user.groups.set([group])

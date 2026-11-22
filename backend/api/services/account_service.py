"""Account lifecycle shared by student and staff administration."""
from django.conf import settings as school_settings

import logging
from types import SimpleNamespace
from uuid import uuid4
from django.contrib.auth.models import User
from django.db import connection, transaction, IntegrityError
from django.db.models import Q
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from api.models import StudentProfile, StaffProfile, GuardianProfile, UserAuthMap

logger = logging.getLogger(__name__)
# One namespace/key shared by both bulk endpoints, independent of process hashes.
USER_CREATION_LOCK_KEY = 0x55464C4F5701

def creation_lock():
    if connection.vendor == 'postgresql':
        # Must be first in the transaction. READ COMMITTED gives the following
        # email query a fresh snapshot after a competing creator commits.
        with connection.cursor() as cursor:
            cursor.execute('SELECT pg_advisory_xact_lock(%s)', [USER_CREATION_LOCK_KEY])

def linked(user):
    return any(model.objects.filter(user_id=user.pk).exists()
               for model in (StudentProfile, StaffProfile, GuardianProfile))

def bulk_accounts(request, kind, create_rows):
    dry = request.data.get('dry_run') is True
    if not dry:
        creation_lock()
    records = request.data.get('users', request.data.get('students' if kind == 'students' else 'staff', []))
    if not isinstance(records, list) or any(not isinstance(r, dict) for r in records):
        return Response({'detail': 'users must be a list'}, status=400)
    if kind == 'students' and len(records) > 500:
        return Response({'detail': 'Maximum 500 records allowed per creation batch to prevent resource exhaustion.'}, status=400)
    results, seen_ids, seen_emails = [], set(), set()
    for index, rec in enumerate(records, 1):
        input_id = str(rec.get('student_id') or rec.get('studentId') or rec.get('id') or '') if kind == 'students' else str(rec.get('id') or '')
        row = rec.get('client_row', index)
        if not isinstance(row, int) or isinstance(row, bool) or row < 1:
            row = index
        email = str(rec.get('email', input_id+'@'+school_settings.SCHOOL['ACCOUNT_EMAIL_DOMAIN']) or '').strip()
        uid = str(rec.get('firebase_uid') or rec.get('firebaseUid') or '').strip()
        outcome = dict(row=row, input_id=input_id, status='skipped', reason='', profile_pk=None, firebase_uid=uid)
        reason = ''
        if not input_id:
            reason = 'missing id'
        elif input_id in seen_ids:
            reason = 'duplicate id in request'
        elif email and email.casefold() in seen_emails:
            reason = 'email already in use'
        elif User.objects.filter(is_active=False).filter(
                Q(username=uid or input_id) | (Q(email__iexact=email) if email else Q(pk__in=[]))).exists():
            reason = 'inactive identity cannot be reused; contact administration'
        elif email and User.objects.filter(email__iexact=email).filter(
                Q(student_profile__isnull=False) | Q(staff_profile__isnull=False) | Q(guardian_profile__isnull=False)).exists():
            reason = 'email already in use'
        elif kind == 'students' and StudentProfile.objects.filter(student_id=input_id).exists():
            reason = 'student_id exists'
        elif uid:
            existing = User.objects.filter(username=uid).first()
            if existing is not None and linked(existing):
                reason = 'firebase_uid already belongs to a profile'
        seen_ids.add(input_id)
        if email:
            seen_emails.add(email.casefold())
        if not reason:
            normalized = {**rec, 'email': email}
            if dry and not uid:
                normalized['firebase_uid'] = 'dryrun-' + uuid4().hex
            try:
                with transaction.atomic():
                    # The current row creators and identity signals write only
                    # database state. Keep external effects out of this path;
                    # on_commit callbacks are discarded with this savepoint.
                    response = create_rows(SimpleNamespace(data={'users': [normalized]}))
                    if response.data.get('created') == 1:
                        if dry:
                            outcome['status'] = 'accepted'
                        else:
                            profile = (StudentProfile.objects.get(student_id=input_id) if kind == 'students'
                                       else StaffProfile.objects.get(firebase_uid=uid))
                            outcome.update(status='created', profile_pk=profile.pk, firebase_uid=profile.firebase_uid)
                    else:
                        skips = response.data.get('skipped') or []
                        reason = skips[0]['reason'] if skips else 'record was not created'
                    if dry:
                        transaction.set_rollback(True)
            except IntegrityError:
                reason = 'identity conflict; reload to check'
        outcome['reason'] = reason
        results.append(outcome)
    skipped = [dict(id=r['input_id'], row=r['row'], reason=r['reason']) for r in results if r['status'] == 'skipped']
    if kind == 'students':
        for item in skipped:
            item['student_id'] = item['id']
    return Response({'created': sum(r['status'] == 'created' for r in results),
                     'results': results, 'skipped': skipped,
                     'accepted': [r['input_id'] for r in results if r['status'] == 'accepted']})

def destroy_account(request, profile):
    if profile.user_id == request.user.pk:
        raise PermissionDenied('You may not delete your own profile.')
    uid = profile.firebase_uid
    is_staff_profile = isinstance(profile, StaffProfile)
    deactivated = False
    with transaction.atomic():
        if isinstance(profile, StudentProfile):
            StudentProfile.objects.select_for_update().get(pk=profile.pk)
        owner = User.objects.select_for_update().get(pk=profile.user_id)
        auth_map = UserAuthMap.objects.filter(firebase_uid=uid).first() if uid else None
        institutional_id = str(profile.pk) if is_staff_profile else profile.student_id
        if is_staff_profile and auth_map and auth_map.user_doc_id:
            institutional_id = auth_map.user_doc_id
        known_login = bool(uid) and uid != institutional_id
        profile.delete()
        keep = linked(owner)
        if not keep:
            mapping_scope = Q(user=owner)
            if uid:
                mapping_scope |= Q(firebase_uid=uid)
            UserAuthMap.objects.filter(mapping_scope).delete()
            if is_staff_profile:
                owner.is_active = False
                owner.is_staff = False
                owner.is_superuser = False
                owner.set_unusable_password()
                owner.save(update_fields=['is_active', 'is_staff', 'is_superuser', 'password'])
                owner.groups.clear()
                owner.user_permissions.clear()
                deactivated = True
            else:
                owner.delete()
    outcome = dict(deleted=True, auth_account_removed=False, firebase_uid=uid)
    if deactivated:
        outcome['account_deactivated'] = True
    if keep:
        outcome['reason'] = 'login_kept_shared_profile'
    elif not known_login:
        outcome['reason'] = 'no_login_found'
    else:
        from firebase_admin import auth
        try:
            auth.delete_user(uid)
            outcome['auth_account_removed'] = True
        except auth.UserNotFoundError:
            outcome['auth_account_removed'] = True
        except Exception:
            logger.exception('Firebase identity deletion failed for uid %s', uid)
            outcome['reason'] = 'auth_delete_failed'
    return Response(outcome)

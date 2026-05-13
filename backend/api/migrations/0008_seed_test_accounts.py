"""Seed user_auth_map and profiles for test/E2E accounts.

SECURITY: This migration was originally unguarded and ran against every
environment it was applied to, including production — inserting live ADMIN /
HOD identities tied to Firebase UIDs that exist in the shared Firebase project.
That is now gated behind the SEED_TEST_ACCOUNTS=1 env var, and the reverse
actually deletes the seeded rows so polluted environments can be cleaned up.

To apply in a dev/CI environment:
    SEED_TEST_ACCOUNTS=1 python3 manage.py migrate

To clean up a production environment where this was previously applied:
    python3 manage.py migrate api 0007
(the reverse function below deletes exactly the rows this migration would insert.)

(Codex adversarial finding: high — fixed.)
"""

import os

from django.db import migrations


ROLE_TO_GROUP = {
    'ADMIN': 'Admin',
    'PRINCIPAL': 'Principal',
    'HOD': 'HOD',
    'TUTOR': 'Tutor',
}


AUTH_MAP_DATA = [
    {'firebase_uid': 'qNrS8cpllFeNVcFa8TL5l3vY3LB2', 'user_doc_id': 'admin',          'role': 'ADMIN',   'email': 'admin@ntcbolga.edu'},
    {'firebase_uid': 'xaFpRNIAMZRYM58pGNpvBiHtHeh2', 'user_doc_id': 'principal',      'role': 'PRINCIPAL', 'email': 'principal@ntcbolga.edu'},
    {'firebase_uid': '5Qf1Ydhnd1N7av63ilSfVIpjwSo1', 'user_doc_id': 'u2',             'role': 'TUTOR',   'email': 's.smith@ntcbolga.edu'},
    {'firebase_uid': 'd2ROjenQDqYiQnIKklCirBbFoFs1', 'user_doc_id': 'u3',             'role': 'HOD',     'email': 'j.oconnell@ntcbolga.edu'},
    {'firebase_uid': 'Abf3XQEIwAZXD4qxXlTRxrIrH323', 'user_doc_id': 'S1001',          'role': 'STUDENT', 'email': 'alex@ntcbolga.edu'},
    {'firebase_uid': 'dxK0GC3M8GW9ZR8wGfhVe7xAqRr1', 'user_doc_id': 'S1002',          'role': 'STUDENT', 'email': 'maria@ntcbolga.edu'},
    {'firebase_uid': '7vCrLo386NOIKmmRQp1xi8eW49S2', 'user_doc_id': 'NTCBGRGN250108', 'role': 'STUDENT', 'email': ''},
    {'firebase_uid': 'E1V5P7zKtBPlPSPOIU038Jv1ekx2', 'user_doc_id': 'NTCBGRGN240026', 'role': 'STUDENT', 'email': ''},
    {'firebase_uid': 'RlYzZNwXu0WEAd3JFJ09VsfNiIW2', 'user_doc_id': 'NTCBGRGN250002', 'role': 'STUDENT', 'email': ''},
    {'firebase_uid': 'UpLwEbGHdiPGEN3cnhgFAIDchIl2', 'user_doc_id': 'NTCBGRGN250001', 'role': 'STUDENT', 'email': ''},
    {'firebase_uid': 'sQvVslk6JoSwFPNeRRVu4cZl0232', 'user_doc_id': 'T111',           'role': 'STUDENT', 'email': ''},
]

STAFF_DATA = [
    {'firebase_uid': 'qNrS8cpllFeNVcFa8TL5l3vY3LB2', 'email': 'admin@ntcbolga.edu',     'first_name': 'System', 'last_name': 'Administrator', 'role': 'ADMIN'},
    {'firebase_uid': 'xaFpRNIAMZRYM58pGNpvBiHtHeh2', 'email': 'principal@ntcbolga.edu', 'first_name': 'College', 'last_name': 'Principal', 'role': 'PRINCIPAL'},
    {'firebase_uid': '5Qf1Ydhnd1N7av63ilSfVIpjwSo1', 'email': 's.smith@ntcbolga.edu',   'first_name': 'Sarah',  'last_name': 'Smith',         'role': 'TUTOR'},
    {'firebase_uid': 'd2ROjenQDqYiQnIKklCirBbFoFs1', 'email': 'j.oconnell@ntcbolga.edu','first_name': 'James',  'last_name': 'Oconnell',      'role': 'HOD'},
]

STUDENT_DATA = [
    {'firebase_uid': 'Abf3XQEIwAZXD4qxXlTRxrIrH323', 'student_id': 'S1001', 'email': 'alex@ntcbolga.edu', 'full_name': 'Alex Johnson'},
    {'firebase_uid': 'dxK0GC3M8GW9ZR8wGfhVe7xAqRr1', 'student_id': 'S1002', 'email': 'maria@ntcbolga.edu', 'full_name': 'Maria Garcia'},
]


def _seeding_enabled() -> bool:
    return os.environ.get('SEED_TEST_ACCOUNTS') == '1'


def seed_test_accounts(apps, schema_editor):
    if not _seeding_enabled():
        # Silently skip. Production/CI must not seed test identities.
        return

    UserAuthMap = apps.get_model('api', 'UserAuthMap')
    User = apps.get_model('auth', 'User')
    Group = apps.get_model('auth', 'Group')
    StaffProfile = apps.get_model('api', 'StaffProfile')
    StudentProfile = apps.get_model('api', 'StudentProfile')

    for entry in AUTH_MAP_DATA:
        UserAuthMap.objects.update_or_create(
            firebase_uid=entry['firebase_uid'],
            defaults=entry,
        )

    for s in STAFF_DATA:
        user, _ = User.objects.update_or_create(
            username=s['firebase_uid'],
            defaults={
                'email': s['email'],
                'first_name': s['first_name'],
                'last_name': s['last_name'],
                'is_staff': s['role'] == 'ADMIN',
            },
        )
        StaffProfile.objects.update_or_create(
            firebase_uid=s['firebase_uid'],
            defaults={
                'user': user,
                'role': s['role'],
            },
        )
        group_name = ROLE_TO_GROUP.get(s['role'])
        if group_name:
            group, _ = Group.objects.get_or_create(name=group_name)
            user.groups.set([group])

    for st in STUDENT_DATA:
        user, _ = User.objects.update_or_create(
            username=st['firebase_uid'],
            defaults={
                'email': st['email'],
                'first_name': st['full_name'].split()[0],
                'last_name': ' '.join(st['full_name'].split()[1:]),
            },
        )
        StudentProfile.objects.update_or_create(
            firebase_uid=st['firebase_uid'],
            defaults={
                'user': user,
                'student_id': st['student_id'],
                'status': 'Active',
            },
        )


def reverse_seed(apps, schema_editor):
    """Delete rows that seed_test_accounts would insert.

    Safe to run unconditionally: each row is keyed by a hardcoded firebase_uid,
    so this only removes the seeded identities. Use this to clean up a
    previously-polluted environment:
        python3 manage.py migrate api 0007
    """
    UserAuthMap = apps.get_model('api', 'UserAuthMap')
    User = apps.get_model('auth', 'User')
    StaffProfile = apps.get_model('api', 'StaffProfile')
    StudentProfile = apps.get_model('api', 'StudentProfile')

    uids = [e['firebase_uid'] for e in AUTH_MAP_DATA]
    StaffProfile.objects.filter(firebase_uid__in=uids).delete()
    StudentProfile.objects.filter(firebase_uid__in=uids).delete()
    UserAuthMap.objects.filter(firebase_uid__in=uids).delete()
    # Delete the Django auth.User rows last (StaffProfile/StudentProfile FKs
    # will have been cleared already). Usernames match the firebase_uid.
    User.objects.filter(username__in=uids).delete()


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0007_earlywarningconfig_earlywarningintervention'),
    ]

    operations = [
        migrations.RunPython(seed_test_accounts, reverse_seed),
    ]

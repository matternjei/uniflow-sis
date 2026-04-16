"""Seed user_auth_map and profiles for test/E2E accounts.

This ensures the /me/ endpoint can resolve Firestore document IDs
for users authenticated via Firebase Auth, even before full ETL.
"""

from django.db import migrations


ROLE_TO_GROUP = {
    'ADMIN': 'Admin',
    'HOD': 'HOD',
    'TUTOR': 'Tutor',
}


def seed_test_accounts(apps, schema_editor):
    UserAuthMap = apps.get_model('api', 'UserAuthMap')
    User = apps.get_model('auth', 'User')
    Group = apps.get_model('auth', 'Group')
    StaffProfile = apps.get_model('api', 'StaffProfile')
    StudentProfile = apps.get_model('api', 'StudentProfile')

    # ── user_auth_map entries ──────────────────────────────────────────────
    auth_map_data = [
        {'firebase_uid': 'qNrS8cpllFeNVcFa8TL5l3vY3LB2', 'user_doc_id': 'admin', 'role': 'ADMIN', 'email': 'admin@ntcbolga.edu'},
        {'firebase_uid': '5Qf1Ydhnd1N7av63ilSfVIpjwSo1', 'user_doc_id': 'u2', 'role': 'TUTOR', 'email': 's.smith@ntcbolga.edu'},
        {'firebase_uid': 'd2ROjenQDqYiQnIKklCirBbFoFs1', 'user_doc_id': 'u3', 'role': 'HOD', 'email': 'j.oconnell@ntcbolga.edu'},
        {'firebase_uid': 'Abf3XQEIwAZXD4qxXlTRxrIrH323', 'user_doc_id': 'S1001', 'role': 'STUDENT', 'email': 'alex.j@ntcbolga.edu'},
        {'firebase_uid': 'dxK0GC3M8GW9ZR8wGfhVe7xAqRr1', 'user_doc_id': 'S1002', 'role': 'STUDENT', 'email': 'maria@ntcbolga.edu'},
        {'firebase_uid': '7vCrLo386NOIKmmRQp1xi8eW49S2', 'user_doc_id': 'NTCBGRGN250108', 'role': 'STUDENT', 'email': ''},
        {'firebase_uid': 'E1V5P7zKtBPlPSPOIU038Jv1ekx2', 'user_doc_id': 'NTCBGRGN240026', 'role': 'STUDENT', 'email': ''},
        {'firebase_uid': 'RlYzZNwXu0WEAd3JFJ09VsfNiIW2', 'user_doc_id': 'NTCBGRGN250002', 'role': 'STUDENT', 'email': ''},
        {'firebase_uid': 'UpLwEbGHdiPGEN3cnhgFAIDchIl2', 'user_doc_id': 'NTCBGRGN250001', 'role': 'STUDENT', 'email': ''},
        {'firebase_uid': 'sQvVslk6JoSwFPNeRRVu4cZl0232', 'user_doc_id': 'T111', 'role': 'STUDENT', 'email': ''},
    ]

    for entry in auth_map_data:
        UserAuthMap.objects.update_or_create(
            firebase_uid=entry['firebase_uid'],
            defaults=entry,
        )

    # ── Django auth.User entries (required for StaffProfile FK) ────────────
    staff_data = [
        {'firebase_uid': 'qNrS8cpllFeNVcFa8TL5l3vY3LB2', 'email': 'admin@ntcbolga.edu', 'first_name': 'System', 'last_name': 'Administrator', 'role': 'ADMIN'},
        {'firebase_uid': '5Qf1Ydhnd1N7av63ilSfVIpjwSo1', 'email': 's.smith@ntcbolga.edu', 'first_name': 'Sarah', 'last_name': 'Smith', 'role': 'TUTOR'},
        {'firebase_uid': 'd2ROjenQDqYiQnIKklCirBbFoFs1', 'email': 'j.oconnell@ntcbolga.edu', 'first_name': 'James', 'last_name': 'Oconnell', 'role': 'HOD'},
    ]

    for s in staff_data:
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
        # Assign Django auth Group matching the staff role
        group_name = ROLE_TO_GROUP.get(s['role'])
        if group_name:
            group, _ = Group.objects.get_or_create(name=group_name)
            user.groups.set([group])

    # ── StudentProfile entries ─────────────────────────────────────────────
    student_data = [
        {'firebase_uid': 'Abf3XQEIwAZXD4qxXlTRxrIrH323', 'student_id': 'S1001', 'email': 'alex.j@ntcbolga.edu', 'full_name': 'Alex Johnson'},
        {'firebase_uid': 'dxK0GC3M8GW9ZR8wGfhVe7xAqRr1', 'student_id': 'S1002', 'email': 'maria@ntcbolga.edu', 'full_name': 'Maria Garcia'},
    ]

    for st in student_data:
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
    # No-op reverse — leave data in place
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0007_earlywarningconfig_earlywarningintervention'),
    ]

    operations = [
        migrations.RunPython(seed_test_accounts, reverse_seed),
    ]

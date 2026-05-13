"""
Management command: seed_test_identifiers

Sets user_doc_id on existing UserAuthMap entries and creates StudentProfile
rows for the standard test accounts used in local development.

Run once after the server has been started and the test users have either
logged in (which creates their UserAuthMap) or not (command creates it).

Usage:
    python manage.py seed_test_identifiers
    python manage.py seed_test_identifiers --dry-run
"""

from django.core.management.base import BaseCommand
from django.db import transaction


STAFF_ACCOUNTS = [
    {
        'firebase_uid': 'qNrS8cpllFeNVcFa8TL5l3vY3LB2',
        'user_doc_id': 'admin',
        'email': 'admin@ntcbolga.edu',
        'role': 'ADMIN',
        'first_name': 'System',
        'last_name': 'Administrator',
    },
    {
        'firebase_uid': 'xaFpRNIAMZRYM58pGNpvBiHtHeh2',
        'user_doc_id': 'principal',
        'email': 'principal@ntcbolga.edu',
        'role': 'PRINCIPAL',
        'first_name': 'College',
        'last_name': 'Principal',
    },
    {
        'firebase_uid': '5Qf1Ydhnd1N7av63ilSfVIpjwSo1',
        'user_doc_id': 'u2',
        'email': 's.smith@ntcbolga.edu',
        'role': 'TUTOR',
        'first_name': 'Sarah',
        'last_name': 'Smith',
    },
    {
        'firebase_uid': 'd2ROjenQDqYiQnIKklCirBbFoFs1',
        'user_doc_id': 'u3',
        'email': 'j.oconnell@ntcbolga.edu',
        'role': 'HOD',
        'first_name': 'James',
        'last_name': 'Oconnell',
    },
]

STUDENT_ACCOUNTS = [
    {
        'firebase_uid': 'Abf3XQEIwAZXD4qxXlTRxrIrH323',
        'student_id': 'S1001',
        'email': 'alex@ntcbolga.edu',
        'full_name': 'Alex Johnson',
    },
    {
        'firebase_uid': 'dxK0GC3M8GW9ZR8wGfhVe7xAqRr1',
        'student_id': 'S1002',
        'email': 'maria@ntcbolga.edu',
        'full_name': 'Maria Garcia',
    },
]


class Command(BaseCommand):
    help = 'Seed user_doc_id on UserAuthMap and StudentProfile for test accounts'

    def add_arguments(self, parser):
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Print what would be done without writing anything',
        )

    def handle(self, *args, **options):
        dry_run = options['dry_run']

        from django.contrib.auth.models import Group, User
        from api.models import StaffProfile, StudentProfile, UserAuthMap

        if dry_run:
            self.stdout.write(self.style.WARNING('DRY RUN - no changes will be written\n'))

        with transaction.atomic():
            self._seed_staff(User, Group, StaffProfile, UserAuthMap, dry_run)
            self._seed_students(User, StudentProfile, UserAuthMap, dry_run)
            if dry_run:
                transaction.set_rollback(True)

        self.stdout.write(self.style.SUCCESS('\nDone. Test accounts are ready:'))
        self.stdout.write('  Admin   - admin@ntcbolga.edu     (login: admin or email)')
        self.stdout.write('  Principal - principal@ntcbolga.edu (login: principal or email)')
        self.stdout.write('  Tutor   - s.smith@ntcbolga.edu    (login: u2 or email)')
        self.stdout.write('  HOD     - j.oconnell@ntcbolga.edu (login: u3 or email)')
        self.stdout.write('  Student - alex@ntcbolga.edu        (login: S1001 or email)')
        self.stdout.write('  Student - maria@ntcbolga.edu       (login: S1002 or email)')

    def _seed_staff(self, User, Group, StaffProfile, UserAuthMap, dry_run):
        for acc in STAFF_ACCOUNTS:
            uid = acc['firebase_uid']

            user, created = User.objects.get_or_create(
                username=uid,
                defaults={
                    'email': acc['email'],
                    'first_name': acc['first_name'],
                    'last_name': acc['last_name'],
                    'is_staff': True,
                    'is_superuser': acc['role'] == 'ADMIN',
                },
            )
            updates = []
            for field in ('email', 'first_name', 'last_name'):
                if getattr(user, field) != acc[field]:
                    setattr(user, field, acc[field])
                    updates.append(field)
            if not user.is_staff:
                user.is_staff = True
                updates.append('is_staff')
            expected_superuser = acc['role'] == 'ADMIN'
            if user.is_superuser != expected_superuser:
                user.is_superuser = expected_superuser
                updates.append('is_superuser')
            if created and not dry_run:
                user.set_unusable_password()
                user.save(update_fields=['password'])
            elif updates and not dry_run:
                user.save(update_fields=updates)
            self.stdout.write(f"  Django User [{acc['email']}] - {'created' if created else 'exists'}")

            group_name = {
                'HOD': 'HOD',
                'PRINCIPAL': 'Principal',
            }.get(acc['role'], acc['role'].capitalize())
            group, _ = Group.objects.get_or_create(name=group_name)
            if not dry_run and not user.groups.filter(name=group.name).exists():
                user.groups.add(group)

            if not dry_run:
                StaffProfile.objects.update_or_create(
                    firebase_uid=uid,
                    defaults={'user': user, 'role': acc['role']},
                )

            existing = UserAuthMap.objects.filter(firebase_uid=uid).first()
            if existing:
                if (
                    existing.user_doc_id != acc['user_doc_id']
                    or existing.email != acc['email']
                    or existing.role != acc['role']
                    or existing.user_id is None
                ):
                    if not dry_run:
                        existing.user_doc_id = acc['user_doc_id']
                        existing.email = acc['email']
                        existing.user = user
                        existing.role = acc['role']
                        existing.save(update_fields=['user_doc_id', 'email', 'user', 'role'])
                    self.stdout.write(
                        f"  UserAuthMap [{uid[:15]}...] - updated user_doc_id={acc['user_doc_id']}"
                    )
                else:
                    self.stdout.write(f"  UserAuthMap [{uid[:15]}...] - already correct")
            else:
                if not dry_run:
                    UserAuthMap.objects.create(
                        firebase_uid=uid,
                        user=user,
                        role=acc['role'],
                        email=acc['email'],
                        user_doc_id=acc['user_doc_id'],
                    )
                self.stdout.write(
                    f"  UserAuthMap [{uid[:15]}...] - created (user_doc_id={acc['user_doc_id']})"
                )

    def _seed_students(self, User, StudentProfile, UserAuthMap, dry_run):
        for acc in STUDENT_ACCOUNTS:
            uid = acc['firebase_uid']
            parts = acc['full_name'].split(' ', 1)

            user, created = User.objects.get_or_create(
                username=uid,
                defaults={
                    'email': acc['email'],
                    'first_name': parts[0],
                    'last_name': parts[1] if len(parts) > 1 else '',
                },
            )
            updates = []
            if user.email != acc['email']:
                user.email = acc['email']
                updates.append('email')
            if user.first_name != parts[0]:
                user.first_name = parts[0]
                updates.append('first_name')
            expected_last_name = parts[1] if len(parts) > 1 else ''
            if user.last_name != expected_last_name:
                user.last_name = expected_last_name
                updates.append('last_name')
            if created and not dry_run:
                user.set_unusable_password()
                user.save(update_fields=['password'])
            elif updates and not dry_run:
                user.save(update_fields=updates)
            self.stdout.write(f"  Django User [{acc['email']}] - {'created' if created else 'exists'}")

            sp, sp_created = StudentProfile.objects.get_or_create(
                firebase_uid=uid,
                defaults={'user': user, 'student_id': acc['student_id'], 'status': 'Active'},
            )
            if not sp_created and sp.student_id != acc['student_id']:
                if not dry_run:
                    sp.student_id = acc['student_id']
                    sp.save(update_fields=['student_id'])
                self.stdout.write(
                    f"  StudentProfile [{uid[:15]}...] - updated student_id={acc['student_id']}"
                )
            else:
                state = 'created' if sp_created else 'already correct'
                self.stdout.write(
                    f"  StudentProfile [{uid[:15]}...] - {state} (student_id={acc['student_id']})"
                )

            if not dry_run:
                UserAuthMap.objects.update_or_create(
                    firebase_uid=uid,
                    defaults={
                        'user': user,
                        'role': 'STUDENT',
                        'email': acc['email'],
                        'user_doc_id': acc['student_id'],
                    },
                )

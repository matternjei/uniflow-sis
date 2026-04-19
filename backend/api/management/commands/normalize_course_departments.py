"""Rewrite Course.department values from Department.code → Department.name.

Motivation: StaffProfile/StudentProfile.department store the display name
(e.g. "Nursing"), but some Course rows were seeded with the short code
("NUR"). The HOD mount-scope check
(CourseOfferingViewSet._enforce_hod_department_scope) does strict string
equality, so the mismatch blocks every affected mount.

Idempotent: only rewrites rows whose current value matches a known
Department.code; rows already using Department.name are left alone.
"""
from django.core.management.base import BaseCommand
from django.db import transaction

from api.models import Course, Department


class Command(BaseCommand):
    help = "Normalize Course.department from Department.code to Department.name."

    def add_arguments(self, parser):
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Preview the changes without writing to the database.',
        )

    def handle(self, *args, **opts):
        dry_run = opts['dry_run']
        code_to_name = {
            d.code: d.name
            for d in Department.objects.all()
            if d.code and d.name
        }
        if not code_to_name:
            self.stdout.write(self.style.WARNING(
                'No Department rows with both code and name; nothing to do.'
            ))
            return

        affected = Course.objects.filter(department__in=list(code_to_name.keys()))
        total = affected.count()
        if total == 0:
            self.stdout.write(self.style.SUCCESS(
                'All Course.department values already use Department.name. Nothing to do.'
            ))
            return

        self.stdout.write(f'{total} course(s) would be updated:')
        for c in affected.order_by('code'):
            self.stdout.write(
                f'  id={c.id:4d}  code={c.code!r:14s}  '
                f'{c.department!r} → {code_to_name[c.department]!r}'
            )

        if dry_run:
            self.stdout.write(self.style.NOTICE('Dry run — no changes written.'))
            return

        with transaction.atomic():
            for c in affected:
                c.department = code_to_name[c.department]
                c.save(update_fields=['department'])
        self.stdout.write(self.style.SUCCESS(f'Updated {total} course(s).'))

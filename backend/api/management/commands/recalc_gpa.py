"""Refresh existing GPA snapshots for active students; safe for weekly cron."""
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from api.models import AcademicResult, GpaSnapshot, JobRunLog, StudentProfile
from api.services.gpa_service import GPAService


class Command(BaseCommand):
    help = 'Refresh existing GPA snapshots, or recompute a specified semester, for active students.'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true', help='Compute proposed figures and roll back all database writes.')
        parser.add_argument('--semester', type=str, help='Recompute this semester, including creating its snapshot.')

    def handle(self, *args, **options):
        dry_run = options['dry_run']
        semester = options.get('semester')
        log = None if dry_run else JobRunLog.objects.create(command_name='recalc_gpa')
        count = skipped = 0
        failures = []
        try:
            students = StudentProfile.objects.filter(status='Active')
            if semester:
                students = students.filter(pk__in=AcademicResult.objects.filter(
                    semester_id=semester).values('student_id'))
            service = GPAService()
            for student_pk in students.order_by('pk').values_list('pk', flat=True):
                student_id = f'pk:{student_pk}'
                try:
                    with transaction.atomic():
                        student = StudentProfile.objects.select_for_update().get(pk=student_pk)
                        student_id = student.student_id
                        period = semester
                        if not period:
                            published = AcademicResult.objects.filter(student=student, status='PUBLISHED').values('semester_id')
                            existing = GpaSnapshot.objects.filter(student=student, semester_id__in=published).values_list('semester_id', flat=True)
                            period = min(existing, key=service.completion_service.semester_sort_key, default=None)
                        if period is None:
                            skipped += 1
                            continue
                        old = (student.cgpa, student.credits_earned)
                        service.update_student_gpa(student, str(period))
                        student.refresh_from_db()
                        proposed = (student.cgpa, student.credits_earned)
                        if dry_run:
                            transaction.set_rollback(True)
                except Exception as exc:
                    failures.append(f'{student_id}: {exc}')
                    self.stderr.write(self.style.ERROR(f'{student_id}: {exc}'))
                    continue
                count += 1
                if dry_run:
                    self.stdout.write(f'  {student.student_id}: CGPA {old[0]} → {proposed[0]}; credits {old[1]} → {proposed[1]}')
        except Exception as exc:
            failures.append(f'run: {exc}')
            self.stderr.write(self.style.ERROR(f'Error: {exc}'))
        finally:
            msg = (f'{"[DRY RUN] " if dry_run else ""}Recalculated GPA for {count} students; '
                   f'skipped {skipped} without a result-backed snapshot; failed {len(failures)}.')
            if failures:
                msg += ' ' + '; '.join(failures)
            if log is not None:
                log.status = 'FAILED' if failures else 'SUCCESS'
                log.records_affected = count
                log.output = msg
                log.finished_at = timezone.now()
                log.save()
        if failures:
            raise CommandError(msg)
        self.stdout.write(self.style.SUCCESS(msg))

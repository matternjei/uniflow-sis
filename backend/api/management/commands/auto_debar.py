"""
Auto-debarment: place ACADEMIC holds on students exceeding the attendance threshold.
Run daily via cron: python manage.py auto_debar
"""

from django.core.management.base import BaseCommand
from django.utils import timezone
from api.models import StudentProfile, Hold, AcademicConfig, JobRunLog


class Command(BaseCommand):
    help = 'Place academic holds on students exceeding the attendance absence threshold.'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true', help='Show what would happen without making changes.')

    def handle(self, *args, **options):
        dry_run = options['dry_run']
        log = JobRunLog.objects.create(command_name='auto_debar')

        try:
            config = AcademicConfig.objects.filter(is_open=True).first()
            threshold = config.absence_debarment_threshold if config else 21

            students = StudentProfile.objects.filter(
                status='Active',
                attendance_days_missed__gt=threshold,
            ).exclude(
                holds__type='ACADEMIC',
                holds__reason__icontains='attendance',
                holds__is_active=True,
            )

            count = 0
            for student in students:
                if dry_run:
                    self.stdout.write(f'  [DRY RUN] Would debar {student.student_id} ({student.attendance_days_missed} absences)')
                else:
                    Hold.objects.create(
                        student=student,
                        type='ACADEMIC',
                        reason=f'Exceeded attendance threshold ({student.attendance_days_missed} days absent, limit {threshold})',
                        blocked_actions=['REGISTRATION', 'EXAM'],
                        is_active=True,
                    )
                count += 1

            msg = f'{"[DRY RUN] " if dry_run else ""}Debarred {count} students (threshold: {threshold} days).'
            self.stdout.write(self.style.SUCCESS(msg))

            log.status = 'SUCCESS'
            log.records_affected = count
            log.output = msg
        except Exception as e:
            log.status = 'FAILED'
            log.output = str(e)
            self.stderr.write(self.style.ERROR(f'Error: {e}'))
        finally:
            log.finished_at = timezone.now()
            log.save()

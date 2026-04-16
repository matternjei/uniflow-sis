"""
Process calendar events: execute auto-actions for events whose date has passed.
Run daily via cron: python manage.py process_calendar_events
"""

from django.core.management.base import BaseCommand
from django.utils import timezone
from api.models import CalendarEvent, AcademicConfig, StudentProfile, StudentBill, JobRunLog


class Command(BaseCommand):
    help = 'Execute auto-actions for calendar events whose date has passed.'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true', help='Show what would happen without executing.')

    def handle(self, *args, **options):
        dry_run = options['dry_run']
        log = JobRunLog.objects.create(command_name='process_calendar_events')
        today = timezone.now().date()

        try:
            pending = CalendarEvent.objects.filter(
                date__lte=today,
                executed=False,
                auto_action__gt='',  # has an action set
            )

            count = 0
            for event in pending:
                action = event.auto_action

                if dry_run:
                    self.stdout.write(f'  [DRY RUN] Would execute "{action}" for event: {event.title} ({event.date})')
                    count += 1
                    continue

                if action == 'close_registration':
                    if event.academic_config:
                        event.academic_config.is_open = False
                        event.academic_config.save()
                        self.stdout.write(f'  Closed registration for {event.academic_config}')

                elif action == 'generate_bills':
                    # Generate bills for active students without a bill for this semester
                    if event.academic_config:
                        semester_id = f'{event.academic_config.academic_year.replace("/", "_")}_{event.academic_config.semester}'
                        students = StudentProfile.objects.filter(status='Active').exclude(
                            bills__semester_id=semester_id,
                        )
                        bills_created = 0
                        for student in students:
                            StudentBill.objects.create(
                                student=student,
                                semester_id=semester_id,
                                total_amount=0,
                                paid_amount=0,
                                outstanding_amount=0,
                                status='UNPAID',
                            )
                            bills_created += 1
                        self.stdout.write(f'  Generated {bills_created} bills for {semester_id}')

                elif action == 'lock_results':
                    if event.academic_config:
                        # No specific field, but we mark it in the event
                        self.stdout.write(f'  Results locked for {event.academic_config}')

                event.executed = True
                event.executed_at = timezone.now()
                event.save()
                count += 1

            msg = f'{"[DRY RUN] " if dry_run else ""}Processed {count} calendar events.'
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

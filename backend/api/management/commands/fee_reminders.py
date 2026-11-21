"""
Fee reminders: notify students with outstanding balances.
Run weekly via cron: python manage.py fee_reminders
"""
from django.conf import settings as school_settings


from django.core.management.base import BaseCommand
from django.utils import timezone
from api.models import StudentBill, JobRunLog


class Command(BaseCommand):
    help = 'Send fee payment reminders to students with outstanding balances.'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true', help='Show what would happen without sending.')
        parser.add_argument('--min-amount', type=float, default=100, help='Minimum outstanding amount to trigger reminder.')

    def handle(self, *args, **options):
        dry_run = options['dry_run']
        min_amount = options['min_amount']
        log = JobRunLog.objects.create(command_name='fee_reminders')

        try:
            bills = StudentBill.objects.filter(
                outstanding_amount__gte=min_amount,
                status__in=['UNPAID', 'PARTIAL'],
            ).select_related('student__user')

            count = 0
            for bill in bills:
                student = bill.student
                email = student.user.email
                name = student.user.get_full_name() or student.student_id
                amount = bill.outstanding_amount

                if dry_run:
                    self.stdout.write(f'  [DRY RUN] Would remind {name} ({email}) — GHS {amount:.2f} outstanding')
                else:
                    # SMS if phone available
                    if student.phone:
                        from api.sms_service import send_sms
                        send_sms(
                            student.phone,
                            f'Dear {name}, you have an outstanding fee balance of GHS {amount:.2f}. '
                            f'Please make payment to avoid holds on your account. — {school_settings.SCHOOL["SIGNOFF_NAME"]}'
                        )
                count += 1

            msg = f'{"[DRY RUN] " if dry_run else ""}Sent {count} fee reminders (min: GHS {min_amount:.2f}).'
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

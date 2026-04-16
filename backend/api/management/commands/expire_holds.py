"""
Expire holds that have passed their resolution date.
Run daily via cron: python manage.py expire_holds
"""

from django.core.management.base import BaseCommand
from django.utils import timezone
from api.models import Hold, JobRunLog


class Command(BaseCommand):
    help = 'Deactivate holds that are past their expiry/resolution date.'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true', help='Show what would happen without making changes.')

    def handle(self, *args, **options):
        dry_run = options['dry_run']
        log = JobRunLog.objects.create(command_name='expire_holds')

        try:
            now = timezone.now()
            expired_holds = Hold.objects.filter(
                is_active=True,
                resolved_at__isnull=False,
                resolved_at__lte=now,
            )

            count = expired_holds.count()

            if dry_run:
                for h in expired_holds:
                    self.stdout.write(f'  [DRY RUN] Would expire hold {h.id} ({h.type}) for {h.student.student_id}')
            else:
                expired_holds.update(is_active=False)

            msg = f'{"[DRY RUN] " if dry_run else ""}Expired {count} holds.'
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

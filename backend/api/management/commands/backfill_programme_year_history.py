"""
Management command: backfill_programme_year_history

DEPRECATED (2026-04-14, Phase 2): No longer used in normal operations.
Year-boundary promotion is now handled by PromotionService.promote_students()
(see backend/api/services/promotion_service.py), which writes
StudentProgrammeYearHistory rows inline. Retained for emergency historical
data repair only.

Populates StudentProgrammeYearHistory for students that were created before
Phase 7 introduced the history table.

Algorithm:
1. For each StudentProfile with a non-null admission_year:
   - Collect all AcademicSession rows with start_year >= admission_year,
     ordered chronologically.
   - Assign programme_year 1, 2, 3, … to each session in order.
     Stop once current_programme_year is reached (do not project beyond the
     student's current year).
   - Use update_or_create so the command is idempotent.
   - If the number of unique sessions in the student's result history exceeds
     --default-duration, append a manual review warning.
2. Students with admission_year=None are skipped with a warning.

Flags:
    --dry-run           Compute changes but do not write to the database.
    --default-duration  Programme length in years (default 3). Used to flag overflow.
    --student-id        Restrict backfill to a single student_id.

Usage:
    python manage.py backfill_programme_year_history [--dry-run] [--default-duration 3] [--student-id P001]
"""

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from api.models import AcademicSession, JobRunLog, StudentProfile, StudentProgrammeYearHistory


class Command(BaseCommand):
    help = "Backfill StudentProgrammeYearHistory for pre-Phase-7 students."

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run", action="store_true",
            help="Compute changes but do not write to the database.",
        )
        parser.add_argument(
            "--default-duration", type=int, default=3,
            help="Programme length in years (default 3). Used to flag overflow.",
        )
        parser.add_argument(
            "--student-id", type=str, default=None,
            help="Restrict backfill to a single student_id.",
        )

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        default_duration = options["default_duration"]
        student_id_filter = options["student_id"]

        self.stdout.write("Starting backfill_programme_year_history …")

        log = JobRunLog.objects.create(command_name="backfill_programme_year_history")

        try:
            students_qs = StudentProfile.objects.all()
            if student_id_filter:
                students_qs = students_qs.filter(student_id=student_id_filter)

            created_count = 0
            skipped_count = 0
            manual_review = []

            with transaction.atomic():
                for student in students_qs:
                    if student.admission_year is None:
                        skipped_count += 1
                        manual_review.append(
                            f"  - {student.student_id}: admission_year is NULL — cannot infer enrollment session"
                        )
                        continue

                    # Sessions from admission year up to and including current year.
                    sessions = list(
                        AcademicSession.objects
                        .filter(start_year__gte=student.admission_year)
                        .order_by("start_year")
                    )

                    # Check for overflow — flag if result history spans more sessions than the limit
                    session_starts = [s.start_year for s in sessions if s.start_year <= (student.admission_year + student.current_programme_year - 1)]
                    if len(session_starts) > default_duration:
                        manual_review.append(
                            f"  - {student.student_id}: results span {len(session_starts)} sessions, "
                            f"exceeds default duration {default_duration} — likely demoted, please review"
                        )

                    programme_year = 1
                    for session in sessions:
                        if programme_year > student.current_programme_year:
                            break
                        if not dry_run:
                            _, was_created = StudentProgrammeYearHistory.objects.update_or_create(
                                student=student,
                                academic_session=session,
                                defaults={"programme_year": programme_year},
                            )
                            if was_created:
                                created_count += 1
                        else:
                            created_count += 1
                        programme_year += 1

                if dry_run:
                    transaction.set_rollback(True)

            summary = (
                f"backfill_programme_year_history {'(DRY RUN) ' if dry_run else ''}"
                f"complete: "
                f"{created_count} history row(s) created, "
                f"{skipped_count} student(s) skipped (no admission_year)."
            )

            self.stdout.write(self.style.SUCCESS(summary))

            if manual_review:
                self.stdout.write(self.style.WARNING(f"\nManual review required ({len(manual_review)})"))
                for line in manual_review:
                    self.stdout.write(self.style.WARNING(line))

            log.status = "SUCCESS"
            log.records_affected = created_count
            log.output = summary
            if manual_review:
                log.output += "\nManual review:\n" + "\n".join(manual_review)

        except Exception as exc:
            log.status = "FAILED"
            log.output = f"{type(exc).__name__}: {exc}"
            raise

        finally:
            log.finished_at = timezone.now()
            log.save()

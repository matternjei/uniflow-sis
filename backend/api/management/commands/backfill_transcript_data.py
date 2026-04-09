"""
Management command: backfill_transcript_data

Populates grade_letter, grade_point, attempt_number, and is_active_for_gpa
on existing AcademicResult rows that were created before Phase 7 introduced
these fields.

Algorithm (all inside a single atomic transaction so any error rolls back
the entire operation):

1. For every (student, course_code) pair, collect all PUBLISHED results
   ordered by semester_id, created_at (lexicographic ordering matches
   chronological ordering of the "YYYY_YYYY_N" slug format).
2. Assign attempt_number starting at 1.
3. Mark all but the last attempt as is_active_for_gpa=False.
4. Compute grade_letter / grade_point via grade_service.compute_grade,
   using the CourseOffering's grading_type (falling back to STANDARD).
5. Rows with score=NULL are skipped (grade fields left blank) with a warning.

Idempotency: results that already have grade_letter set are re-computed
anyway so the command is safe to run multiple times — the outcome is
always the same given the same underlying data.

Flags:
    --dry-run       Compute changes but do not write to the database.
    --student-id    Restrict backfill to a single student_id.

Usage:
    python manage.py backfill_transcript_data [--dry-run] [--student-id S001]
"""

from decimal import Decimal

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from api.grade_service import compute_grade
from api.models import AcademicResult, CourseOffering, JobRunLog, StudentProfile


class Command(BaseCommand):
    help = "Backfill grade_letter, grade_point, attempt_number, is_active_for_gpa on AcademicResult rows."

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run", action="store_true",
            help="Compute changes but do not write to the database.",
        )
        parser.add_argument(
            "--student-id", type=str, default=None,
            help="Restrict backfill to a single student_id.",
        )

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        student_id_filter = options["student_id"]

        self.stdout.write("Starting backfill_transcript_data …")

        log = JobRunLog.objects.create(command_name="backfill_transcript_data")

        try:
            # Build a lookup: mount_id → grading_type (CourseOffering pk → grading_type)
            grading_map = {
                str(pk): gt
                for pk, gt in CourseOffering.objects.values_list("id", "grading_type")
            }

            # Determine student scope
            students_qs = StudentProfile.objects.all()
            if student_id_filter:
                students_qs = students_qs.filter(student_id=student_id_filter)

            # Collect all (student_id, course_code) pairs that have PUBLISHED results
            base_qs = AcademicResult.objects.filter(status="PUBLISHED")
            if student_id_filter:
                student_pks = list(students_qs.values_list("pk", flat=True))
                base_qs = base_qs.filter(student_id__in=student_pks)

            pairs = (
                base_qs
                .values_list("student_id", "course_code")
                .distinct()
            )

            updated_count = 0
            total_grade_filled = 0
            warnings = []

            with transaction.atomic():
                for student_id, course_code in pairs:
                    results = list(
                        AcademicResult.objects
                        .filter(student_id=student_id, course_code=course_code, status="PUBLISHED")
                        .order_by("semester_id", "created_at")
                    )

                    # Fetch student for warning messages
                    try:
                        student = StudentProfile.objects.get(pk=student_id)
                    except StudentProfile.DoesNotExist:
                        student = None

                    for idx, r in enumerate(results, start=1):
                        is_latest = idx == len(results)
                        grading_type = grading_map.get(str(r.mount_id), "STANDARD")

                        if r.score is None:
                            sid = student.student_id if student else str(student_id)
                            warnings.append(
                                f"  - student={sid} course={r.course_code} "
                                f"semester_id={r.semester_id}: score is NULL — skipping grade computation"
                            )
                            grade_letter = ""
                            grade_point = Decimal("0")
                        else:
                            try:
                                grade_letter, grade_point = compute_grade(
                                    Decimal(str(r.score)), grading_type
                                )
                                total_grade_filled += 1
                            except ValueError as exc:
                                sid = student.student_id if student else str(student_id)
                                warnings.append(
                                    f"  - student={sid} course={r.course_code} "
                                    f"score={r.score} grading_type={grading_type}: {exc}"
                                )
                                grade_letter = ""
                                grade_point = Decimal("0")

                        if not dry_run:
                            AcademicResult.objects.filter(pk=r.pk).update(
                                attempt_number=idx,
                                is_active_for_gpa=is_latest,
                                grade_letter=grade_letter,
                                grade_point=grade_point,
                            )
                        updated_count += 1

                if dry_run:
                    transaction.set_rollback(True)

            summary = (
                f"backfill_transcript_data {'(DRY RUN) ' if dry_run else ''}"
                f"complete: {updated_count} result(s) updated, "
                f"{total_grade_filled} grade(s) computed."
            )
            if warnings:
                summary += f"\nWarnings ({len(warnings)}):\n" + "\n".join(warnings)

            self.stdout.write(self.style.SUCCESS(summary))
            if warnings:
                for w in warnings:
                    self.stdout.write(self.style.WARNING(w))

            log.status = "SUCCESS"
            log.records_affected = updated_count
            log.output = summary

        except Exception as exc:
            log.status = "FAILED"
            log.output = f"{type(exc).__name__}: {exc}"
            raise

        finally:
            log.finished_at = timezone.now()
            log.save()

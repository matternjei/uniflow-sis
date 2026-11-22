"""
ResultService — atomic publish flow.

Responsibilities:
  1. Flip an AcademicResult from its approved state to PUBLISHED.
  2. Trigger GPA/CGPA recompute for the student (via GPAService).
  3. Queue the result-email notification AFTER commit (Rule 3).

Grade letters/points are NOT recomputed at publish time. The canonical grade
is already set during `bulk_upload` (authoritative server-side weighted
calculation) and has been reviewed through DEPT_APPROVED → PRINCIPAL_APPROVED.
Re-deriving here would risk overwriting any manual corrections the HOD/Admin
made during approval.

Callers (e.g. `AcademicResultViewSet.publish`) are still responsible for their
own `AuditLog` writes — we do not duplicate that here.
"""
from __future__ import annotations

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from api.models.results import AcademicResult
from api.models.students import StudentProfile

from .base import BaseService
from .email_service import send_result_email_task
from .gpa_service import GPAService


class ResultService(BaseService):
    service_name = "ResultService"

    def __init__(self):
        self.gpa_service = GPAService()

    @staticmethod
    def lock_students(*, pks=(), student_ids=()):
        return list(StudentProfile.objects.select_for_update()
                    .filter(Q(pk__in=pks) | Q(student_id__in=student_ids)).order_by('pk'))

    @staticmethod
    def lock_students_for_results(result_ids):
        student_ids = AcademicResult.objects.filter(pk__in=result_ids).values("student_id")
        list(StudentProfile.objects.select_for_update().filter(pk__in=student_ids)
             .order_by("pk").values_list("pk", flat=True))

    def publish_result(self, result_id: int) -> AcademicResult:
        with transaction.atomic():
            try:
                student_id = AcademicResult.objects.values_list("student_id", flat=True).get(pk=result_id)
                StudentProfile.objects.select_for_update().get(pk=student_id)
                result = AcademicResult.objects.select_for_update(of=("self",)).select_related(
                    "student", "student__user"
                ).get(pk=result_id, student_id=student_id)
            except AcademicResult.DoesNotExist:
                raise ValueError(f"AcademicResult id={result_id} does not exist.")

            if result.status == "PUBLISHED":
                self.log_warning(f"Result {result_id} already PUBLISHED; skipping.")
                return result

            result.status = "PUBLISHED"
            result.is_ca_published = True
            result.published_at = timezone.now()
            result.save(update_fields=["status", "is_ca_published", "published_at"])

            if result.semester_id:
                self.gpa_service.update_student_gpa(result.student, result.semester_id)

            student_user = getattr(result.student, "user", None)
            student_email = getattr(student_user, "email", "") or ""
            student_name = (
                student_user.get_full_name() if student_user else result.student.student_id
            ) or result.student.student_id
            course_code = result.course_code
            grade_letter = result.grade_letter or result.grade or ""

            if student_email:
                def _enqueue_email(
                    email=student_email,
                    name=student_name,
                    code=course_code,
                    grade=grade_letter,
                    rid=result_id,
                ):
                    try:
                        send_result_email_task.delay(email, name, code, grade)
                    except Exception as exc:
                        self.log_warning(
                            f"Result {rid}: email broker unavailable ({exc}); "
                            f"notification for {email} dropped."
                        )

                transaction.on_commit(_enqueue_email)
            else:
                self.log_warning(
                    f"Result {result_id}: student {result.student.student_id} "
                    f"has no email; skipped notification queue."
                )

            self.log_info(
                f"Result {result_id} published for {result.student.student_id} "
                f"— grade {grade_letter or '(none)'}"
            )

        return result

    def bulk_publish_results(self, result_ids: list[int]) -> dict:
        published, failed = [], []
        # Batches with an outer transaction keep their locks until it commits.
        if transaction.get_connection().in_atomic_block:
            self.lock_students_for_results(result_ids)
        for rid in result_ids:
            try:
                self.publish_result(rid)
                published.append(rid)
            except Exception as exc:
                self.log_error(f"Failed to publish result {rid}: {exc}")
                failed.append({"id": rid, "error": str(exc)})
        return {"published": published, "failed": failed}

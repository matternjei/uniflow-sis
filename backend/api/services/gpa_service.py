"""
GPAService — atomic GPA/CGPA recompute + snapshot write.

Must be called inside an existing ``transaction.atomic()`` block; the service
does not open its own transaction so the caller (e.g. ResultService) controls
commit boundaries and ``on_commit`` callbacks.

Credit hours come from ``Course.credits`` looked up by ``AcademicResult.course_code``.
AcademicResult itself does not carry a ``credit_hours`` column — this matches the
legacy ``api.grade_service.compute_semester_gpa`` behaviour.
"""
from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP

from api.models.academics import Course
from api.models.results import AcademicResult, GpaSnapshot
from api.models.students import StudentProfile

from .academic_completion_service import AcademicCompletionService
from .base import BaseService


class GPAService(BaseService):
    service_name = "GPAService"

    def __init__(self):
        self.completion_service = AcademicCompletionService()

    def update_student_gpa(self, student: StudentProfile, semester_id: str) -> None:
        """
        Recompute GPA only after the registered semester is complete.

        A semester is complete when every CourseRegistration for that student and
        offering semester has a matching active PUBLISHED AcademicResult.
        """
        is_resit_semester = "RESIT" in (semester_id or "").upper()
        if not is_resit_semester:
            completion = self.completion_service.semester_completion(student, semester_id)
            if not completion.is_complete:
                self.log_warning(
                    f"{student.student_id}: semester {semester_id} incomplete; "
                    f"missing {completion.missing_course_codes}; skipping GPA update."
                )
                self._align_profile_to_latest_completed_snapshot(student)
                return

        published = AcademicResult.objects.filter(
            student=student,
            status="PUBLISHED",
            is_active_for_gpa=True,
            semester_id__in=self._completed_semester_ids_including(student, semester_id),
        )

        if not published.exists():
            self.log_warning(
                f"No published results for {student.student_id}; skipping GPA update."
            )
            return

        credit_map = self._credit_map([r.course_code for r in published])

        semester_gpa = self._compute_gpa(
            [r for r in published if r.semester_id == semester_id], credit_map
        )
        completed_results = list(published)
        semester_results = [r for r in completed_results if r.semester_id == semester_id]
        if not semester_results:
            self.log_warning(
                f"{student.student_id}: semester {semester_id} has no active "
                "published results; skipping GPA update."
            )
            self._align_profile_to_latest_completed_snapshot(student)
            return

        cgpa_results = [
            r
            for r in completed_results
            if self.completion_service.semester_sort_key(r.semester_id)
            <= self.completion_service.semester_sort_key(semester_id)
        ]
        cgpa, credits_earned = self._compute_gpa_with_credits(cgpa_results, credit_map)

        student.gpa = float(semester_gpa)
        student.cgpa = float(cgpa)
        student.credits_earned = int(credits_earned)
        student.save(update_fields=["gpa", "cgpa", "credits_earned"])

        academic_year, semester_token = self._parse_semester_id(semester_id)

        GpaSnapshot.objects.update_or_create(
            student=student,
            semester_id=semester_id,
            defaults={
                "academic_year": academic_year,
                "semester": semester_token,
                "semester_gpa": float(semester_gpa),
                "cgpa": float(cgpa),
                "credits_attempted": int(credits_earned),
            },
        )

        self.log_info(
            f"{student.student_id}: GPA={semester_gpa} CGPA={cgpa} "
            f"Credits={credits_earned}"
        )
        self._align_profile_to_latest_completed_snapshot(student)

    # ── helpers ─────────────────────────────────────────────────────────────

    @staticmethod
    def _parse_semester_id(semester_id: str) -> tuple[str, str]:
        """Split "YYYY_YYYY_N" into ("YYYY_YYYY", "N"). Falls back to (sid, "")."""
        parts = (semester_id or "").rsplit("_", 1)
        if len(parts) == 2:
            return parts[0], parts[1]
        return semester_id or "", ""

    def _credit_map(self, course_codes: list[str]) -> dict[str, int]:
        codes = {c for c in course_codes if c}
        return {
            c.code: c.credits
            for c in Course.objects.filter(code__in=codes).only("code", "credits")
        }

    def _compute_gpa(self, results, credit_map: dict[str, int]) -> Decimal:
        gpa, _ = self._compute_gpa_with_credits(results, credit_map)
        return gpa

    def _compute_gpa_with_credits(
        self, results, credit_map: dict[str, int]
    ) -> tuple[Decimal, int]:
        total_points = Decimal("0")
        total_credits = Decimal("0")
        for r in results:
            credits = getattr(r, "historical_credit_hours", None)
            if credits in (None, ""):
                credits = credit_map.get(r.course_code, 0)
            credits = Decimal(str(credits or 0))
            if credits <= 0 or r.grade_point is None:
                continue
            total_points += Decimal(str(r.grade_point)) * Decimal(str(credits))
            total_credits += credits
        if total_credits == 0:
            return Decimal("0.00"), Decimal("0")
        gpa = (total_points / Decimal(str(total_credits))).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
        return gpa, total_credits

    def _completed_semester_ids_including(
        self, student: StudentProfile, semester_id: str
    ) -> list[str]:
        semester_ids = set(self.completion_service.completed_semester_ids(student))
        semester_ids.add(semester_id)
        return sorted(semester_ids, key=self.completion_service.semester_sort_key)

    def _align_profile_to_latest_completed_snapshot(
        self, student: StudentProfile
    ) -> None:
        snapshots = list(GpaSnapshot.objects.filter(student=student))
        latest = max(
            snapshots,
            key=lambda snapshot: self.completion_service.semester_sort_key(
                snapshot.semester_id
            ),
            default=None,
        )
        if latest is None:
            return
        StudentProfile.objects.filter(pk=student.pk).update(
            gpa=latest.semester_gpa,
            cgpa=latest.cgpa,
            credits_earned=latest.credits_attempted,
        )

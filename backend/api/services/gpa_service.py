"""
GPAService — atomic GPA/CGPA recompute + snapshot write.

Recompute the requested period and refresh later result-backed snapshots in
one transaction under a per-student lock. Align the profile once after all
periods have been processed. Historical credit hours override catalogue credits.
"""
from __future__ import annotations

import re
from decimal import Decimal, ROUND_HALF_UP

from django.db import transaction

from api.models.academics import Course
from api.models.results import AcademicResult, GpaSnapshot
from api.models.students import StudentProfile

from .academic_completion_service import AcademicCompletionService
from .base import BaseService


CANONICAL_RESIT = re.compile(r"[0-9]{4}_[0-9]{4}_[1-9][0-9]*_RESIT")


class GPAService(BaseService):
    service_name = "GPAService"

    def __init__(self):
        self.completion_service = AcademicCompletionService()

    def update_student_gpa(self, student: StudentProfile, semester_id: str) -> None:
        """Refresh result-backed snapshots and align to the latest eligible one."""
        with transaction.atomic():
            locked_student = StudentProfile.objects.select_for_update().get(pk=student.pk)
            self._compute_period(locked_student, semester_id)

            sort_key = self.completion_service.semester_sort_key
            cutoff = sort_key(semester_id)
            published_periods = self._published_periods(locked_student)
            snapshots = GpaSnapshot.objects.filter(student=locked_student).values_list("semester_id", flat=True)
            later_periods = sorted(
                (period for period in snapshots if period in published_periods and sort_key(period) > cutoff),
                key=sort_key,
            )
            for period in later_periods:
                self._compute_period(locked_student, period)

            self._align_profile_to_latest_completed_snapshot(locked_student, revalidate=True)

    def _compute_period(self, student: StudentProfile, semester_id: str) -> str:
        is_resit_semester = "RESIT" in (semester_id or "").upper()
        if not is_resit_semester:
            completion = self.completion_service.semester_completion(student, semester_id)
            if not completion.is_complete:
                self.log_warning(
                    f"{student.student_id}: semester {semester_id} incomplete; "
                    f"missing {completion.missing_course_codes}; skipping GPA update."
                )
                return "skipped"

        published = AcademicResult.objects.filter(
            student=student,
            status="PUBLISHED",
            is_active_for_gpa=True,
            semester_id__in=self._cumulative_semester_ids(student, semester_id),
        )

        if not published.exists():
            self.log_warning(
                f"No published results for {student.student_id}; skipping GPA update."
            )
            return "skipped"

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
            return "skipped"

        cgpa_results = [
            r
            for r in completed_results
            if self.completion_service.semester_sort_key(r.semester_id)
            <= self.completion_service.semester_sort_key(semester_id)
        ]
        cgpa, credits_earned = self._compute_gpa_with_credits(cgpa_results, credit_map)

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
        return "written"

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

    def _cumulative_semester_ids(self, student: StudentProfile, semester_id: str) -> set[str]:
        completed = set(self.completion_service.completed_semester_ids(student))
        sort_key = self.completion_service.semester_sort_key
        resit_periods = (
            AcademicResult.objects.filter(student=student, status="PUBLISHED", is_active_for_gpa=True)
            .filter(semester_id__endswith="_RESIT")
            .order_by()
            .values_list("semester_id", flat=True)
            .distinct()
        )
        earlier_resits = {
            period for period in resit_periods
            if CANONICAL_RESIT.fullmatch(period)
            and period.removesuffix("_RESIT") in completed
            and sort_key(period) <= sort_key(semester_id)
        }
        return completed | earlier_resits | {semester_id}

    @staticmethod
    def _published_periods(student: StudentProfile, *, active_only: bool = False) -> set[str]:
        results = AcademicResult.objects.filter(student=student, status="PUBLISHED")
        if active_only:
            results = results.filter(is_active_for_gpa=True)
        return set(results.order_by().values_list("semester_id", flat=True).distinct())

    def _align_profile_to_latest_completed_snapshot(
        self, student: StudentProfile, *, revalidate: bool = False
    ) -> None:
        snapshots = list(GpaSnapshot.objects.filter(student=student))
        sort_key = self.completion_service.semester_sort_key
        if revalidate:
            published = self._published_periods(student)
            active = self._published_periods(student, active_only=True)
            snapshots = [
                snapshot for snapshot in snapshots
                if snapshot.semester_id not in published
                or (
                    snapshot.semester_id in active
                    and (
                        "RESIT" in snapshot.semester_id.upper()
                        or self.completion_service.semester_completion(student, snapshot.semester_id).is_complete
                    )
                )
            ]

        latest = max(snapshots, key=lambda snapshot: sort_key(snapshot.semester_id), default=None)
        if latest is None:
            if revalidate:
                self.log_warning(f"{student.student_id}: no eligible GPA snapshot; keeping profile totals.")
            return
        StudentProfile.objects.filter(pk=student.pk).update(
            gpa=latest.semester_gpa,
            cgpa=latest.cgpa,
            credits_earned=latest.credits_attempted,
        )

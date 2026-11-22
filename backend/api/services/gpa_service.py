"""
GPAService — atomic GPA/CGPA recompute + snapshot write.

Recompute the requested period and refresh later result-backed snapshots in
one transaction under a per-student lock. Align the profile once after all
periods have been processed. Historical credit hours override catalogue credits.
"""
from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP
from functools import cache, partial

from django.db import transaction

from api.models.academics import Course
from api.models.results import AcademicResult, GpaSnapshot
from api.models.students import StudentProfile

from .academic_completion_service import AcademicCompletionService, SemesterCompletion
from .base import BaseService


NUMERIC_PERIOD = r"[0-9]{4}_[0-9]{4}_[1-9][0-9]*"
HISTORICAL_PERIOD = re.compile(NUMERIC_PERIOD)
CANONICAL_RESIT = re.compile(NUMERIC_PERIOD + r"_RESIT")


@dataclass(frozen=True)
class _StudentGpaInputs:
    completion_for_period: Callable[[str], SemesterCompletion]
    completed_registered: set[str]
    historical_only: set[str]
    canonical_resits: set[str]
    credit_map: dict[str, int]


class GPAService(BaseService):
    service_name = "GPAService"

    def __init__(self):
        self.completion_service = AcademicCompletionService()

    def update_student_gpa(self, student: StudentProfile, semester_id: str) -> None:
        """Refresh result-backed snapshots and align to the latest eligible one."""
        self._refresh_student_gpas(student, {semester_id}, include_missing_snapshots=False)

    def update_historical_gpas(self, student: StudentProfile, touched_periods: set[str]) -> None:
        """Refresh touched periods and subsequent published periods after an import."""
        if touched_periods:
            self._refresh_student_gpas(student, touched_periods, include_missing_snapshots=True)

    def _refresh_student_gpas(
        self, student: StudentProfile, touched_periods: set[str], *, include_missing_snapshots: bool,
    ) -> None:
        with transaction.atomic():
            locked_student = StudentProfile.objects.select_for_update().get(pk=student.pk)
            sort_key = self.completion_service.semester_sort_key
            cutoff = min(map(sort_key, touched_periods))
            published_periods = self._published_periods(locked_student)
            if not include_missing_snapshots:
                snapshots = GpaSnapshot.objects.filter(student=locked_student).values_list("semester_id", flat=True)
                published_periods.intersection_update(snapshots)
            later_periods = {period for period in published_periods if sort_key(period) > cutoff}
            inputs = self._gpa_inputs(locked_student)
            for period in sorted(touched_periods | later_periods, key=sort_key):
                self._compute_period(locked_student, period, inputs)

            self._align_profile_to_latest_completed_snapshot(
                locked_student, revalidate=True, completion_for_period=inputs.completion_for_period,
                inputs=inputs,
            )

    def _compute_period(self, student: StudentProfile, semester_id: str, inputs: _StudentGpaInputs) -> str:
        is_resit_semester = "RESIT" in (semester_id or "").upper()
        if not is_resit_semester:
            completion = inputs.completion_for_period(semester_id)
            if not completion.is_complete:
                self.log_warning(
                    f"{student.student_id}: semester {semester_id} incomplete; "
                    f"missing {completion.missing_course_codes}; skipping GPA update."
                )
                return "skipped"

        completed_results = self._cumulative_results(student, semester_id, inputs)

        if not completed_results:
            self.log_warning(
                f"No published results for {student.student_id}; skipping GPA update."
            )
            return "skipped"

        semester_results = [r for r in completed_results if r.semester_id == semester_id]
        if not semester_results:
            self.log_warning(
                f"{student.student_id}: semester {semester_id} has no active "
                "published results; skipping GPA update."
            )
            return "skipped"

        semester_gpa = self._compute_gpa(semester_results, inputs.credit_map)
        cgpa, credits_earned = self._compute_gpa_with_credits(completed_results, inputs.credit_map)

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

    def _credit_map(self, course_codes: set[str]) -> dict[str, int]:
        return {
            c.code: c.credits
            for c in Course.objects.filter(code__in=course_codes).only("code", "credits")
        }

    def _compute_gpa(self, results, credit_map: dict[str, int]) -> Decimal:
        gpa, _ = self._compute_gpa_with_credits(results, credit_map)
        return gpa

    def _compute_gpa_with_credits(
        self, results, credit_map: dict[str, int]
    ) -> tuple[Decimal, int]:
        total_points = Decimal("0")
        total_credits = Decimal("0")
        for r, credits in self._credited_results(results, credit_map):
            total_points += Decimal(str(r.grade_point)) * Decimal(str(credits))
            total_credits += credits
        if total_credits == 0:
            return Decimal("0.00"), Decimal("0")
        gpa = (total_points / Decimal(str(total_credits))).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
        return gpa, total_credits

    @staticmethod
    def _credited_results(results, credit_map: dict[str, int]):
        for result in results:
            credits = getattr(result, "historical_credit_hours", None)
            if credits in (None, ""):
                credits = credit_map.get(result.course_code, 0)
            credits = Decimal(str(credits or 0))
            if credits > 0 and result.grade_point is not None:
                yield result, credits

    def _cumulative_results(self, student, semester_id: str, inputs: _StudentGpaInputs):
        sort_key = self.completion_service.semester_sort_key
        cutoff = sort_key(semester_id)
        return [result for result in AcademicResult.objects.filter(
            student=student, status="PUBLISHED", is_active_for_gpa=True,
            semester_id__in=self._cumulative_semester_ids(inputs, semester_id),
        ) if sort_key(result.semester_id) <= cutoff]

    def _gpa_inputs(self, student: StudentProfile) -> _StudentGpaInputs:
        @cache
        def completion_for_period(period: str) -> SemesterCompletion:
            return self.completion_service.semester_completion(student, period)

        registered = set(self.completion_service.registered_semester_ids(student))
        completed = {period for period in registered if completion_for_period(period).is_complete}
        active_rows = (
            AcademicResult.objects.filter(student=student, status="PUBLISHED", is_active_for_gpa=True)
            .order_by().values_list("semester_id", "historical_total_score_only", "course_code").distinct()
        )
        historical_only = set()
        canonical_resits = set()
        course_codes = set()
        for period, historical, course_code in active_rows:
            # Historical CSV rows use numeric period IDs for every registration type.
            if historical and HISTORICAL_PERIOD.fullmatch(period) and period not in registered:
                historical_only.add(period)
            if CANONICAL_RESIT.fullmatch(period) and period.removesuffix("_RESIT") in completed:
                canonical_resits.add(period)
            if course_code:
                course_codes.add(course_code)
        return _StudentGpaInputs(
            completion_for_period, completed, historical_only, canonical_resits, self._credit_map(course_codes),
        )

    def _cumulative_semester_ids(self, inputs: _StudentGpaInputs, semester_id: str) -> set[str]:
        sort_key = self.completion_service.semester_sort_key
        cutoff = sort_key(semester_id)
        cumulative_extras = {
            period for period in inputs.canonical_resits | inputs.historical_only if sort_key(period) <= cutoff
        }
        return inputs.completed_registered | cumulative_extras | {semester_id}

    @staticmethod
    def _published_periods(student: StudentProfile, *, active_only: bool = False) -> set[str]:
        results = AcademicResult.objects.filter(student=student, status="PUBLISHED")
        if active_only:
            results = results.filter(is_active_for_gpa=True)
        return set(results.order_by().values_list("semester_id", flat=True).distinct())

    def _align_profile_to_latest_completed_snapshot(
        self, student: StudentProfile, *, revalidate: bool = False,
        completion_for_period: Callable[[str], SemesterCompletion] | None = None,
        inputs: _StudentGpaInputs | None = None,
    ) -> None:
        snapshots = list(GpaSnapshot.objects.filter(student=student))
        sort_key = self.completion_service.semester_sort_key
        published = self._published_periods(student)
        if revalidate:
            active = self._published_periods(student, active_only=True)
            completion = completion_for_period or partial(self.completion_service.semester_completion, student)
            snapshots = [
                snapshot for snapshot in snapshots
                if snapshot.semester_id not in published
                or (
                    snapshot.semester_id in active
                    and (
                        "RESIT" in snapshot.semester_id.upper()
                        or completion(snapshot.semester_id).is_complete
                    )
                )
            ]

        latest = max(snapshots, key=lambda snapshot: sort_key(snapshot.semester_id), default=None)
        if latest is None:
            if revalidate:
                self.log_warning(f"{student.student_id}: no eligible GPA snapshot; keeping profile totals.")
            return
        credits_earned = latest.credits_attempted
        if latest.semester_id in published:
            # Local import avoids the publication/promotion service import cycle.
            from .promotion_service import PromotionService

            inputs = inputs or self._gpa_inputs(student)
            results = self._cumulative_results(student, latest.semester_id, inputs)
            passing = PromotionService()._is_passing_result
            credits_earned = int(sum((credits for result, credits in
                self._credited_results(results, inputs.credit_map) if passing(result)), Decimal("0")))
        StudentProfile.objects.filter(pk=student.pk).update(
            gpa=latest.semester_gpa,
            cgpa=latest.cgpa,
            credits_earned=credits_earned,
        )

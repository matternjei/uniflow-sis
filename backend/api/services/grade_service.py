"""
GradeService — compute weighted score + grade for a single AcademicResult.

Weights: quiz 15%, midsem 25%, exam 60% (matches the tutor entry UI).

This wraps the pre-existing module-level helpers in ``api.grade_service``
(``compute_grade``) with a service-class surface so new code can follow the
Phase 1 BaseService pattern. The module-level helpers remain in place and are
still imported by ``views/results.py`` during bulk_upload; do not remove them.
"""
from __future__ import annotations

from decimal import Decimal

from api.models.results import AcademicResult
from api.grade_service import compute_grade as _compute_grade_legacy

from .base import BaseService


class GradeService(BaseService):
    service_name = "GradeService"

    def compute_grade(self, result: AcademicResult) -> tuple[str, Decimal]:
        """
        Weighted score → (grade_letter, grade_point) via GradeScale lookup.
        Raises ValueError if no matching scale row exists. Does not save.
        """
        quiz = Decimal(str(result.quiz_score or 0))
        midsem = Decimal(str(result.midsem_score or 0))
        exam = Decimal(str(result.exam_score or 0))

        weighted = (
            quiz * Decimal("0.15")
            + midsem * Decimal("0.25")
            + exam * Decimal("0.60")
        )

        grading_type = getattr(result, "grading_type", None) or "STANDARD"

        try:
            grade_letter, grade_point = _compute_grade_legacy(weighted, grading_type)
        except ValueError:
            self.log_error(
                f"No grade scale entry for score {weighted}, "
                f"grading_type={grading_type}"
            )
            raise

        self.log_info(
            f"Result {result.id}: weighted={weighted} → "
            f"{grade_letter} ({grade_point})"
        )
        return grade_letter, grade_point

from decimal import Decimal
from typing import Tuple
from api.models.results import GradeScale

def compute_grade(total_score: Decimal, grading_type: str) -> Tuple[str, Decimal]:
    """
    Queries GradeScale for the matching row. Returns (grade_letter, grade_point).
    Raises ValueError if no matching row found.
    """
    scales = GradeScale.objects.filter(grading_type=grading_type).order_by('-min_score')
    for scale in scales:
        if scale.min_score <= total_score <= scale.max_score:
            return scale.grade_letter, scale.grade_point
    
    raise ValueError(f"No matching GradeScale found for score {total_score} in {grading_type}")

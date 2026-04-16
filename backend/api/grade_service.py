from decimal import Decimal
from typing import Tuple, Iterable, Any
from api.models.results import GradeScale, AcademicResult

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

def compute_semester_gpa(results: Iterable[Any]) -> Decimal:
    """
    Accepts an iterable of AcademicResult-like objects with grade_point and
    course_offering__course__credits attributes. Uses only is_active_for_gpa=True rows.
    Returns GPA = sum(grade_point * credits) / sum(credits).
    Returns Decimal('0.00') if total credits are zero.
    """
    total_grade_points = Decimal('0.00')
    total_credits = 0
    
    for result in results:
        if getattr(result, 'is_active_for_gpa', True):
            # Try to resolve credit units from object mapping
            # Note: During computation, results need `.credit_units` mapped or resolve through `course_code`
            credit_units = getattr(result, 'credit_units', 0)
            if not credit_units and hasattr(result, 'course_code'):
                from api.models.academics import Course
                c = Course.objects.filter(code=result.course_code).first()
                if c:
                    credit_units = c.credits
                    
            if credit_units > 0:
                gp = Decimal(str(result.grade_point)) if result.grade_point else Decimal('0.0')
                total_grade_points += gp * Decimal(str(credit_units))
                total_credits += credit_units
                
    if total_credits == 0:
        return Decimal('0.00')
    
    return round(total_grade_points / Decimal(str(total_credits)), 4)


def compute_cgpa_at_semester(student, ordered_semester_ids: list) -> Tuple[Decimal, int]:
    """
    Returns (cgpa, cumulative_credit_units) using all is_active_for_gpa=True
    PUBLISHED results for the student in the given semester IDs (in order).
    """
    results = AcademicResult.objects.filter(
        student=student,
        semester_id__in=ordered_semester_ids,
        status='PUBLISHED',
        is_active_for_gpa=True
    ).select_related('student')
    
    total_grade_points = Decimal('0.00')
    cumulative_credits = 0

    from api.models.academics import Course
    # Optimization: map course code to credits
    course_credit_map = {c.code: c.credits for c in Course.objects.all()}

    for result in results:
        credit_units = course_credit_map.get(result.course_code, 0)
        if credit_units > 0:
            gp = Decimal(str(result.grade_point)) if result.grade_point else Decimal('0.0')
            total_grade_points += gp * Decimal(str(credit_units))
            cumulative_credits += credit_units

    if cumulative_credits == 0:
        return Decimal('0.00'), 0
        
    return round(total_grade_points / Decimal(str(cumulative_credits)), 4), cumulative_credits

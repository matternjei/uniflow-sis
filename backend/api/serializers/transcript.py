"""
UniFlow SIS — Transcript domain serializers.

TranscriptResponseSerializer: Full structured transcript payload.
  - Grouped by programme year → semester
  - Each semester has: results, semester_gpa, credit_count, running_cumulative_credits
  - Includes grading_scales and glossary in every response
"""

from rest_framework import serializers
from decimal import Decimal


class TranscriptResultSerializer(serializers.Serializer):
    """Single course result row within a semester."""
    result_id         = serializers.CharField()
    course_code       = serializers.CharField()
    course_title      = serializers.CharField()
    credit_units      = serializers.IntegerField()
    score             = serializers.DecimalField(max_digits=5, decimal_places=2, allow_null=True)
    grade_letter      = serializers.CharField(allow_blank=True)
    grade_point       = serializers.DecimalField(max_digits=4, decimal_places=2)
    attempt_number    = serializers.IntegerField()
    is_active_for_gpa = serializers.BooleanField()
    grading_type      = serializers.CharField()


class TranscriptSemesterSerializer(serializers.Serializer):
    """One semester block inside a programme year."""
    semester_label              = serializers.CharField()
    semester_type               = serializers.CharField()  # REGULAR | RESIT
    sequence                    = serializers.IntegerField()
    results                     = TranscriptResultSerializer(many=True)
    semester_gpa                = serializers.DecimalField(max_digits=6, decimal_places=4)
    semester_credit_count       = serializers.IntegerField()
    cumulative_credit_count     = serializers.IntegerField()   # CC: running total up to and including this semester
    cumulative_gpa              = serializers.DecimalField(max_digits=6, decimal_places=4)  # CGPA at this point


class TranscriptYearSerializer(serializers.Serializer):
    """One programme-year block grouping its semesters."""
    programme_year  = serializers.IntegerField()
    academic_session_label = serializers.CharField()
    semesters       = TranscriptSemesterSerializer(many=True)


class GradeScaleRowSerializer(serializers.Serializer):
    """One row of a grading scale definition table (for transcript footer)."""
    grading_type  = serializers.CharField()
    min_score     = serializers.DecimalField(max_digits=5, decimal_places=2)
    max_score     = serializers.DecimalField(max_digits=5, decimal_places=2)
    grade_letter  = serializers.CharField()
    grade_point   = serializers.DecimalField(max_digits=4, decimal_places=2)


class InstitutionSettingsBlockSerializer(serializers.Serializer):
    name = serializers.CharField()
    address = serializers.CharField()
    contact = serializers.CharField()
    website = serializers.CharField()
    email = serializers.EmailField()
    head_of_institution = serializers.CharField()


class TranscriptResponseSerializer(serializers.Serializer):
    """
    Top-level transcript payload.

    Constraints from implementation plan:
    - CGPA computed using only is_active_for_gpa=True rows.
    - CC in each semester footer = running cumulative total, not just that semester.
    - Programme year grouping uses StudentProgrammeYearHistory, not arithmetic.
    - grading_scales: all three scale definitions from GradeScale.
    - glossary: CC, GPA, CGPA, FCGPA, asterisk definitions.
    """
    student_id          = serializers.CharField()
    student_name        = serializers.CharField()
    programme           = serializers.CharField()
    date_of_admission   = serializers.DateField(allow_null=True)
    date_of_birth       = serializers.DateField(allow_null=True, required=False)
    gender              = serializers.CharField(allow_blank=True, allow_null=True, required=False)
    date_of_award       = serializers.DateTimeField(allow_null=True, required=False)
    period_of_training  = serializers.CharField(allow_blank=True, allow_null=True, required=False)
    generated_at        = serializers.DateTimeField()

    years               = TranscriptYearSerializer(many=True)

    # Final cumulative GPA across ALL semesters (only active rows)
    final_cgpa          = serializers.DecimalField(max_digits=6, decimal_places=4)
    total_credits_earned = serializers.IntegerField()

    # Grading scale definitions for all three scale types
    grading_scales      = GradeScaleRowSerializer(many=True)

    # Glossary block — always included per plan
    glossary            = serializers.DictField(child=serializers.CharField())
    institution         = InstitutionSettingsBlockSerializer()

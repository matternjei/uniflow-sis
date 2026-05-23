"""
UniFlow SIS — Academics domain models.
"""

from django.core.exceptions import ValidationError
from django.db import models
from django.db import transaction
from django.contrib.auth.models import User



# ─── Academic Structure (Session/Semester) ───────────────────────────────────

class AcademicSession(models.Model):
    """calendar year (e.g. 2022/2023)"""
    start_year = models.PositiveIntegerField(unique=True)
    label = models.CharField(max_length=20, unique=True) # "2022/2023"
    resit_window_closed = models.BooleanField(default=False)
    bypass_attendance_check = models.BooleanField(default=False)

    class Meta:
        ordering = ['-start_year']

    def __str__(self):
        return self.label


def semester_ordinal_word(number):
    number = int(number or 0)
    if number == 1:
        return 'FIRST'
    if number == 2:
        return 'SECOND'
    if number == 3:
        return 'THIRD'
    return str(number)


def canonical_semester_label(semester_number, semester_type):
    return f'{semester_ordinal_word(semester_number)} SEMESTER ({str(semester_type).upper()})'


class Semester(models.Model):
    SEMESTER_TYPE_CHOICES = [('REGULAR', 'Regular'), ('RESIT', 'Resit')]
    
    academic_session = models.ForeignKey(AcademicSession, on_delete=models.CASCADE, related_name='semesters')
    semester_type = models.CharField(max_length=10, choices=SEMESTER_TYPE_CHOICES, default='REGULAR')
    parent_semester = models.ForeignKey(
        'self',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='resit_semesters',
        help_text="For RESIT semesters: the REGULAR semester this resit is based on.",
    )
    sequence = models.PositiveIntegerField(
        help_text="Ordering within an AcademicSession. Lower = earlier. Used for transcript ordering."
    )
    semester_number = models.IntegerField(default=1)
    label = models.CharField(max_length=50) # "FIRST SEMESTER"
    
    class Meta:
        unique_together = ('academic_session', 'sequence')
        ordering = ['academic_session__start_year', 'sequence']

    def save(self, *args, **kwargs):
        self.label = canonical_semester_label(self.semester_number, self.semester_type)
        super().save(*args, **kwargs)

    def __str__(self):
        return f'{self.academic_session.label} - {self.label}'


# ─── Course Catalog ───────────────────────────────────────────────────────────

class Course(models.Model):
    """Base course catalog entry (not tied to a specific semester)."""

    code = models.CharField(max_length=20, unique=True, db_index=True)
    title = models.CharField(max_length=200)
    credits = models.IntegerField(default=3)
    department = models.CharField(max_length=100)
    description = models.TextField(blank=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['code']

    def __str__(self):
        return f'{self.code} — {self.title}'


# ─── Course Offering (mounted course) ────────────────────────────────────────


# ─── Course Offering (mounted course) ────────────────────────────────────────

class CourseOffering(models.Model):
    """A course mounted for a specific semester/year (CourseOffering in TS types)."""

    TYPE_CHOICES = [('CORE', 'Core'), ('ELECTIVE', 'Elective')]
    GRADING_TYPE_CHOICES = [
        ('STANDARD', 'Standard Academic'),
        ('VACATION_PRACTICAL', 'Vacation Practical'),
        ('PATIENT_FAMILY_CARE', 'Patient/Family Care Study'),
    ]

    course = models.ForeignKey(Course, on_delete=models.CASCADE, related_name='offerings')
    tutor = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='teaching_offerings'
    )
    semester = models.CharField(max_length=20)   # e.g. '1', '2'
    year = models.IntegerField()                  # e.g. 2025
    enrolled = models.IntegerField(default=0)
    capacity = models.IntegerField(default=60)
    type = models.CharField(max_length=20, choices=TYPE_CHOICES, default='CORE')
    level = models.IntegerField(default=100)  # 100, 200, 300 (matches StudentProfile.level)
    programme_id = models.CharField(max_length=100, blank=True)  # Firestore programme link
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)
    SEMESTER_TYPE_CHOICES = [('REGULAR', 'Regular'), ('RESIT', 'Resit')]

    # Registration gate fields
    is_registration_open = models.BooleanField(default=False)
    registration_deadline = models.DateTimeField(null=True, blank=True)
    grading_type = models.CharField(max_length=25, choices=GRADING_TYPE_CHOICES, default='STANDARD')
    semester_type = models.CharField(max_length=10, choices=SEMESTER_TYPE_CHOICES, default='REGULAR')

    class Meta:
        unique_together = [['course', 'semester', 'year', 'level', 'semester_type', 'programme_id']]
        ordering = ['-year', 'semester', 'course__code']

    @property
    def standard_semester_id(self) -> str:
        """Standardized ID: 2024_2025_1"""
        return f'{self.year}_{self.year + 1}_{self.semester}'

    def __str__(self):
        return f'{self.course.code} — {self.semester}/{self.year}'


# ─── Course Registration ──────────────────────────────────────────────────────


# ─── Course Registration ──────────────────────────────────────────────────────

class CourseRegistration(models.Model):
    """A student's registration for a specific CourseOffering."""

    REG_TYPE_CHOICES = [
        ('REGULAR', 'Regular'),
        ('TRAIL', 'Trail (Resit)'),
    ]

    student = models.ForeignKey('api.StudentProfile', on_delete=models.CASCADE, related_name='registrations')
    offering = models.ForeignKey(CourseOffering, on_delete=models.CASCADE, related_name='registrations')
    registration_type = models.CharField(max_length=20, choices=REG_TYPE_CHOICES, default='REGULAR')
    registered_at = models.DateTimeField(auto_now_add=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        unique_together = [['student', 'offering']]
        ordering = ['-registered_at']

    def __str__(self):
        return f'{self.student.student_id} → {self.offering}'


# ─── Fee Management ───────────────────────────────────────────────────────────


# ─── Academic Structure ──────────────────────────────────────────────────────

class Department(models.Model):
    """Academic department."""

    name = models.CharField(max_length=200)
    code = models.CharField(max_length=20, unique=True, db_index=True)
    hod = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='headed_departments'
    )
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['code']

    def __str__(self):
        return f'{self.code} — {self.name}'



class Programme(models.Model):
    """Academic programme / degree track."""

    AWARD_CHOICES = [
        ('DIPLOMA', 'Diploma'),
        ('BSC', 'BSc'),
        ('CERTIFICATE', 'Certificate'),
    ]

    name = models.CharField(max_length=200)
    award_type = models.CharField(max_length=20, choices=AWARD_CHOICES)
    duration_years = models.IntegerField(default=3)
    department = models.ForeignKey(
        Department, on_delete=models.CASCADE, related_name='programmes'
    )
    total_credits_required = models.IntegerField(default=120)
    min_cgpa_for_graduation = models.FloatField(default=1.5)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return f'{self.name} ({self.award_type})'



class ProgrammeCourse(models.Model):
    """Maps a course to a programme at a specific level and semester."""

    programme = models.ForeignKey(
        Programme, on_delete=models.CASCADE, related_name='programme_courses'
    )
    course = models.ForeignKey(
        Course, on_delete=models.CASCADE, related_name='programme_courses'
    )
    level_id = models.IntegerField()        # 100, 200, 300, 400
    semester_number = models.IntegerField()  # 1 or 2
    is_compulsory = models.BooleanField(default=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        unique_together = [['programme', 'course', 'level_id', 'semester_number']]
        ordering = ['level_id', 'semester_number', 'course__code']

    def __str__(self):
        return f'{self.programme.name} → {self.course.code} (L{self.level_id}/S{self.semester_number})'



class CoursePrerequisite(models.Model):
    """Prerequisite relationship between two courses."""

    course = models.ForeignKey(
        Course, on_delete=models.CASCADE, related_name='prerequisites'
    )
    prerequisite_course = models.ForeignKey(
        Course, on_delete=models.CASCADE, related_name='required_for'
    )
    min_grade = models.CharField(max_length=5, blank=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        unique_together = [['course', 'prerequisite_course']]
        ordering = ['course__code']

    def __str__(self):
        return f'{self.course.code} requires {self.prerequisite_course.code}'


# ─── Clinical Facilities & Allocations ───────────────────────────────────────


# ─── Academic Configuration ─────────────────────────────────────────────────

class AcademicConfig(models.Model):
    """System-wide academic year/semester configuration."""

    academic_year = models.CharField(max_length=20)  # e.g. '2024/2025'
    semester = models.CharField(max_length=5)  # '1' or '2'
    is_open = models.BooleanField(default=True)
    registration_close_date = models.DateField(null=True, blank=True)
    fee_deadline = models.DateField(null=True, blank=True)
    absence_debarment_threshold = models.IntegerField(default=21)
    # Fee readiness gate — must be explicitly set True by admin after fee
    # structures for the semester are finalised. Defaults False so registration
    # fails closed until finance is ready. The 0025 data migration backfills
    # existing `is_open=True` rows to True to preserve current ops behaviour.
    fee_gate_open = models.BooleanField(
        default=False,
        help_text=(
            "When False, registration is blocked for this semester regardless "
            "of the student's bill status. Set to True once fee structures are "
            "finalised and bills have been issued."
        ),
    )
    # ── Scheduled gates (PR 4 / B1) ────────────────────────────────────────
    # When auto_gate_enabled=True, the periodic Celery task
    # ``enforce_scheduled_gates_task`` flips ``is_open`` and ``fee_gate_open``
    # at the configured datetimes. Defaults preserve current manual behaviour.
    registration_open_at = models.DateTimeField(null=True, blank=True)
    registration_close_at = models.DateTimeField(null=True, blank=True)
    auto_gate_enabled = models.BooleanField(default=False)
    late_registration_mode = models.BooleanField(default=False)
    late_registration_enabled_at = models.DateTimeField(null=True, blank=True)
    late_registration_enabled_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='late_registration_modes_enabled',
    )
    # ── Auto-publish on final approval (PR 7 / B4) ──────────────────────────
    # When True, the Principal-Approve endpoint immediately calls
    # ResultService.bulk_publish_results in the same transaction. Default
    # False preserves the existing 2-step (approve → publish) workflow.
    auto_publish_on_final_approval = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        unique_together = [['academic_year', 'semester']]
        constraints = [
            models.UniqueConstraint(
                fields=['is_open'],
                condition=models.Q(is_open=True),
                name='unique_open_academic_config',
            ),
        ]
        ordering = ['-academic_year', '-semester']

    def save(self, *args, **kwargs):
        if self.is_open:
            with transaction.atomic():
                AcademicConfig.objects.select_for_update().filter(
                    is_open=True
                ).exclude(pk=self.pk).update(is_open=False)
                return super().save(*args, **kwargs)
        return super().save(*args, **kwargs)

    def __str__(self):
        return f'{self.academic_year} Sem {self.semester} ({"Open" if self.is_open else "Closed"})'


class RegistrationClearance(models.Model):
    """Per-student registration clearance for late registration mode."""

    REG_TYPE_CHOICES = [
        ('REGULAR', 'Regular'),
        ('TRAIL', 'Trail/Resit'),
    ]
    STATUS_CHOICES = [
        ('CLEARED', 'Cleared'),
        ('DENIED', 'Denied'),
    ]

    student = models.ForeignKey(
        'api.StudentProfile',
        on_delete=models.CASCADE,
        related_name='registration_clearances',
    )
    academic_config = models.ForeignKey(
        AcademicConfig,
        on_delete=models.CASCADE,
        related_name='registration_clearances',
    )
    registration_type = models.CharField(max_length=20, choices=REG_TYPE_CHOICES, default='REGULAR')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES)
    reason = models.TextField(blank=True)
    granted_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='registration_clearances_granted',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [['student', 'academic_config', 'registration_type']]
        ordering = ['-updated_at']
        indexes = [
            models.Index(
                fields=['academic_config', 'registration_type', 'status'],
                name='idx_reg_clear_cfg_type',
            ),
            models.Index(fields=['student', 'academic_config'], name='idx_reg_clear_student_cfg'),
        ]

    def __str__(self):
        return f'{self.student.student_id} {self.registration_type} {self.status}'


class PromotionRuleConfig(models.Model):
    """Promotion and graduation thresholds with scoped inheritance."""

    SCOPE_SYSTEM = 'SYSTEM'
    SCOPE_PROGRAMME = 'PROGRAMME'
    SCOPE_SESSION = 'SESSION'
    SCOPE_CHOICES = [
        (SCOPE_SYSTEM, 'System Default'),
        (SCOPE_PROGRAMME, 'Programme Override'),
        (SCOPE_SESSION, 'Session Override'),
    ]

    scope = models.CharField(max_length=20, choices=SCOPE_CHOICES)
    programme = models.ForeignKey(
        Programme,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name='promotion_rule_configs',
    )
    academic_session = models.ForeignKey(
        AcademicSession,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name='promotion_rule_configs',
    )
    cgpa_withdrawal = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    cgpa_repeat = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    cgpa_promotion = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    cgpa_graduation = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    failed_courses_repeat = models.IntegerField(null=True, blank=True)
    failed_courses_withdrawal = models.IntegerField(null=True, blank=True)
    carry_forward_limit = models.IntegerField(null=True, blank=True)
    attendance_days_limit = models.IntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(
        User,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='updated_promotion_rule_configs',
    )

    class Meta:
        ordering = ['scope', 'programme__name', 'academic_session__start_year']
        constraints = [
            models.UniqueConstraint(
                fields=['scope'],
                condition=models.Q(scope='SYSTEM'),
                name='unique_system_promotion_rule_config',
            ),
            models.UniqueConstraint(
                fields=['scope', 'programme'],
                condition=models.Q(scope='PROGRAMME'),
                name='unique_programme_promotion_rule_config',
            ),
            models.UniqueConstraint(
                fields=['scope', 'programme', 'academic_session'],
                condition=models.Q(scope='SESSION'),
                name='unique_session_promotion_rule_config',
            ),
            models.CheckConstraint(
                condition=(
                    models.Q(scope='SYSTEM', programme__isnull=True, academic_session__isnull=True)
                    | models.Q(scope='PROGRAMME', programme__isnull=False, academic_session__isnull=True)
                    | models.Q(scope='SESSION', programme__isnull=False, academic_session__isnull=False)
                ),
                name='valid_promotion_rule_config_scope',
            ),
        ]

    def clean(self):
        errors = {}
        if self.scope == self.SCOPE_SYSTEM:
            if self.programme_id is not None or self.academic_session_id is not None:
                errors['scope'] = 'System defaults cannot be tied to a programme or session.'
        elif self.scope == self.SCOPE_PROGRAMME:
            if self.programme_id is None:
                errors['programme'] = 'Programme is required for programme overrides.'
            if self.academic_session_id is not None:
                errors['academic_session'] = 'Programme overrides cannot be tied to a session.'
        elif self.scope == self.SCOPE_SESSION:
            if self.programme_id is None:
                errors['programme'] = 'Programme is required for session overrides.'
            if self.academic_session_id is None:
                errors['academic_session'] = 'Academic session is required for session overrides.'

        numeric_fields = [
            'cgpa_withdrawal', 'cgpa_repeat', 'cgpa_promotion', 'cgpa_graduation',
            'failed_courses_repeat', 'failed_courses_withdrawal',
            'carry_forward_limit', 'attendance_days_limit',
        ]
        for field in numeric_fields:
            value = getattr(self, field)
            if value is not None and value <= 0:
                errors[field] = 'Value must be positive.'

        if self.cgpa_withdrawal is not None and self.cgpa_repeat is not None:
            if self.cgpa_withdrawal >= self.cgpa_repeat:
                errors['cgpa_withdrawal'] = 'Withdrawal CGPA must be less than repeat CGPA.'
        if self.cgpa_repeat is not None and self.cgpa_promotion is not None:
            if self.cgpa_repeat > self.cgpa_promotion:
                errors['cgpa_repeat'] = 'Repeat CGPA must be less than or equal to promotion CGPA.'
        if self.cgpa_graduation is not None and self.cgpa_withdrawal is not None:
            if self.cgpa_graduation < self.cgpa_withdrawal:
                errors['cgpa_graduation'] = 'Graduation CGPA must be greater than or equal to withdrawal CGPA.'
        if self.failed_courses_withdrawal is not None and self.failed_courses_repeat is not None:
            if self.failed_courses_withdrawal < self.failed_courses_repeat:
                errors['failed_courses_withdrawal'] = 'Withdrawal failed-course threshold must be greater than or equal to repeat threshold.'
        if self.carry_forward_limit is not None and self.failed_courses_repeat is not None:
            if self.carry_forward_limit >= self.failed_courses_repeat:
                errors['carry_forward_limit'] = 'Carry-forward limit must be less than failed-course repeat threshold.'

        if errors:
            raise ValidationError(errors)

    def save(self, *args, **kwargs):
        self.full_clean()
        return super().save(*args, **kwargs)

    def __str__(self):
        if self.scope == self.SCOPE_SYSTEM:
            return 'System promotion rules'
        if self.scope == self.SCOPE_PROGRAMME:
            return f'Promotion rules for {self.programme}'
        return f'Promotion rules for {self.programme} / {self.academic_session}'


# ─── Feature Flags ──────────────────────────────────────────────────────────


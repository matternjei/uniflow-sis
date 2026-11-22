"""
UniFlow SIS — Results domain models.
"""

from django.db import models, router, transaction
from django.contrib.auth.models import User



# ─── Grading Scale ────────────────────────────────────────────────────────────

class GradeScale(models.Model):
    """
    Configurable grading scale. Seeded by migration. Admin can adjust if
    NMC regulations change. Never hardcode scale logic in Python — always
    query this table at runtime.
    """
    grading_type = models.CharField(max_length=25)
    min_score = models.DecimalField(max_digits=6, decimal_places=2)
    max_score = models.DecimalField(max_digits=6, decimal_places=2)
    grade_letter = models.CharField(max_length=3)
    grade_point = models.DecimalField(max_digits=4, decimal_places=2)

    class Meta:
        ordering = ['grading_type', '-min_score']

# ─── Academic Results ─────────────────────────────────────────────────────────

class AcademicResult(models.Model):
    """A student's result for a specific course in a specific semester."""

    STATUS_CHOICES = [
        ('DRAFT', 'Draft'),
        ('SUBMITTED', 'Submitted'),
        ('DEPT_APPROVED', 'Dept Approved'),
        ('DEPT_RETURNED', 'Dept Returned'),
        ('PRINCIPAL_APPROVED', 'Principal Approved'),
        ('EXAMS_APPROVED', 'Exams Approved'),
        ('EXAMS_RETURNED', 'Exams Returned'),
        ('BOARD_APPROVED', 'Board Approved'),
        ('APPROVED', 'Approved (legacy)'),
        ('PUBLISHED', 'Published'),
        ('ARCHIVED', 'Archived'),
    ]

    REG_TYPE_CHOICES = [
        ('REGULAR', 'Regular'),
        ('TRAIL', 'Trail'),
        ('RESIT', 'Resit'),
    ]

    student = models.ForeignKey('api.StudentProfile', on_delete=models.CASCADE, related_name='results')
    course_code = models.CharField(max_length=20, db_index=True)

    # Assessment scores
    quiz_score = models.FloatField(null=True, blank=True)
    midsem_score = models.FloatField(null=True, blank=True)
    exam_score = models.FloatField(null=True, blank=True)
    quiz_max = models.FloatField(null=True, blank=True)
    midsem_max = models.FloatField(null=True, blank=True)
    exam_max = models.FloatField(null=True, blank=True)

    score = models.FloatField(null=True, blank=True)
    grade = models.CharField(max_length=2, blank=True)
    historical_course_title = models.CharField(max_length=255, blank=True, default='')
    historical_credit_hours = models.DecimalField(max_digits=4, decimal_places=1, null=True, blank=True)
    historical_total_score_only = models.BooleanField(default=False)
    status = models.CharField(max_length=30, choices=STATUS_CHOICES, default='DRAFT')
    registration_type = models.CharField(max_length=20, choices=REG_TYPE_CHOICES, default='REGULAR')
    
    attempt_number = models.PositiveIntegerField(default=1)
    is_active_for_gpa = models.BooleanField(
        default=True,
        help_text="True only for the most recent attempt per student+course_code."
    )
    is_carried_forward = models.BooleanField(
        default=False,
        help_text="True when a referred failed course has been carried into the next level."
    )
    grade_letter = models.CharField(max_length=3, blank=True)
    grade_point = models.DecimalField(max_digits=4, decimal_places=2, default=0)

    # Identifiers linking to Firestore mounting (kept for Firebase interop)
    semester_id = models.CharField(max_length=30, blank=True, db_index=True)
    mount_id = models.CharField(max_length=100, blank=True)

    is_ca_published = models.BooleanField(default=False)
    exam_entered = models.BooleanField(
        default=False,
        help_text='True only after a final exam score has intentionally been entered.',
    )
    is_viewed = models.BooleanField(default=False)

    # ── Approval-workflow timestamps & metadata ───────────────────────────────
    # These mirror the Firestore fields used in the three-tier approval flow
    # (DEPT → EXAMS → BOARD).  They are critical for parity: toggling between
    # Firebase and Django modes must not lose these values.
    submitted_at = models.DateTimeField(null=True, blank=True)
    published_at = models.DateTimeField(null=True, blank=True)
    # Firebase UID of the tutor who submitted the result
    submitted_by = models.CharField(max_length=150, blank=True)
    # Return-flow fields (set when a tier returns a result for correction)
    return_reason = models.TextField(blank=True)
    returned_at = models.DateTimeField(null=True, blank=True)
    # Firebase UID of the user who returned it
    returned_by = models.CharField(max_length=150, blank=True)
    # Which tier returned it: 'DEPT' | 'EXAMS' | 'BOARD'
    returned_by_tier = models.CharField(max_length=10, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['-semester_id', 'course_code']
        indexes = [
            models.Index(fields=['student', 'semester_id'], name='idx_result_student_sem'),
            models.Index(fields=['student', 'course_code'], name='idx_result_student_course'),
            models.Index(fields=['status', 'semester_id'], name='idx_result_status_sem'),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['student', 'mount_id', 'registration_type', 'attempt_number'],
                condition=~models.Q(mount_id=''),
                name='uniq_result_student_mount_attempt',
            ),
            models.UniqueConstraint(
                fields=['student', 'course_code', 'semester_id', 'registration_type', 'attempt_number'],
                condition=models.Q(mount_id='', semester_id__gt=''),
                name='uniq_result_student_course_sem_attempt',
            ),
        ]

    def __str__(self):
        return f'{self.student.student_id} | {self.course_code} | {self.grade} ({self.status})'

    # Nursing-standard assessment weights (shared with views/results.py)
    _WEIGHT_QUIZ = 15
    _WEIGHT_MIDSEM = 25
    _WEIGHT_EXAM = 60

    _GRADE_THRESHOLDS = [
        (80, 'A'), (75, 'B+'), (70, 'B'), (65, 'C+'),
        (60, 'C'), (55, 'D+'), (50, 'D'),
    ]

    def save(self, *args, **kwargs):
        update_fields = kwargs.get("update_fields", args[3] if len(args) > 3 else None)
        if self.status == "PUBLISHED" and update_fields is not None:
            # Django accepts any iterable here, including a one-shot generator.
            update_fields = frozenset(update_fields)
            if len(args) > 3 and "update_fields" not in kwargs:
                args = (*args[:3], update_fields, *args[4:])
            else:
                kwargs["update_fields"] = update_fields
        publishing = self.status == "PUBLISHED" and (update_fields is None or "status" in update_fields)
        if publishing and self.student_id is not None:
            from api.models.students import StudentProfile

            using = kwargs.get("using", args[2] if len(args) > 2 else None)
            using = using or router.db_for_write(type(self), instance=self)
            with transaction.atomic(using=using):
                StudentProfile.objects.using(using).select_for_update().get(pk=self.student_id)
                return self._save_result(*args, **kwargs)
        return self._save_result(*args, **kwargs)

    def _save_result(self, *args, **kwargs):
        if self._state.adding and self.status == 'PUBLISHED':
            prior_count = AcademicResult.objects.filter(
                student=self.student,
                course_code=self.course_code,
                status='PUBLISHED',
            ).count()
            self.attempt_number = prior_count + 1

        if self.historical_total_score_only:
            if self.score is None:
                self.grade = ''
            else:
                self.score = min(float(self.score), 100)
                self.grade = self._grade_for_score(self.score)
        elif self.registration_type in ('TRAIL', 'RESIT'):
            raw_score = self.exam_score if self.exam_score is not None else self.score
            if raw_score is None:
                self.score = None
                self.grade = ''
            else:
                raw_score = min(float(raw_score), 100)
                self.exam_score = raw_score
                self.quiz_score = None
                self.midsem_score = None
                self.score = min(raw_score, 50)
                self.grade = self._grade_for_score(self.score)
        elif self.exam_score is None:
            self.score = None
            self.grade = ''
        else:
            has_component_scores = (
                self.quiz_score is not None
                or self.midsem_score is not None
                or self.quiz_max is not None
                or self.midsem_max is not None
                or self.exam_max is not None
            )
            if self.score is not None and not has_component_scores:
                total = float(self.score)
            else:
                # Auto-compute weighted score when component scores are present.
                q = float(self.quiz_score or 0)
                m = float(self.midsem_score or 0)
                e = float(self.exam_score)
                qmax = float(self.quiz_max or 100)
                mmax = float(self.midsem_max or 100)
                emax = float(self.exam_max or 100)
                total = round(
                    (q / qmax) * self._WEIGHT_QUIZ +
                    (m / mmax) * self._WEIGHT_MIDSEM +
                    (e / emax) * self._WEIGHT_EXAM,
                    2,
                )
            self.score = min(total, 100)
            self.grade = self._grade_for_score(self.score)
        super().save(*args, **kwargs)

    def _grade_for_score(self, score):
        grade = 'E'
        for threshold, letter in self._GRADE_THRESHOLDS:
            if score >= threshold:
                grade = letter
                break
        return grade

    @property
    def is_fail(self) -> bool:
        if self.exam_score is None or self.score is None:
            return False
        return self.score < 50


from django.db.models.signals import pre_save, post_save
from django.dispatch import receiver

@receiver(pre_save, sender=AcademicResult)
def capture_old_status(sender, instance, **kwargs):
    if instance.pk:
        # Check against the previous state before this save to detect a genuine transition
        previous = AcademicResult.objects.filter(pk=instance.pk).values('status').first()
        instance._old_status = previous['status'] if previous else None
    else:
        instance._old_status = None

@receiver(post_save, sender=AcademicResult)
def update_attempt_tracking(sender, instance, created, **kwargs):
    # A status transition requires a save that actually writes the status field.
    update_fields = kwargs.get("update_fields")
    if instance.status != 'PUBLISHED' or (update_fields is not None and "status" not in update_fields):
        return
        
    old_status = getattr(instance, '_old_status', None)
    if not created and old_status == 'PUBLISHED':
        return # Already published, genuine status change hasn't occurred

    # 1. Find all PUBLISHED results for same student + same course_code
    prior_results = AcademicResult.objects.filter(
        student=instance.student,
        course_code=instance.course_code,
        status='PUBLISHED'
    ).exclude(pk=instance.pk).order_by('created_at')
    
    prior_count = prior_results.count()
    
    # 2. Set is_active_for_gpa=False on all prior results
    # QuerySet.update() avoids recursive signal firing
    prior_results.update(is_active_for_gpa=False)
    
    # 3. Identify CourseOffering for grading type
    from api.models.academics import CourseOffering
    from api.grade_service import compute_grade
    from decimal import Decimal
    
    co = None
    if instance.mount_id:
        if str(instance.mount_id).isascii() and str(instance.mount_id).isdigit():
            co = CourseOffering.objects.filter(id=instance.mount_id).first()
        if not co:
            co = CourseOffering.objects.filter(legacy_firestore_id=instance.mount_id).first()
    if not co:
        co = CourseOffering.objects.filter(course__code=instance.course_code).last()
        
    grading_type = co.grading_type if co else 'STANDARD'

    if getattr(instance, 'score', None) is not None:
        try:
            gl, gp = compute_grade(Decimal(str(instance.score)), grading_type)
        except Exception:
            gl, gp = '', Decimal('0.0')
    else:
        gl, gp = '', Decimal('0.0')
        
    # Use update() to bypass save() and eliminate infinite recursion
    AcademicResult.objects.filter(pk=instance.pk).update(
        is_active_for_gpa=True,
        attempt_number=prior_count + 1,
        grade_letter=gl,
        grade_point=gp
    )

    is_pass = instance.score is not None and float(instance.score) >= 50
    if is_pass and instance.grade not in ('E', 'F') and gl not in ('E', 'F'):
        AcademicResult.objects.filter(
            student=instance.student,
            course_code=instance.course_code,
            is_carried_forward=True,
        ).exclude(pk=instance.pk).update(is_carried_forward=False)

    if instance.semester_id:
        from api.services.gpa_service import GPAService
        GPAService().update_student_gpa(instance.student, instance.semester_id)


# ─── Resit System (new — no Firebase equivalent) ─────────────────────────────

class ResitMount(models.Model):
    """
    An admin-created resit session for a specific course.
    Students may register for it only if they have a failing AcademicResult
    for the same course_code.
    """

    course_code = models.CharField(max_length=20, db_index=True)
    course_title = models.CharField(max_length=200)
    semester_id = models.CharField(max_length=30)    # e.g. '2024_2025_1_RESIT'
    original_mount_id = models.CharField(max_length=100, blank=True)  # Reference to original Firestore mount
    date = models.DateField()
    venue = models.CharField(max_length=200)
    mounted_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, related_name='mounted_resits'
    )
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'Resit: {self.course_code} on {self.date}'



class ResitRegistration(models.Model):
    """
    A student's registration for a ResitMount.
    Validated: student must have a failing AcademicResult for the same course_code.
    """

    student = models.ForeignKey('api.StudentProfile', on_delete=models.CASCADE, related_name='resit_registrations')
    resit_mount = models.ForeignKey(ResitMount, on_delete=models.CASCADE, related_name='registrations')
    original_result = models.ForeignKey(
        AcademicResult, on_delete=models.CASCADE, related_name='resit_registrations'
    )
    registered_at = models.DateTimeField(auto_now_add=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        unique_together = [['student', 'resit_mount']]
        ordering = ['-registered_at']

    def __str__(self):
        return f'{self.student.student_id} → Resit {self.resit_mount.course_code}'


# ─── Clinical Postings ────────────────────────────────────────────────────────


# ─── GPA Snapshots ───────────────────────────────────────────────────────────

class GpaSnapshot(models.Model):
    """Per-semester GPA snapshot for a student."""

    student = models.ForeignKey(
        'api.StudentProfile', on_delete=models.CASCADE, related_name='gpa_snapshots'
    )
    semester_id = models.CharField(max_length=30, db_index=True)
    academic_year = models.CharField(max_length=20)
    semester = models.CharField(max_length=5)
    semester_gpa = models.FloatField()
    cgpa = models.FloatField()
    credits_attempted = models.IntegerField(default=0)
    timestamp = models.DateTimeField(auto_now_add=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        unique_together = [['student', 'semester_id']]
        ordering = ['-semester_id']

    def __str__(self):
        return f'{self.student.student_id} — {self.semester_id}: GPA {self.semester_gpa}, CGPA {self.cgpa}'


# ─── Exam Timetable ──────────────────────────────────────────────────────────


# ─── Tutor Assessment ───────────────────────────────────────────────────────

class AssessmentConfig(models.Model):
    """Configuration for tutor assessment surveys per semester."""

    is_active = models.BooleanField(default=False)
    semester = models.CharField(max_length=20, unique=True)
    questions = models.JSONField(default=list)  # list of {id, text, type, category, order}
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.CharField(max_length=128, blank=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['-semester']

    def __str__(self):
        return f'Assessment Config — {self.semester} ({"Active" if self.is_active else "Inactive"})'



class TutorAssessment(models.Model):
    """A student's assessment/evaluation of a tutor for a course."""

    student = models.ForeignKey(
        'api.StudentProfile', on_delete=models.CASCADE, related_name='tutor_assessments'
    )
    course_id = models.CharField(max_length=100)
    tutor_id = models.CharField(max_length=150)
    semester = models.CharField(max_length=20)
    year = models.IntegerField()
    responses = models.JSONField(default=dict)  # questionId -> value
    question_comments = models.JSONField(default=dict, blank=True)  # questionId -> comment
    comments = models.TextField(blank=True)  # global comment
    timestamp = models.DateTimeField(auto_now_add=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        unique_together = [['student', 'course_id', 'semester']]
        ordering = ['-timestamp']

    def __str__(self):
        return f'{self.student.student_id} assesses {self.tutor_id} — {self.course_id}'


# ─── Academic Configuration ─────────────────────────────────────────────────


# ─── Assessment Components (Flexible) ───────────────────────────────────────

class AssessmentComponent(models.Model):
    """Defines a flexible assessment component for a mounted course."""

    mount_id = models.CharField(max_length=100, db_index=True)
    component_id = models.CharField(max_length=50)  # e.g. 'quiz', 'midsem', 'exam'
    label = models.CharField(max_length=100)
    weight = models.FloatField()  # 0-100, all weights for a mount must sum to 100
    max_score = models.FloatField()
    is_exam_only = models.BooleanField(default=False)
    order = models.IntegerField(default=0)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        unique_together = [['mount_id', 'component_id']]
        ordering = ['mount_id', 'order']

    def __str__(self):
        return f'{self.mount_id} — {self.label} ({self.weight}%)'


# ─── Attendance (Class) ─────────────────────────────────────────────────────


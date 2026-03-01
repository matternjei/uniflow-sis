"""
UniFlow SIS — Django ORM models.

These mirror the TypeScript interfaces defined in the frontend's types.ts.
All Firestore-specific fields (serverTimestamp, etc.) are replaced with
standard Django DateTimeField / DateField equivalents.
"""

from django.db import models
from django.contrib.auth.models import User


# ─── Student Profile ──────────────────────────────────────────────────────────

class StudentProfile(models.Model):
    """Extends the built-in Django User with student-specific academic data."""

    STATUS_CHOICES = [
        ('Active', 'Active'),
        ('Suspended', 'Suspended'),
        ('Alumni', 'Alumni'),
        ('Withdrawn', 'Withdrawn'),
    ]

    STANDING_CHOICES = [
        ('GOOD_STANDING', 'Good Standing'),
        ('PROBATION', 'Probation'),
        ('REPEAT', 'Repeat'),
        ('WITHDRAWN', 'Withdrawn'),
        ('BARRED_EXAM', 'Barred from Exam'),
        ('DEFERRED', 'Deferred'),
        ('SUSPENDED', 'Suspended'),
        ('GRADUATED', 'Graduated'),
    ]

    SEX_CHOICES = [('MALE', 'Male'), ('FEMALE', 'Female')]

    SPONSOR_CHOICES = [
        ('GOVERNMENT', 'Government'),
        ('PRIVATE', 'Private'),
        ('FOREIGN', 'Foreign'),
        ('SELF', 'Self'),
    ]

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='student_profile')
    firebase_uid = models.CharField(max_length=128, unique=True, db_index=True)
    student_id = models.CharField(max_length=50, unique=True, db_index=True)  # Index Number

    # Academic standing
    level = models.IntegerField(default=100)  # 100, 200, 300, 400
    gpa = models.FloatField(default=0.0)
    cgpa = models.FloatField(default=0.0)
    credits_earned = models.IntegerField(default=0)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='Active')
    academic_standing = models.CharField(max_length=30, choices=STANDING_CHOICES, default='GOOD_STANDING')
    attendance_days_missed = models.IntegerField(default=0)
    failed_courses_count = models.IntegerField(default=0)
    is_deferred = models.BooleanField(default=False)
    repeat_count = models.IntegerField(default=0)

    # Programme
    department = models.CharField(max_length=100, blank=True)
    program = models.CharField(max_length=100, blank=True)
    admission_year = models.IntegerField(null=True, blank=True)

    # Personal details
    date_of_birth = models.DateField(null=True, blank=True)
    sex = models.CharField(max_length=10, choices=SEX_CHOICES, blank=True)
    address = models.TextField(blank=True)
    admission_number = models.CharField(max_length=50, blank=True)
    national_id = models.CharField(max_length=50, blank=True)
    nmc_index_number = models.CharField(max_length=50, blank=True)
    sponsor_type = models.CharField(max_length=20, choices=SPONSOR_CHOICES, blank=True)

    # Next of kin
    next_of_kin_name = models.CharField(max_length=200, blank=True)
    next_of_kin_phone = models.CharField(max_length=30, blank=True)
    next_of_kin_relation = models.CharField(max_length=50, blank=True)

    # ── Parity with Firestore Student interface ───────────────────────────────
    # avatarUrl — profile photo shown in TopBar / StudentDirectory
    avatar_url = models.URLField(max_length=500, blank=True)
    # mustChangePassword — force password change on next login (set by admin)
    must_change_password = models.BooleanField(default=False)

    class Meta:
        verbose_name = 'Student Profile'
        ordering = ['student_id']

    def __str__(self):
        return f'{self.user.get_full_name() or self.user.username} ({self.student_id})'


# ─── Course Catalog ───────────────────────────────────────────────────────────

class Course(models.Model):
    """Base course catalog entry (not tied to a specific semester)."""

    code = models.CharField(max_length=20, unique=True, db_index=True)
    title = models.CharField(max_length=200)
    credits = models.IntegerField(default=3)
    department = models.CharField(max_length=100)
    description = models.TextField(blank=True)

    class Meta:
        ordering = ['code']

    def __str__(self):
        return f'{self.code} — {self.title}'


# ─── Course Offering (mounted course) ────────────────────────────────────────

class CourseOffering(models.Model):
    """A course mounted for a specific semester/year (CourseOffering in TS types)."""

    TYPE_CHOICES = [('CORE', 'Core'), ('ELECTIVE', 'Elective')]

    course = models.ForeignKey(Course, on_delete=models.CASCADE, related_name='offerings')
    tutor = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='teaching_offerings'
    )
    semester = models.CharField(max_length=20)   # e.g. '1', '2'
    year = models.IntegerField()                  # e.g. 2025
    enrolled = models.IntegerField(default=0)
    capacity = models.IntegerField(default=60)
    type = models.CharField(max_length=20, choices=TYPE_CHOICES, default='CORE')
    programme_id = models.CharField(max_length=100, blank=True)  # Firestore programme link

    class Meta:
        unique_together = [['course', 'semester', 'year']]
        ordering = ['-year', 'semester', 'course__code']

    def __str__(self):
        return f'{self.course.code} — {self.semester}/{self.year}'


# ─── Course Registration ──────────────────────────────────────────────────────

class CourseRegistration(models.Model):
    """A student's registration for a specific CourseOffering."""

    REG_TYPE_CHOICES = [
        ('REGULAR', 'Regular'),
        ('TRAIL', 'Trail (Resit)'),
    ]

    student = models.ForeignKey(StudentProfile, on_delete=models.CASCADE, related_name='registrations')
    offering = models.ForeignKey(CourseOffering, on_delete=models.CASCADE, related_name='registrations')
    registration_type = models.CharField(max_length=20, choices=REG_TYPE_CHOICES, default='REGULAR')
    registered_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [['student', 'offering']]
        ordering = ['-registered_at']

    def __str__(self):
        return f'{self.student.student_id} → {self.offering}'


# ─── Fee Management ───────────────────────────────────────────────────────────

class FeeItem(models.Model):
    """A fee line-item for a given semester (e.g. Tuition, Exam Fees)."""

    name = models.CharField(max_length=200)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    semester_id = models.CharField(max_length=30, db_index=True)  # e.g. '2024_2025_1'
    description = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    created_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='created_fee_items'
    )

    class Meta:
        ordering = ['semester_id', 'name']

    def __str__(self):
        return f'{self.name} ({self.semester_id}) — GHS {self.amount}'


class StudentBill(models.Model):
    """Aggregated bill for a student per semester."""

    STATUS_CHOICES = [
        ('UNPAID', 'Unpaid'),
        ('PARTIAL', 'Partially Paid'),
        ('PAID', 'Paid'),
    ]

    student = models.ForeignKey(StudentProfile, on_delete=models.CASCADE, related_name='bills')
    semester_id = models.CharField(max_length=30, db_index=True)
    total_amount = models.DecimalField(max_digits=12, decimal_places=2)
    paid_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    outstanding_amount = models.DecimalField(max_digits=12, decimal_places=2)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='UNPAID')
    due_date = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [['student', 'semester_id']]
        ordering = ['-semester_id']

    def __str__(self):
        return f'Bill {self.student.student_id}/{self.semester_id} ({self.status})'


class PaymentRecord(models.Model):
    """Individual payment transaction record."""

    CHANNEL_CHOICES = [
        ('CASH', 'Cash'),
        ('BANK_TRANSFER', 'Bank Transfer'),
        ('MOBILE_MONEY', 'Mobile Money'),
        ('PAYSTACK', 'Paystack'),
    ]

    student = models.ForeignKey(StudentProfile, on_delete=models.CASCADE, related_name='payments')
    student_bill = models.ForeignKey(
        StudentBill, on_delete=models.SET_NULL, null=True, blank=True, related_name='payments'
    )
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    reference = models.CharField(max_length=100, unique=True)
    description = models.CharField(max_length=500)
    channel = models.CharField(max_length=30, choices=CHANNEL_CHOICES, default='PAYSTACK')
    semester_id = models.CharField(max_length=30, blank=True)
    timestamp = models.DateTimeField(auto_now_add=True)
    recorded_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='recorded_payments'
    )

    class Meta:
        ordering = ['-timestamp']

    def __str__(self):
        return f'{self.reference} — GHS {self.amount}'


# ─── Academic Results ─────────────────────────────────────────────────────────

class AcademicResult(models.Model):
    """A student's result for a specific course in a specific semester."""

    STATUS_CHOICES = [
        ('DRAFT', 'Draft'),
        ('SUBMITTED', 'Submitted'),
        ('DEPT_APPROVED', 'Dept Approved'),
        ('DEPT_RETURNED', 'Dept Returned'),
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

    student = models.ForeignKey(StudentProfile, on_delete=models.CASCADE, related_name='results')
    course_code = models.CharField(max_length=20, db_index=True)

    # Assessment scores
    quiz_score = models.FloatField(null=True, blank=True)
    midsem_score = models.FloatField(null=True, blank=True)
    exam_score = models.FloatField(null=True, blank=True)
    quiz_max = models.FloatField(null=True, blank=True)
    midsem_max = models.FloatField(null=True, blank=True)
    exam_max = models.FloatField(null=True, blank=True)

    score = models.FloatField(default=0)   # Final weighted total (0-100)
    grade = models.CharField(max_length=2, blank=True)
    status = models.CharField(max_length=30, choices=STATUS_CHOICES, default='DRAFT')
    registration_type = models.CharField(max_length=20, choices=REG_TYPE_CHOICES, default='REGULAR')

    # Identifiers linking to Firestore mounting (kept for Firebase interop)
    semester_id = models.CharField(max_length=30, blank=True, db_index=True)
    mount_id = models.CharField(max_length=100, blank=True)

    is_ca_published = models.BooleanField(default=False)
    is_viewed = models.BooleanField(default=False)

    # ── Approval-workflow timestamps & metadata ───────────────────────────────
    # These mirror the Firestore fields used in the three-tier approval flow
    # (DEPT → EXAMS → BOARD).  They are critical for parity: toggling between
    # Firebase and Django modes must not lose these values.
    submitted_at = models.DateTimeField(null=True, blank=True)
    # Firebase UID of the tutor who submitted the result
    submitted_by = models.CharField(max_length=128, blank=True)
    # Return-flow fields (set when a tier returns a result for correction)
    return_reason = models.TextField(blank=True)
    returned_at = models.DateTimeField(null=True, blank=True)
    # Firebase UID of the user who returned it
    returned_by = models.CharField(max_length=128, blank=True)
    # Which tier returned it: 'DEPT' | 'EXAMS' | 'BOARD'
    returned_by_tier = models.CharField(max_length=10, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-semester_id', 'course_code']

    def __str__(self):
        return f'{self.student.student_id} | {self.course_code} | {self.grade} ({self.status})'

    @property
    def is_fail(self) -> bool:
        """Returns True if this result represents a failing grade."""
        return self.score < 50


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

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'Resit: {self.course_code} on {self.date}'


class ResitRegistration(models.Model):
    """
    A student's registration for a ResitMount.
    Validated: student must have a failing AcademicResult for the same course_code.
    """

    student = models.ForeignKey(StudentProfile, on_delete=models.CASCADE, related_name='resit_registrations')
    resit_mount = models.ForeignKey(ResitMount, on_delete=models.CASCADE, related_name='registrations')
    original_result = models.ForeignKey(
        AcademicResult, on_delete=models.CASCADE, related_name='resit_registrations'
    )
    registered_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [['student', 'resit_mount']]
        ordering = ['-registered_at']

    def __str__(self):
        return f'{self.student.student_id} → Resit {self.resit_mount.course_code}'


# ─── Clinical Postings ────────────────────────────────────────────────────────

class ClinicalPosting(models.Model):
    """A clinical rotation posting to a hospital/ward for a cohort of students."""

    STATUS_CHOICES = [
        ('UPCOMING', 'Upcoming'),
        ('ACTIVE', 'Active'),
        ('COMPLETED', 'Completed'),
        ('CANCELLED', 'Cancelled'),
    ]

    cohort_label = models.CharField(max_length=200)
    hospital_name = models.CharField(max_length=200)
    ward_name = models.CharField(max_length=200)
    ward_location = models.CharField(max_length=200, blank=True)
    supervisor_name = models.CharField(max_length=200)
    supervisor = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='supervised_postings'
    )
    start_date = models.DateField()
    end_date = models.DateField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='UPCOMING')
    programme_id = models.CharField(max_length=100, blank=True)
    notes = models.TextField(blank=True)
    created_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, related_name='created_postings'
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-start_date']

    def __str__(self):
        return f'{self.cohort_label} @ {self.hospital_name}/{self.ward_name}'


class ClinicalAttendance(models.Model):
    """Daily clinical attendance record for a student on a posting."""

    STATUS_CHOICES = [
        ('PRESENT', 'Present'),
        ('ABSENT', 'Absent'),
        ('LATE', 'Late'),
        ('EXCUSED', 'Excused'),
    ]

    posting = models.ForeignKey(ClinicalPosting, on_delete=models.CASCADE, related_name='attendance')
    student = models.ForeignKey(StudentProfile, on_delete=models.CASCADE, related_name='clinical_attendance')
    date = models.DateField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES)
    recorded_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, related_name='recorded_clinical_attendance'
    )
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [['posting', 'student', 'date']]
        ordering = ['-date']

    def __str__(self):
        return f'{self.student.student_id} | {self.posting} | {self.date} ({self.status})'


# ─── Academic Structure ──────────────────────────────────────────────────────

class Department(models.Model):
    """Academic department."""

    name = models.CharField(max_length=200)
    code = models.CharField(max_length=20, unique=True, db_index=True)
    hod = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='headed_departments'
    )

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

    class Meta:
        unique_together = [['course', 'prerequisite_course']]
        ordering = ['course__code']

    def __str__(self):
        return f'{self.course.code} requires {self.prerequisite_course.code}'


# ─── Clinical Facilities & Allocations ───────────────────────────────────────

class ClinicalFacility(models.Model):
    """Hospital / clinic / health center used for clinical rotations."""

    TYPE_CHOICES = [
        ('HOSPITAL', 'Hospital'),
        ('CLINIC', 'Clinic'),
        ('HEALTH_CENTER', 'Health Center'),
        ('OTHER', 'Other'),
    ]

    name = models.CharField(max_length=200)
    type = models.CharField(max_length=20, choices=TYPE_CHOICES, default='HOSPITAL')
    location = models.CharField(max_length=200)
    address = models.TextField(blank=True)
    contact_name = models.CharField(max_length=200, blank=True)
    contact_phone = models.CharField(max_length=30, blank=True)
    contact_email = models.EmailField(blank=True)
    wards = models.JSONField(default=list, blank=True)  # list of ward name strings
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name']
        verbose_name_plural = 'Clinical facilities'

    def __str__(self):
        return f'{self.name} ({self.type})'


class ClinicalAllocation(models.Model):
    """Assigns a student to a clinical posting."""

    STATUS_CHOICES = [
        ('PENDING', 'Pending'),
        ('CONFIRMED', 'Confirmed'),
        ('WITHDRAWN', 'Withdrawn'),
    ]

    posting = models.ForeignKey(
        ClinicalPosting, on_delete=models.CASCADE, related_name='allocations'
    )
    student = models.ForeignKey(
        StudentProfile, on_delete=models.CASCADE, related_name='clinical_allocations'
    )
    student_name = models.CharField(max_length=200, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='PENDING')
    allocated_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='clinical_allocations_made'
    )
    allocated_at = models.DateTimeField(auto_now_add=True)
    notes = models.TextField(blank=True)

    class Meta:
        unique_together = [['posting', 'student']]
        ordering = ['-allocated_at']

    def __str__(self):
        return f'{self.student_name or self.student.student_id} → {self.posting}'


# ─── Clinical Skills ─────────────────────────────────────────────────────────

class ClinicalSkillDefinition(models.Model):
    """Defines a clinical skill that students must demonstrate."""

    name = models.CharField(max_length=200)
    category = models.CharField(max_length=100)
    description = models.TextField(blank=True)
    min_performances = models.IntegerField(default=1)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['category', 'name']

    def __str__(self):
        return f'{self.name} ({self.category})'


class ClinicalSkillLog(models.Model):
    """Records a student's performance of a clinical skill."""

    student = models.ForeignKey(
        StudentProfile, on_delete=models.CASCADE, related_name='skill_logs'
    )
    skill = models.ForeignKey(
        ClinicalSkillDefinition, on_delete=models.CASCADE, related_name='logs'
    )
    posting = models.ForeignKey(
        ClinicalPosting, on_delete=models.CASCADE, related_name='skill_logs'
    )
    date = models.DateField()
    supervisor_name = models.CharField(max_length=200, blank=True)
    notes = models.TextField(blank=True)
    is_signed_off = models.BooleanField(default=False)
    signed_off_by = models.CharField(max_length=128, blank=True)
    signed_off_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-date']

    def __str__(self):
        return f'{self.student.student_id} — {self.skill.name} ({self.date})'


# ─── OSCE ─────────────────────────────────────────────────────────────────────

class OsceStation(models.Model):
    """OSCE examination station definition."""

    name = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    max_score = models.IntegerField(default=100)
    mount_id = models.CharField(max_length=100, blank=True)
    semester_id = models.CharField(max_length=30, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return f'{self.name} (max {self.max_score})'


class OsceScore(models.Model):
    """A student's score on a specific OSCE station."""

    student = models.ForeignKey(
        StudentProfile, on_delete=models.CASCADE, related_name='osce_scores'
    )
    station = models.ForeignKey(
        OsceStation, on_delete=models.CASCADE, related_name='scores'
    )
    score = models.FloatField(default=0)
    max_score = models.IntegerField(default=100)
    examiner_name = models.CharField(max_length=200, blank=True)
    mount_id = models.CharField(max_length=100, blank=True)
    semester_id = models.CharField(max_length=30, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.student.student_id} — {self.station.name}: {self.score}/{self.max_score}'


# ─── Holds ────────────────────────────────────────────────────────────────────

class Hold(models.Model):
    """An active or lifted hold on a student blocking specific actions."""

    TYPE_CHOICES = [
        ('FINANCE', 'Finance'),
        ('ACADEMIC', 'Academic'),
        ('DISCIPLINARY', 'Disciplinary'),
        ('LIBRARY', 'Library'),
        ('OTHER', 'Other'),
    ]

    student = models.ForeignKey(
        StudentProfile, on_delete=models.CASCADE, related_name='holds'
    )
    student_name = models.CharField(max_length=200, blank=True)
    type = models.CharField(max_length=20, choices=TYPE_CHOICES)
    reason = models.TextField()
    blocked_actions = models.JSONField(default=list)  # e.g. ['REGISTRATION', 'TRANSCRIPT']
    placed_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, related_name='holds_placed'
    )
    placed_by_name = models.CharField(max_length=200, blank=True)
    placed_at = models.DateTimeField(auto_now_add=True)
    lifted_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='holds_lifted'
    )
    lifted_by_name = models.CharField(max_length=200, blank=True)
    lifted_at = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['-placed_at']

    def __str__(self):
        status = 'ACTIVE' if self.is_active else 'LIFTED'
        return f'{self.type} hold on {self.student_name or self.student.student_id} ({status})'


# ─── Student Bill Items ──────────────────────────────────────────────────────

class StudentBillItem(models.Model):
    """Individual line item on a student bill."""

    bill = models.ForeignKey(
        StudentBill, on_delete=models.CASCADE, related_name='items'
    )
    student = models.ForeignKey(
        StudentProfile, on_delete=models.CASCADE, related_name='bill_items'
    )
    semester_id = models.CharField(max_length=30, db_index=True)
    fee_item = models.ForeignKey(
        FeeItem, on_delete=models.CASCADE, related_name='bill_items'
    )
    fee_name = models.CharField(max_length=200)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['bill', 'fee_name']

    def __str__(self):
        return f'{self.fee_name} — GHS {self.amount} (Bill #{self.bill_id})'


# ─── Clearance ────────────────────────────────────────────────────────────────

class ClearanceRecord(models.Model):
    """Clearance record for a student — one per student."""

    student = models.OneToOneField(
        StudentProfile, on_delete=models.CASCADE, related_name='clearance_record'
    )
    student_name = models.CharField(max_length=200, blank=True)
    is_fully_cleared = models.BooleanField(default=False)
    initiated_at = models.DateTimeField(auto_now_add=True)
    initiated_by = models.CharField(max_length=128, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-initiated_at']

    def __str__(self):
        status = 'CLEARED' if self.is_fully_cleared else 'PENDING'
        return f'Clearance: {self.student_name or self.student.student_id} ({status})'


class ClearanceItem(models.Model):
    """Individual clearance check for a specific office."""

    OFFICE_CHOICES = [
        ('FINANCE', 'Finance'),
        ('LIBRARY', 'Library'),
        ('REGISTRAR', 'Registrar'),
        ('HOD', 'HOD'),
        ('HOSTEL', 'Hostel'),
    ]

    STATUS_CHOICES = [
        ('PENDING', 'Pending'),
        ('CLEARED', 'Cleared'),
        ('BLOCKED', 'Blocked'),
    ]

    clearance = models.ForeignKey(
        ClearanceRecord, on_delete=models.CASCADE, related_name='items'
    )
    office = models.CharField(max_length=20, choices=OFFICE_CHOICES)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='PENDING')
    cleared_by = models.CharField(max_length=128, blank=True)
    cleared_by_name = models.CharField(max_length=200, blank=True)
    cleared_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True)

    class Meta:
        unique_together = [['clearance', 'office']]
        ordering = ['office']

    def __str__(self):
        return f'{self.office} — {self.status}'


# ─── Graduation ──────────────────────────────────────────────────────────────

class GraduationRecord(models.Model):
    """Graduation record for a student — one per student."""

    AWARD_CHOICES = [
        ('Distinction', 'Distinction'),
        ('Merit', 'Merit'),
        ('Credit', 'Credit'),
        ('Pass', 'Pass'),
    ]

    student = models.OneToOneField(
        StudentProfile, on_delete=models.CASCADE, related_name='graduation_record'
    )
    student_name = models.CharField(max_length=200)
    cgpa = models.FloatField()
    award = models.CharField(max_length=20, choices=AWARD_CHOICES)
    program_name = models.CharField(max_length=200, blank=True)
    graduation_year = models.IntegerField()
    graduation_semester = models.CharField(max_length=10, blank=True)
    graduated_by = models.CharField(max_length=128)
    graduated_at = models.DateTimeField(auto_now_add=True)
    credits_earned = models.IntegerField(null=True, blank=True)

    class Meta:
        ordering = ['-graduation_year']

    def __str__(self):
        return f'{self.student_name} — {self.award} ({self.graduation_year})'


# ─── NMC Records ─────────────────────────────────────────────────────────────

class NmcRecord(models.Model):
    """NMC exam and license record for a student — one per student."""

    EXAM_STATUS_CHOICES = [
        ('NOT_REGISTERED', 'Not Registered'),
        ('REGISTERED', 'Registered'),
        ('PASSED', 'Passed'),
        ('REFERRED', 'Referred'),
        ('FAILED', 'Failed'),
    ]

    student = models.OneToOneField(
        StudentProfile, on_delete=models.CASCADE, related_name='nmc_record'
    )
    student_name = models.CharField(max_length=200)
    programme = models.CharField(max_length=200, blank=True)
    nmc_index_number = models.CharField(max_length=50, blank=True)
    exam_status = models.CharField(max_length=20, choices=EXAM_STATUS_CHOICES, default='NOT_REGISTERED')
    exam_year = models.CharField(max_length=20, blank=True)
    license_number = models.CharField(max_length=50, blank=True)
    license_date = models.DateField(null=True, blank=True)
    notes = models.TextField(blank=True)
    recorded_by = models.CharField(max_length=128)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'NMC: {self.student_name} ({self.exam_status})'


# ─── Audit Logs ──────────────────────────────────────────────────────────────

class AuditLog(models.Model):
    """Immutable audit trail entry."""

    user_id = models.CharField(max_length=128, db_index=True)
    action = models.CharField(max_length=50, db_index=True)
    entity_name = models.CharField(max_length=100, blank=True)
    entity_id = models.CharField(max_length=200, blank=True)
    timestamp = models.DateTimeField(auto_now_add=True, db_index=True)
    old_value = models.JSONField(null=True, blank=True)
    new_value = models.JSONField(null=True, blank=True)
    details = models.TextField(blank=True)

    class Meta:
        ordering = ['-timestamp']

    def __str__(self):
        return f'{self.action} by {self.user_id} on {self.entity_name}/{self.entity_id}'


# ─── GPA Snapshots ───────────────────────────────────────────────────────────

class GpaSnapshot(models.Model):
    """Per-semester GPA snapshot for a student."""

    student = models.ForeignKey(
        StudentProfile, on_delete=models.CASCADE, related_name='gpa_snapshots'
    )
    semester_id = models.CharField(max_length=30, db_index=True)
    academic_year = models.CharField(max_length=20)
    semester = models.CharField(max_length=5)
    semester_gpa = models.FloatField()
    cgpa = models.FloatField()
    credits_attempted = models.IntegerField(default=0)
    timestamp = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [['student', 'semester_id']]
        ordering = ['-semester_id']

    def __str__(self):
        return f'{self.student.student_id} — {self.semester_id}: GPA {self.semester_gpa}, CGPA {self.cgpa}'


# ─── Exam Timetable ──────────────────────────────────────────────────────────

class ExamSlot(models.Model):
    """A single exam timetable slot."""

    course_code = models.CharField(max_length=20, db_index=True)
    course_title = models.CharField(max_length=200)
    mount_id = models.CharField(max_length=100, blank=True)
    date = models.DateField()
    start_time = models.TimeField()
    end_time = models.TimeField()
    venue = models.CharField(max_length=200)
    level = models.IntegerField(null=True, blank=True)
    semester_id = models.CharField(max_length=30, blank=True)
    invigilators = models.JSONField(default=list, blank=True)
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['date', 'start_time']

    def __str__(self):
        return f'{self.course_code} — {self.date} {self.start_time}-{self.end_time}'


# ─── Class Schedule ──────────────────────────────────────────────────────────

class ClassSchedule(models.Model):
    """Weekly class schedule entry for a course."""

    course = models.ForeignKey(
        Course, on_delete=models.CASCADE, related_name='schedules'
    )
    course_code = models.CharField(max_length=20)
    course_title = models.CharField(max_length=200)
    day_of_week = models.CharField(max_length=10)  # 'Monday', 'Tuesday', etc.
    start_time = models.TimeField()
    end_time = models.TimeField()
    venue = models.CharField(max_length=200)
    tutor = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='class_schedules'
    )

    class Meta:
        ordering = ['day_of_week', 'start_time']

    def __str__(self):
        return f'{self.course_code} — {self.day_of_week} {self.start_time}-{self.end_time}'


# ─── Service Requests ────────────────────────────────────────────────────────

class ServiceRequest(models.Model):
    """Student service request (transcript, recommendation, etc.)."""

    TYPE_CHOICES = [
        ('TRANSCRIPT', 'Transcript'),
        ('RECOMMENDATION', 'Recommendation'),
        ('ENGLISH_PROFICIENCY', 'English Proficiency'),
    ]

    STATUS_CHOICES = [
        ('PENDING', 'Pending'),
        ('PROCESSING', 'Processing'),
        ('READY', 'Ready'),
        ('REJECTED', 'Rejected'),
    ]

    student = models.ForeignKey(
        StudentProfile, on_delete=models.CASCADE, related_name='service_requests'
    )
    type = models.CharField(max_length=30, choices=TYPE_CHOICES)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='PENDING')
    date_requested = models.DateTimeField(auto_now_add=True)
    notes = models.TextField(blank=True)
    document_url = models.URLField(max_length=500, blank=True)
    uploaded_at = models.DateTimeField(null=True, blank=True)
    is_alumni_request = models.BooleanField(default=False)

    class Meta:
        ordering = ['-date_requested']

    def __str__(self):
        return f'{self.type} — {self.student.student_id} ({self.status})'


# ─── Announcements ───────────────────────────────────────────────────────────

class Announcement(models.Model):
    """System-wide or targeted announcement."""

    PRIORITY_CHOICES = [
        ('NORMAL', 'Normal'),
        ('HIGH', 'High'),
        ('URGENT', 'Urgent'),
    ]

    AUDIENCE_CHOICES = [
        ('ALL', 'All'),
        ('STUDENTS', 'Students'),
        ('STAFF', 'Staff'),
        ('DEPT', 'Department'),
    ]

    title = models.CharField(max_length=300)
    content = models.TextField()
    author_name = models.CharField(max_length=200)
    author_role = models.CharField(max_length=20)
    date_posted = models.DateTimeField(auto_now_add=True)
    priority = models.CharField(max_length=10, choices=PRIORITY_CHOICES, default='NORMAL')
    audience = models.CharField(max_length=10, choices=AUDIENCE_CHOICES, default='ALL')
    department = models.CharField(max_length=200, blank=True)
    target_department_id = models.CharField(max_length=100, blank=True)
    department_id = models.CharField(max_length=100, blank=True)
    attachment_url = models.URLField(max_length=500, blank=True)

    class Meta:
        ordering = ['-date_posted']

    def __str__(self):
        return f'{self.title} ({self.priority})'

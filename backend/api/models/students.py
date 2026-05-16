"""
UniFlow SIS — Students domain models.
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
    current_programme_year = models.PositiveIntegerField(
        default=1,
        help_text="Student's current year of study. Updated on promotion/demotion."
    )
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

    # Contact
    phone = models.CharField(max_length=30, blank=True)

    # Next of kin
    next_of_kin_name = models.CharField(max_length=200, blank=True)
    next_of_kin_phone = models.CharField(max_length=30, blank=True)
    next_of_kin_relation = models.CharField(max_length=50, blank=True)

    # ── Parity with Firestore Student interface ───────────────────────────────
    # avatarUrl — profile photo shown in TopBar / StudentDirectory
    avatar_url = models.URLField(max_length=500, blank=True)
    # mustChangePassword — force password change on next login (set by admin)
    must_change_password = models.BooleanField(default=False)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        verbose_name = 'Student Profile'
        ordering = ['student_id']

    def __str__(self):
        return f'{self.user.get_full_name() or self.user.username} ({self.student_id})'

    def save(self, *args, **kwargs):
        self.is_deferred = self.academic_standing == 'DEFERRED'
        update_fields = kwargs.get('update_fields')
        if update_fields is not None:
            fields = set(update_fields)
            if 'academic_standing' in fields:
                fields.add('is_deferred')
                kwargs['update_fields'] = list(fields)
        return super().save(*args, **kwargs)

class StudentProgrammeYearHistory(models.Model):
    """
    Maps each AcademicSession to the programme year the student was in
    during that session. Required for correct transcript grouping for
    demoted students who spend multiple sessions in the same year.
    """
    student = models.ForeignKey(StudentProfile, on_delete=models.CASCADE, related_name='programme_year_history')
    academic_session = models.ForeignKey('api.AcademicSession', on_delete=models.CASCADE)
    programme_year = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('student', 'academic_session')
        ordering = ['programme_year', 'academic_session__start_year']

# ─── Course Catalog ───────────────────────────────────────────────────────────


# ─── Onboarding ─────────────────────────────────────────────────────────────

class OnboardingChecklist(models.Model):
    """Tracks student onboarding progress after account creation."""
    student = models.OneToOneField(StudentProfile, on_delete=models.CASCADE, related_name='onboarding')
    password_changed = models.BooleanField(default=False)
    profile_verified = models.BooleanField(default=False)
    documents_uploaded = models.BooleanField(default=False)
    enrollment_confirmed = models.BooleanField(default=False)
    completed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        done = sum([self.password_changed, self.profile_verified,
                     self.documents_uploaded, self.enrollment_confirmed])
        return f'{self.student.student_id} — {done}/4 steps'


# ─── Guardian Portal ────────────────────────────────────────────────────────


# ─── Guardian Portal ────────────────────────────────────────────────────────

class GuardianProfile(models.Model):
    """Parent/guardian with read-only access to linked students."""
    RELATIONSHIP_CHOICES = [
        ('FATHER', 'Father'), ('MOTHER', 'Mother'),
        ('GUARDIAN', 'Guardian'), ('SPONSOR', 'Sponsor'),
        ('OTHER', 'Other'),
    ]
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='guardian_profile')
    firebase_uid = models.CharField(max_length=128, unique=True, db_index=True)
    phone = models.CharField(max_length=30, blank=True)
    relationship = models.CharField(max_length=20, choices=RELATIONSHIP_CHOICES, default='GUARDIAN')
    wards = models.ManyToManyField(StudentProfile, related_name='guardians', blank=True)

    class Meta:
        ordering = ['user__last_name']

    def __str__(self):
        return f'{self.user.get_full_name()} ({self.relationship})'


# ─── Hostel / Accommodation ─────────────────────────────────────────────────


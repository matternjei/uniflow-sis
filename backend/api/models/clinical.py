"""
UniFlow SIS — Clinical domain models.
"""

from django.db import models
from django.contrib.auth.models import User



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
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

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
    student = models.ForeignKey('api.StudentProfile', on_delete=models.CASCADE, related_name='clinical_attendance')
    date = models.DateField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES)
    recorded_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, related_name='recorded_clinical_attendance'
    )
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        unique_together = [['posting', 'student', 'date']]
        ordering = ['-date']

    def __str__(self):
        return f'{self.student.student_id} | {self.posting} | {self.date} ({self.status})'


# ─── Academic Structure ──────────────────────────────────────────────────────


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
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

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
        'api.StudentProfile', on_delete=models.CASCADE, related_name='clinical_allocations'
    )
    student_name = models.CharField(max_length=200, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='PENDING')
    allocated_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='clinical_allocations_made'
    )
    allocated_at = models.DateTimeField(auto_now_add=True)
    notes = models.TextField(blank=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        unique_together = [['posting', 'student']]
        ordering = ['-allocated_at']

    def __str__(self):
        return f'{self.student_name or self.student.student_id} → {self.posting}'


# ─── Clinical Skills ─────────────────────────────────────────────────────────


# ─── Clinical Skills ─────────────────────────────────────────────────────────

class ClinicalSkillDefinition(models.Model):
    """Defines a clinical skill that students must demonstrate."""

    name = models.CharField(max_length=200)
    category = models.CharField(max_length=100)
    description = models.TextField(blank=True)
    min_performances = models.IntegerField(default=1)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['category', 'name']

    def __str__(self):
        return f'{self.name} ({self.category})'



class ClinicalSkillLog(models.Model):
    """Records a student's performance of a clinical skill."""

    student = models.ForeignKey(
        'api.StudentProfile', on_delete=models.CASCADE, related_name='skill_logs'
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
    signed_off_by = models.CharField(max_length=150, blank=True)
    signed_off_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['-date']

    def __str__(self):
        return f'{self.student.student_id} — {self.skill.name} ({self.date})'


# ─── OSCE ─────────────────────────────────────────────────────────────────────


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
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return f'{self.name} (max {self.max_score})'



class OsceScore(models.Model):
    """A student's score on a specific OSCE station."""

    student = models.ForeignKey(
        'api.StudentProfile', on_delete=models.CASCADE, related_name='osce_scores'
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
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        # One row per (student, station). Corrections are done via
        # delete+recreate — preserves an audit trail and prevents
        # silent inflation via duplicate rows.
        # (Codex adversarial finding: critical — fixed.)
        unique_together = [['student', 'station']]
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.student.student_id} — {self.station.name}: {self.score}/{self.max_score}'


# ─── Holds ────────────────────────────────────────────────────────────────────


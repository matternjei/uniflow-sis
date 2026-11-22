"""
UniFlow SIS — System domain models.
"""

from django.db import models
from django.contrib.auth.models import User
from django.utils import timezone
from django.conf import settings


# Historical migrations import these names. Never rename or delete them.
def school_name(): return settings.SCHOOL['NAME']
def school_address(): return settings.SCHOOL['ADDRESS']
def school_contact(): return settings.SCHOOL['CONTACT']
def school_website(): return settings.SCHOOL['WEBSITE']
def school_email(): return settings.SCHOOL['EMAIL']
def school_head(): return settings.SCHOOL['HEAD']



# ─── Audit Logs ──────────────────────────────────────────────────────────────

class AuditLog(models.Model):
    """Immutable audit trail entry."""

    user_id = models.CharField(max_length=150, db_index=True)
    action = models.CharField(max_length=50, db_index=True)
    entity_name = models.CharField(max_length=100, blank=True)
    entity_id = models.CharField(max_length=200, blank=True)
    timestamp = models.DateTimeField(auto_now_add=True, db_index=True)
    old_value = models.JSONField(null=True, blank=True)
    new_value = models.JSONField(null=True, blank=True)
    details = models.TextField(blank=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['-timestamp']
        indexes = [
            models.Index(fields=['entity_name', 'entity_id'], name='idx_audit_entity'),
            models.Index(fields=['user_id', 'timestamp'], name='idx_audit_user_time'),
        ]

    def __str__(self):
        return f'{self.action} by {self.user_id} on {self.entity_name}/{self.entity_id}'


# ─── GPA Snapshots ───────────────────────────────────────────────────────────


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
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['date', 'start_time']

    def __str__(self):
        return f'{self.course_code} — {self.date} {self.start_time}-{self.end_time}'


# ─── Class Schedule ──────────────────────────────────────────────────────────


# ─── Class Schedule ──────────────────────────────────────────────────────────

class ClassSchedule(models.Model):
    """Weekly class schedule entry for a course."""

    course = models.ForeignKey(
        'api.Course', on_delete=models.CASCADE, related_name='schedules'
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
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['day_of_week', 'start_time']

    def __str__(self):
        return f'{self.course_code} — {self.day_of_week} {self.start_time}-{self.end_time}'


# ─── Service Requests ────────────────────────────────────────────────────────


# ─── Feature Flags ──────────────────────────────────────────────────────────

class SystemFeatureFlag(models.Model):
    """System-wide feature flag toggle."""

    key = models.CharField(max_length=100, unique=True, db_index=True)
    enabled = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['key']

    def __str__(self):
        return f'{self.key}: {"ON" if self.enabled else "OFF"}'


class InstitutionSettings(models.Model):
    """Singleton institution details used on official documents."""

    name = models.CharField(max_length=200, default=school_name)
    address = models.CharField(max_length=255, default=school_address)
    contact = models.CharField(max_length=100, default=school_contact)
    website = models.CharField(max_length=150, default=school_website)
    email = models.EmailField(default=school_email)
    head_of_institution = models.CharField(
        max_length=200,
        default=school_head,
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Institution settings'
        verbose_name_plural = 'Institution settings'

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name


# ─── Request Type Config ────────────────────────────────────────────────────


# ─── Request Type Config ────────────────────────────────────────────────────

class RequestTypeConfig(models.Model):
    """Dynamic service request type configuration."""

    name = models.CharField(max_length=100, unique=True)
    label = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    fee = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return f'{self.label} ({"Active" if self.is_active else "Inactive"})'


# ─── Assessment Components (Flexible) ───────────────────────────────────────


# ─── Attendance (Class) ─────────────────────────────────────────────────────

class AttendanceRecord(models.Model):
    """Class attendance record for a student."""

    STATUS_CHOICES = [
        ('PRESENT', 'Present'),
        ('ABSENT', 'Absent'),
        ('LATE', 'Late'),
    ]

    student = models.ForeignKey(
        'api.StudentProfile', on_delete=models.CASCADE, related_name='attendance_records'
    )
    offering = models.ForeignKey(
        'api.CourseOffering', on_delete=models.CASCADE, related_name='attendance_records'
    )
    date = models.DateField()
    status = models.CharField(max_length=10, choices=STATUS_CHOICES)
    recorded_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, related_name='recorded_attendance'
    )
    marked_at = models.DateTimeField(default=timezone.now)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        unique_together = [['student', 'offering', 'date']]
        ordering = ['-date']

    def __str__(self):
        return f'{self.student.student_id} — {self.offering} — {self.date} ({self.status})'


# ─── User Auth Map (Firebase interop) ───────────────────────────────────────


# ─── User Auth Map (Firebase interop) ───────────────────────────────────────

class AttendanceCorrection(models.Model):
    """Immutable correction request for an attendance record."""

    STATUS_CHOICES = [
        ('PENDING', 'Pending'),
        ('APPROVED', 'Approved'),
        ('REJECTED', 'Rejected'),
    ]

    original_attendance = models.ForeignKey(
        AttendanceRecord, on_delete=models.CASCADE, related_name='corrections'
    )
    requested_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, related_name='attendance_correction_requests'
    )
    approved_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='attendance_correction_reviews'
    )
    reason = models.TextField()
    new_status = models.CharField(max_length=10, choices=AttendanceRecord.STATUS_CHOICES)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default='PENDING')
    requested_at = models.DateTimeField(auto_now_add=True)
    approved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-requested_at']

    def __str__(self):
        return (
            f'{self.original_attendance.student.student_id} - '
            f'{self.original_attendance.offering.course.code} '
            f'{self.original_attendance.status}->{self.new_status} ({self.status})'
        )


class UserAuthMap(models.Model):
    """Maps Firebase Auth UID to internal user ID and role (mirrors Firestore user_auth_map).

    `user` (FK) is the canonical Django identity link, populated on first login
    and on cache miss in `authentication.py`. `user_doc_id` is retained for
    legacy Firestore document linkage (joined against StudentProfile/StaffProfile
    `legacy_firestore_id`) and may be blank for users created post-migration.
    """

    firebase_uid = models.CharField(max_length=128, unique=True, db_index=True)
    user_doc_id = models.CharField(max_length=100, db_index=True, blank=True)
    user = models.ForeignKey(
        'auth.User',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='auth_map',
    )
    role = models.CharField(max_length=20)
    email = models.EmailField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['user_doc_id']

    def __str__(self):
        return f'{self.firebase_uid} → {self.user_doc_id} ({self.role})'


class UserPermissionDeny(models.Model):
    """Per-user deny override for inherited UniFlow role-template permissions."""

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='permission_denies',
    )
    permission = models.ForeignKey(
        'auth.Permission',
        on_delete=models.CASCADE,
        related_name='user_denies',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [['user', 'permission']]
        indexes = [
            models.Index(fields=['user', 'permission'], name='idx_user_perm_deny'),
        ]

    def __str__(self):
        return f'{self.user_id} denies {self.permission.codename}'


# ─── Staff Profile ──────────────────────────────────────────────────────────


# ─── Staff Profile ──────────────────────────────────────────────────────────

class StaffProfile(models.Model):
    """Profile for non-student users (tutors, HODs, admins)."""

    ROLE_CHOICES = [
        ('TUTOR', 'Tutor'),
        ('HOD', 'Head of Department'),
        ('PRINCIPAL', 'Principal'),
        ('ADMIN', 'Administrator'),
    ]
    SEX_CHOICES = [
        ('MALE', 'Male'),
        ('FEMALE', 'Female'),
    ]

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='staff_profile')
    firebase_uid = models.CharField(max_length=128, unique=True, db_index=True)
    role = models.CharField(max_length=20, choices=ROLE_CHOICES)
    department = models.CharField(max_length=100, blank=True)
    program = models.CharField(max_length=100, blank=True)
    sex = models.CharField(max_length=10, choices=SEX_CHOICES, blank=True)
    avatar_url = models.URLField(max_length=500, blank=True)
    must_change_password = models.BooleanField(default=False)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['user__username']

    def __str__(self):
        return f'{self.user.get_full_name() or self.user.username} ({self.role})'


# ─── Early Warning ───────────────────────────────────────────────────────────


# ─── Early Warning ───────────────────────────────────────────────────────────

class EarlyWarningConfig(models.Model):
    """Singleton config for early warning thresholds."""
    gpa_warning = models.FloatField(default=2.0)
    gpa_critical = models.FloatField(default=1.5)
    attendance_warning = models.IntegerField(default=3)
    attendance_critical = models.IntegerField(default=5)
    updated_at = models.DateTimeField(auto_now=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        db_table = 'api_earlywarningconfig'



class EarlyWarningIntervention(models.Model):
    """Intervention record for at-risk students."""
    student = models.ForeignKey('api.StudentProfile', on_delete=models.CASCADE, related_name='interventions')
    intervention_type = models.CharField(max_length=50)  # e.g. 'academic_warning', 'attendance_warning', 'meeting', 'referral', 'custom'
    description = models.TextField(blank=True, default='')
    notes = models.TextField(blank=True, default='')
    status = models.CharField(max_length=30, default='open')  # open, resolved, escalated
    created_by = models.CharField(max_length=255, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        db_table = 'api_earlywarningintervention'
        ordering = ['-created_at']


# ─── Onboarding ─────────────────────────────────────────────────────────────


# ─── Hostel / Accommodation ─────────────────────────────────────────────────

class Hostel(models.Model):
    """A hostel/hall of residence."""
    GENDER_CHOICES = [('MALE', 'Male'), ('FEMALE', 'Female'), ('MIXED', 'Mixed')]

    name = models.CharField(max_length=200)
    code = models.CharField(max_length=20, unique=True, db_index=True)
    gender = models.CharField(max_length=10, choices=GENDER_CHOICES, default='MIXED')
    capacity = models.IntegerField(default=0)
    address = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return f'{self.name} ({self.code})'



class Room(models.Model):
    """A room within a hostel."""
    ROOM_TYPE_CHOICES = [
        ('SINGLE', 'Single'), ('DOUBLE', 'Double'),
        ('DORMITORY', 'Dormitory'),
    ]
    hostel = models.ForeignKey(Hostel, on_delete=models.CASCADE, related_name='rooms')
    room_number = models.CharField(max_length=20)
    floor = models.IntegerField(default=0)
    capacity = models.IntegerField(default=2)
    room_type = models.CharField(max_length=20, choices=ROOM_TYPE_CHOICES, default='DOUBLE')
    is_available = models.BooleanField(default=True)

    class Meta:
        unique_together = [['hostel', 'room_number']]
        ordering = ['hostel', 'floor', 'room_number']

    def __str__(self):
        return f'{self.hostel.code} — Room {self.room_number}'



class RoomAllocation(models.Model):
    """Student room assignment for a semester."""
    STATUS_CHOICES = [
        ('ACTIVE', 'Active'), ('CHECKED_OUT', 'Checked Out'),
        ('TRANSFERRED', 'Transferred'),
    ]
    student = models.ForeignKey('api.StudentProfile', on_delete=models.CASCADE, related_name='room_allocations')
    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name='allocations')
    semester_id = models.CharField(max_length=30)
    check_in_date = models.DateField(null=True, blank=True)
    check_out_date = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='ACTIVE')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [['student', 'semester_id']]
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.student.student_id} → {self.room}'


# ─── SMS Log ────────────────────────────────────────────────────────────────


# ─── Background Job Log ─────────────────────────────────────────────────────

class JobRunLog(models.Model):
    """Log of scheduled management command runs."""
    STATUS_CHOICES = [
        ('RUNNING', 'Running'), ('SUCCESS', 'Success'), ('FAILED', 'Failed'),
    ]
    command_name = models.CharField(max_length=100)
    started_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='RUNNING')
    records_affected = models.IntegerField(default=0)
    output = models.TextField(blank=True)

    class Meta:
        ordering = ['-started_at']

    def __str__(self):
        return f'{self.command_name} — {self.status} ({self.started_at:%Y-%m-%d %H:%M})'

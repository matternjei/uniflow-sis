"""
UniFlow SIS — Governance domain models.
"""

from django.db import models
from django.contrib.auth.models import User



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
        'api.StudentProfile', on_delete=models.CASCADE, related_name='holds'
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
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['-placed_at']
        indexes = [
            models.Index(fields=['student', 'is_active'], name='idx_hold_student_active'),
        ]

    def __str__(self):
        status = 'ACTIVE' if self.is_active else 'LIFTED'
        return f'{self.type} hold on {self.student_name or self.student.student_id} ({status})'


# ─── Student Bill Items ──────────────────────────────────────────────────────


# ─── Clearance ────────────────────────────────────────────────────────────────

class ClearanceRecord(models.Model):
    """Clearance record for a student — one per student."""

    student = models.OneToOneField(
        'api.StudentProfile', on_delete=models.CASCADE, related_name='clearance_record'
    )
    student_name = models.CharField(max_length=200, blank=True)
    is_fully_cleared = models.BooleanField(default=False)
    initiated_at = models.DateTimeField(auto_now_add=True)
    initiated_by = models.CharField(max_length=150, blank=True)
    updated_at = models.DateTimeField(auto_now=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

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
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        unique_together = [['clearance', 'office']]
        ordering = ['office']

    def __str__(self):
        return f'{self.office} — {self.status}'


# ─── Graduation ──────────────────────────────────────────────────────────────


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
        'api.StudentProfile', on_delete=models.CASCADE, related_name='graduation_record'
    )
    student_name = models.CharField(max_length=200)
    cgpa = models.FloatField()
    award = models.CharField(max_length=20, choices=AWARD_CHOICES)
    program_name = models.CharField(max_length=200, blank=True)
    graduation_year = models.IntegerField()
    graduation_semester = models.CharField(max_length=10, blank=True)
    graduated_by = models.CharField(max_length=150)
    graduated_at = models.DateTimeField(auto_now_add=True)
    credits_earned = models.IntegerField(null=True, blank=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['-graduation_year']

    def __str__(self):
        return f'{self.student_name} — {self.award} ({self.graduation_year})'


# ─── NMC Records ─────────────────────────────────────────────────────────────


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
        'api.StudentProfile', on_delete=models.CASCADE, related_name='nmc_record'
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
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'NMC: {self.student_name} ({self.exam_status})'


# ─── GDPR / Privacy ─────────────────────────────────────────────────────────

class PrivacyConsent(models.Model):
    """Records when a user grants or revokes consent for data processing."""

    CONSENT_TYPE_CHOICES = [
        ('DATA_PROCESSING', 'Data Processing'),
        ('MARKETING', 'Marketing'),
        ('ANALYTICS', 'Analytics'),
        ('THIRD_PARTY', 'Third Party Sharing'),
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='privacy_consents')
    consent_type = models.CharField(max_length=30, choices=CONSENT_TYPE_CHOICES)
    granted = models.BooleanField(default=True)
    granted_at = models.DateTimeField(auto_now_add=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)

    class Meta:
        ordering = ['-granted_at']
        indexes = [
            models.Index(fields=['user', 'consent_type'], name='idx_consent_user_type'),
        ]

    def __str__(self):
        status = 'GRANTED' if self.granted else 'REVOKED'
        return f'{self.user.username} — {self.consent_type} ({status})'


class DataExportRequest(models.Model):
    """Tracks GDPR data-export (Subject Access Request) lifecycle."""

    STATUS_CHOICES = [
        ('PENDING', 'Pending'),
        ('PROCESSING', 'Processing'),
        ('READY', 'Ready'),
        ('DOWNLOADED', 'Downloaded'),
        ('EXPIRED', 'Expired'),
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='data_export_requests')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='PENDING')
    file_path = models.CharField(max_length=500, blank=True)
    requested_at = models.DateTimeField(auto_now_add=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    expires_at = models.DateTimeField(null=True, blank=True)
    download_count = models.IntegerField(default=0)

    class Meta:
        ordering = ['-requested_at']

    def __str__(self):
        return f'Export {self.pk} — {self.user.username} ({self.status})'


# ─── Audit Logs ──────────────────────────────────────────────────────────────


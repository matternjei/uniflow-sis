"""
UniFlow SIS — Notifications domain models.
"""

from django.db import models
from django.contrib.auth.models import User



# ─── Service Requests ────────────────────────────────────────────────────────

class ServiceRequest(models.Model):
    """Student service request (transcript, recommendation, etc.)."""

    TYPE_CHOICES = [
        ('INTERNATIONAL_TRANSCRIPT', 'International Transcript'),
        ('LOCAL_TRANSCRIPT', 'Local Transcript'),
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
        'api.StudentProfile', on_delete=models.CASCADE, related_name='service_requests'
    )
    type = models.CharField(max_length=30, choices=TYPE_CHOICES)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='PENDING')
    date_requested = models.DateTimeField(auto_now_add=True)
    notes = models.TextField(blank=True)
    rejection_reason = models.TextField(blank=True)
    document_url = models.URLField(max_length=500, blank=True)
    uploaded_at = models.DateTimeField(null=True, blank=True)
    is_alumni_request = models.BooleanField(default=False)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['-date_requested']
        constraints = [
            models.UniqueConstraint(
                fields=['student', 'type'],
                condition=models.Q(status__in=['PENDING', 'PROCESSING']),
                name='uniq_active_service_request_type',
            ),
        ]

    def __str__(self):
        return f'{self.type} — {self.student.student_id} ({self.status})'


# ─── Announcements ───────────────────────────────────────────────────────────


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
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['-date_posted']

    def __str__(self):
        return f'{self.title} ({self.priority})'


# ─── Notifications ──────────────────────────────────────────────────────────


# ─── Notifications ──────────────────────────────────────────────────────────

class AppNotification(models.Model):
    """In-app notification for a user."""

    TYPE_CHOICES = [
        ('RESULT', 'Result'),
        ('ANNOUNCEMENT', 'Announcement'),
        ('POSTING', 'Posting'),
        ('SYSTEM', 'System'),
    ]

    user_id = models.CharField(max_length=128, db_index=True)
    title = models.CharField(max_length=300)
    message = models.TextField()
    type = models.CharField(max_length=20, choices=TYPE_CHOICES, default='SYSTEM')
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    link_to = models.CharField(max_length=200, blank=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.type}: {self.title} → {self.user_id}'


# ─── Tutor Assessment ───────────────────────────────────────────────────────


# ─── SMS Log ────────────────────────────────────────────────────────────────

class SmsLog(models.Model):
    """Log of all SMS messages sent via the SMS gateway."""
    STATUS_CHOICES = [
        ('PENDING', 'Pending'), ('SENT', 'Sent'),
        ('DELIVERED', 'Delivered'), ('FAILED', 'Failed'),
    ]
    recipient = models.CharField(max_length=30)
    message = models.TextField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='PENDING')
    provider_ref = models.CharField(max_length=200, blank=True)
    error_message = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'SMS to {self.recipient} — {self.status}'


# ─── Calendar Events ────────────────────────────────────────────────────────


# ─── Calendar Events ────────────────────────────────────────────────────────

class CalendarEvent(models.Model):
    """Academic calendar event with optional auto-action trigger."""
    EVENT_TYPE_CHOICES = [
        ('REGISTRATION_OPEN', 'Registration Open'),
        ('REGISTRATION_CLOSE', 'Registration Close'),
        ('FEE_DEADLINE', 'Fee Deadline'),
        ('EXAM_START', 'Exam Start'),
        ('EXAM_END', 'Exam End'),
        ('SEMESTER_START', 'Semester Start'),
        ('SEMESTER_END', 'Semester End'),
        ('RESULTS_DEADLINE', 'Results Deadline'),
        ('CUSTOM', 'Custom'),
    ]
    ACTION_CHOICES = [
        ('', 'None'),
        ('close_registration', 'Close Registration'),
        ('generate_bills', 'Generate Bills'),
        ('lock_results', 'Lock Result Entry'),
    ]
    academic_config = models.ForeignKey(
        'api.AcademicConfig', on_delete=models.CASCADE, related_name='events',
        null=True, blank=True,
    )
    title = models.CharField(max_length=200)
    event_type = models.CharField(max_length=30, choices=EVENT_TYPE_CHOICES, default='CUSTOM')
    date = models.DateField()
    auto_action = models.CharField(max_length=30, choices=ACTION_CHOICES, blank=True, default='')
    executed = models.BooleanField(default=False)
    executed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['date']

    def __str__(self):
        status = ' [DONE]' if self.executed else ''
        return f'{self.date} — {self.title}{status}'


# ─── Background Job Log ─────────────────────────────────────────────────────


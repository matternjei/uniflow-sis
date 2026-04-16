"""Lightweight, non-business-logic signals only (Phase 2 — Rule 1).

Business logic around AcademicResult (grade computation, attempt tracking,
GPA recompute, notification email) lives in the service layer:
  • api/services/result_service.py  — publish flow
  • api/services/grade_service.py   — weighted score / grade lookup
  • api/services/gpa_service.py     — GPA/CGPA recompute + snapshot
  • api/services/email_service.py   — queued email notifications

This module is retained for identity/group sync only; do not add business
logic here.
"""

from django.db.models.signals import post_save
from django.dispatch import receiver

ROLE_TO_GROUP = {
    'ADMIN': 'Admin',
    'HOD': 'HOD',
    'TUTOR': 'Tutor',
}


@receiver(post_save, sender='api.StaffProfile')
def sync_staff_role_to_group(sender, instance, **kwargs):
    """When a StaffProfile is saved, ensure the user belongs to the matching Django Group."""
    from django.contrib.auth.models import Group

    group_name = ROLE_TO_GROUP.get(instance.role)
    if not group_name:
        return
    group, _ = Group.objects.get_or_create(name=group_name)
    instance.user.groups.set([group])

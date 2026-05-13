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
    'PRINCIPAL': 'Principal',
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


@receiver(post_save, sender='api.StaffProfile')
def sync_staff_role_to_user_auth_map(sender, instance, **kwargs):
    """Mirror StaffProfile.role into UserAuthMap.role on every save.

    UserAuthMap is the cache consulted by FirebaseAuthentication on every
    request. If an admin promotes/demotes a staff member via StaffProfile
    (or via the default DRF PATCH on /staff-profiles/<pk>/) without also
    touching UserAuthMap, the cached role stays stale and the two sources
    drift. This receiver keeps them aligned — same pattern as
    sync_staff_role_to_group above, just targeting a different cache.
    """
    from api.models import UserAuthMap

    new_role = (instance.role or '').upper()
    if not new_role:
        return
    UserAuthMap.objects.filter(user=instance.user).update(role=new_role)

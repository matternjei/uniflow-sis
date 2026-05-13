"""
UniFlow SIS — Shared permission classes.
"""

from __future__ import annotations

from rest_framework.permissions import BasePermission
from api.models import StudentProfile


def _in_group(user, *group_names) -> bool:
    """Check if user belongs to any of the given groups."""
    return user.groups.filter(name__in=group_names).exists()


class IsAdminGroup(BasePermission):
    """Full access: Admin group only."""

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and _in_group(request.user, 'Admin')
        )



class IsStaffRole(BasePermission):
    """Access for HOD, Registrar, Tutor, and Admin (is_staff=True)."""

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.is_staff
        )



class IsAdminOrHOD(BasePermission):
    """Write access for Admin and HOD groups."""

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and _in_group(request.user, 'Admin', 'HOD')
        )


class IsAdminOrPrincipal(BasePermission):
    """Write access for Admin and Principal groups."""

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and _in_group(request.user, 'Admin', 'Principal')
        )



class IsAdminOrHODOrRegistrar(BasePermission):
    """Write access for Admin, HOD, and Registrar groups."""

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and _in_group(request.user, 'Admin', 'HOD', 'Registrar')
        )



class IsAdminOrReadOnly(BasePermission):
    """Admin for writes; any authenticated user for safe (GET/HEAD/OPTIONS)."""

    def has_permission(self, request, view):
        if not (request.user and request.user.is_authenticated):
            return False
        if request.method in ('GET', 'HEAD', 'OPTIONS'):
            return True
        return _in_group(request.user, 'Admin')


class IsOwnerOrStaff(BasePermission):
    """
    Object-level: staff may access any record; students only their own.
    Assumes the object has a `firebase_uid` attribute (StudentProfile)
    or a `student.firebase_uid` attribute (related models).
    """

    def has_object_permission(self, request, view, obj):
        if not request.user or not request.user.is_authenticated:
            return False
        if _in_group(request.user, 'Admin', 'HOD', 'Principal', 'Registrar', 'Tutor'):
            return True
        # StudentProfile
        uid = getattr(obj, 'firebase_uid', None)
        if uid is None:
            student = getattr(obj, 'student', None)
            uid = getattr(student, 'firebase_uid', None)
        return uid == request.user.username


# ─── Queryset helpers ─────────────────────────────────────────────────────────

def _student_profile_for_user(user) -> StudentProfile | None:
    """Return the StudentProfile whose firebase_uid matches the Django username."""
    try:
        return StudentProfile.objects.get(firebase_uid=user.username)
    except StudentProfile.DoesNotExist:
        return None


# ─── ViewSets ─────────────────────────────────────────────────────────────────



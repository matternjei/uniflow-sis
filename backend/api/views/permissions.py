"""
UniFlow SIS — Shared permission classes.
"""

from __future__ import annotations

from django.contrib.auth.models import Permission
from django.contrib.contenttypes.models import ContentType
from rest_framework.permissions import BasePermission
from api.models import StudentProfile, UserPermissionDeny


def _in_group(user, *group_names) -> bool:
    """Check if user belongs to any of the given groups."""
    return user.groups.filter(name__in=group_names).exists()


def _uniflow_content_type() -> ContentType | None:
    return ContentType.objects.filter(
        app_label='api',
        model='uniflow_permission',
    ).first()


def effective_uniflow_permission_codenames(user) -> list[str]:
    if not user or not user.is_authenticated:
        return []
    content_type = _uniflow_content_type()
    if not content_type:
        return []

    group_permissions = Permission.objects.filter(
        content_type=content_type,
        group__user=user,
    ).values_list('codename', flat=True)
    user_grants = user.user_permissions.filter(
        content_type=content_type,
    ).values_list('codename', flat=True)
    user_denies = UserPermissionDeny.objects.filter(
        user=user,
        permission__content_type=content_type,
    ).values_list('permission__codename', flat=True)

    return sorted((set(group_permissions) | set(user_grants)) - set(user_denies))


def user_has_uniflow_permission(user, codename: str) -> bool:
    if not user or not user.is_authenticated:
        return False
    if _in_group(user, 'Admin'):
        return True
    return codename in effective_uniflow_permission_codenames(user)


class HasUniFlowPermission(BasePermission):
    """Additional codename gate backed by the privileges page permission data."""

    required_codename: str | None = None

    def __init__(self, codename: str | None = None):
        if codename is not None:
            self.required_codename = codename

    def has_permission(self, request, view):
        return bool(
            self.required_codename
            and user_has_uniflow_permission(request.user, self.required_codename)
        )


def require_uniflow_permission(codename: str):
    class RequiredUniFlowPermission(HasUniFlowPermission):
        required_codename = codename

    RequiredUniFlowPermission.__name__ = f'HasUniFlowPermission_{codename.replace(".", "_")}'
    return RequiredUniFlowPermission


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


class IsAdminOrHODOrTutor(BasePermission):
    """Write access for Admin, HOD, and Tutor groups."""

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and _in_group(request.user, 'Admin', 'HOD', 'Tutor')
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



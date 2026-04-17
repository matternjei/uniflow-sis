"""
UniFlow SIS — Notifications domain views.
"""

from rest_framework import viewsets, status, filters
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from django.db.models import Q, Count, Sum, Avg
from django.contrib.auth.models import User, Group, Permission
from django.contrib.contenttypes.models import ContentType

from api.models import *  # noqa: F403
from api.serializers import *  # noqa: F403
from .permissions import IsAdminGroup, IsStaffRole, IsAdminOrHOD, IsAdminOrHODOrRegistrar, IsAdminOrReadOnly, IsOwnerOrStaff, _in_group, _student_profile_for_user



class ServiceRequestViewSet(viewsets.ModelViewSet):
    serializer_class = ServiceRequestSerializer

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar'):
            return ServiceRequest.objects.select_related('student').all()
        profile = _student_profile_for_user(user)
        if not profile:
            return ServiceRequest.objects.none()
        return ServiceRequest.objects.filter(student=profile).select_related('student')

    def get_permissions(self):
        if self.action in ('list', 'retrieve', 'create'):
            return [IsAuthenticated()]
        return [IsAdminOrHODOrRegistrar()]



class AnnouncementViewSet(viewsets.ModelViewSet):
    queryset = Announcement.objects.all().order_by('-date_posted')
    serializer_class = AnnouncementSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsStaffRole()]


# ─── Phase 1A: Migration — New ViewSets ─────────────────────────────────────


# ─── Phase 1A: Migration — New ViewSets ─────────────────────────────────────

class AppNotificationViewSet(viewsets.ModelViewSet):
    """In-app notifications. Students see own; staff see all."""
    serializer_class = AppNotificationSerializer

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar'):
            return AppNotification.objects.all().order_by('-created_at')
        # For students/tutors: filter by their Firebase UID
        return AppNotification.objects.filter(user_id=user.username).order_by('-created_at')

    def get_permissions(self):
        if self.action in ('list', 'retrieve', 'partial_update'):
            return [IsAuthenticated()]
        return [IsStaffRole()]

    @action(detail=False, methods=['post'])
    def mark_all_read(self, request):
        """Mark all notifications as read for the current user."""
        count = AppNotification.objects.filter(
            user_id=request.user.username, is_read=False
        ).update(is_read=True)
        return Response({'marked': count})



# ─── SMS Log ─────────────────────────────────────────────────────────────────

class SmsLogViewSet(viewsets.ReadOnlyModelViewSet):
    """Read-only SMS delivery log."""
    serializer_class = SmsLogSerializer
    queryset = SmsLog.objects.all()
    permission_classes = [IsStaffRole]


# ─── Calendar Events ─────────────────────────────────────────────────────────


# ─── Calendar Events ─────────────────────────────────────────────────────────

class CalendarEventViewSet(viewsets.ModelViewSet):
    """Academic calendar events with optional auto-actions."""
    serializer_class = CalendarEventSerializer
    queryset = CalendarEvent.objects.select_related('academic_config').all()
    permission_classes = [IsAdminOrReadOnly]
    filter_backends = [filters.OrderingFilter]
    ordering_fields = ['date']


# ─── Job Run Log ─────────────────────────────────────────────────────────────


"""
UniFlow SIS — Notifications domain views.
"""

from rest_framework import viewsets, status, filters
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from django.db.models import Q, Count, Sum, Avg
from django.contrib.auth.models import User, Group, Permission
from django.contrib.contenttypes.models import ContentType

from api.models import *  # noqa: F403
from api.serializers import *  # noqa: F403
from .permissions import HasUniFlowPermission, IsAdminGroup, IsStaffRole, IsAdminOrHOD, IsAdminOrHODOrTutor, IsAdminOrHODOrRegistrar, IsAdminOrReadOnly, IsOwnerOrStaff, require_uniflow_permission, _in_group, _student_profile_for_user



class ServiceRequestViewSet(viewsets.ModelViewSet):
    serializer_class = ServiceRequestSerializer

    def get_queryset(self):
        user = self.request.user
        base = ServiceRequest.objects.select_related('student', 'student__user')
        if _in_group(user, 'Admin', 'Registrar'):
            return base.all()
        if _in_group(user, 'HOD'):
            staff = StaffProfile.objects.filter(user=user).first()
            department = (staff.department if staff else '').strip()
            if not department:
                return ServiceRequest.objects.none()
            return base.filter(student__department__iexact=department)
        profile = _student_profile_for_user(user)
        if not profile:
            return ServiceRequest.objects.none()
        return base.filter(student=profile)

    def get_permissions(self):
        if self.action in ('list', 'retrieve', 'create'):
            return [IsAuthenticated()]
        return [IsAdminOrHODOrRegistrar()]

    def perform_create(self, serializer):
        """Student is ALWAYS stamped from the authenticated caller so students
        cannot file transcript/recommendation requests on another student's
        behalf. Staff (Admin/HOD/Registrar) may set `student_id` via the URL
        /staff-create/ action — not via the generic POST endpoint."""
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar'):
            # Staff route: require client-supplied student PK.
            student_pk = self.request.data.get('student')
            if not student_pk:
                raise PermissionDenied(
                    'Staff must provide `student` when creating on behalf of a student.'
                )
            try:
                student = StudentProfile.objects.get(pk=student_pk)
            except StudentProfile.DoesNotExist:
                raise PermissionDenied('Student not found.')
            serializer.save(student=student)
            return
        profile = _student_profile_for_user(user)
        if not profile:
            raise PermissionDenied(
                'Only students with a profile may file service requests.'
            )
        serializer.save(student=profile)



class AnnouncementViewSet(viewsets.ModelViewSet):
    queryset = Announcement.objects.all().order_by('-date_posted')
    serializer_class = AnnouncementSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('communications.create_announcements'), IsAdminOrHODOrTutor()]

    def _resolve_author_role(self, user) -> str:
        for group in ('Admin', 'HOD', 'Registrar', 'Tutor'):
            if _in_group(user, group):
                return group.upper()
        return 'STAFF'

    def perform_create(self, serializer):
        user = self.request.user
        role = self._resolve_author_role(user)
        # Only Admin/HOD may broadcast URGENT or target ALL/STAFF/STUDENTS.
        # Tutors/Registrars are limited to DEPT audience and non-URGENT priority.
        audience = serializer.validated_data.get('audience', 'ALL')
        priority = serializer.validated_data.get('priority', 'NORMAL')
        if not _in_group(user, 'Admin', 'HOD'):
            if audience != 'DEPT':
                raise PermissionDenied(
                    'Only Admin/HOD may post to audience other than DEPT.'
                )
            if priority == 'URGENT':
                raise PermissionDenied(
                    'Only Admin/HOD may post URGENT announcements.'
                )
        serializer.save(
            author_name=user.get_full_name() or user.username,
            author_role=role,
        )

    def perform_update(self, serializer):
        # Reuse the same impersonation + audience/priority guard on edits.
        self.perform_create(serializer)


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
    """Read-only SMS delivery log. Restricted to Admin/HOD because log rows
    contain recipient phone numbers and may embed PII (grades, fees) in the
    message body — tutors must not enumerate them."""
    serializer_class = SmsLogSerializer
    queryset = SmsLog.objects.all()
    permission_classes = [require_uniflow_permission('communications.view_sms_logs'), IsAdminOrHOD]


# ─── Calendar Events ─────────────────────────────────────────────────────────


# ─── Calendar Events ─────────────────────────────────────────────────────────

class CalendarEventViewSet(viewsets.ModelViewSet):
    """Academic calendar events with optional auto-actions."""
    serializer_class = CalendarEventSerializer
    queryset = CalendarEvent.objects.select_related('academic_config').all()
    filter_backends = [filters.OrderingFilter]
    ordering_fields = ['date']

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('communications.manage_calendar'), IsAdminGroup()]


# ─── Job Run Log ─────────────────────────────────────────────────────────────


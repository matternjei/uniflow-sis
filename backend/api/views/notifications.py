"""
UniFlow SIS — Notifications domain views.
"""

from rest_framework import viewsets, status, filters
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from django.db.models import Q, Count, Sum, Avg
from django.contrib.auth.models import User, Group, Permission
from django.contrib.contenttypes.models import ContentType

from api.models import *  # noqa: F403
from api.serializers import *  # noqa: F403
from .permissions import HasUniFlowPermission, IsAdminGroup, IsStaffRole, IsAdminOrHOD, IsAdminOrHODOrTutor, IsAdminOrHODOrRegistrar, IsAdminOrReadOnly, IsOwnerOrStaff, require_uniflow_permission, _in_group, _student_profile_for_user



class ServiceRequestViewSet(viewsets.ModelViewSet):
    serializer_class = ServiceRequestSerializer
    ACTIVE_REQUEST_STATUSES = ('PENDING', 'PROCESSING')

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

    def _resolve_student_from_payload(self):
        raw_student = (
            self.request.data.get('student')
            or self.request.data.get('student_id')
            or self.request.data.get('studentId')
        )
        if not raw_student:
            raise PermissionDenied(
                'Staff must provide `student` when creating on behalf of a student.'
            )
        query = Q(student_id=str(raw_student)) | Q(firebase_uid=str(raw_student))
        if str(raw_student).isdigit():
            query |= Q(pk=int(raw_student))
        student = StudentProfile.objects.filter(query).first()
        if not student:
            raise PermissionDenied('Student not found.')
        return student

    def _check_duplicate_active_request(self, student, request_type):
        if ServiceRequest.objects.filter(
            student=student,
            type=request_type,
            status__in=self.ACTIVE_REQUEST_STATUSES,
        ).exists():
            label = self._request_type_label(request_type)
            raise ValidationError({
                'type': (
                    f'An active {label} request already exists. '
                    'Wait until it is processed or closed before creating another.'
                )
            })

    def _request_type_label(self, request_type):
        configured = RequestTypeConfig.objects.filter(name=request_type).values_list('label', flat=True).first()
        if configured:
            return configured
        labels = dict(ServiceRequest.TYPE_CHOICES)
        return labels.get(request_type, str(request_type).replace('_', ' ').title())

    def _notify_rejection(self, instance):
        reason = (instance.rejection_reason or '').strip()
        if not reason:
            return
        user_id = (
            instance.student.user.username
            if instance.student and instance.student.user
            else instance.student.student_id
        )
        request_label = self._request_type_label(instance.type)
        AppNotification.objects.create(
            user_id=user_id,
            title='Request rejected',
            message=f'Your {request_label} request was rejected. Reason: {reason}',
            type='SYSTEM',
            link_to='/requests',
        )

    def perform_create(self, serializer):
        """Student is ALWAYS stamped from the authenticated caller so students
        cannot file transcript/recommendation requests on another student's
        behalf. Staff (Admin/HOD/Registrar) may set `student_id` via the URL
        /staff-create/ action — not via the generic POST endpoint."""
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar'):
            student = self._resolve_student_from_payload()
            self._check_duplicate_active_request(student, serializer.validated_data.get('type'))
            serializer.save(student=student)
            return
        profile = _student_profile_for_user(user)
        if not profile:
            raise PermissionDenied(
                'Only students with a profile may file service requests.'
            )
        self._check_duplicate_active_request(profile, serializer.validated_data.get('type'))
        serializer.save(student=profile)

    def perform_update(self, serializer):
        old_status = serializer.instance.status
        instance = serializer.save()
        if old_status != 'REJECTED' and instance.status == 'REJECTED':
            self._notify_rejection(instance)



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


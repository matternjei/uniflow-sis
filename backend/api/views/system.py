"""
UniFlow SIS — System domain views.
"""
from django.conf import settings as school_settings


from collections import defaultdict

from api.services.account_service import bulk_accounts, destroy_account
from drf_spectacular.utils import extend_schema
from api.serializers.accounts import BulkAccountRequestSerializer, BulkAccountResponseSerializer, DeleteAccountResponseSerializer
from rest_framework import viewsets, status, filters
from django.http import JsonResponse
from rest_framework.decorators import action, api_view, permission_classes, throttle_classes
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from rest_framework.throttling import AnonRateThrottle, SimpleRateThrottle
from django.db.models import Count, Q
from django.db import connections, transaction
from django.contrib.auth.models import User, Group, Permission
from django.contrib.contenttypes.models import ContentType
from django.utils import timezone


class ResolveEmailThrottle(AnonRateThrottle):
    """Per-IP throttle dedicated to /auth/resolve-email/.

    The endpoint is AllowAny by necessity (used before login), but a distinct
    200 vs 404 response makes it a natural enumeration oracle. Rate-limiting
    per IP to the 'resolve-email' scope defined in settings keeps it usable
    for humans and expensive for bots.
    """

    scope = 'resolve-email'


class LocalLoginThrottle(SimpleRateThrottle):
    """Throttle local password login by caller IP plus attempted identifier."""

    scope = 'local-login'

    def get_cache_key(self, request, view):
        import hashlib

        try:
            identifier = (request.data.get('identifier') or '').strip().casefold()
        except Exception:
            identifier = ''
        if not identifier:
            identifier = 'missing'
        digest = hashlib.sha256(identifier.encode('utf-8')).hexdigest()[:24]
        return self.cache_format % {
            'scope': self.scope,
            'ident': f'{self.get_ident(request)}:{digest}',
        }

from api.models import *  # noqa: F403
from api.serializers import *  # noqa: F403
from .permissions import HasUniFlowPermission, IsAdminGroup, IsStaffRole, IsAdminOrHOD, IsAdminOrHODOrTutor, IsAdminOrHODOrRegistrar, IsAdminOrReadOnly, IsOwnerOrStaff, effective_uniflow_permission_codenames, require_uniflow_permission, user_has_uniflow_permission, _in_group, _student_profile_for_user
from api.services.resit_scope import resolve_hod_scope


def _system_integrity_report():
    course_codes = set(Course.objects.values_list('code', flat=True))
    student_uids = set(StudentProfile.objects.values_list('firebase_uid', flat=True))
    staff_uids = set(StaffProfile.objects.values_list('firebase_uid', flat=True))
    profile_uids = student_uids | staff_uids
    auth_uids = set(UserAuthMap.objects.values_list('firebase_uid', flat=True))

    orphaned_results = []
    orphaned_result_ids = []
    for result in AcademicResult.objects.select_related('student').order_by('student__student_id', 'course_code'):
        if result.course_code not in course_codes:
            label = f'{result.student.student_id}:{result.course_code}:{result.semester_id or "NO_SEMESTER"}'
            orphaned_results.append(label)
            orphaned_result_ids.append(result.id)

    invalid_registrations = []
    for registration in CourseRegistration.objects.select_related('student', 'offering__course'):
        if not registration.student_id or not registration.offering_id or not getattr(registration.offering, 'course_id', None):
            invalid_registrations.append(str(registration.id))

    duplicate_emails = [
        row['email']
        for row in User.objects.exclude(email='').values('email').annotate(count=Count('id')).filter(count__gt=1)
    ]
    duplicate_student_ids = [
        row['student_id']
        for row in StudentProfile.objects.values('student_id').annotate(count=Count('id')).filter(count__gt=1)
    ]
    missing_auth_mappings = sorted(profile_uids - auth_uids)
    multiple_active = (AcademicResult.objects.filter(status='PUBLISHED', is_active_for_gpa=True)
                       .order_by('student__student_id', 'course_code')
                       .values('student_id', 'student__student_id', 'course_code')
                       .annotate(attempts=Count('id')).filter(attempts__gt=1))
    multiple_active_count = multiple_active.count()
    multiple_active_labels = [f"{row['student__student_id']}:{row['course_code']}"
                              for row in multiple_active[:20]]
    missing_profile_mappings = sorted(auth_uids - profile_uids)
    identity_conflicts = sorted(student_uids & staff_uids)

    student_user_ids = set(StudentProfile.objects.values_list('user_id', flat=True))
    staff_user_ids = set(StaffProfile.objects.values_list('user_id', flat=True))
    shared_user_ids = student_user_ids & staff_user_ids
    if shared_user_ids:
        identity_conflicts.extend([f'user:{uid}' for uid in sorted(shared_user_ids)])

    return {
        'orphaned_results': orphaned_results,
        'orphaned_result_ids': orphaned_result_ids,
        'multiple_active_results': multiple_active_labels,
        'multiple_active_results_count': multiple_active_count,
        'ghost_registrations': len(invalid_registrations),
        'invalid_registrations': invalid_registrations,
        'duplicate_student_ids': duplicate_student_ids,
        'duplicate_emails': duplicate_emails,
        'missing_auth_mappings': missing_auth_mappings,
        'missing_profile_mappings': missing_profile_mappings,
        'identity_conflicts': sorted(set(identity_conflicts)),
        'safe_purge': {
            'orphaned_result_ids': orphaned_result_ids,
            'missing_profile_mapping_uids': missing_profile_mappings,
        },
    }


@api_view(['GET'])
@permission_classes([IsAdminGroup])
def system_integrity_scan(request):
    report = _system_integrity_report()
    report['counts'] = {
        'multiple_active_results': report.pop('multiple_active_results_count'),
        'orphaned_results': len(report['orphaned_results']),
        'ghost_registrations': report['ghost_registrations'],
        'duplicate_student_ids': len(report['duplicate_student_ids']),
        'duplicate_emails': len(report['duplicate_emails']),
        'missing_auth_mappings': len(report['missing_auth_mappings']),
        'missing_profile_mappings': len(report['missing_profile_mappings']),
        'identity_conflicts': len(report['identity_conflicts']),
    }
    return Response(report)


@api_view(['POST'])
@permission_classes([IsAdminGroup])
def system_integrity_purge(request):
    report = _system_integrity_report()
    result_ids = report['safe_purge']['orphaned_result_ids']
    auth_uids = report['safe_purge']['missing_profile_mapping_uids']
    with transaction.atomic():
        from api.services.result_service import ResultService
        ResultService.lock_students_for_results(result_ids)
        deleted_results, _ = AcademicResult.objects.filter(id__in=result_ids).delete()
        deleted_auth_maps, _ = UserAuthMap.objects.filter(firebase_uid__in=auth_uids).delete()
        AuditLog.objects.create(
            user_id=request.user.username,
            action='SYSTEM_INTEGRITY_PURGE',
            entity_name='system_integrity',
            entity_id='safe_ghost_records',
            details=(
                f'Deleted {deleted_results} orphaned result(s) and '
                f'{deleted_auth_maps} orphaned auth map(s).'
            ),
            new_value={
                'deleted_results': deleted_results,
                'deleted_auth_maps': deleted_auth_maps,
                'result_ids': result_ids,
                'auth_uids': auth_uids,
            },
        )
    return Response({
        'deleted_count': deleted_results + deleted_auth_maps,
        'deleted_results': deleted_results,
        'deleted_auth_maps': deleted_auth_maps,
    })



class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = AuditLog.objects.all().order_by('-timestamp')
    serializer_class = AuditLogSerializer
    permission_classes = [require_uniflow_permission('reports.audit_log'), IsAdminGroup]



class ExamSlotViewSet(viewsets.ModelViewSet):
    queryset = ExamSlot.objects.all()
    serializer_class = ExamSlotSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('scheduling.manage_exam_slots'), IsAdminOrHOD()]



class ClassScheduleViewSet(viewsets.ModelViewSet):
    queryset = ClassSchedule.objects.select_related('course', 'tutor').all()
    serializer_class = ClassScheduleSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        user = self.request.user
        staff_read = (
            user.is_superuser
            or _in_group(user, 'Admin', 'HOD', 'Principal', 'Registrar', 'Tutor')
            or StaffProfile.objects.filter(user=user).exists()
        )
        if not staff_read:
            courses = CourseRegistration.objects.filter(student__user=user).values('offering__course_id')
            qs = qs.filter(course_id__in=courses)
        if 'course_ids' in self.request.query_params:
            _, maximum = connections[qs.db].ops.integer_field_range(Course._meta.pk.get_internal_type())
            maximum = maximum or (2 ** 63 - 1)
            ids = set()
            for value in self.request.query_params.get('course_ids', '').split(','):
                token = value.strip().lstrip('0')
                if token and token.isascii() and token.isdigit() and len(token) <= len(str(maximum)):
                    number = int(token)
                    if 0 < number <= maximum:
                        ids.add(number)
            qs = qs.filter(course_id__in=ids)
        return qs

    def _check_course_scope(self, course):
        department = resolve_hod_scope(self.request.user)
        if department is not None and course.department.strip().casefold() != department.casefold():
            raise PermissionDenied('This course belongs to another department.')

    def perform_create(self, serializer):
        self._check_course_scope(serializer.validated_data['course'])
        serializer.save()

    def perform_update(self, serializer):
        self._check_course_scope(serializer.instance.course)
        self._check_course_scope(serializer.validated_data.get('course', serializer.instance.course))
        serializer.save()

    def perform_destroy(self, instance):
        self._check_course_scope(instance.course)
        instance.delete()

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('scheduling.manage_class_schedules'), IsAdminOrHOD()]



class SystemFeatureFlagViewSet(viewsets.ModelViewSet):
    """Feature flag toggles. Admin writes, all read."""
    queryset = SystemFeatureFlag.objects.all()
    serializer_class = SystemFeatureFlagSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('system.settings'), IsAdminGroup()]


class InstitutionSettingsViewSet(viewsets.ModelViewSet):
    """Singleton institution details. Authenticated users read, Admin writes."""

    queryset = InstitutionSettings.objects.all()
    serializer_class = InstitutionSettingsSerializer

    def get_queryset(self):
        InstitutionSettings.objects.get_or_create(pk=1)
        return InstitutionSettings.objects.filter(pk=1)

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('system.settings'), IsAdminGroup()]

    def create(self, request, *args, **kwargs):
        instance, _ = InstitutionSettings.objects.get_or_create(pk=1)
        serializer = self.get_serializer(instance, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_200_OK)



class RequestTypeConfigViewSet(viewsets.ModelViewSet):
    """Dynamic service request type definitions. Admin writes, all read."""
    queryset = RequestTypeConfig.objects.all()
    serializer_class = RequestTypeConfigSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('system.manage_request_types'), IsAdminGroup()]



def _tutor_owns_offering(user, offering_id) -> bool:
    """
    Codex round-5 finding F22 — offering-scope helper.

    Admin/HOD/Registrar pass unconditionally. A Tutor must actually be the
    assigned tutor on the CourseOffering; otherwise they would be able to
    write attendance (or place debarment holds) against any course in the
    school.
    """
    if _in_group(user, 'Admin', 'HOD', 'Registrar'):
        return True
    if not _in_group(user, 'Tutor'):
        return False
    if not offering_id:
        return False
    return CourseOffering.objects.filter(id=offering_id, tutor=user).exists()


def _client_ip(request):
    forwarded = request.META.get('HTTP_X_FORWARDED_FOR')
    if forwarded:
        return forwarded.split(',')[0].strip()
    return request.META.get('REMOTE_ADDR')


class AttendanceRecordViewSet(viewsets.ModelViewSet):
    """Class attendance records. Students read own; staff create today's rows only."""
    serializer_class = AttendanceRecordSerializer

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Tutor', 'Registrar'):
            qs = AttendanceRecord.objects.select_related('student', 'offering').all()
            offering_param = (
                self.request.query_params.get('offering')
                or self.request.query_params.get('course')
                or self.request.query_params.get('course_id')
            )
            if offering_param:
                qs = qs.filter(offering_id=offering_param)
            date_param = self.request.query_params.get('date')
            if date_param:
                qs = qs.filter(date=date_param)
            student_param = self.request.query_params.get('student')
            if student_param:
                qs = qs.filter(Q(student_id=student_param) | Q(student__student_id=student_param))
            return qs
        profile = _student_profile_for_user(user)
        if not profile:
            return AttendanceRecord.objects.none()
        qs = AttendanceRecord.objects.filter(student=profile).select_related('student', 'offering')
        offering_param = (
            self.request.query_params.get('offering')
            or self.request.query_params.get('course')
            or self.request.query_params.get('course_id')
        )
        if offering_param:
            qs = qs.filter(offering_id=offering_param)
        date_param = self.request.query_params.get('date')
        if date_param:
            qs = qs.filter(date=date_param)
        return qs

    def get_permissions(self):
        # Codex round-5 F21: summary is staff-only. Individual students can
        # still see their own attendance via list/retrieve through the
        # get_queryset scope filter — no need to leave summary at
        # IsAuthenticated.
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        if self.action == 'aggregate':
            return [HasUniFlowPermission('attendance.record'), IsAdminOrHODOrTutor()]
        if self.action == 'summary':
            return [HasUniFlowPermission('attendance.view_summary'), IsAdminOrHODOrTutor()]
        if self.action == 'debarment_check':
            return [HasUniFlowPermission('attendance.debarment_check'), IsAdminOrHODOrTutor()]
        return [IsStaffRole()]

    def create(self, request, *args, **kwargs):
        return Response(
            {'detail': 'Use the aggregate attendance endpoint. Attendance records are immutable.'},
            status=status.HTTP_405_METHOD_NOT_ALLOWED,
        )

    def update(self, request, *args, **kwargs):
        return Response(
            {'detail': 'Attendance records are immutable. Request a correction instead.'},
            status=status.HTTP_405_METHOD_NOT_ALLOWED,
        )

    def partial_update(self, request, *args, **kwargs):
        return Response(
            {'detail': 'Attendance records are immutable. Request a correction instead.'},
            status=status.HTTP_405_METHOD_NOT_ALLOWED,
        )

    def destroy(self, request, *args, **kwargs):
        return Response(
            {'detail': 'Attendance records are immutable. Request a correction instead.'},
            status=status.HTTP_405_METHOD_NOT_ALLOWED,
        )

    @action(detail=False, methods=['get'], url_path='today', permission_classes=[IsAuthenticated])
    def today(self, request):
        return Response({'date': str(timezone.localdate())})

    @action(detail=False, methods=['post'], url_path='aggregate', permission_classes=[require_uniflow_permission('attendance.record'), IsAdminOrHODOrTutor])
    def aggregate(self, request):
        """POST /api/attendance/aggregate/ — bulk-save attendance records."""
        course_id = request.data.get('course_id')
        records = request.data.get('records', {})  # {studentId: 'PRESENT'|'ABSENT'|'LATE'}
        if not course_id or not records:
            return Response({'detail': 'course_id and records required.'}, status=status.HTTP_400_BAD_REQUEST)
        if not isinstance(records, dict):
            return Response({'detail': 'records must be an object keyed by student primary key.'}, status=status.HTTP_400_BAD_REQUEST)
        if len(records) > 500:
            return Response({'detail': 'Maximum 500 records allowed per batch.'}, status=status.HTTP_400_BAD_REQUEST)
        # Codex round-5 F22: tutors can only aggregate on their own offerings.
        if not _tutor_owns_offering(request.user, course_id):
            return Response(
                {'detail': 'You may only record attendance for courses you teach.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        try:
            offering = CourseOffering.objects.get(pk=course_id)
        except CourseOffering.DoesNotExist:
            return Response({'detail': 'Course offering not found.'}, status=status.HTTP_404_NOT_FOUND)
        attendance_date = timezone.localdate()
        student_ids = [str(sid) for sid in records.keys()]
        valid_statuses = {choice[0] for choice in AttendanceRecord.STATUS_CHOICES}
        invalid_statuses = sorted({str(value) for value in records.values() if str(value) not in valid_statuses})
        if invalid_statuses:
            return Response(
                {'detail': 'Invalid attendance status.', 'statuses': invalid_statuses},
                status=status.HTTP_400_BAD_REQUEST,
            )
        students = {
            str(student.id): student
            for student in StudentProfile.objects.filter(pk__in=student_ids)
        }
        missing = sorted(set(student_ids) - set(students.keys()))
        if missing:
            return Response(
                {'detail': 'Unknown student IDs in attendance payload.', 'student_ids': missing},
                status=status.HTTP_400_BAD_REQUEST,
            )
        existing = AttendanceRecord.objects.filter(
            offering=offering,
            date=attendance_date,
            student_id__in=student_ids,
        ).select_related('student')
        if existing.exists():
            return Response(
                {
                    'detail': 'Attendance already submitted for one or more students today.',
                    'date': str(attendance_date),
                    'duplicate_student_ids': list(existing.values_list('student__student_id', flat=True)),
                },
                status=status.HTTP_409_CONFLICT,
            )
        marked_at = timezone.now()
        ip_address = _client_ip(request)
        with transaction.atomic():
            AttendanceRecord.objects.bulk_create([
                AttendanceRecord(
                    student=students[str(student_id)],
                    offering=offering,
                    date=attendance_date,
                    status=str(att_status),
                    recorded_by=request.user,
                    marked_at=marked_at,
                    ip_address=ip_address,
                )
                for student_id, att_status in records.items()
            ])
        return Response({'created': len(records), 'date': str(attendance_date)})

    @action(detail=False, methods=['get'], url_path='summary', permission_classes=[require_uniflow_permission('attendance.view_summary'), IsAdminOrHODOrTutor])
    def summary(self, request):
        """GET /api/attendance/summary/?course=<id> — per-student totals.

        Codex round-5 F21: restricted to staff. Students must not enumerate
        cohort-wide attendance aggregates; their own attendance is already
        visible through list/retrieve.
        """
        course_id = request.query_params.get('course')
        if not course_id:
            return Response({'detail': 'course query param required.'}, status=status.HTTP_400_BAD_REQUEST)
        qs = AttendanceRecord.objects.filter(offering_id=course_id).prefetch_related('corrections')
        result = {}
        for record in qs:
            effective_status = record.status
            approved = [c for c in record.corrections.all() if c.status == 'APPROVED']
            if approved:
                approved.sort(key=lambda c: (c.approved_at or c.requested_at, c.id), reverse=True)
                effective_status = approved[0].new_status
            row = result.setdefault(str(record.student_id), {'present': 0, 'absent': 0, 'late': 0})
            if effective_status == 'PRESENT':
                row['present'] += 1
            elif effective_status == 'ABSENT':
                row['absent'] += 1
            elif effective_status == 'LATE':
                row['late'] += 1
        return Response(result)

    @action(detail=False, methods=['post'], url_path='debarment-check', permission_classes=[require_uniflow_permission('attendance.debarment_check'), IsAdminOrHODOrTutor])
    def debarment_check(self, request):
        """POST /api/attendance/debarment-check/ — check and apply debarments.

        Codex round-5 F22: tutors may only debar on their own offerings.
        """
        from django.db.models import Count, Q
        course_id = request.data.get('course_id')
        if not course_id:
            return Response({'detail': 'course_id required.'}, status=status.HTTP_400_BAD_REQUEST)
        if not _tutor_owns_offering(request.user, course_id):
            return Response(
                {'detail': 'You may only run debarment checks on courses you teach.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        # Get threshold from AcademicConfig
        config = AcademicConfig.objects.first()
        threshold = config.absence_debarment_threshold if config else 21
        # Count absences per student
        absences = AttendanceRecord.objects.filter(
            offering_id=course_id, status='ABSENT'
        ).values('student_id', 'student__student_id').annotate(
            absent_count=Count('id')
        ).filter(absent_count__gte=threshold)
        checked = AttendanceRecord.objects.filter(offering_id=course_id).values('student_id').distinct().count()
        debarred = 0
        already_debarred = 0
        student_names = []
        for row in absences:
            student = StudentProfile.objects.get(pk=row['student_id'])
            existing = Hold.objects.filter(
                student=student, type='ACADEMIC',
                reason__icontains='attendance', is_active=True
            ).exists()
            if existing:
                already_debarred += 1
            else:
                Hold.objects.create(
                    student=student,
                    student_name=getattr(student, 'name', str(student)),
                    type='ACADEMIC',
                    reason=f'Attendance debarment: {row["absent_count"]} absences (threshold: {threshold})',
                    blocked_actions=['EXAM'],
                    placed_by=request.user,
                    placed_by_name=request.user.get_full_name() or request.user.username,
                )
                debarred += 1
                student_names.append(getattr(student, 'name', str(student)))
        return Response({
            'checked': checked,
            'debarred': debarred,
            'alreadyDebarred': already_debarred,
            'studentNames': student_names,
        })


class AttendanceCorrectionViewSet(viewsets.ModelViewSet):
    """Correction requests for immutable attendance records."""

    serializer_class = AttendanceCorrectionSerializer

    def get_queryset(self):
        qs = AttendanceCorrection.objects.select_related(
            'original_attendance__student',
            'original_attendance__offering__course',
            'requested_by',
            'approved_by',
        )
        status_param = self.request.query_params.get('status')
        if status_param:
            qs = qs.filter(status=status_param.upper())
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar'):
            return qs
        if _in_group(user, 'Tutor'):
            return qs.filter(Q(requested_by=user) | Q(original_attendance__offering__tutor=user))
        return qs.none()

    def get_permissions(self):
        if self.action in ('approve', 'reject'):
            return [HasUniFlowPermission('attendance.approve_corrections'), IsAdminGroup()]
        return [HasUniFlowPermission('attendance.manage_corrections'), IsAdminOrHODOrTutor()]

    def create(self, request, *args, **kwargs):
        original_id = request.data.get('original_attendance') or request.data.get('originalAttendance')
        reason = str(request.data.get('reason') or '').strip()
        new_status = str(request.data.get('new_status') or request.data.get('newStatus') or '').strip().upper()
        if not original_id or not reason or not new_status:
            return Response(
                {'detail': 'original_attendance, reason, and new_status are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        valid_statuses = {choice[0] for choice in AttendanceRecord.STATUS_CHOICES}
        if new_status not in valid_statuses:
            return Response({'detail': 'Invalid new_status.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            original = AttendanceRecord.objects.select_related('offering').get(pk=original_id)
        except AttendanceRecord.DoesNotExist:
            return Response({'detail': 'Attendance record not found.'}, status=status.HTTP_404_NOT_FOUND)
        if not _tutor_owns_offering(request.user, original.offering_id):
            return Response(
                {'detail': 'You may only request corrections for courses you teach.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        if AttendanceCorrection.objects.filter(original_attendance=original, status='PENDING').exists():
            return Response(
                {'detail': 'A pending correction already exists for this attendance record.'},
                status=status.HTTP_409_CONFLICT,
            )
        correction = AttendanceCorrection.objects.create(
            original_attendance=original,
            requested_by=request.user,
            reason=reason,
            new_status=new_status,
        )
        return Response(self.get_serializer(correction).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], permission_classes=[require_uniflow_permission('attendance.approve_corrections'), IsAdminGroup])
    def approve(self, request, pk=None):
        correction = self.get_object()
        if correction.status != 'PENDING':
            return Response({'detail': 'Only pending corrections can be approved.'}, status=status.HTTP_400_BAD_REQUEST)
        correction.status = 'APPROVED'
        correction.approved_by = request.user
        correction.approved_at = timezone.now()
        correction.save(update_fields=['status', 'approved_by', 'approved_at'])
        return Response(self.get_serializer(correction).data)

    @action(detail=True, methods=['post'], permission_classes=[require_uniflow_permission('attendance.approve_corrections'), IsAdminGroup])
    def reject(self, request, pk=None):
        correction = self.get_object()
        if correction.status != 'PENDING':
            return Response({'detail': 'Only pending corrections can be rejected.'}, status=status.HTTP_400_BAD_REQUEST)
        correction.status = 'REJECTED'
        correction.approved_by = request.user
        correction.approved_at = timezone.now()
        correction.save(update_fields=['status', 'approved_by', 'approved_at'])
        return Response(self.get_serializer(correction).data)



class UserAuthMapViewSet(viewsets.ModelViewSet):
    """Firebase UID ↔ user mapping. Admin only."""
    queryset = UserAuthMap.objects.all()
    serializer_class = UserAuthMapSerializer
    permission_classes = [IsAdminGroup]



class StaffProfileViewSet(viewsets.ModelViewSet):
    """Staff profiles (tutors, HODs, admins). Admin CRUD, staff read own."""
    serializer_class = StaffProfileSerializer

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin'):
            return StaffProfile.objects.select_related('user').all()
        if _in_group(user, 'HOD'):
            try:
                profile = user.staff_profile
                return StaffProfile.objects.select_related('user').filter(
                    department=profile.department
                )
            except StaffProfile.DoesNotExist:
                pass
        return StaffProfile.objects.filter(user=user)

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminGroup()]

    @extend_schema(request=BulkAccountRequestSerializer, responses=BulkAccountResponseSerializer)
    @action(detail=False, methods=['post'], url_path='bulk-create', permission_classes=[IsAdminGroup])
    @transaction.atomic
    def bulk_create(self, request):
        return bulk_accounts(request, 'staff-profiles', self._create_account_rows)

    @extend_schema(responses={200: DeleteAccountResponseSerializer})
    def destroy(self, request, *args, **kwargs):
        return destroy_account(request, self.get_object())

    def _create_account_rows(self, request):
        """Bulk create staff users (tutors, HODs) from a list.

        Accepts { users: [...] } where each record has:
          id, name, email, role (TUTOR/HOD/ADMIN), department,
          firebase_uid (REQUIRED).

        `firebase_uid` must be the actual Firebase UID assigned by the Firebase
        console when the staff account is provisioned — NOT the staff's
        institutional index number. When real authentication happens,
        FirebaseAuthentication looks up the Django User by the Firebase UID;
        if bulk_create used the staff index as a placeholder, first login
        creates a second Django User with no StaffProfile and the user is
        silently degraded to STUDENT.

        A matching UserAuthMap row is created alongside each StaffProfile so
        that the cache-hit path in authentication.py yields the correct role
        on first login (no _resolve_role_from_db fallback needed).
        """
        records = request.data.get('users', request.data.get('staff', []))
        created = 0
        skipped = []
        role_to_group = {'TUTOR': 'Tutor', 'HOD': 'HOD', 'PRINCIPAL': 'Principal', 'ADMIN': 'Admin'}
        for i, rec in enumerate(records):
            staff_id = rec.get('id', '')
            if not staff_id:
                skipped.append({'row': i + 1, 'reason': 'missing id'})
                continue
            firebase_uid = (
                rec.get('firebase_uid', '') or rec.get('firebaseUid', '')
            ).strip()
            if not firebase_uid:
                skipped.append({
                    'row': i + 1,
                    'id': staff_id,
                    'reason': 'firebase_uid is required — use the UID from Firebase console, not the staff id',
                })
                continue
            role = rec.get('role', 'TUTOR').upper()
            if role == 'STUDENT':
                skipped.append({'row': i + 1, 'id': staff_id, 'reason': 'role=STUDENT belongs on the student endpoint'})
                continue
            sex = (rec.get('sex', '') or '').upper()
            if sex and sex not in {'MALE', 'FEMALE'}:
                skipped.append({'row': i + 1, 'id': staff_id, 'reason': 'sex must be MALE or FEMALE'})
                continue
            if StaffProfile.objects.filter(firebase_uid=firebase_uid).exists():
                skipped.append({'row': i + 1, 'id': staff_id, 'reason': 'already exists'})
                continue
            department_name = (rec.get('department', '') or '').strip()
            department = None
            if role == 'HOD':
                if not department_name:
                    skipped.append({'row': i + 1, 'id': staff_id, 'reason': 'HOD department is required'})
                    continue
                department = Department.objects.filter(name__iexact=department_name).first()
                if department is None:
                    skipped.append({'row': i + 1, 'id': staff_id, 'reason': 'HOD department must be an existing department'})
                    continue
                if department.hod_id:
                    skipped.append({'row': i + 1, 'id': staff_id, 'reason': f'{department.name} already has an HOD'})
                    continue
            email = rec.get('email', f'{staff_id}@{school_settings.SCHOOL["ACCOUNT_EMAIL_DOMAIN"]}')
            name = rec.get('name', staff_id)
            parts = name.split(' ', 1)
            first_name = parts[0]
            last_name = parts[1] if len(parts) > 1 else ''
            dj_user, _ = User.objects.get_or_create(
                username=firebase_uid,
                defaults={'email': email, 'first_name': first_name, 'last_name': last_name},
            )
            dj_user.set_unusable_password()
            dj_user.save()
            # Add to Django group for permissions
            group_name = role_to_group.get(role, 'Tutor')
            group, _ = Group.objects.get_or_create(name=group_name)
            dj_user.groups.add(group)
            StaffProfile.objects.create(
                user=dj_user, firebase_uid=firebase_uid, role=role,
                department=department_name,
                program=rec.get('program', ''),
                sex=sex,
                must_change_password=True,
            )
            if role == 'HOD' and department is not None:
                department.hod = dj_user
                department.save(update_fields=['hod'])
            # Seed the auth cache so the first real login hits cache with the
            # correct role, skipping the STUDENT-fallback chain entirely.
            UserAuthMap.objects.update_or_create(
                firebase_uid=firebase_uid,
                defaults={
                    'user': dj_user,
                    'role': role,
                    'email': email,
                    'user_doc_id': staff_id,
                },
            )
            created += 1
        return Response({'created': created, 'skipped': skipped})


# ─── RBAC: Permission tree, roles, and user permission management ────────────

def _get_uniflow_ct():
    """Get the ContentType used for UniFlow custom permissions."""
    ct, _ = ContentType.objects.get_or_create(
        app_label='api', model='uniflow_permission',
        defaults={'app_label': 'api', 'model': 'uniflow_permission'},
    )
    return ct


def _get_effective_permissions(user):
    """
    Return flat list of permission codenames for a user.
    Combines group permissions + user-level grants - deny overrides.
    """
    return effective_uniflow_permission_codenames(user)


def _permission_breakdown(user, ct):
    group_perms = sorted(
        set(
            Permission.objects.filter(group__user=user, content_type=ct)
            .values_list('codename', flat=True)
        )
    )
    user_overrides = sorted(
        set(
            user.user_permissions.filter(content_type=ct)
            .values_list('codename', flat=True)
        )
    )
    denied_permissions = sorted(
        set(
            UserPermissionDeny.objects.filter(user=user, permission__content_type=ct)
            .values_list('permission__codename', flat=True)
        )
    )
    effective = sorted((set(group_perms) | set(user_overrides)) - set(denied_permissions))
    return group_perms, user_overrides, denied_permissions, effective


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def permission_tree(request):
    """
    GET /api/v1/permissions/tree/
    Returns all UniFlow permissions grouped by module.
    Only accessible by Admin.
    """
    if not _in_group(request.user, 'Admin'):
        return Response({'detail': 'Admin access required.'}, status=status.HTTP_403_FORBIDDEN)

    ct = _get_uniflow_ct()
    perms = Permission.objects.filter(content_type=ct).order_by('codename')

    tree = defaultdict(list)
    for p in perms:
        module = p.codename.split('.')[0] if '.' in p.codename else 'other'
        tree[module].append({
            'codename': p.codename,
            'name': p.name,
        })

    return Response({
        'modules': [
            {'module': module, 'permissions': perm_list}
            for module, perm_list in sorted(tree.items())
        ]
    })


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def role_templates(request):
    """
    GET /api/v1/roles/
    Returns available base roles (Groups) with their default permission sets.
    Only accessible by Admin.
    """
    if not _in_group(request.user, 'Admin'):
        return Response({'detail': 'Admin access required.'}, status=status.HTTP_403_FORBIDDEN)

    ct = _get_uniflow_ct()
    groups = Group.objects.prefetch_related('permissions').all()

    roles = []
    for g in groups:
        perms = g.permissions.filter(content_type=ct).values_list('codename', flat=True)
        roles.append({
            'id': g.id,
            'name': g.name,
            'permissions': sorted(perms),
            'user_count': g.user_set.count(),
        })

    return Response({'roles': roles})


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def user_permissions(request, user_id):
    """
    GET  /api/v1/users/<user_id>/permissions/ — Get user's effective permissions
    POST /api/v1/users/<user_id>/permissions/ — Update user's base role + overrides

    POST body:
    {
        "base_role": "Tutor",              // optional: change base role
        "add_permissions": ["results.approve_dept"],    // optional: grant extras
        "remove_permissions": ["results.enter_ca"]      // optional: revoke from base
    }
    """
    if not user_has_uniflow_permission(request.user, 'users.assign_roles'):
        return Response({'detail': 'Permission "users.assign_roles" required.'}, status=status.HTTP_403_FORBIDDEN)
    if not _in_group(request.user, 'Admin'):
        return Response({'detail': 'Admin access required.'}, status=status.HTTP_403_FORBIDDEN)

    from django.contrib.auth.models import User as DjangoUser

    # Find the target Django user — user_id can be firebase UID, staff/student doc ID,
    # or StaffProfile/StudentProfile PK (numeric)
    target_user = None
    try:
        target_user = DjangoUser.objects.get(username=user_id)
    except DjangoUser.DoesNotExist:
        # Try via UserAuthMap
        try:
            auth_map = UserAuthMap.objects.get(user_doc_id=user_id)
            target_user = DjangoUser.objects.get(username=auth_map.firebase_uid)
        except (UserAuthMap.DoesNotExist, DjangoUser.DoesNotExist):
            pass

    # Fallback: try StaffProfile or StudentProfile PK (frontend sends numeric id)
    if not target_user:
        try:
            pk_int = int(user_id)
            try:
                target_user = StaffProfile.objects.get(pk=pk_int).user
            except StaffProfile.DoesNotExist:
                target_user = StudentProfile.objects.get(pk=pk_int).user
        except (ValueError, StudentProfile.DoesNotExist):
            pass

    if not target_user:
        return Response({'detail': 'User not found.'}, status=status.HTTP_404_NOT_FOUND)

    ct = _get_uniflow_ct()

    if request.method == 'GET':
        # Return effective permissions + base role
        groups = list(target_user.groups.values_list('name', flat=True))
        group_perms, user_overrides, denied_permissions, effective = _permission_breakdown(target_user, ct)

        return Response({
            'user_id': user_id,
            'base_roles': groups,
            'group_permissions': group_perms,
            'user_overrides': user_overrides,
            'denied_permissions': denied_permissions,
            'effective_permissions': effective,
        })

    # POST — update permissions
    data = request.data
    base_role = data.get('base_role')
    add_perms = data.get('add_permissions', [])
    remove_perms = data.get('remove_permissions', [])

    # Snapshot the prior state so the AuditLog row can record the diff.
    prev_group_names = list(target_user.groups.values_list('name', flat=True))
    prev_overrides = sorted(
        target_user.user_permissions.filter(content_type=ct)
        .values_list('codename', flat=True)
    )
    prev_denies = sorted(
        UserPermissionDeny.objects.filter(user=target_user, permission__content_type=ct)
        .values_list('permission__codename', flat=True)
    )

    with transaction.atomic():
        # Update base role if provided
        if base_role:
            try:
                group = Group.objects.get(name=base_role)
                target_user.groups.set([group])
            except Group.DoesNotExist:
                return Response(
                    {'detail': f'Role "{base_role}" does not exist.'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            # Codex round-5 F19: keep UserAuthMap.role in sync so the
            # FirebaseAuthentication cache-hit path honours the new role
            # on the target's next request. Without this, the cached row
            # keeps serving the previous role until manual intervention.
            UserAuthMap.objects.filter(user=target_user).update(
                role=base_role.upper()
            )

        group_permission_codenames = set(
            Permission.objects.filter(group__user=target_user, content_type=ct)
            .values_list('codename', flat=True)
        )

        if add_perms:
            perms_to_add = Permission.objects.filter(codename__in=add_perms, content_type=ct)
            UserPermissionDeny.objects.filter(
                user=target_user,
                permission__in=perms_to_add,
            ).delete()
            explicit_grants = [
                perm for perm in perms_to_add
                if perm.codename not in group_permission_codenames
            ]
            if explicit_grants:
                target_user.user_permissions.add(*explicit_grants)

        if remove_perms:
            perms_to_remove = Permission.objects.filter(codename__in=remove_perms, content_type=ct)
            target_user.user_permissions.remove(*perms_to_remove)
            inherited_denies = [
                UserPermissionDeny(user=target_user, permission=perm)
                for perm in perms_to_remove
                if perm.codename in group_permission_codenames
            ]
            if inherited_denies:
                UserPermissionDeny.objects.bulk_create(inherited_denies, ignore_conflicts=True)

        # Codex round-5 F19: immutable trail for every role / permission
        # change. Best-effort — a logging failure must not roll back the
        # permission update.
        try:
            AuditLog.objects.create(
                user_id=request.user.username,
                action='ROLE_PERMISSIONS_CHANGED',
                entity_name='User',
                entity_id=str(target_user.pk),
                old_value={
                    'groups': prev_group_names,
                    'overrides': prev_overrides,
                    'denied_permissions': prev_denies,
                },
                new_value={
                    'base_role': base_role or prev_group_names[:1],
                    'added_permissions': list(add_perms),
                    'removed_permissions': list(remove_perms),
                },
                details=(
                    f'{request.user.username} updated permissions for '
                    f'{target_user.username}'
                ),
            )
        except Exception:
            pass

    # Return updated state (same shape as GET so frontend can update in-place)
    groups = list(target_user.groups.values_list('name', flat=True))
    group_perms, user_overrides, denied_permissions, effective = _permission_breakdown(target_user, ct)

    return Response({
        'user_id': user_id,
        'base_roles': groups,
        'group_permissions': group_perms,
        'user_overrides': user_overrides,
        'denied_permissions': denied_permissions,
        'effective_permissions': effective,
    })




def _inject_permissions(data: dict, user) -> dict:
    """Inject effective permissions into a /me/ response."""
    data['permissions'] = _get_effective_permissions(user)
    ct = _get_uniflow_ct()
    data['denied_permissions'] = sorted(
        UserPermissionDeny.objects.filter(user=user, permission__content_type=ct)
        .values_list('permission__codename', flat=True)
    )
    return data


# ─── Early Warning ───────────────────────────────────────────────────────────


# ─── Early Warning ───────────────────────────────────────────────────────────

class EarlyWarningConfigViewSet(viewsets.ModelViewSet):
    """Singleton early-warning threshold config."""
    serializer_class = EarlyWarningConfigSerializer
    permission_classes = [require_uniflow_permission('early_warning.manage_config'), IsAdminGroup]

    def get_queryset(self):
        return EarlyWarningConfig.objects.all()

    @action(detail=False, methods=['get'])
    def current(self, request):
        config, _ = EarlyWarningConfig.objects.get_or_create(pk=1)
        return Response(EarlyWarningConfigSerializer(config).data)

    @action(detail=False, methods=['patch', 'put'])
    def update_config(self, request):
        config, _ = EarlyWarningConfig.objects.get_or_create(pk=1)
        serializer = EarlyWarningConfigSerializer(config, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)



class EarlyWarningInterventionViewSet(viewsets.ModelViewSet):
    """CRUD for student interventions."""
    serializer_class = EarlyWarningInterventionSerializer
    permission_classes = [require_uniflow_permission('early_warning.manage_interventions'), IsAdminOrHODOrTutor]

    def get_queryset(self):
        qs = EarlyWarningIntervention.objects.select_related('student').all()
        student = self.request.query_params.get('student')
        if student:
            qs = qs.filter(student_id=student) | qs.filter(student__legacy_firestore_id=student) | qs.filter(student__student_id=student)
        return qs


# ─── Onboarding ──────────────────────────────────────────────────────────────


# ─── Hostel / Accommodation ──────────────────────────────────────────────────

class HostelViewSet(viewsets.ModelViewSet):
    """CRUD for hostels.

    Codex round-5 F18: restricted from IsAdminOrReadOnly (which leaked the
    full hostel list to every authenticated user) to staff-only.
    """
    serializer_class = HostelSerializer
    queryset = Hostel.objects.all()
    filter_backends = [filters.SearchFilter]
    search_fields = ['name', 'code']

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsStaffRole()]
        return [HasUniFlowPermission('accommodation.manage_hostels'), IsAdminGroup()]



class RoomViewSet(viewsets.ModelViewSet):
    """CRUD for rooms within hostels.

    Codex round-5 F18: restricted so that students can no longer enumerate
    every occupied room in the school.
    """
    serializer_class = RoomSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsStaffRole()]
        return [HasUniFlowPermission('accommodation.manage_rooms'), IsAdminGroup()]

    def get_queryset(self):
        qs = Room.objects.select_related('hostel').all()
        hostel = self.request.query_params.get('hostel')
        if hostel:
            qs = qs.filter(hostel_id=hostel)
        available = self.request.query_params.get('available')
        if available == 'true':
            qs = qs.filter(is_available=True)
        return qs



class RoomAllocationViewSet(viewsets.ModelViewSet):
    """Room allocations — assign students to rooms.

    Codex round-5 F18:
    - Staff read: Admin/HOD/Registrar see the full roster.
    - Student read: a student may only see their own allocation.
    - Writes: Admin/HOD only (plus the existing checkout/transfer actions).
    """
    serializer_class = RoomAllocationSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve', 'checkout', 'transfer'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('accommodation.manage_allocations'), IsAdminGroup()]

    def get_queryset(self):
        user = self.request.user
        qs = RoomAllocation.objects.select_related('student__user', 'room__hostel').all()
        if not _in_group(user, 'Admin', 'HOD', 'Registrar'):
            # Students / tutors only see their own allocation.
            profile = _student_profile_for_user(user)
            if not profile:
                return RoomAllocation.objects.none()
            qs = qs.filter(student=profile)
        semester = self.request.query_params.get('semester_id')
        if semester:
            qs = qs.filter(semester_id=semester)
        hostel = self.request.query_params.get('hostel')
        if hostel:
            qs = qs.filter(room__hostel_id=hostel)
        status_filter = self.request.query_params.get('status')
        if status_filter:
            qs = qs.filter(status=status_filter)
        return qs

    @action(detail=True, methods=['patch'], url_path='checkout')
    def checkout(self, request, pk=None):
        """Check out a student from their room."""
        allocation = self.get_object()
        from django.utils import timezone
        allocation.status = 'CHECKED_OUT'
        allocation.check_out_date = timezone.now().date()
        allocation.save()
        return Response(RoomAllocationSerializer(allocation).data)

    @action(detail=True, methods=['patch'], url_path='transfer')
    def transfer(self, request, pk=None):
        """Transfer a student to a different room."""
        from django.utils import timezone
        allocation = self.get_object()
        new_room_id = request.data.get('room')
        if not new_room_id:
            return Response({'detail': 'New room ID required.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            new_room = Room.objects.get(pk=new_room_id)
        except Room.DoesNotExist:
            return Response({'detail': 'Room not found.'}, status=status.HTTP_404_NOT_FOUND)
        # Mark old allocation as transferred
        allocation.status = 'TRANSFERRED'
        allocation.save()
        # Create new allocation
        new_alloc = RoomAllocation.objects.create(
            student=allocation.student,
            room=new_room,
            semester_id=allocation.semester_id,
            check_in_date=timezone.now().date(),
            status='ACTIVE',
        )
        return Response(RoomAllocationSerializer(new_alloc).data, status=status.HTTP_201_CREATED)


# ─── SMS Log ─────────────────────────────────────────────────────────────────


# ─── Job Run Log ─────────────────────────────────────────────────────────────

class JobRunLogViewSet(viewsets.ReadOnlyModelViewSet):
    """Read-only log of background job runs."""
    serializer_class = JobRunLogSerializer
    queryset = JobRunLog.objects.all()
    permission_classes = [require_uniflow_permission('system.view_job_logs'), IsAdminGroup]


# ─── Admin System Reset ──────────────────────────────────────────────────────

def _expected_reset_token(user) -> str:
    """
    Codex round-5 F24 — bind the confirm token to (admin, day, secret).

    A dry-run GET to /system/reset/ (not implemented) would leak the token.
    Instead, the token is a deterministic derivation the operator can
    generate in a Django shell right before running the reset, and which
    rotates automatically each day.
    """
    import hashlib
    from datetime import date as _date
    from django.conf import settings
    payload = (
        f'{user.username}|{_date.today().isoformat()}|'
        f'{getattr(settings, "SECRET_KEY", "")}'
    ).encode('utf-8')
    return hashlib.sha256(payload).hexdigest()


@api_view(['POST'])
@permission_classes([IsAdminGroup])
def admin_system_reset(request):
    """
    POST /api/v1/system/reset/
    Body: {
        "action": "clear_registrations" | "reset_assessments" | "full_reset",
        "confirm_token": "<sha256(username|YYYY-MM-DD|SECRET_KEY)>"
    }

    Deletes transactional data for iterative testing. Keeps user accounts,
    course catalog, and system configuration intact.

    Codex round-5 F24: production resets are disabled unconditionally.
    In non-production the
    UI is already authenticated as an Admin group member and wraps the
    action in a double-confirm dialog, so the token is optional; when
    present it must still validate so a wrong token never silently passes.
    """
    from django.conf import settings

    # Environment guard — fail closed in production.
    env = (getattr(settings, 'ENVIRONMENT', '') or '').lower()
    is_production = env == 'production'
    if is_production:
        return Response(
            {'detail': 'System reset is disabled in production.'},
            status=status.HTTP_403_FORBIDDEN,
        )

    import hmac as _hmac
    submitted_token = (request.data.get('confirm_token') or '').strip()
    expected_token = _expected_reset_token(request.user)
    token_rejected = False
    if submitted_token:
        if not _hmac.compare_digest(submitted_token, expected_token):
            token_rejected = True
    elif is_production:
        token_rejected = True

    if token_rejected:
        try:
            AuditLog.objects.create(
                user_id=request.user.username,
                action='SYSTEM_RESET_DENIED',
                entity_name='system',
                entity_id='',
                details='Missing or invalid confirm_token',
                old_value={},
                new_value={},
            )
        except Exception:
            pass
        return Response(
            {'detail': 'Invalid or missing confirm_token.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    action = request.data.get('action', '')
    valid_actions = ('clear_registrations', 'reset_assessments', 'full_reset', 'full_academic_reset')
    if action not in valid_actions:
        return Response(
            {'detail': f'Invalid action. Must be one of: {", ".join(valid_actions)}'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if action in ('full_reset', 'full_academic_reset'):
        setattr(request, '_skip_audit_log', True)
        raw_request = getattr(request, '_request', None)
        if raw_request is not None:
            setattr(raw_request, '_skip_audit_log', True)

    deleted = {}

    with transaction.atomic():
        if action in ('full_reset', 'full_academic_reset'):
            list(StudentProfile.objects.select_for_update().order_by('pk').values_list('pk', flat=True))
        if action == 'clear_registrations':
            deleted['registrations'] = CourseRegistration.objects.all().delete()[0]

        elif action == 'reset_assessments':
            deleted['assessments'] = TutorAssessment.objects.all().delete()[0]

        elif action in ('full_reset', 'full_academic_reset'):
            # FK-safe testing reset. Preserves users, students/staff, course
            # catalog, programmes, fee setup, grade scales, and system config.
            deleted['tutor_assessments'] = TutorAssessment.objects.all().delete()[0]
            deleted['resit_registrations'] = ResitRegistration.objects.all().delete()[0]
            deleted['resit_mounts'] = ResitMount.objects.all().delete()[0]
            deleted['gpa_snapshots'] = GpaSnapshot.objects.all().delete()[0]
            deleted['results'] = AcademicResult.objects.all().delete()[0]
            deleted['registrations'] = CourseRegistration.objects.all().delete()[0]

            deleted['attendance_corrections'] = AttendanceCorrection.objects.all().delete()[0]
            deleted['attendance_records'] = AttendanceRecord.objects.all().delete()[0]
            deleted['exam_slots'] = ExamSlot.objects.all().delete()[0]
            deleted['class_schedules'] = ClassSchedule.objects.all().delete()[0]

            deleted['assessment_components'] = AssessmentComponent.objects.all().delete()[0]
            deleted['assessment_configs'] = AssessmentConfig.objects.all().delete()[0]

            deleted['payments'] = PaymentRecord.objects.all().delete()[0]
            deleted['student_bill_items'] = StudentBillItem.objects.all().delete()[0]
            deleted['student_bills'] = StudentBill.objects.all().delete()[0]

            deleted['holds'] = Hold.objects.all().delete()[0]
            deleted['clearance_items'] = ClearanceItem.objects.all().delete()[0]
            deleted['clearance_records'] = ClearanceRecord.objects.all().delete()[0]
            deleted['graduation_records'] = GraduationRecord.objects.all().delete()[0]
            deleted['service_requests'] = ServiceRequest.objects.all().delete()[0]
            deleted['early_warning_interventions'] = EarlyWarningIntervention.objects.all().delete()[0]
            deleted['programme_year_history'] = StudentProgrammeYearHistory.objects.all().delete()[0]

            deleted['osce_scores'] = OsceScore.objects.all().delete()[0]
            deleted['clinical_skill_logs'] = ClinicalSkillLog.objects.all().delete()[0]
            deleted['clinical_allocations'] = ClinicalAllocation.objects.all().delete()[0]
            deleted['clinical_attendance'] = ClinicalAttendance.objects.all().delete()[0]
            deleted['clinical_postings'] = ClinicalPosting.objects.all().delete()[0]
            deleted['room_allocations'] = RoomAllocation.objects.all().delete()[0]

            deleted['app_notifications'] = AppNotification.objects.all().delete()[0]
            deleted['announcements'] = Announcement.objects.all().delete()[0]
            deleted['calendar_events'] = CalendarEvent.objects.all().delete()[0]
            deleted['data_export_requests'] = DataExportRequest.objects.all().delete()[0]
            deleted['job_run_logs'] = JobRunLog.objects.all().delete()[0]
            deleted['sms_logs'] = SmsLog.objects.all().delete()[0]
            deleted['audit_logs'] = AuditLog.objects.all().delete()[0]

            deleted['course_offerings'] = CourseOffering.objects.all().delete()[0]
            deleted['academic_configs'] = AcademicConfig.objects.all().delete()[0]
            deleted['semesters'] = Semester.objects.all().delete()[0]
            deleted['academic_sessions'] = AcademicSession.objects.all().delete()[0]

            updated = StudentProfile.objects.all().update(
                current_programme_year=1,
                level=100,
                status='Active',
                academic_standing='GOOD_STANDING',
                gpa=0,
                cgpa=0,
                credits_earned=0,
                failed_courses_count=0,
                attendance_days_missed=0,
                is_deferred=False,
                repeat_count=0,
            )
            deleted['students_reset'] = updated

        if action not in ('full_reset', 'full_academic_reset'):
            AuditLog.objects.create(
                user_id=str(request.user.id),
                action='SYSTEM_RESET',
                entity_name=action,
                entity_id='',
                details=str(deleted),
                old_value={},
                new_value={},
            )

    total = sum(deleted.values())
    return Response({
        'message': f'Reset complete. {total} records affected.',
        'deleted': deleted,
    })


# ─── Standalone API Views ─────────────────────────────────────────────────────


@api_view(['GET'])
@permission_classes([AllowAny])
def health_check(request):
    """Public liveness endpoint. Detailed diagnostics are kept off this route."""
    from django.db import connection

    try:
        connection.ensure_connection()
        database = 'connected'
        overall = 'ok'
    except Exception:
        database = 'unavailable'
        overall = 'degraded'

    return JsonResponse({
        'status': overall,
        'message': 'UniFlow Backend is responsive',
        'version': '1.0.0-stable',
        'database': database,
    })


@api_view(['GET'])
@permission_classes([IsAdminGroup])
def health_diagnostics(request):
    """Authenticated operational diagnostics for database, Redis, and SMTP."""
    from django.conf import settings
    from django.db import connection
    from django.core.mail import get_connection as get_mail_connection

    checks = {}

    try:
        connection.ensure_connection()
        checks['database'] = 'ok'
    except Exception as e:
        checks['database'] = f'error: {e}'

    try:
        import redis as redis_client
        r = redis_client.from_url(
            settings.CELERY_BROKER_URL,
            socket_connect_timeout=0.2,
            socket_timeout=0.2,
        )
        r.ping()
        checks['redis'] = 'ok'
    except Exception as e:
        checks['redis'] = f'error: {e}'

    try:
        conn = get_mail_connection()
        conn.open()
        conn.close()
        checks['smtp'] = 'ok'
    except Exception as e:
        checks['smtp'] = f'error: {e}'

    return Response({
        'status': 'ok' if all(v == 'ok' for v in checks.values()) else 'degraded',
        'checks': checks,
    })



@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_current_user(request):
    """Return the authenticated user's full profile (student or staff)."""
    user = request.user
    # Firebase UID is stored as username by FirebaseAuthentication
    firebase_uid = user.username

    # Try student profile first
    try:
        profile = StudentProfile.objects.select_related('user').get(firebase_uid=firebase_uid)
        data = StudentProfileSerializer(profile).data
        data['role'] = 'STUDENT'
        data['id'] = profile.student_id  # Use student_id as the frontend ID
        return Response(_inject_permissions(data, user))
    except StudentProfile.DoesNotExist:
        pass

    # Try staff profile
    try:
        profile = StaffProfile.objects.select_related('user').get(firebase_uid=firebase_uid)
        data = StaffProfileSerializer(profile).data
        # Use Firestore document ID so pages still querying Firestore work correctly
        try:
            auth_map = UserAuthMap.objects.get(firebase_uid=firebase_uid)
            data['id'] = auth_map.user_doc_id
        except UserAuthMap.DoesNotExist:
            data['id'] = firebase_uid
        return Response(_inject_permissions(data, user))
    except StaffProfile.DoesNotExist:
        pass

    # Try user_auth_map as fallback
    try:
        auth_map = UserAuthMap.objects.get(firebase_uid=firebase_uid)
        return Response(_inject_permissions({
            'id': auth_map.user_doc_id,
            'user_id': user.pk,
            'role': auth_map.role,
            'email': auth_map.email or user.email,
            'name': user.get_full_name() or user.username,
        }, user))
    except UserAuthMap.DoesNotExist:
        pass

    # Minimal fallback from Django User.
    # Derive role from Django Group membership — never from `is_staff` alone
    # (Tutors, HODs, and Registrars all carry is_staff=True but are NOT Admins).
    # If no group is set, degrade to STUDENT.
    group_names = set(user.groups.values_list('name', flat=True))
    if 'Admin' in group_names:
        fallback_role = 'ADMIN'
    elif 'HOD' in group_names:
        fallback_role = 'HOD'
    elif 'Principal' in group_names:
        fallback_role = 'PRINCIPAL'
    elif 'Registrar' in group_names:
        fallback_role = 'REGISTRAR'
    elif 'Tutor' in group_names:
        fallback_role = 'TUTOR'
    elif 'Parent' in group_names:
        fallback_role = 'PARENT'
    else:
        fallback_role = 'STUDENT'
    return Response(_inject_permissions({
        'id': firebase_uid,
        'user_id': user.pk,
        'role': fallback_role,
        'email': user.email,
        'name': user.get_full_name() or user.username,
    }, user))


@api_view(['GET'])
@permission_classes([AllowAny])
@throttle_classes([ResolveEmailThrottle])
def resolve_user_email(request):
    """
    GET /api/v1/auth/resolve-email/?identifier=<id>
    Unauthenticated endpoint used during login to map a short identifier
    (student_id, staff user_doc_id) to an email address.
    Returns {"email": "..."} on success or 404.

    Only student_id / user_doc_id are accepted. The prior email-lookup branch
    was removed because it let any caller confirm whether an arbitrary email
    was registered, which is an enumeration oracle. A caller who already has
    the email can use Firebase sign-in directly.
    """
    identifier = request.query_params.get('identifier', '').strip()
    if not identifier:
        return Response({'detail': 'identifier is required.'}, status=status.HTTP_400_BAD_REQUEST)

    # Reject identifiers that look like emails — the intent is explicitly to
    # accept only short institution-issued identifiers, and the email-lookup
    # branch is gone. Returning 400 here matches other input-validation paths.
    if '@' in identifier:
        return Response(
            {'detail': 'Pass a student_id or staff identifier, not an email.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    from django.contrib.auth.models import User as DjangoUser

    # 1. Match by UserAuthMap.user_doc_id
    try:
        auth_map = UserAuthMap.objects.get(user_doc_id__iexact=identifier)
        email = auth_map.email
        if not email:
            # Resolve from linked Django user
            try:
                django_user = DjangoUser.objects.get(username=auth_map.firebase_uid)
                email = django_user.email
            except DjangoUser.DoesNotExist:
                pass
        if email:
            return Response({'email': email})
    except UserAuthMap.DoesNotExist:
        pass

    # 2. Match by StudentProfile.student_id
    try:
        profile = StudentProfile.objects.select_related('user').get(student_id__iexact=identifier)
        if profile.user.email:
            return Response({'email': profile.user.email})
    except StudentProfile.DoesNotExist:
        pass

    return Response({'detail': f'User [{identifier}] not found.'}, status=status.HTTP_404_NOT_FOUND)


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([LocalLoginThrottle])
def local_password_login(request):
    """
    Local-only password bridge for browser E2E when Firebase Auth is offline.
    Disabled in production and unless LOCAL_PASSWORD_AUTH_ENABLED is true.
    """
    from django.conf import settings
    from django.contrib.auth.models import User as DjangoUser
    from django.db.models import Q
    from authentication import _assign_role, _resolve_role_from_db, make_local_dev_token

    if not getattr(settings, 'LOCAL_PASSWORD_AUTH_ENABLED', False):
        return Response({'detail': 'Local password login is disabled.'}, status=status.HTTP_404_NOT_FOUND)

    identifier = (request.data.get('identifier') or '').strip()
    password = (request.data.get('password') or '').strip()
    if not identifier or not password:
        return Response({'detail': 'identifier and password are required.'}, status=status.HTTP_400_BAD_REQUEST)

    def log_failed(reason: str) -> None:
        try:
            AuditLog.objects.create(
                user_id='anonymous',
                action='LOCAL_LOGIN_FAILED',
                entity_name='auth',
                entity_id=identifier[:200],
                details=f'Local login failed: {reason}',
                new_value={
                    'identifier': identifier,
                    'ip_address': _client_ip(request),
                    'reason': reason,
                },
            )
        except Exception:
            pass

    user = None
    auth_map = None
    if '@' in identifier:
        user = DjangoUser.objects.filter(email__iexact=identifier).first()
        auth_map = UserAuthMap.objects.filter(email__iexact=identifier).first()
        if not user and auth_map:
            user = DjangoUser.objects.filter(username=auth_map.firebase_uid).first()
    else:
        auth_map = UserAuthMap.objects.filter(
            Q(user_doc_id__iexact=identifier) | Q(firebase_uid__iexact=identifier)
        ).first()
        if auth_map:
            user = auth_map.user or DjangoUser.objects.filter(username=auth_map.firebase_uid).first()
        if not user:
            profile = StudentProfile.objects.filter(student_id__iexact=identifier).select_related('user').first()
            if profile:
                user = profile.user

    if not user:
        log_failed('unknown_identifier')
        return Response({'detail': 'Authentication failed.'}, status=status.HTTP_401_UNAUTHORIZED)

    if not user.is_active:
        log_failed('inactive_account')
        return Response({'detail': 'Authentication failed.'}, status=status.HTTP_401_UNAUTHORIZED)

    password_ok = user.check_password(password)
    if not password_ok:
        log_failed('bad_password')
        return Response({'detail': 'Authentication failed.'}, status=status.HTTP_401_UNAUTHORIZED)

    role = (
        (auth_map.role if auth_map and auth_map.role else '')
        or _resolve_role_from_db(user.username, user.email or '', user, 'STUDENT')
    ).upper()
    _assign_role(user, role, sync_claims=False)
    token = make_local_dev_token(user, role)

    return Response({
        'token': f'local:{token}',
        'user': _inject_permissions({
            'id': user.username,
            'role': role,
            'email': user.email,
            'name': user.get_full_name() or user.username,
        }, user),
    })





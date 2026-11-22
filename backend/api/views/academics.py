"""
UniFlow SIS — Academics domain views.
"""

from collections import defaultdict

from rest_framework import viewsets, status, filters
from drf_spectacular.utils import extend_schema
from api.services.registration_service import RegistrationGateError
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from rest_framework.exceptions import PermissionDenied, ValidationError
from django.db.models import Q
from django.db import transaction, IntegrityError
from django.utils import timezone as tz
from django.contrib.auth.models import User, Group, Permission
from django.contrib.contenttypes.models import ContentType

from api.models import *  # noqa: F403
from api.serializers import *  # noqa: F403
from api.serializers.academics import BulkMountResultSerializer, ExamRegisterResponseSerializer
from api.services import RegistrationCompletenessService
from api.services.promotion_rules import get_resolved_promotion_rules_with_sources
from .permissions import (
    HasUniFlowPermission,
    IsAdminGroup,
    IsStaffRole,
    IsAdminOrHOD,
    IsAdminOrHODOrRegistrar,
    IsOwnerOrStaff,
    require_uniflow_permission,
    _in_group,
    _student_profile_for_user,
)


def _tutor_user_filter(user, field_prefix='tutor'):
    """Match course tutors across Django user, Firebase UID, and auth-map aliases."""
    identifiers = {
        str(user.pk),
        user.username,
        user.email,
    }
    staff_profile = getattr(user, 'staff_profile', None)
    if staff_profile is not None:
        identifiers.add(getattr(staff_profile, 'firebase_uid', '') or '')
    for auth_map in UserAuthMap.objects.filter(Q(user=user) | Q(firebase_uid=user.username)):
        identifiers.add(auth_map.firebase_uid)
        identifiers.add(auth_map.user_doc_id)
    identifiers = {value for value in identifiers if value}
    query = Q(**{field_prefix: user})
    query |= Q(**{f'{field_prefix}_id': user.pk})
    query |= Q(**{f'{field_prefix}__username__in': identifiers})
    if user.email:
        query |= Q(**{f'{field_prefix}__email__iexact': user.email})
    return query


def _hod_department_name(user) -> str:
    staff = StaffProfile.objects.filter(user=user).first()
    return (staff.department if staff else '').strip()


def _hod_can_manage_department(user, department_name: str) -> bool:
    if _in_group(user, 'Admin'):
        return True
    if not _in_group(user, 'HOD'):
        return True
    hod_dept = _hod_department_name(user)
    target_dept = (department_name or '').strip()
    return bool(hod_dept and target_dept and hod_dept.casefold() == target_dept.casefold())


def _enforce_hod_department_name(user, department_name: str, label='department'):
    if not _hod_can_manage_department(user, department_name):
        raise PermissionDenied(f'HODs may only manage {label} in their department.')


def _enforce_hod_department(user, department, label='department'):
    if _in_group(user, 'Admin') or not _in_group(user, 'HOD'):
        return
    if department is not None and getattr(department, 'hod_id', None) == user.id:
        return
    _enforce_hod_department_name(user, getattr(department, 'name', '') or '', label)


def _enforce_hod_course_scope(user, course, label='courses'):
    _enforce_hod_department_name(user, getattr(course, 'department', '') or '', label)


def _enforce_hod_programme_scope(user, programme, label='programmes'):
    _enforce_hod_department(user, getattr(programme, 'department', None), label)


def _programme_department_name(programme_id: str) -> str:
    raw_programme_id = str(programme_id or '').strip()
    if not raw_programme_id:
        return ''
    programme = None
    if raw_programme_id.isdigit():
        programme = Programme.objects.select_related('department').filter(pk=int(raw_programme_id)).first()
    if programme is None:
        programme = Programme.objects.select_related('department').filter(
            legacy_firestore_id=raw_programme_id
        ).first()
    if programme is None:
        programme = Programme.objects.select_related('department').filter(
            name__iexact=raw_programme_id
        ).first()
    if programme is None or not programme.department_id:
        return ''
    return (programme.department.name or '').strip()


def _enforce_hod_registration_scope(user, student, offerings):
    if not _in_group(user, 'HOD') or _in_group(user, 'Admin', 'Registrar'):
        return
    hod_dept = _hod_department_name(user)
    student_dept = (getattr(student, 'department', '') or '').strip()
    if not hod_dept or not student_dept or hod_dept.casefold() != student_dept.casefold():
        raise PermissionDenied('HODs may manage registrations only for students in their department.')

    for offering in offerings:
        course = getattr(offering, 'course', None)
        course_dept = (getattr(course, 'department', '') or '').strip()
        if not course_dept or hod_dept.casefold() != course_dept.casefold():
            raise PermissionDenied('HODs may manage registrations only for offerings in their department.')
        programme_id = getattr(offering, 'programme_id', '') or ''
        if programme_id:
            programme_dept = _programme_department_name(programme_id)
            if not programme_dept or hod_dept.casefold() != programme_dept.casefold():
                raise PermissionDenied('HODs may manage registrations only for programmes in their department.')


def _enforce_hod_student_scope(user, student):
    if not _in_group(user, 'HOD') or _in_group(user, 'Admin', 'Registrar'):
        return
    hod_dept = _hod_department_name(user)
    student_dept = (getattr(student, 'department', '') or '').strip()
    if not hod_dept or not student_dept or hod_dept.casefold() != student_dept.casefold():
        raise PermissionDenied('HODs may manage only students in their department.')


def _academic_year_start(academic_year: str) -> int:
    return int(str(academic_year).split('/')[0])


def _programme_keys(raw_programme_id: str) -> set[str]:
    raw = str(raw_programme_id or '').strip()
    keys = {raw.casefold()} if raw else set()
    programme = None
    if raw.isdigit():
        programme = Programme.objects.filter(pk=int(raw)).first()
    if programme is None and raw:
        programme = Programme.objects.filter(legacy_firestore_id=raw).first()
    if programme is None and raw:
        programme = Programme.objects.filter(name__iexact=raw).first()
    if programme is not None:
        keys.update(
            value.casefold()
            for value in [
                str(programme.pk),
                programme.name,
                programme.legacy_firestore_id or '',
            ]
            if value
        )
    return keys


def _student_matches_offering_cohort(student, offering):
    if int(getattr(student, 'level', 0) or 0) != int(getattr(offering, 'level', 0) or 0):
        return False
    offering_programme = str(getattr(offering, 'programme_id', '') or '').strip()
    if not offering_programme:
        return True
    return bool(_programme_keys(getattr(student, 'program', '') or '') & _programme_keys(offering_programme))


def _validation_detail(exc):
    detail = getattr(exc, 'detail', str(exc))
    if isinstance(detail, list) and detail:
        return str(detail[0])
    if isinstance(detail, dict) and 'detail' in detail:
        return str(detail['detail'])
    return str(detail)


class CourseViewSet(viewsets.ModelViewSet):
    """
    /api/courses/
    Course catalog CRUD.
    """

    queryset = Course.objects.all()
    serializer_class = CourseSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['code', 'title', 'department']
    ordering_fields = ['code', 'title', 'credits']

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('academics.manage_courses'), IsAdminOrHOD()]

    def perform_create(self, serializer):
        _enforce_hod_department_name(
            self.request.user,
            serializer.validated_data.get('department', ''),
            'courses',
        )
        serializer.save()

    def perform_update(self, serializer):
        department = serializer.validated_data.get('department', serializer.instance.department)
        _enforce_hod_department_name(self.request.user, department, 'courses')
        serializer.save()

    def perform_destroy(self, instance):
        _enforce_hod_department_name(self.request.user, instance.department, 'courses')
        instance.delete()



class CourseOfferingViewSet(viewsets.ModelViewSet):
    """
    /api/course-offerings/
    Mounted course offerings per semester.
    """

    queryset = CourseOffering.objects.select_related('course', 'tutor').all()
    serializer_class = CourseOfferingSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['course__code', 'course__title', 'semester']
    ordering_fields = ['year', 'semester', 'course__code']

    def _filter_result_entry_targets(self, qs):
        """
        Tutors should only see offerings that still need CA work.

        Once every registered student has a released CA row, the course leaves
        the result-entry picker. A DEPT_RETURNED row is the one exception: that
        course must reappear so the tutor can correct and resubmit CA.
        """
        visible_ids = []
        completed_statuses = {
            'SUBMITTED',
            'DEPT_APPROVED',
            'PRINCIPAL_APPROVED',
            'EXAMS_APPROVED',
            'BOARD_APPROVED',
            'APPROVED',
            'PUBLISHED',
        }
        for offering in qs.prefetch_related('registrations'):
            student_ids = list(
                offering.registrations.values_list('student_id', flat=True)
            )
            if not student_ids:
                visible_ids.append(offering.pk)
                continue

            semester_id = offering.standard_semester_id
            results = AcademicResult.objects.filter(
                student_id__in=student_ids,
                course_code=offering.course.code,
                semester_id=semester_id,
            )
            if results.filter(status='DEPT_RETURNED').exists():
                visible_ids.append(offering.pk)
                continue

            draft_or_missing = (
                results.filter(status='DRAFT').exists()
                or results.values('student_id').distinct().count() < len(set(student_ids))
            )
            if draft_or_missing:
                visible_ids.append(offering.pk)
                continue

            completed_count = (
                results
                .filter(status__in=completed_statuses)
                .values('student_id')
                .distinct()
                .count()
            )
            if completed_count < len(set(student_ids)):
                visible_ids.append(offering.pk)

        return qs.filter(pk__in=visible_ids)

    def get_queryset(self):
        user = self.request.user
        qs = CourseOffering.objects.select_related('course', 'tutor').all()
        assigned_to_me = self.request.query_params.get('assigned_to_me') in ('1', 'true', 'yes')
        if assigned_to_me:
            qs = qs.filter(_tutor_user_filter(user))
        if (
            not assigned_to_me
            and
            getattr(self, 'action', None) == 'list'
            and _in_group(user, 'HOD')
            and not _in_group(user, 'Admin')
        ):
            hod_dept = _hod_department_name(user)
            if hod_dept:
                qs = qs.filter(course__department=hod_dept)
            else:
                qs = qs.none()
        if _in_group(user, 'Tutor') and not _in_group(user, 'Admin', 'HOD'):
            qs = qs.filter(_tutor_user_filter(user))
        semester = self.request.query_params.get('semester')
        year = self.request.query_params.get('year')
        session_id = self.request.query_params.get('session_id')
        semester_id = self.request.query_params.get('semester_id')
        semester_type = self.request.query_params.get('semester_type')
        department = self.request.query_params.get('department')
        programme_id = self.request.query_params.get('programme_id')
        if semester_id:
            sem = Semester.objects.select_related('academic_session').filter(pk=semester_id).first()
            if sem is None:
                return qs.none()
            qs = qs.filter(
                year=sem.academic_session.start_year,
                semester=str(sem.semester_number),
                semester_type=sem.semester_type,
            )
        elif session_id:
            session = AcademicSession.objects.filter(pk=session_id).first()
            if session is None:
                return qs.none()
            qs = qs.filter(year=session.start_year)
        if semester:
            qs = qs.filter(semester=semester)
        if year:
            qs = qs.filter(year=year)
        if semester_type:
            qs = qs.filter(semester_type=semester_type)
        if department:
            qs = qs.filter(course__department=department)
        if programme_id:
            qs = qs.filter(programme_id=str(programme_id))
        if (
            self.request.query_params.get('for_results_entry') in ('1', 'true', 'yes')
            and (
                (_in_group(user, 'Tutor') and not _in_group(user, 'Admin', 'HOD'))
                or assigned_to_me
            )
        ):
            qs = self._filter_result_entry_targets(qs)
        return qs

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('academics.manage_mounting'), IsAdminOrHOD()]

    def _enforce_hod_department_scope(self, request, course):
        """Admins unrestricted. HODs may only touch offerings whose course
        belongs to their own department. Fails closed on missing profile/dept.
        """
        if _in_group(request.user, 'Admin'):
            return
        if not _in_group(request.user, 'HOD'):
            return
        hod_dept = getattr(getattr(request.user, 'staff_profile', None), 'department', '') or ''
        course_dept = (course.department or '') if course is not None else ''
        if not hod_dept or hod_dept != course_dept:
            raise PermissionDenied(
                f"HODs can only manage courses in their own department "
                f"(your department: '{hod_dept or 'unset'}', "
                f"course department: '{course_dept or 'unset'}')."
            )

    @staticmethod
    def _snapshot(offering):
        deadline = getattr(offering, 'registration_deadline', None)
        return {
            'tutor_id': offering.tutor_id,
            'type': offering.type,
            'level': offering.level,
            'is_registration_open': getattr(offering, 'is_registration_open', None),
            'registration_deadline': deadline.isoformat() if deadline else None,
        }

    def _write_mount_audit(self, request, saved, old_snapshot):
        is_update = old_snapshot is not None
        new_snapshot = self._snapshot(saved)
        if is_update:
            details = (
                f"Overwrote {saved.course.code} mount for {saved.semester} "
                f"(tutor {old_snapshot.get('tutor_id')} → {new_snapshot.get('tutor_id')})"
            )
            action_name = 'COURSE_MOUNT_UPDATED'
        else:
            details = f"Mounted {saved.course.code} for {saved.semester} (level {saved.level})"
            action_name = 'COURSE_MOUNT_CREATED'
        AuditLog.objects.create(
            user_id=request.user.username,
            action=action_name,
            entity_name='CourseOffering',
            entity_id=str(saved.pk),
            old_value=old_snapshot,
            new_value=new_snapshot,
            details=details,
        )

    def _upsert_response(self, serializer, existing_snapshot):
        body = dict(serializer.data)
        body['mount_meta'] = {
            'is_update': existing_snapshot is not None,
            'previous_tutor_id': existing_snapshot.get('tutor_id') if existing_snapshot else None,
        }
        code = status.HTTP_200_OK if existing_snapshot is not None else status.HTTP_201_CREATED
        return Response(body, status=code)

    def create(self, request, *args, **kwargs):
        return self._upsert_one(request, request.data)

    @extend_schema(request=BulkMountOfferingsSerializer, responses=BulkMountResultSerializer(many=True))
    @action(detail=False, methods=['post'], url_path='bulk-mount', pagination_class=None)
    @transaction.atomic
    def bulk_mount(self, request):
        envelope = BulkMountOfferingsSerializer(data=request.data)
        envelope.is_valid(raise_exception=True)
        results = []
        for data in envelope.validated_data['offerings']:
            response = self._upsert_one(request, data)
            if not 200 <= response.status_code < 300:
                transaction.set_rollback(True)
                return response
            results.append(response.data)
        # Successful items have transactional mount audits; refused batches
        # retain the ordinary middleware HTTP audit.
        request._request._skip_audit_log = True
        return Response(results)

    @extend_schema(request=BulkRegistrationSerializer, responses=CourseOfferingSerializer(many=True))
    @action(detail=False, methods=['post'], url_path='bulk-registration', pagination_class=None)
    @transaction.atomic
    def bulk_registration(self, request):
        envelope = BulkRegistrationSerializer(data=request.data)
        envelope.is_valid(raise_exception=True)
        data = envelope.validated_data
        deadline = data['registration_deadline']
        if data['is_registration_open']:
            if deadline is None:
                raise ValidationError({'detail': 'Please set a registration deadline before opening registration.'})
            if deadline <= tz.now():
                raise ValidationError({'detail': 'Registration deadline must be in the future.'})
        results = []
        for pk in data['ids']:
            offering = CourseOffering.objects.select_related('course').filter(pk=pk).first()
            if offering is None:
                transaction.set_rollback(True)
                return Response({'detail': f'Course offering {pk} not found.'}, status=400)
            self._enforce_hod_department_scope(request, offering.course)
            serializer = self.get_serializer(offering, data={
                'is_registration_open': data['is_registration_open'], 'registration_deadline': deadline,
            }, partial=True)
            serializer.is_valid(raise_exception=True)
            serializer.save()
            results.append(serializer.data)
        return Response(results)

    def _upsert_one(self, request, data):
        """Upsert: if (course, semester, year, level) already exists, update it.

        HOD department scoping (Admins bypass) is enforced before any write.
        Every create/update emits an AuditLog row and the response carries a
        ``mount_meta`` block so the frontend can distinguish overwrites.

        Race-safe: concurrent POSTs for the same key land on the unique
        constraint, the loser catches IntegrityError and falls through to the
        update branch instead of surfacing a 500.
        """
        lookup = {
            'course_id': data.get('course'),
            'semester': data.get('semester'),
            'year': data.get('year'),
            'level': data.get('level', 100),
            'semester_type': data.get('semester_type', data.get('semesterType', 'REGULAR')),
            'programme_id': str(data.get('programme_id', data.get('programmeId', '')) or ''),
        }

        course = Course.objects.filter(pk=lookup['course_id']).first()
        if course is None:
            return Response(
                {'detail': f"Course {lookup['course_id']} not found."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        self._enforce_hod_department_scope(request, course)

        try:
            with transaction.atomic():
                existing = CourseOffering.objects.filter(**lookup).first()
                old_snapshot = self._snapshot(existing) if existing else None
                if existing is not None:
                    serializer = self.get_serializer(existing, data=data, partial=True)
                    serializer.is_valid(raise_exception=True)
                    saved = serializer.save()
                    self._write_mount_audit(request, saved, old_snapshot)
                    return self._upsert_response(serializer, old_snapshot)

                serializer = self.get_serializer(data=data)
                serializer.is_valid(raise_exception=True)
                saved = serializer.save()
                self._write_mount_audit(request, saved, None)
                return self._upsert_response(serializer, None)
        except IntegrityError:
            existing = CourseOffering.objects.get(**lookup)
            old_snapshot = self._snapshot(existing)
            serializer = self.get_serializer(existing, data=data, partial=True)
            serializer.is_valid(raise_exception=True)
            saved = serializer.save()
            self._write_mount_audit(request, saved, old_snapshot)
            return self._upsert_response(serializer, old_snapshot)

    def perform_update(self, serializer):
        self._enforce_hod_department_scope(self.request, serializer.instance.course)
        serializer.save()

    def perform_destroy(self, instance):
        self._enforce_hod_department_scope(self.request, instance.course)
        instance.delete()



class AcademicSessionViewSet(viewsets.ModelViewSet):
    """
    /api/v1/academic-sessions/

    GET (list + retrieve) — any authenticated user. Used by SessionSelect.
    POST (create) — admin only. P2a Academic Years card surfaces this for
    in-app session creation; HODs see the list but cannot add new years.

    PUT / PATCH / DELETE are intentionally disabled — edit-by-label is
    risky given downstream Semester foreign keys, and delete would cascade
    catastrophically. Sessions are append-only from the SIS app's
    perspective; legacy-fixup edits still go through Django admin.
    """
    queryset = AcademicSession.objects.all()
    serializer_class = AcademicSessionSerializer
    http_method_names = ['get', 'post', 'head', 'options']
    ordering = ['-start_year']

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('academics.manage_sessions'), IsAdminGroup()]

    @action(
        detail=True,
        methods=['post'],
        url_path='resit-window',
        permission_classes=[require_uniflow_permission('academics.manage_sessions'), IsAdminGroup],
    )
    def resit_window(self, request, pk=None):
        session = self.get_object()
        raw_closed = request.data.get('closed', request.data.get('resit_window_closed'))
        if raw_closed is None:
            return Response(
                {'detail': 'closed is required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if isinstance(raw_closed, str):
            closed = raw_closed.lower() in ('1', 'true', 'yes', 'closed')
        else:
            closed = bool(raw_closed)
        session.resit_window_closed = closed
        session.save(update_fields=['resit_window_closed'])
        return Response(AcademicSessionSerializer(session).data)

    @action(
        detail=True,
        methods=['post'],
        url_path='bypass-attendance-check',
        permission_classes=[require_uniflow_permission('academics.manage_sessions'), IsAdminGroup],
    )
    def bypass_attendance_check(self, request, pk=None):
        session = self.get_object()
        raw_enabled = request.data.get('enabled', request.data.get('bypass_attendance_check'))
        if raw_enabled is None:
            return Response(
                {'detail': 'enabled is required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if isinstance(raw_enabled, str):
            enabled = raw_enabled.lower() in ('1', 'true', 'yes', 'enabled')
        else:
            enabled = bool(raw_enabled)
        session.bypass_attendance_check = enabled
        session.save(update_fields=['bypass_attendance_check'])
        return Response(AcademicSessionSerializer(session).data)


class SemesterViewSet(viewsets.ModelViewSet):
    """
    /api/v1/semesters/
    CRUD for Semester records. Admin/HOD may write; authenticated users may read.
    """
    queryset = Semester.objects.select_related('academic_session').all()
    serializer_class = SemesterSerializer
    filter_backends = [filters.OrderingFilter]
    ordering_fields = ['academic_session__start_year', 'sequence']
    ordering = ['academic_session__start_year', 'sequence']

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('academics.manage_semesters'), IsAdminOrHOD()]


def _registration_gate_detail(error, *, finalize):
    if error.code == 'hold':
        return 'Registration blocked: you have an active hold on your account. Contact administration.'
    offering = error.offering
    if error.code == 'closed':
        return f'Course registration is currently closed for {offering.course.code}.' if finalize else 'Course registration is currently closed for this offering.'
    if finalize:
        return f'The registration deadline for {offering.course.code} has passed.'
    return f'The registration deadline for {offering.course.code} has passed ({offering.registration_deadline.strftime("%Y-%m-%d %H:%M UTC")}).'


class CourseRegistrationViewSet(viewsets.ModelViewSet):
    """
    /api/registrations/
    Student course registrations.

    Business Rule: POST is blocked with HTTP 400 if the student's StudentBill
    for the relevant semester is not status='PAID'.  The whole operation runs
    inside transaction.atomic to ensure atomicity.
    """

    serializer_class = CourseRegistrationSerializer

    def list(self, request, *args, **kwargs):
        offering_param = request.query_params.get('offering') or request.query_params.get('course_id')
        is_results_entry = request.query_params.get('for_results_entry') in ('1', 'true', 'yes')
        if offering_param and is_results_entry:
            offering = (
                CourseOffering.objects
                .filter(pk=offering_param)
                .select_related('course')
                .first()
            )
            if offering and offering.semester_type == 'RESIT':
                semester_ids = {
                    offering.standard_semester_id,
                    f'{offering.standard_semester_id}_RESIT',
                }
                original_offering = (
                    CourseOffering.objects
                    .filter(
                        course=offering.course,
                        year=offering.year,
                        semester=offering.semester,
                        semester_type='REGULAR',
                        level=offering.level,
                        programme_id=offering.programme_id,
                    )
                    .first()
                )
                rows = []
                registrations = (
                    ResitRegistration.objects
                    .filter(
                        resit_mount__course_code=offering.course.code,
                        resit_mount__semester_id__in=semester_ids,
                        original_result__mount_id=str(original_offering.id) if original_offering else '',
                    )
                    .select_related('student', 'resit_mount', 'original_result')
                    .order_by('student__student_id', 'id')
                )
                for reg in registrations:
                    student_name = reg.student.user.get_full_name() or reg.student.user.username or reg.student.student_id
                    rows.append({
                        'id': f'resit-{reg.id}',
                        'student': reg.student_id,
                        'offering': offering.id,
                        'registration_type': 'RESIT',
                        'registration_status': 'REGISTERED',
                        'student_name': student_name,
                        'student_id_number': reg.student.student_id,
                        'registered_at': reg.registered_at,
                        'resit_registration': reg.id,
                        'original_result': reg.original_result_id,
                    })
                return Response(rows)
        return super().list(request, *args, **kwargs)

    def get_queryset(self):
        user = self.request.user
        qs = CourseRegistration.objects.select_related(
            'student__user', 'offering__course'
        )
        if _in_group(user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
            # Staff can filter by student query param (student_id string)
            student_param = self.request.query_params.get('student')
            if student_param:
                qs = qs.filter(student__student_id=student_param)
            
            # Support both 'offering' (standard) and 'course_id' (frontend compatibility)
            offering_param = self.request.query_params.get('offering') or self.request.query_params.get('course_id')
            if offering_param:
                qs = qs.filter(offering_id=offering_param)

            # Isolation: Tutors only see registrations for their own courses
            if _in_group(user, 'Tutor') and not _in_group(user, 'Admin', 'HOD'):
                qs = qs.filter(_tutor_user_filter(user, 'offering__tutor'))

            if self.request.query_params.get('for_results_entry') in ('1', 'true', 'yes'):
                service = RegistrationCompletenessService()
                registration_rows = list(qs.values_list('id', 'offering_id', 'student_id'))
                student_ids_by_offering = defaultdict(set)
                for _registration_id, registration_offering_id, registration_student_id in registration_rows:
                    student_ids_by_offering[registration_offering_id].add(registration_student_id)

                offerings = {
                    offering.id: offering
                    for offering in CourseOffering.objects.filter(id__in=student_ids_by_offering.keys()).select_related('course')
                }
                complete_student_ids_by_offering = {}
                for registration_offering_id, registration_student_ids in student_ids_by_offering.items():
                    offering = offerings.get(registration_offering_id)
                    if offering is None:
                        complete_student_ids_by_offering[registration_offering_id] = set()
                        continue
                    complete_student_ids_by_offering[registration_offering_id] = service.bulk_complete_student_ids(
                        semester=offering.semester,
                        offering=offering,
                        student_ids=registration_student_ids,
                    )

                complete_registration_ids = [
                    registration_id
                    for registration_id, registration_offering_id, registration_student_id in registration_rows
                    if registration_student_id in complete_student_ids_by_offering.get(registration_offering_id, set())
                ]
                qs = qs.filter(id__in=complete_registration_ids)

            return qs.all()
        profile = _student_profile_for_user(user)
        if not profile:
            return CourseRegistration.objects.none()
        return qs.filter(student=profile)

    def get_permissions(self):
        if self.action == 'completeness':
            return [IsAdminOrHODOrRegistrar()]
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        if self.action in ('create', 'finalize'):
            # Authenticated users may create; business-logic gate is in create()
            return [IsAuthenticated()]
        if self.action == 'destroy':
            # Authenticated users may attempt destroy; ownership + result
            # status gate runs in destroy().
            return [IsAuthenticated()]
        return [IsAdminOrHOD()]

    def perform_update(self, serializer):
        registration = serializer.instance
        for field in ("student", "offering"):
            related = serializer.validated_data.get(field)
            if related is not None and related.pk != getattr(registration, f"{field}_id"):
                raise ValidationError({field: "Registration identity cannot be changed."})
        serializer.save()

    def destroy(self, request, *args, **kwargs):
        """Drop a registration. Non-staff students may only drop their own,
        and may not drop a registration whose course has any AcademicResult
        that has left DRAFT status (would orphan a submitted/approved/published
        grade). Admin may override."""
        registration = self.get_object()
        user = request.user
        is_staff = _in_group(user, 'Admin', 'HOD', 'Registrar')
        _enforce_hod_registration_scope(user, registration.student, [registration.offering])
        if not is_staff:
            if registration.student.firebase_uid != user.username:
                return Response(
                    {'detail': 'You may only drop your own registrations.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
        course_code = registration.offering.course.code
        semester_id = registration.offering.standard_semester_id
        blocking_result = AcademicResult.objects.filter(
            student=registration.student,
            course_code=course_code,
            semester_id=semester_id,
        ).exclude(status='DRAFT').exists()
        if blocking_result and not _in_group(user, 'Admin'):
            return Response(
                {
                    'detail': (
                        f'Cannot drop {course_code}: a result has already been '
                        'submitted or approved. Contact the Admin office to '
                        'reverse this.'
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        return super().destroy(request, *args, **kwargs)

    @action(detail=False, methods=['get'], url_path='completeness', permission_classes=[IsAdminOrHOD])
    def completeness(self, request):
        academic_year = request.query_params.get('academic_year') or request.query_params.get('academicYear')
        semester = request.query_params.get('semester')
        if not academic_year or not semester:
            return Response(
                {'detail': 'academic_year and semester are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        department = request.query_params.get('department') or ''
        if _in_group(request.user, 'HOD') and not _in_group(request.user, 'Admin'):
            department = _hod_department_name(request.user)
            if not department:
                return Response(
                    {'detail': 'Your staff profile has no department set.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
        payload = RegistrationCompletenessService().cohort_audit(
            academic_year=academic_year,
            semester=semester,
            programme_id=request.query_params.get('programme') or request.query_params.get('programme_id'),
            level=request.query_params.get('level'),
            department=department or None,
        )
        return Response(payload)

    @extend_schema(responses=ExamRegisterResponseSerializer)
    @action(detail=False, methods=['get'], url_path='exam-register', permission_classes=[IsAdminOrHOD], pagination_class=None)
    def exam_register(self, request):
        academic_year = request.query_params.get('academic_year') or request.query_params.get('academicYear')
        semester = request.query_params.get('semester')
        if not academic_year or not semester:
            return Response(
                {'detail': 'academic_year and semester are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        department = request.query_params.get('department') or ''
        if _in_group(request.user, 'HOD') and not _in_group(request.user, 'Admin'):
            department = _hod_department_name(request.user)
            if not department:
                return Response(
                    {'detail': 'Your staff profile has no department set.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
        audit = RegistrationCompletenessService().cohort_audit(
            academic_year=academic_year,
            semester=semester,
            programme_id=request.query_params.get('programme') or request.query_params.get('programme_id'),
            level=request.query_params.get('level'),
            department=department or None,
        )
        registered = [
            row for row in audit['complete'] + audit['incomplete']
            if row.get('registered_courses')
        ]
        exam_holds = defaultdict(set)
        for hold in Hold.objects.filter(is_active=True, student_id__in=[row['student_pk'] for row in registered]):
            if any(action in (hold.blocked_actions or []) for action in ('EXAM', 'EXAM_ENTRY', 'ALL')):
                exam_holds[hold.student_id].add(hold.type)
        held_off = [
            {'student_id': row['student_id'], 'student_name': row['student_name'],
             'hold_type': ', '.join(sorted(exam_holds[row['student_pk']]))}
            for row in registered if row['student_pk'] in exam_holds
        ]
        registered = [row for row in registered if row['student_pk'] not in exam_holds]
        course_map = {}
        for row in registered:
            for course in row.get('registered_courses', []):
                course_map[course['code']] = course['title']
        courses = [
            {'code': code, 'title': course_map[code]}
            for code in sorted(course_map)
        ]
        return Response({
            'academic_year': academic_year,
            'semester': str(semester),
            'department': department,
            'courses': courses,
            'students': registered,
            'held_off': held_off,
            'summary': {
                'students': len(registered),
                'courses': len(courses),
                'held_off': len(held_off),
            },
        })

    @action(detail=False, methods=['post'], url_path='finalize')
    @transaction.atomic
    def finalize(self, request):
        raw_student = request.data.get('student') or request.data.get('student_id') or request.data.get('studentId')
        profile = None
        if raw_student:
            student_q = Q(student_id=raw_student)
            if str(raw_student).isdigit():
                student_q |= Q(pk=int(raw_student))
            profile = StudentProfile.objects.filter(student_q).select_related('user').first()
        if profile is None:
            profile = _student_profile_for_user(request.user)
        if profile is None:
            return Response({'detail': 'Student profile not found.'}, status=status.HTTP_404_NOT_FOUND)

        if not _in_group(request.user, 'Admin', 'HOD', 'Registrar'):
            if profile.firebase_uid != request.user.username:
                return Response(
                    {'detail': 'You may only finalize registration for your own profile.'},
                    status=status.HTTP_403_FORBIDDEN,
                )

        raw_offerings = request.data.get('offerings') or request.data.get('offering_ids') or []
        if not raw_offerings and request.data.get('selections'):
            raw_offerings = [
                item.get('offering') or item.get('offeringId') or item.get('offering_id')
                for item in request.data.get('selections', [])
            ]
        offering_ids = [int(v) for v in raw_offerings if str(v).isdigit()]
        if not offering_ids:
            return Response({'detail': 'At least one offering is required.'}, status=status.HTTP_400_BAD_REQUEST)

        offerings = list(CourseOffering.objects.filter(id__in=offering_ids).select_related('course'))
        if len(offerings) != len(set(offering_ids)):
            return Response({'detail': 'One or more course offerings were not found.'}, status=status.HTTP_400_BAD_REQUEST)
        _enforce_hod_registration_scope(request.user, profile, offerings)
        first = offerings[0]
        semester_id = first.standard_semester_id
        academic_year = f'{first.year}/{first.year + 1}'
        semester = first.semester
        for offering in offerings:
            if offering.standard_semester_id != semester_id or offering.semester_type != 'REGULAR':
                return Response(
                    {'detail': 'All regular registrations must belong to the same academic year and semester.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        from api.services import RegistrationService
        registration_service = RegistrationService()
        try:
            clearance_state = registration_service.check_registration_gates(profile, semester_id, 'REGULAR', offerings)
        except ValidationError as exc:
            return Response({'detail': _validation_detail(exc)}, status=400)
        except RegistrationGateError as exc:
            return Response({'detail': _registration_gate_detail(exc, finalize=True)}, status=400)

        missing = RegistrationCompletenessService().missing_for_selection(
            student=profile,
            offering_ids=offering_ids,
            academic_year=academic_year,
            semester=semester,
        )
        if missing['missing_courses']:
            return Response(
                {
                    'detail': 'Registration incomplete. All required courses must be registered before finalization.',
                    **missing,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        existing = CourseRegistration.objects.filter(
            student=profile,
            registration_type='REGULAR',
            offering__year=first.year,
            offering__semester=semester,
            offering__semester_type='REGULAR',
        )
        existing.exclude(offering_id__in=offering_ids).delete()
        created = 0
        for offering in offerings:
            _, was_created = CourseRegistration.objects.get_or_create(
                student=profile,
                offering=offering,
                defaults={'registration_type': 'REGULAR'},
            )
            if was_created:
                created += 1
        status_row = RegistrationCompletenessService().student_status(profile, academic_year, semester)
        return Response({'created': created, 'registration': status_row})

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        """
        Enforce registration gate + fee-cleared check before registering a course.
        Uses transaction.atomic to prevent partial writes.
        """
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        # Pop the helper field — it is not a model field. It is accepted for
        # backwards compatibility with older clients but its value is IGNORED:
        # the fee gate always runs against the offering's semester so a
        # caller cannot point the gate at a different (already-paid) semester
        # than the one they are registering for.
        # (Codex adversarial finding: critical — fixed.)
        serializer.validated_data.pop('semester_id', None)

        student: StudentProfile = serializer.validated_data['student']
        offering: CourseOffering = serializer.validated_data['offering']
        _enforce_hod_registration_scope(request.user, student, [offering])

        # Non-admin/HOD students may only register themselves
        if not _in_group(request.user, 'Admin', 'HOD', 'Registrar'):
            if student.firebase_uid != request.user.username:
                return Response(
                    {'detail': 'You may only register courses for your own profile.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
            if serializer.validated_data.get('registration_type') != 'TRAIL':
                return Response(
                    {'detail': 'Use registration finalization to submit all required regular courses together.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        # Semester is ALWAYS derived from the offering. No caller override.
        semester_id = offering.standard_semester_id

        # ── Eligibility (AcademicConfig + fee gate + bill) ───────────────────
        # Fail-closed per Phase 2: the service checks the SPECIFIC semester's
        # AcademicConfig (not just the latest), the new fee_gate_open flag, and
        # the student's bill status. It honours the legacy `fee_gate_enabled`
        # feature flag as an ops kill-switch.
        from api.services import RegistrationService
        registration_service = RegistrationService()
        registration_type = serializer.validated_data.get('registration_type') or 'REGULAR'
        try:
            clearance_state = registration_service.check_registration_gates(student, semester_id, registration_type, [offering])
        except ValidationError as exc:
            return Response({'detail': _validation_detail(exc)}, status=400)
        except RegistrationGateError as exc:
            return Response({'detail': _registration_gate_detail(exc, finalize=False)}, status=400)

        # ── Resit/Trail guard ────────────────────────────────────────────────
        if serializer.validated_data.get('registration_type') == 'TRAIL':
            course_code = offering.course.code
            # Gate 1: student must have a prior published failing grade (E)
            has_failing_grade = AcademicResult.objects.filter(
                student=student,
                course_code=course_code,
                grade_letter='E',
                status='PUBLISHED',
            ).exists()
            if not has_failing_grade:
                return Response(
                    {
                        'detail': (
                            'Student has no failing grade for this course '
                            'and cannot register for the resit.'
                        ),
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            # Gate 2: a ResitMount must be open for this course+semester
            resit_exists = ResitMount.objects.filter(
                course_code=course_code,
                semester_id=semester_id,
                is_active=True,
            ).exists()
            if not resit_exists:
                return Response(
                    {
                        'detail': (
                            f'No active resit session exists for {course_code} '
                            f'in semester {semester_id}. '
                            'Contact your HOD or Registrar to open a resit session.'
                        ),
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
        # ── End resit guard ──────────────────────────────────────────────────

        self.perform_create(serializer)
        headers = self.get_success_headers(serializer.data)
        return Response(serializer.data, status=status.HTTP_201_CREATED, headers=headers)




# ─── Phase 2–7 ViewSets ─────────────────────────────────────────────────────

class RegistrationClearanceViewSet(viewsets.ModelViewSet):
    serializer_class = RegistrationClearanceSerializer
    permission_classes = [
        require_uniflow_permission('registrations.manage_clearances'),
        IsAdminOrHOD,
    ]
    filter_backends = [filters.OrderingFilter]
    ordering_fields = ['updated_at', 'created_at', 'status', 'registration_type']
    ordering = ['-updated_at']

    def get_permissions(self):
        if self.action == 'effective':
            return [IsAuthenticated()]
        return [
            require_uniflow_permission('registrations.manage_clearances')(),
            IsAdminOrHOD(),
        ]

    def get_queryset(self):
        qs = RegistrationClearance.objects.select_related(
            'student__user',
            'academic_config',
            'granted_by',
        )
        academic_config_id = self.request.query_params.get('academic_config_id') or self.request.query_params.get('academic_config')
        if academic_config_id:
            qs = qs.filter(academic_config_id=academic_config_id)
        registration_type = (self.request.query_params.get('registration_type') or '').upper()
        if registration_type:
            qs = qs.filter(registration_type=registration_type)
        status_param = (self.request.query_params.get('status') or '').upper()
        if status_param:
            qs = qs.filter(status=status_param)
        student_id = self.request.query_params.get('student') or self.request.query_params.get('student_id')
        if student_id:
            qs = qs.filter(Q(student__student_id=student_id) | Q(student_id=student_id))
        if _in_group(self.request.user, 'HOD') and not _in_group(self.request.user, 'Admin'):
            dept = _hod_department_name(self.request.user)
            return qs.filter(student__department__iexact=dept) if dept else RegistrationClearance.objects.none()
        return qs

    def perform_create(self, serializer):
        _enforce_hod_student_scope(self.request.user, serializer.validated_data['student'])
        serializer.save()

    def perform_update(self, serializer):
        _enforce_hod_student_scope(self.request.user, serializer.instance.student)
        serializer.save(granted_by=self.request.user)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        _enforce_hod_student_scope(request.user, instance.student)
        return super().destroy(request, *args, **kwargs)

    def _config(self, request):
        config_id = (
            request.query_params.get('academic_config_id')
            or request.query_params.get('academic_config')
            or request.data.get('academic_config')
            or request.data.get('academic_config_id')
        )
        if not config_id:
            return None
        return AcademicConfig.objects.filter(pk=config_id).first()

    def _pending_students(self, config, registration_type):
        start_year = _academic_year_start(config.academic_year)
        offerings = list(
            CourseOffering.objects
            .filter(year=start_year, semester=config.semester, semester_type='REGULAR')
            .select_related('course')
        )
        if _in_group(self.request.user, 'HOD') and not _in_group(self.request.user, 'Admin'):
            dept = _hod_department_name(self.request.user)
            offerings = [
                offering for offering in offerings
                if dept and (getattr(offering.course, 'department', '') or '').casefold() == dept.casefold()
            ]
        students = StudentProfile.objects.select_related('user').filter(status='Active')
        if _in_group(self.request.user, 'HOD') and not _in_group(self.request.user, 'Admin'):
            dept = _hod_department_name(self.request.user)
            students = students.filter(department__iexact=dept) if dept else StudentProfile.objects.none()

        cohort_ids = set()
        for student in students:
            if any(_student_matches_offering_cohort(student, offering) for offering in offerings):
                cohort_ids.add(student.pk)

        registered_ids = set(
            CourseRegistration.objects.filter(
                student_id__in=cohort_ids,
                registration_type=registration_type,
                offering__year=start_year,
                offering__semester=config.semester,
                offering__semester_type='REGULAR',
            ).values_list('student_id', flat=True)
        )
        has_record_ids = set(
            RegistrationClearance.objects.filter(
                academic_config=config,
                registration_type=registration_type,
                student_id__in=cohort_ids,
            ).values_list('student_id', flat=True)
        )
        pending_ids = cohort_ids - registered_ids - has_record_ids
        return (
            StudentProfile.objects.select_related('user')
            .filter(pk__in=pending_ids)
            .order_by('level', 'program', 'student_id')
        )

    @action(detail=False, methods=['get'], url_path='pending')
    def pending(self, request):
        config = self._config(request)
        if not config:
            return Response({'detail': 'academic_config_id is required.'}, status=status.HTTP_400_BAD_REQUEST)
        registration_type = (request.query_params.get('registration_type') or 'REGULAR').upper()
        if registration_type not in {'REGULAR', 'TRAIL'}:
            return Response({'detail': 'registration_type must be REGULAR or TRAIL.'}, status=status.HTTP_400_BAD_REQUEST)
        from api.services import RegistrationService
        if not RegistrationService().clearance_enforcement_active(config):
            return Response({'count': 0, 'students': []})
        data = [
            {
                'id': student.pk,
                'student_id': student.student_id,
                'name': student.user.get_full_name() or student.user.username or student.student_id,
                'department': student.department,
                'program': student.program,
                'level': student.level,
            }
            for student in self._pending_students(config, registration_type)
        ]
        return Response({'count': len(data), 'students': data})

    @action(detail=False, methods=['get'], url_path='effective')
    def effective(self, request):
        config = self._config(request)
        if not config:
            return Response({'detail': 'academic_config_id is required.'}, status=status.HTTP_400_BAD_REQUEST)
        registration_type = (request.query_params.get('registration_type') or 'REGULAR').upper()
        if registration_type not in {'REGULAR', 'TRAIL'}:
            return Response({'detail': 'registration_type must be REGULAR or TRAIL.'}, status=status.HTTP_400_BAD_REQUEST)
        raw_student = request.query_params.get('student') or request.query_params.get('student_id')
        profile = None
        if raw_student and _in_group(request.user, 'Admin', 'HOD', 'Registrar'):
            q = Q(student_id=raw_student)
            if str(raw_student).isdigit():
                q |= Q(pk=int(raw_student))
            profile = StudentProfile.objects.filter(q).first()
        if profile is None:
            profile = _student_profile_for_user(request.user)
        if profile is None:
            return Response({'detail': 'Student profile not found.'}, status=status.HTTP_404_NOT_FOUND)
        _enforce_hod_student_scope(request.user, profile)

        clearance = RegistrationClearance.objects.filter(
            student=profile,
            academic_config=config,
            registration_type=registration_type,
        ).first()
        semester_id = f"{config.academic_year.replace('/', '_')}_{config.semester}"
        from api.services import RegistrationService
        registration_service = RegistrationService()
        clearance_enforced = registration_service.clearance_enforcement_active(config)
        has_registration = registration_service.existing_registration_exists(
            profile,
            semester_id,
            registration_type,
        )
        decision = 'NORMAL'
        if clearance and clearance.status == 'DENIED':
            decision = 'DENIED'
        elif clearance_enforced and has_registration:
            decision = 'LOCKED'
        elif clearance_enforced and clearance and clearance.status == 'CLEARED':
            decision = 'CLEARED'
        elif clearance_enforced:
            decision = 'PENDING'
        return Response({
            'decision': decision,
            'late_mode': clearance_enforced,
            'has_registration': has_registration,
            'status': clearance.status if clearance else '',
            'reason': clearance.reason if clearance else '',
        })

    @action(detail=False, methods=['post'], url_path='bulk')
    @transaction.atomic
    def bulk(self, request):
        config = self._config(request)
        student_ids = request.data.get('student_ids') or []
        registration_type = (request.data.get('registration_type') or 'REGULAR').upper()
        status_value = (request.data.get('status') or '').upper()
        reason = request.data.get('reason') or ''
        if not config:
            return Response({'detail': 'Academic config not found.'}, status=status.HTTP_404_NOT_FOUND)
        if registration_type not in {'REGULAR', 'TRAIL'}:
            return Response({'detail': 'registration_type must be REGULAR or TRAIL.'}, status=status.HTTP_400_BAD_REQUEST)
        if status_value not in {'CLEARED', 'DENIED'}:
            return Response({'detail': 'status must be CLEARED or DENIED.'}, status=status.HTTP_400_BAD_REQUEST)
        touched = []
        for student in StudentProfile.objects.select_related('user').filter(pk__in=student_ids):
            _enforce_hod_student_scope(request.user, student)
            clearance, _ = RegistrationClearance.objects.update_or_create(
                student=student,
                academic_config=config,
                registration_type=registration_type,
                defaults={
                    'status': status_value,
                    'reason': reason,
                    'granted_by': request.user,
                },
            )
            touched.append(clearance)
        return Response({
            'updated': len(touched),
            'records': RegistrationClearanceSerializer(touched, many=True).data,
        })


class DepartmentViewSet(viewsets.ModelViewSet):
    queryset = Department.objects.select_related('hod').all()
    serializer_class = DepartmentSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminGroup()]

    def _sync_hod_staff_department(self, department):
        if department.hod_id:
            StaffProfile.objects.filter(user=department.hod).update(
                department=department.name
            )

    def perform_create(self, serializer):
        department = serializer.save()
        self._sync_hod_staff_department(department)

    def perform_update(self, serializer):
        department = serializer.save()
        self._sync_hod_staff_department(department)



class ProgrammeViewSet(viewsets.ModelViewSet):
    serializer_class = ProgrammeSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('academics.manage_programmes'), IsAdminOrHOD()]

    def get_queryset(self):
        qs = Programme.objects.select_related('department').all()
        user = self.request.user
        if _in_group(user, 'Admin'):
            return qs
        if _in_group(user, 'HOD'):
            hod_dept = _hod_department_name(user)
            scoped = qs.filter(department__hod=user)
            if hod_dept:
                scoped = scoped | qs.filter(department__name=hod_dept)
            return scoped.distinct()
        return qs

    def perform_create(self, serializer):
        _enforce_hod_department(
            self.request.user,
            serializer.validated_data.get('department'),
            'programmes',
        )
        serializer.save()

    def perform_update(self, serializer):
        department = serializer.validated_data.get('department', serializer.instance.department)
        _enforce_hod_department(self.request.user, department, 'programmes')
        serializer.save()

    def perform_destroy(self, instance):
        _enforce_hod_programme_scope(self.request.user, instance, 'programmes')
        instance.delete()



class ProgrammeCourseViewSet(viewsets.ModelViewSet):
    queryset = ProgrammeCourse.objects.select_related('programme', 'course').all()
    serializer_class = ProgrammeCourseSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        programme = (
            self.request.query_params.get('programme')
            or self.request.query_params.get('programme_id')
        )
        if programme:
            qs = qs.filter(programme_id=programme)
        return qs

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('academics.manage_programmes'), IsAdminOrHOD()]

    def perform_create(self, serializer):
        programme = serializer.validated_data.get('programme')
        course = serializer.validated_data.get('course')
        _enforce_hod_programme_scope(self.request.user, programme, 'programme courses')
        _enforce_hod_course_scope(self.request.user, course, 'programme courses')
        serializer.save()

    def perform_update(self, serializer):
        programme = serializer.validated_data.get('programme', serializer.instance.programme)
        course = serializer.validated_data.get('course', serializer.instance.course)
        _enforce_hod_programme_scope(self.request.user, programme, 'programme courses')
        _enforce_hod_course_scope(self.request.user, course, 'programme courses')
        serializer.save()

    def perform_destroy(self, instance):
        _enforce_hod_programme_scope(self.request.user, instance.programme, 'programme courses')
        _enforce_hod_course_scope(self.request.user, instance.course, 'programme courses')
        instance.delete()



class CoursePrerequisiteViewSet(viewsets.ModelViewSet):
    queryset = CoursePrerequisite.objects.select_related('course', 'prerequisite_course').all()
    serializer_class = CoursePrerequisiteSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('academics.manage_programmes'), IsAdminOrHOD()]

    def perform_create(self, serializer):
        course = serializer.validated_data.get('course')
        prerequisite = serializer.validated_data.get('prerequisite_course')
        _enforce_hod_course_scope(self.request.user, course, 'course prerequisites')
        _enforce_hod_course_scope(self.request.user, prerequisite, 'course prerequisites')
        serializer.save()

    def perform_update(self, serializer):
        course = serializer.validated_data.get('course', serializer.instance.course)
        prerequisite = serializer.validated_data.get(
            'prerequisite_course',
            serializer.instance.prerequisite_course,
        )
        _enforce_hod_course_scope(self.request.user, course, 'course prerequisites')
        _enforce_hod_course_scope(self.request.user, prerequisite, 'course prerequisites')
        serializer.save()

    def perform_destroy(self, instance):
        _enforce_hod_course_scope(self.request.user, instance.course, 'course prerequisites')
        _enforce_hod_course_scope(self.request.user, instance.prerequisite_course, 'course prerequisites')
        instance.delete()



class AcademicConfigViewSet(viewsets.ModelViewSet):
    """Academic year/semester settings. Admin writes, all read."""
    queryset = AcademicConfig.objects.all()
    serializer_class = AcademicConfigSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve', 'current', 'latest'):
            return [IsAuthenticated()]
        if self.action == 'late_registration_mode':
            return [HasUniFlowPermission('academics.manage_sessions'), IsAdminGroup()]
        return [HasUniFlowPermission('academics.manage_config'), IsAdminGroup()]

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        incoming = request.data
        target_open = incoming.get('is_open', incoming.get('isOpen', instance.is_open))
        if isinstance(target_open, str):
            target_open = target_open.lower() in ('1', 'true', 'yes')
        if instance.is_open and target_open is False:
            audit = RegistrationCompletenessService().cohort_audit(
                academic_year=instance.academic_year,
                semester=instance.semester,
            )
            if audit['incomplete']:
                return Response(
                    {
                        'detail': 'Cannot close semester: required course registration is incomplete.',
                        'registration_audit': audit,
                    },
                    status=status.HTTP_409_CONFLICT,
                )
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        kwargs['partial'] = True
        return self.update(request, *args, **kwargs)

    @action(detail=True, methods=['post'], url_path='late-registration-mode')
    def late_registration_mode(self, request, pk=None):
        cfg = self.get_object()
        enabled = request.data.get('enabled', request.data.get('late_registration_mode'))
        if isinstance(enabled, str):
            enabled = enabled.lower() in ('1', 'true', 'yes', 'on')
        enabled = bool(enabled)
        cfg.late_registration_mode = enabled
        cfg.late_registration_enabled_at = tz.now() if enabled else None
        cfg.late_registration_enabled_by = request.user if enabled else None
        cfg.save(update_fields=[
            'late_registration_mode',
            'late_registration_enabled_at',
            'late_registration_enabled_by',
            'updated_at',
        ])
        return Response(AcademicConfigSerializer(cfg).data)

    @action(detail=False, methods=['get'], url_path='current')
    def current(self, request):
        """Return the single active AcademicConfig."""
        try:
            cfg = AcademicConfig.objects.get(is_open=True)
        except AcademicConfig.DoesNotExist:
            return Response(
                {'detail': 'No active academic configuration. Ask Admin to open a semester.'},
                status=status.HTTP_404_NOT_FOUND,
            )
        except AcademicConfig.MultipleObjectsReturned:
            return Response(
                {'detail': 'Multiple active academic configurations found. Ask Admin to reopen one semester.'},
                status=status.HTTP_409_CONFLICT,
            )
        return Response(AcademicConfigSerializer(cfg).data)

    @action(detail=False, methods=['get'], url_path='latest')
    def latest(self, request):
        """Return the most recent AcademicConfig regardless of is_open state."""
        cfg = (AcademicConfig.objects
               .order_by('-academic_year', '-semester')
               .first())
        if cfg is None:
            return Response(
                {'detail': 'No academic configuration exists.'},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response(AcademicConfigSerializer(cfg).data)


class PromotionRuleConfigViewSet(viewsets.ModelViewSet):
    queryset = PromotionRuleConfig.objects.select_related(
        'programme',
        'academic_session',
        'updated_by',
    ).all()
    serializer_class = PromotionRuleConfigSerializer
    permission_classes = [require_uniflow_permission('academics.promotion_rules'), IsAdminGroup]
    filter_backends = [filters.OrderingFilter]
    ordering_fields = ['scope', 'programme__name', 'academic_session__start_year', 'updated_at']
    ordering = ['scope', 'programme__name', 'academic_session__start_year']

    def perform_create(self, serializer):
        serializer.save(updated_by=self.request.user)

    def perform_update(self, serializer):
        serializer.save(updated_by=self.request.user)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.scope == PromotionRuleConfig.SCOPE_SYSTEM:
            return Response(
                {'detail': 'The system default promotion rules cannot be deleted.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return super().destroy(request, *args, **kwargs)

    @action(detail=False, methods=['get'], url_path='resolved')
    def resolved(self, request):
        programme_id = request.query_params.get('programme_id')
        session_id = request.query_params.get('session_id')
        if not programme_id:
            return Response({'detail': 'programme_id is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if not session_id:
            return Response({'detail': 'session_id is required.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            programme = Programme.objects.get(pk=int(programme_id))
        except (TypeError, ValueError, Programme.DoesNotExist):
            return Response({'detail': 'Programme not found.'}, status=status.HTTP_404_NOT_FOUND)
        try:
            session = AcademicSession.objects.get(pk=int(session_id))
        except (TypeError, ValueError, AcademicSession.DoesNotExist):
            return Response({'detail': 'Academic session not found.'}, status=status.HTTP_404_NOT_FOUND)

        resolved = get_resolved_promotion_rules_with_sources(programme, session)
        values = resolved['values']
        sources = resolved['sources']
        return Response({
            'programme_id': programme.id,
            'programme_name': programme.name,
            'academic_session_id': session.id,
            'academic_session_label': session.label,
            'values': values,
            'sources': sources,
            'rules': [
                {'key': field, 'value': values[field], 'source': sources[field]}
                for field in values
            ],
        })



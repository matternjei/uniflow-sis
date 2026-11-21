"""
UniFlow SIS — Governance domain views.
"""

import hashlib
import json
from django.utils import timezone
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from django.db.models import Q
from django.db import transaction
from django.contrib.auth.models import User, Group, Permission
from django.contrib.contenttypes.models import ContentType

from api.models import *  # noqa: F403
from api.serializers import *  # noqa: F403
from api.services.promotion_rules import (
    get_current_academic_session,
    get_resolved_promotion_rules,
    resolve_programme_for_student,
)
from api.services import PromotionService
from .permissions import HasUniFlowPermission, IsAdminGroup, IsStaffRole, IsAdminOrHOD, IsAdminOrHODOrRegistrar, IsOwnerOrStaff, require_uniflow_permission, _in_group, _student_profile_for_user


def _filter_holds_for_blocked_action(holds, blocked_action):
    if not blocked_action:
        return holds
    matching_ids = [
        hold.pk for hold in holds
        if blocked_action in (hold.blocked_actions or [])
    ]
    return Hold.objects.filter(pk__in=matching_ids).select_related(
        'student', 'placed_by', 'lifted_by'
    )


def _programme_duration_for(student):
    programme = (getattr(student, 'program', '') or '').strip()
    if not programme:
        return 3
    match = None
    if programme.isdigit():
        match = Programme.objects.filter(pk=int(programme)).first()
    if match is None:
        match = Programme.objects.filter(legacy_firestore_id=programme).first()
    if match is None:
        match = Programme.objects.filter(name__iexact=programme).first()
    return match.duration_years if match else 3


def _graduation_rules_for(student):
    programme = resolve_programme_for_student(student)
    session = get_current_academic_session()
    return get_resolved_promotion_rules(programme, session)


def _is_passing_result(result):
    if result is None:
        return False
    if result.score is None:
        return False
    if float(result.score) < 50:
        return False
    if result.grade in ('E', 'F') or result.grade_letter in ('E', 'F'):
        return False
    return True


def _course_label(course):
    if not course:
        return 'Unknown course'
    return f'{course.code} - {course.title}' if getattr(course, 'title', '') else course.code


def _graduation_course_gaps(student):
    registrations = (
        CourseRegistration.objects
        .filter(student=student)
        .select_related('offering__course')
        .order_by('offering__year', 'offering__semester', 'offering__course__code')
    )
    results_by_code = {}
    for result in (
        AcademicResult.objects
        .filter(student=student, status='PUBLISHED', is_active_for_gpa=True)
        .order_by('course_code', '-published_at', '-updated_at', '-id')
    ):
        code = (result.course_code or '').strip().casefold()
        if code and code not in results_by_code:
            results_by_code[code] = result

    unresolved = []
    seen = set()
    for registration in registrations:
        course = getattr(registration.offering, 'course', None)
        code = (getattr(course, 'code', '') or '').strip()
        key = code.casefold()
        if not key or key in seen:
            continue
        seen.add(key)
        result = results_by_code.get(key)
        if not _is_passing_result(result):
            unresolved.append(_course_label(course))
    return unresolved


def _carried_forward_course_labels(student):
    labels = []
    for result in AcademicResult.objects.filter(student=student, is_carried_forward=True).order_by('course_code'):
        course = Course.objects.filter(code=result.course_code).first()
        labels.append(_course_label(course) if course else result.course_code)
    return labels


def _format_decimal(value):
    text = f'{float(value):.2f}'.rstrip('0').rstrip('.')
    return text if '.' in text else f'{text}.0'



class HoldViewSet(viewsets.ModelViewSet):
    serializer_class = HoldSerializer

    def get_queryset(self):
        user = self.request.user
        base = Hold.objects.select_related('student', 'placed_by', 'lifted_by')
        # Admin / HOD / Registrar: institutional oversight — full visibility.
        if _in_group(user, 'Admin', 'HOD', 'Registrar'):
            return base.all()
        # Tutor: only holds for students enrolled in offerings they teach.
        # Previously tutors got the same blanket view as admins, which leaked
        # disciplinary/financial reason text across departments.
        if _in_group(user, 'Tutor'):
            student_ids = CourseRegistration.objects.filter(
                offering__tutor=user
            ).values_list('student_id', flat=True)
            return base.filter(student_id__in=student_ids)
        # Students: only their own holds.
        profile = _student_profile_for_user(user)
        if not profile:
            return Hold.objects.none()
        return base.filter(student=profile)

    def get_permissions(self):
        if self.action in ('list', 'retrieve', 'check_actions'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('students.manage_holds'), IsAdminOrHOD()]

    @action(detail=True, methods=['post'], permission_classes=[require_uniflow_permission('students.manage_holds'), IsAdminOrHOD])
    @transaction.atomic
    def lift(self, request, pk=None):
        """Lift (deactivate) a hold."""
        from django.utils import timezone
        hold = self.get_object()
        if not hold.is_active:
            return Response({'detail': 'Hold is already lifted.'}, status=status.HTTP_400_BAD_REQUEST)
        hold.is_active = False
        hold.lifted_by = request.user
        hold.lifted_by_name = request.user.get_full_name() or request.user.username
        hold.lifted_at = timezone.now()
        hold.save()
        AuditLog.objects.create(
            user_id=request.user.username, action='HOLD_LIFTED',
            entity_name='holds', entity_id=str(hold.pk),
            details=f'Lifted {hold.type} hold on {hold.student_name}',
        )
        return Response(HoldSerializer(hold).data)

    @action(detail=False, methods=['get'], url_path='check-actions')
    def check_actions(self, request):
        """Check if a student has holds blocking a specific action.

        Non-staff callers may only query their own student_id — otherwise any
        authenticated student could enumerate holds (and their reasons) for
        other students.
        """
        student_id = request.query_params.get('student_id', '')
        blocked_action = request.query_params.get('action', '')
        if not _in_group(request.user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
            profile = _student_profile_for_user(request.user)
            if not profile or profile.student_id != student_id:
                return Response(
                    {'detail': 'You may only check holds on your own student record.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
        holds = Hold.objects.filter(
            student__student_id=student_id, is_active=True,
        )
        holds = _filter_holds_for_blocked_action(holds, blocked_action)
        return Response({
            'blocked': holds.exists(),
            'holds': HoldSerializer(holds, many=True).data,
        })



class ClearanceRecordViewSet(viewsets.ModelViewSet):
    serializer_class = ClearanceRecordSerializer

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
            return ClearanceRecord.objects.select_related('student').all()
        profile = _student_profile_for_user(user)
        if not profile:
            return ClearanceRecord.objects.none()
        return ClearanceRecord.objects.filter(student=profile).select_related('student')

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('students.manage_clearance'), IsAdminOrHOD()]

    @action(detail=False, methods=['post'], url_path='initiate', permission_classes=[require_uniflow_permission('students.manage_clearance'), IsAdminOrHOD])
    @transaction.atomic
    def initiate(self, request):
        """Initiate clearance for a student — creates record + items for all offices."""
        student_pk = request.data.get('student')
        if not student_pk:
            return Response({'detail': 'student ID required.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            student = StudentProfile.objects.get(pk=student_pk)
        except StudentProfile.DoesNotExist:
            return Response({'detail': 'Student not found.'}, status=status.HTTP_404_NOT_FOUND)
        record, created = ClearanceRecord.objects.get_or_create(
            student=student,
            defaults={
                'student_name': student.user.get_full_name() or student.student_id,
                'initiated_by': request.user.username,
            },
        )
        if created:
            for office in ['FINANCE', 'LIBRARY', 'REGISTRAR', 'HOD', 'HOSTEL']:
                ClearanceItem.objects.create(clearance=record, office=office)
        return Response(ClearanceRecordSerializer(record).data, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)



class ClearanceItemViewSet(viewsets.ModelViewSet):
    serializer_class = ClearanceItemSerializer

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
            return ClearanceItem.objects.select_related('clearance', 'clearance__student').all()
        profile = _student_profile_for_user(user)
        if not profile:
            return ClearanceItem.objects.none()
        return ClearanceItem.objects.filter(clearance__student=profile).select_related('clearance')

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('students.manage_clearance'), IsAdminOrHOD()]

    def perform_update(self, serializer):
        item = serializer.save()
        clearance = item.clearance
        clearance.is_fully_cleared = not clearance.items.exclude(status='CLEARED').exists()
        clearance.save(update_fields=['is_fully_cleared', 'updated_at'])



class GraduationRecordViewSet(viewsets.ModelViewSet):
    serializer_class = GraduationRecordSerializer

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
            return GraduationRecord.objects.select_related('student').all()
        profile = _student_profile_for_user(user)
        if not profile:
            return GraduationRecord.objects.none()
        return GraduationRecord.objects.filter(student=profile).select_related('student')

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        if self.action in ('graduate', 'bulk_graduate'):
            return [HasUniFlowPermission('students.graduate'), IsAdminOrHOD()]
        return [IsAdminOrHOD()]

    def _scope_students_for_graduation(self, user):
        queryset = StudentProfile.objects.select_related('user').all()
        if _in_group(user, 'HOD') and not _in_group(user, 'Admin'):
            staff_department = getattr(getattr(user, 'staff_profile', None), 'department', '')
            if not staff_department:
                return queryset.none()
            queryset = queryset.filter(department__iexact=staff_department)
        return queryset

    def _student_summary(self, student, reason=None):
        row = {
            'studentPk': student.pk,
            'studentId': student.student_id,
            'name': student.user.get_full_name() or student.student_id,
            'programme': student.program,
        }
        if reason:
            row['reason'] = reason
        return row

    def _eligibility_reason(self, result):
        reasons = result.get('reasons') or []
        if reasons:
            return reasons[0]
        for check in result.get('checks') or []:
            if not check.get('passed'):
                return check.get('detail') or check.get('label') or 'Graduation requirements are not complete.'
        return 'Graduation requirements are not complete.'

    def _graduation_award(self, cgpa):
        if cgpa >= 3.6:
            return 'Distinction'
        if cgpa >= 3.0:
            return 'Merit'
        if cgpa >= 2.5:
            return 'Credit'
        return 'Pass'

    def _create_graduation_record(self, student, user):
        import datetime

        cgpa = student.cgpa
        award = self._graduation_award(cgpa)
        record = GraduationRecord.objects.create(
            student=student,
            student_name=student.user.get_full_name() or student.student_id,
            cgpa=cgpa, award=award,
            program_name=student.program,
            graduation_year=datetime.date.today().year,
            graduated_by=user.username,
            credits_earned=student.credits_earned,
        )
        student.status = 'Alumni'
        student.academic_standing = 'GRADUATED'
        student.save(update_fields=['status', 'academic_standing'])
        AuditLog.objects.create(
            user_id=user.username, action='STUDENT_GRADUATED',
            entity_name='users', entity_id=student.student_id,
            details=f'Graduated with {award} (CGPA: {cgpa})',
        )
        return record

    def _bulk_graduation_response(self, *, dry_run, preview_count, eligible, graduated, skipped):
        return {
            'dryRun': dry_run,
            'previewEligibleCount': preview_count,
            'eligibleCount': len(eligible),
            'graduatedCount': len(graduated),
            'skippedCount': len(skipped),
            'graduated': graduated,
            'eligible': eligible,
            'skipped': skipped,
        }

    @action(detail=False, methods=['get'], url_path='check-eligibility')
    def check_eligibility(self, request):
        """Check if a student is eligible for graduation."""
        student_id = request.query_params.get('student_id', '')
        try:
            student = StudentProfile.objects.get(student_id=student_id)
        except StudentProfile.DoesNotExist:
            return Response({'detail': 'Student not found.'}, status=status.HTTP_404_NOT_FOUND)
        clearance = ClearanceRecord.objects.filter(student=student).first()
        is_cleared = bool(clearance and clearance.is_fully_cleared)
        has_holds = Hold.objects.filter(student=student, is_active=True).exists()
        programme_duration = _programme_duration_for(student)
        session = get_current_academic_session()
        if session is None:
            return Response({'detail': 'Academic session not found.'}, status=status.HTTP_404_NOT_FOUND)
        result = PromotionService().graduation_eligibility_result(
            student,
            session,
            programme_duration,
        )
        return Response({
            'eligible': result['eligible'],
            'student_id': student_id,
            'cgpa': student.cgpa,
            'min_cgpa': float(_graduation_rules_for(student)['cgpa_graduation']),
            'is_cleared': is_cleared,
            'has_holds': has_holds,
            'programme_duration_years': programme_duration,
            'programme_complete': student.current_programme_year >= programme_duration,
            'unresolved_courses': result['unresolved_courses'],
            'carry_forward_courses': result['carry_forward_courses'],
            'checks': result['checks'],
            'reasons': result['reasons'],
        })

    @action(detail=False, methods=['post'], url_path='graduate', permission_classes=[require_uniflow_permission('students.graduate'), IsAdminOrHOD])
    @transaction.atomic
    def graduate(self, request):
        """Graduate a student — creates GraduationRecord + updates student status."""
        student_pk = request.data.get('student')
        if not student_pk:
            return Response({'detail': 'student required.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            student = StudentProfile.objects.get(pk=student_pk)
        except StudentProfile.DoesNotExist:
            return Response({'detail': 'Student not found.'}, status=status.HTTP_404_NOT_FOUND)
        if _in_group(request.user, 'HOD') and not _in_group(request.user, 'Admin'):
            staff_department = getattr(getattr(request.user, 'staff_profile', None), 'department', '')
            if not staff_department or student.department.lower() != staff_department.lower():
                return Response({'detail': 'You may only graduate students in your department.'}, status=status.HTTP_403_FORBIDDEN)
        if GraduationRecord.objects.filter(student=student).exists():
            return Response({'detail': 'Student already graduated.'}, status=status.HTTP_400_BAD_REQUEST)
        # Eligibility checks
        try:
            clearance = ClearanceRecord.objects.get(student=student)
            if not clearance.is_fully_cleared:
                return Response({'detail': 'Student has not been fully cleared.'}, status=status.HTTP_400_BAD_REQUEST)
        except ClearanceRecord.DoesNotExist:
            return Response({'detail': 'No clearance record found for student.'}, status=status.HTTP_400_BAD_REQUEST)
        if Hold.objects.filter(student=student, is_active=True).exists():
            return Response({'detail': 'Student has active holds and cannot graduate.'}, status=status.HTTP_400_BAD_REQUEST)
        programme_duration = _programme_duration_for(student)
        if student.current_programme_year < programme_duration:
            return Response(
                {
                    'detail': (
                        f'Student has not completed the programme duration '
                        f'({student.current_programme_year}/{programme_duration} years).'
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        unresolved_courses = _graduation_course_gaps(student)
        if unresolved_courses:
            return Response(
                {'detail': f'Student has unresolved registered courses: {", ".join(unresolved_courses)}.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        carry_forward_courses = _carried_forward_course_labels(student)
        if carry_forward_courses:
            return Response(
                {'detail': f'Student has uncleared carry-forward courses: {", ".join(carry_forward_courses)}.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        rules = _graduation_rules_for(student)
        min_cgpa = float(rules['cgpa_graduation'])
        student_cgpa = float(student.cgpa or 0)
        if student_cgpa < min_cgpa:
            return Response(
                {
                    'detail': (
                        f'Student CGPA ({_format_decimal(student_cgpa)}) is below the '
                        f'programme minimum for graduation ({_format_decimal(min_cgpa)}).'
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        record = self._create_graduation_record(student, request.user)
        return Response(GraduationRecordSerializer(record).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['post'], url_path='bulk-graduate', permission_classes=[require_uniflow_permission('students.graduate'), IsAdminOrHOD])
    @transaction.atomic
    def bulk_graduate(self, request):
        session_id = request.data.get('academic_session_id')
        if not session_id:
            return Response({'detail': 'academic_session_id required.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            session = AcademicSession.objects.get(pk=session_id)
        except (AcademicSession.DoesNotExist, ValueError, TypeError):
            return Response({'detail': 'Academic session not found.'}, status=status.HTTP_404_NOT_FOUND)

        dry_run = bool(request.data.get('dry_run', False))
        service = PromotionService()
        scoped = self._scope_students_for_graduation(request.user).order_by('student_id')
        eligible = []
        skipped = []
        graduated = []

        if dry_run:
            candidates = scoped.exclude(status='Alumni').exclude(academic_standing='GRADUATED')
            for student in candidates:
                programme_duration = _programme_duration_for(student)
                result = service.graduation_eligibility_result(student, session, programme_duration)
                if result['eligible']:
                    eligible.append(self._student_summary(student))
                else:
                    skipped.append(self._student_summary(student, self._eligibility_reason(result)))
            return Response(self._bulk_graduation_response(
                dry_run=True,
                preview_count=len(eligible),
                eligible=eligible,
                graduated=[],
                skipped=skipped,
            ))

        preview_ids = request.data.get('preview_student_ids') or []
        if not isinstance(preview_ids, list):
            return Response({'detail': 'preview_student_ids must be a list.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            preview_ids = [int(student_id) for student_id in preview_ids]
        except (TypeError, ValueError):
            return Response({'detail': 'preview_student_ids must contain numeric student ids.'}, status=status.HTTP_400_BAD_REQUEST)

        from api.services.result_service import ResultService
        candidate_pks = list(scoped.filter(pk__in=preview_ids).values_list('pk', flat=True))
        locked = ResultService.lock_students(pks=candidate_pks)
        # Scope may change before a candidate lock is acquired. Once locked,
        # recheck only this frozen set; never bring in an unlocked student.
        allowed_pks = set(scoped.filter(pk__in=[student.pk for student in locked]).values_list('pk', flat=True))
        students_by_pk = {student.pk: student for student in locked if student.pk in allowed_pks}
        for student_pk in preview_ids:
            student = students_by_pk.get(student_pk)
            if student is None:
                continue
            if GraduationRecord.objects.filter(student=student).exists() or student.status == 'Alumni' or student.academic_standing == 'GRADUATED':
                skipped.append(self._student_summary(student, 'Student already graduated.'))
                continue
            programme_duration = _programme_duration_for(student)
            result = service.graduation_eligibility_result(student, session, programme_duration)
            if not result['eligible']:
                skipped.append(self._student_summary(
                    student,
                    f'No longer eligible since preview: {self._eligibility_reason(result)}',
                ))
                continue
            record = self._create_graduation_record(student, request.user)
            graduated.append(self._student_summary(record.student))

        AuditLog.objects.create(
            user_id=request.user.username,
            action='BULK_STUDENT_GRADUATED',
            entity_name='graduation_records',
            entity_id=str(session.pk),
            details=f'Bulk graduated {len(graduated)} students for session {session.label}',
        )
        return Response(self._bulk_graduation_response(
            dry_run=False,
            preview_count=len(preview_ids),
            eligible=[],
            graduated=graduated,
            skipped=skipped,
        ))



class NmcRecordViewSet(viewsets.ModelViewSet):
    serializer_class = NmcRecordSerializer

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
            return NmcRecord.objects.select_related('student').all()
        profile = _student_profile_for_user(user)
        if not profile:
            return NmcRecord.objects.none()
        return NmcRecord.objects.filter(student=profile).select_related('student')

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('students.manage_nmc'), IsAdminOrHOD()]


# ─── GDPR / Privacy ─────────────────────────────────────────────────────────


def _collect_student_data(student):
    """Collect all PII and related data for a student into a dictionary."""
    user = student.user
    data = {
        'personal': {
            'username': user.username,
            'first_name': user.first_name,
            'last_name': user.last_name,
            'email': user.email,
            'student_id': student.student_id,
            'date_of_birth': str(student.date_of_birth) if student.date_of_birth else None,
            'sex': student.sex,
            'address': student.address,
            'phone': student.phone,
            'national_id': student.national_id,
            'nmc_index_number': student.nmc_index_number,
            'avatar_url': student.avatar_url,
            'next_of_kin_name': student.next_of_kin_name,
            'next_of_kin_phone': student.next_of_kin_phone,
            'next_of_kin_relation': student.next_of_kin_relation,
        },
        'academic': {
            'department': student.department,
            'program': student.program,
            'level': student.level,
            'gpa': student.gpa,
            'cgpa': student.cgpa,
            'credits_earned': student.credits_earned,
            'status': student.status,
            'academic_standing': student.academic_standing,
            'admission_year': student.admission_year,
        },
        'registrations': list(
            CourseRegistration.objects.filter(student=student)
            .values('id', 'registration_type', 'registered_at')
        ),
        'results': list(
            AcademicResult.objects.filter(student=student)
            .values('id', 'course_code', 'semester_id',
                    'quiz_score', 'midsem_score', 'exam_score', 'score', 'grade', 'status')
        ),
        'gpa_history': list(
            GpaSnapshot.objects.filter(student=student)
            .values('academic_year', 'semester', 'semester_gpa', 'cgpa', 'credits_attempted')
        ),
        'payments': list(
            PaymentRecord.objects.filter(student=student)
            .values('id', 'amount', 'reference', 'channel', 'timestamp')
        ),
        'bills': list(
            StudentBill.objects.filter(student=student)
            .values('id', 'semester_id', 'total_amount', 'paid_amount', 'outstanding_amount', 'status')
        ),
        'clinical': list(
            ClinicalAttendance.objects.filter(student=student)
            .values('id', 'date', 'status')
        ),
        'holds': list(
            Hold.objects.filter(student=student)
            .values('id', 'type', 'reason', 'is_active')
        ),
        'service_requests': list(
            ServiceRequest.objects.filter(student=student)
            .values('id', 'type', 'status', 'date_requested')
        ),
        'consents': list(
            PrivacyConsent.objects.filter(user=user)
            .values('consent_type', 'granted', 'granted_at', 'revoked_at')
        ),
        'export_metadata': {
            'exported_at': timezone.now().isoformat(),
            'format': 'JSON',
            'note': 'This file contains all personal data held by UniFlow SIS.',
        },
    }
    # Serialize dates/datetimes to strings
    return json.loads(json.dumps(data, default=str))


class PrivacyConsentViewSet(viewsets.ModelViewSet):
    serializer_class = PrivacyConsentSerializer

    def get_queryset(self):
        user = self.request.user
        # Admin sees all, others see only their own
        from .permissions import _in_group
        if _in_group(user, 'Admin'):
            return PrivacyConsent.objects.all()
        return PrivacyConsent.objects.filter(user=user)

    def get_permissions(self):
        if self.action in ('list', 'retrieve', 'create', 'revoke'):
            return [IsAuthenticated()]
        return [IsAdminGroup()]

    def perform_create(self, serializer):
        ip = self.request.META.get('HTTP_X_FORWARDED_FOR', self.request.META.get('REMOTE_ADDR', ''))
        if ',' in ip:
            ip = ip.split(',')[0].strip()
        serializer.save(user=self.request.user, ip_address=ip or None)

    @action(detail=True, methods=['post'])
    def revoke(self, request, pk=None):
        """Revoke a previously granted consent."""
        consent = self.get_object()
        if not consent.granted:
            return Response({'detail': 'Consent already revoked.'}, status=status.HTTP_400_BAD_REQUEST)
        consent.granted = False
        consent.revoked_at = timezone.now()
        consent.save(update_fields=['granted', 'revoked_at'])
        AuditLog.objects.create(
            user_id=request.user.username, action='CONSENT_REVOKED',
            entity_name='privacy_consents', entity_id=str(consent.pk),
            details=f'Revoked {consent.consent_type} consent',
        )
        return Response(PrivacyConsentSerializer(consent).data)


class DataExportRequestViewSet(viewsets.ModelViewSet):
    serializer_class = DataExportRequestSerializer

    def get_queryset(self):
        user = self.request.user
        from .permissions import _in_group
        if _in_group(user, 'Admin'):
            return DataExportRequest.objects.all()
        return DataExportRequest.objects.filter(user=user)

    def get_permissions(self):
        if self.action in ('list', 'retrieve', 'create'):
            return [IsAuthenticated()]
        if self.action in ('process_export', 'download'):
            # Users can process/download their own; queryset scoping enforces ownership
            return [IsAuthenticated()]
        return [IsAdminGroup()]

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    @action(detail=True, methods=['post'], url_path='process')
    @transaction.atomic
    def process_export(self, request, pk=None):
        """Process a pending export request — collects data and marks ready."""
        export_req = self.get_object()
        # Ownership check: non-admin users may only process their own exports
        from .permissions import _in_group
        if not _in_group(request.user, 'Admin') and export_req.user != request.user:
            return Response({'detail': 'You may only process your own export requests.'}, status=status.HTTP_403_FORBIDDEN)
        if export_req.status not in ('PENDING', 'PROCESSING'):
            return Response({'detail': f'Cannot process request in {export_req.status} state.'}, status=status.HTTP_400_BAD_REQUEST)
        export_req.status = 'PROCESSING'
        export_req.save(update_fields=['status'])
        # Find the student profile for this user
        try:
            student = StudentProfile.objects.get(user=export_req.user)
        except StudentProfile.DoesNotExist:
            export_req.status = 'READY'
            export_req.completed_at = timezone.now()
            export_req.expires_at = timezone.now() + timezone.timedelta(hours=72)
            export_req.save()
            return Response({'detail': 'No student profile found. Export contains minimal data.', 'data': {
                'personal': {'username': export_req.user.username, 'email': export_req.user.email},
                'export_metadata': {'exported_at': timezone.now().isoformat()},
            }})
        data = _collect_student_data(student)
        export_req.status = 'READY'
        export_req.completed_at = timezone.now()
        export_req.expires_at = timezone.now() + timezone.timedelta(hours=72)
        export_req.save()
        AuditLog.objects.create(
            user_id=request.user.username, action='DATA_EXPORTED',
            entity_name='data_export_requests', entity_id=str(export_req.pk),
            details=f'Student data exported for {student.student_id}',
        )
        return Response({'status': 'READY', 'data': data})

    @action(detail=True, methods=['get'], url_path='download')
    def download(self, request, pk=None):
        """Download the exported data as JSON."""
        export_req = self.get_object()
        # Ownership check: non-admin users may only download their own exports
        from .permissions import _in_group
        if not _in_group(request.user, 'Admin') and export_req.user != request.user:
            return Response({'detail': 'You may only download your own export data.'}, status=status.HTTP_403_FORBIDDEN)
        if export_req.status != 'READY':
            return Response({'detail': 'Export not ready.'}, status=status.HTTP_400_BAD_REQUEST)
        if export_req.expires_at and timezone.now() > export_req.expires_at:
            export_req.status = 'EXPIRED'
            export_req.save(update_fields=['status'])
            return Response({'detail': 'Export has expired. Please request a new one.'}, status=status.HTTP_410_GONE)
        try:
            student = StudentProfile.objects.get(user=export_req.user)
            data = _collect_student_data(student)
        except StudentProfile.DoesNotExist:
            data = {'personal': {'username': export_req.user.username, 'email': export_req.user.email}}
        export_req.download_count += 1
        export_req.save(update_fields=['download_count'])
        return Response(data)

    @action(detail=True, methods=['post'], url_path='anonymize', permission_classes=[IsAdminGroup])
    @transaction.atomic
    def anonymize(self, request, pk=None):
        """Right to erasure — anonymize all PII for the student. Admin only."""
        export_req = self.get_object()
        target_user = export_req.user
        try:
            student = StudentProfile.objects.get(user=target_user)
        except StudentProfile.DoesNotExist:
            return Response({'detail': 'No student profile found.'}, status=status.HTTP_404_NOT_FOUND)

        uid_hash = hashlib.sha256(str(student.pk).encode()).hexdigest()[:12]

        # Anonymize User model
        target_user.first_name = 'REDACTED'
        target_user.last_name = f'USER-{uid_hash}'
        target_user.email = f'redacted-{uid_hash}@deleted.local'
        target_user.is_active = False
        target_user.save()

        # Anonymize StudentProfile PII
        student.phone = ''
        student.address = ''
        student.date_of_birth = None
        student.national_id = ''
        student.nmc_index_number = ''
        student.avatar_url = ''
        student.next_of_kin_name = ''
        student.next_of_kin_phone = ''
        student.next_of_kin_relation = ''
        student.status = 'Withdrawn'
        student.save()

        # Anonymize guardian links
        GuardianProfile.objects.filter(wards=student).update(phone='')
        student.guardians.clear()

        # Log the erasure
        AuditLog.objects.create(
            user_id=request.user.username, action='DATA_ANONYMIZED',
            entity_name='users', entity_id=student.student_id,
            details=f'PII anonymized for student {student.student_id} (hash: {uid_hash}). '
                    f'Academic records retained in anonymized form.',
        )

        return Response({
            'status': 'anonymized',
            'student_id': student.student_id,
            'hash': uid_hash,
            'note': 'PII has been anonymized. Academic records are retained for institutional reporting.',
        })



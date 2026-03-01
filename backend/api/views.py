"""
UniFlow SIS — DRF ViewSets.

RBAC matrix (enforced via Django Groups set by FirebaseAuthentication):
  STUDENT   → own data, read-only on shared endpoints
  TUTOR     → read + create/update results + clinical attendance
  HOD       → read + manage courses, postings, approve results
  REGISTRAR → read + manage billing, approve results
  ADMIN     → full CRUD on all endpoints

Business rules:
  CourseRegistration.create  — blocked with HTTP 400 if student's bill for the
                               relevant semester is not status='PAID'. Wrapped
                               in transaction.atomic for data integrity.
  ResitMount.register_student — blocked with HTTP 400 if student has no
                                 published failing result for the same course.
"""

from __future__ import annotations

from django.db import transaction
from django.http import JsonResponse
from rest_framework import viewsets, status, filters
from rest_framework.decorators import api_view, permission_classes, action
from rest_framework.permissions import (
    BasePermission,
    IsAuthenticated,
    AllowAny,
    SAFE_METHODS,
)
from rest_framework.response import Response

from .models import (
    StudentProfile,
    Course,
    CourseOffering,
    CourseRegistration,
    FeeItem,
    StudentBill,
    PaymentRecord,
    AcademicResult,
    ResitMount,
    ResitRegistration,
    ClinicalPosting,
    ClinicalAttendance,
    Department,
    Programme,
    ProgrammeCourse,
    CoursePrerequisite,
    ClinicalFacility,
    ClinicalAllocation,
    ClinicalSkillDefinition,
    ClinicalSkillLog,
    OsceStation,
    OsceScore,
    Hold,
    StudentBillItem,
    ClearanceRecord,
    ClearanceItem,
    GraduationRecord,
    NmcRecord,
    AuditLog,
    GpaSnapshot,
    ExamSlot,
    ClassSchedule,
    ServiceRequest,
    Announcement,
)
from .serializers import (
    StudentProfileSerializer,
    CourseSerializer,
    CourseOfferingSerializer,
    CourseRegistrationSerializer,
    FeeItemSerializer,
    StudentBillSerializer,
    PaymentRecordSerializer,
    AcademicResultSerializer,
    ResitMountSerializer,
    ResitRegistrationSerializer,
    ClinicalPostingSerializer,
    ClinicalAttendanceSerializer,
    DepartmentSerializer,
    ProgrammeSerializer,
    ProgrammeCourseSerializer,
    CoursePrerequisiteSerializer,
    ClinicalFacilitySerializer,
    ClinicalAllocationSerializer,
    ClinicalSkillDefinitionSerializer,
    ClinicalSkillLogSerializer,
    OsceStationSerializer,
    OsceScoreSerializer,
    HoldSerializer,
    StudentBillItemSerializer,
    ClearanceRecordSerializer,
    ClearanceItemSerializer,
    GraduationRecordSerializer,
    NmcRecordSerializer,
    AuditLogSerializer,
    GpaSnapshotSerializer,
    ExamSlotSerializer,
    ClassScheduleSerializer,
    ServiceRequestSerializer,
    AnnouncementSerializer,
)


# ─── Existing endpoints (kept) ────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([AllowAny])
def health_check(request):
    """Heartbeat endpoint for the frontend to verify connectivity."""
    from django.db import connection
    try:
        connection.ensure_connection()
        db_status = 'connected'
    except Exception:
        db_status = 'unavailable'

    return JsonResponse({
        'status': 'online',
        'message': 'UniFlow Backend is responsive',
        'version': '1.0.0-stable',
        'database': db_status,
    })


@api_view(['GET'])
def get_staff_profile(request, staff_id):
    """Staff profile endpoint (legacy stub — replace with full UserViewSet later)."""
    return JsonResponse({
        'id': staff_id,
        'name': 'Prof. Mocked Backend',
        'department': 'Engineering',
    })


# ─── RBAC permission helpers ──────────────────────────────────────────────────

def _in_group(user, *group_names: str) -> bool:
    """Return True if user belongs to any of the named Django Groups."""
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


class IsAdminOrHODOrRegistrar(BasePermission):
    """Write access for Admin, HOD, and Registrar groups."""

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and _in_group(request.user, 'Admin', 'HOD', 'Registrar')
        )


class IsOwnerOrStaff(BasePermission):
    """
    Object-level: staff may access any record; students only their own.
    Assumes the object has a `firebase_uid` attribute (StudentProfile)
    or a `student.firebase_uid` attribute (related models).
    """

    def has_object_permission(self, request, view, obj):
        if not request.user or not request.user.is_authenticated:
            return False
        if _in_group(request.user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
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

class StudentViewSet(viewsets.ModelViewSet):
    """
    /api/students/
    CRUD for student profiles.
    - ADMIN: full CRUD
    - HOD / REGISTRAR / TUTOR: read-only (all students)
    - STUDENT: own profile only (read-only)
    """

    serializer_class = StudentProfileSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['student_id', 'user__email', 'user__first_name', 'user__last_name']
    ordering_fields = ['student_id', 'level', 'gpa', 'cgpa']

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
            return StudentProfile.objects.select_related('user').all()
        # Students see only their own profile
        return StudentProfile.objects.filter(
            firebase_uid=user.username
        ).select_related('user')

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated(), IsOwnerOrStaff()]
        # create / update / partial_update / destroy
        return [IsAdminGroup()]

    def check_object_permissions(self, request, obj):
        super().check_object_permissions(request, obj)
        # Extra guard: non-staff cannot see other students even if they
        # somehow receive an object outside their queryset.
        if not _in_group(request.user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
            if obj.firebase_uid != request.user.username:
                self.permission_denied(request, message='You may only access your own profile.')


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
        return [IsAdminOrHOD()]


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

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHOD()]


class CourseRegistrationViewSet(viewsets.ModelViewSet):
    """
    /api/registrations/
    Student course registrations.

    Business Rule: POST is blocked with HTTP 400 if the student's StudentBill
    for the relevant semester is not status='PAID'.  The whole operation runs
    inside transaction.atomic to ensure atomicity.
    """

    serializer_class = CourseRegistrationSerializer

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
            return CourseRegistration.objects.select_related(
                'student', 'offering__course'
            ).all()
        profile = _student_profile_for_user(user)
        if not profile:
            return CourseRegistration.objects.none()
        return CourseRegistration.objects.filter(
            student=profile
        ).select_related('student', 'offering__course')

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        if self.action == 'create':
            # Authenticated users may create; business-logic gate is in create()
            return [IsAuthenticated()]
        return [IsAdminOrHOD()]

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        """
        Enforce fee-cleared check before registering a course.
        Uses transaction.atomic to prevent partial writes.
        """
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        # Pop the helper field — it is not a model field
        semester_id_override: str = serializer.validated_data.pop('semester_id', '')

        student: StudentProfile = serializer.validated_data['student']
        offering: CourseOffering = serializer.validated_data['offering']

        # Non-admin/HOD students may only register themselves
        if not _in_group(request.user, 'Admin', 'HOD', 'Registrar'):
            if student.firebase_uid != request.user.username:
                return Response(
                    {'detail': 'You may only register courses for your own profile.'},
                    status=status.HTTP_403_FORBIDDEN,
                )

        # Resolve semester_id: caller-supplied > derived from offering
        semester_id = (
            semester_id_override.strip()
            or f'{offering.year}_{offering.semester}'
        )

        # ── Fee clearance gate ───────────────────────────────────────────────
        bill = StudentBill.objects.filter(
            student=student, semester_id=semester_id
        ).first()
        bill_status = bill.status if bill else 'NO_BILL'

        if not bill or bill.status != 'PAID':
            return Response(
                {
                    'detail': (
                        f'Course registration blocked: fee status is "{bill_status}" '
                        f'for semester {semester_id}. '
                        'Payment must be fully cleared (status=PAID) before registering.'
                    ),
                    'fee_status': bill_status,
                    'semester_id': semester_id,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        # ── End fee gate ─────────────────────────────────────────────────────

        self.perform_create(serializer)
        headers = self.get_success_headers(serializer.data)
        return Response(serializer.data, status=status.HTTP_201_CREATED, headers=headers)


class FeeItemViewSet(viewsets.ModelViewSet):
    """
    /api/fees/
    Fee catalogue CRUD.
    """

    queryset = FeeItem.objects.select_related('created_by').all()
    serializer_class = FeeItemSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['name', 'semester_id']
    ordering_fields = ['semester_id', 'name', 'amount']

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAdminOrHODOrRegistrar()]
        return [IsAdminOrHOD()]

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)


class StudentBillViewSet(viewsets.ModelViewSet):
    """
    /api/bills/
    Student billing records.
    """

    serializer_class = StudentBillSerializer
    filter_backends = [filters.OrderingFilter]
    ordering_fields = ['semester_id', 'status', 'total_amount']

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar'):
            return StudentBill.objects.select_related('student').all()
        profile = _student_profile_for_user(user)
        if not profile:
            return StudentBill.objects.none()
        return StudentBill.objects.filter(student=profile).select_related('student')

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHODOrRegistrar()]


class PaymentViewSet(viewsets.ModelViewSet):
    """
    /api/payments/
    Payment transaction records.
    """

    serializer_class = PaymentRecordSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['reference', 'student__student_id']
    ordering_fields = ['timestamp', 'amount']

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar'):
            return PaymentRecord.objects.select_related(
                'student', 'student_bill', 'recorded_by'
            ).all()
        profile = _student_profile_for_user(user)
        if not profile:
            return PaymentRecord.objects.none()
        return PaymentRecord.objects.filter(student=profile).select_related('student')

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHODOrRegistrar()]

    def perform_create(self, serializer):
        serializer.save(recorded_by=self.request.user)


class AcademicResultViewSet(viewsets.ModelViewSet):
    """
    /api/results/
    Academic results with status and semester filtering.
    Query params (staff only): ?status=SUBMITTED&semester_id=2024_2025_1
    """

    serializer_class = AcademicResultSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['course_code', 'student__student_id', 'status']
    ordering_fields = ['semester_id', 'course_code', 'score', 'status']

    def get_queryset(self):
        user = self.request.user
        qs = AcademicResult.objects.select_related('student')

        if not _in_group(user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
            # Students see only their own published/board-approved results
            profile = _student_profile_for_user(user)
            if not profile:
                return AcademicResult.objects.none()
            return qs.filter(
                student=profile,
                status__in=['PUBLISHED', 'BOARD_APPROVED'],
            )

        # Optional staff filters
        status_filter = self.request.query_params.get('status')
        if status_filter:
            qs = qs.filter(status=status_filter)

        semester_filter = self.request.query_params.get('semester_id')
        if semester_filter:
            qs = qs.filter(semester_id=semester_filter)

        return qs

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        if self.action in ('create', 'update', 'partial_update'):
            return [IsStaffRole()]
        return [IsAdminOrHOD()]  # destroy


class ResitMountViewSet(viewsets.ModelViewSet):
    """
    /api/resits/
    Resit session management.
    - Admin/HOD: mount (create) resit sessions, list/retrieve all.
    - Any authenticated user: list/retrieve active resit sessions.
    - Student: POST /api/resits/{id}/register/ to register (validated).
    """

    queryset = ResitMount.objects.select_related('mounted_by').all()
    serializer_class = ResitMountSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['course_code', 'course_title', 'semester_id']
    ordering_fields = ['date', 'created_at']

    def get_permissions(self):
        if self.action in ('list', 'retrieve', 'register_student'):
            return [IsAuthenticated()]
        return [IsAdminOrHOD()]

    def perform_create(self, serializer):
        serializer.save(mounted_by=self.request.user)

    @action(detail=True, methods=['post'], url_path='register')
    @transaction.atomic
    def register_student(self, request, pk=None):
        """
        POST /api/resits/{id}/register/

        Register the authenticated student for this resit session.

        Validation rules:
          1. The resit session must be active (is_active=True).
          2. The student must have a published (PUBLISHED or BOARD_APPROVED)
             AcademicResult for the same course_code.
          3. That result must be failing (score < 50).
          4. The student must not already be registered for this resit.
        """
        resit_mount: ResitMount = self.get_object()

        if not resit_mount.is_active:
            return Response(
                {'detail': 'This resit session is no longer active.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        profile = _student_profile_for_user(request.user)
        if not profile:
            return Response(
                {'detail': 'No student profile found for your account.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        # Must have a published result for this course
        published_result = (
            AcademicResult.objects.filter(
                student=profile,
                course_code=resit_mount.course_code,
                status__in=['PUBLISHED', 'BOARD_APPROVED'],
            )
            .order_by('-created_at')
            .first()
        )

        if not published_result:
            return Response(
                {
                    'detail': (
                        f'No published result found for course {resit_mount.course_code}. '
                        'You must have a published result for this course to register for a resit.'
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not published_result.is_fail:
            return Response(
                {
                    'detail': (
                        f'Your result for {resit_mount.course_code} is passing '
                        f'(score: {published_result.score}). '
                        'Only students with a failing grade may register for a resit.'
                    ),
                    'score': published_result.score,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Prevent duplicate registration
        if ResitRegistration.objects.filter(
            student=profile, resit_mount=resit_mount
        ).exists():
            return Response(
                {'detail': 'You are already registered for this resit session.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        reg = ResitRegistration.objects.create(
            student=profile,
            resit_mount=resit_mount,
            original_result=published_result,
        )
        return Response(
            ResitRegistrationSerializer(reg).data,
            status=status.HTTP_201_CREATED,
        )


class ResitRegistrationViewSet(viewsets.ReadOnlyModelViewSet):
    """
    /api/resit-registrations/
    Read-only list/retrieve.  Creation is via POST /api/resits/{id}/register/.
    """

    serializer_class = ResitRegistrationSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar'):
            return ResitRegistration.objects.select_related(
                'student', 'resit_mount', 'original_result'
            ).all()
        profile = _student_profile_for_user(user)
        if not profile:
            return ResitRegistration.objects.none()
        return ResitRegistration.objects.filter(student=profile).select_related(
            'resit_mount', 'original_result'
        )


class ClinicalPostingViewSet(viewsets.ModelViewSet):
    """
    /api/clinical/postings/
    Clinical rotation posting management.
    """

    queryset = ClinicalPosting.objects.select_related('supervisor', 'created_by').all()
    serializer_class = ClinicalPostingSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['cohort_label', 'hospital_name', 'ward_name']
    ordering_fields = ['start_date', 'status']

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHOD()]

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)


class ClinicalAttendanceViewSet(viewsets.ModelViewSet):
    """
    /api/clinical/attendance/
    Daily clinical attendance records.
    """

    serializer_class = ClinicalAttendanceSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['posting__cohort_label', 'student__student_id']
    ordering_fields = ['date', 'status']

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
            return ClinicalAttendance.objects.select_related(
                'posting', 'student', 'recorded_by'
            ).all()
        profile = _student_profile_for_user(user)
        if not profile:
            return ClinicalAttendance.objects.none()
        return ClinicalAttendance.objects.filter(student=profile).select_related('posting')

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsStaffRole()]

    def perform_create(self, serializer):
        serializer.save(recorded_by=self.request.user)


# ─── Phase 2–7 ViewSets ─────────────────────────────────────────────────────

class DepartmentViewSet(viewsets.ModelViewSet):
    queryset = Department.objects.all()
    serializer_class = DepartmentSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminGroup()]


class ProgrammeViewSet(viewsets.ModelViewSet):
    queryset = Programme.objects.select_related('department').all()
    serializer_class = ProgrammeSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHOD()]


class ProgrammeCourseViewSet(viewsets.ModelViewSet):
    queryset = ProgrammeCourse.objects.select_related('programme', 'course').all()
    serializer_class = ProgrammeCourseSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHOD()]


class CoursePrerequisiteViewSet(viewsets.ModelViewSet):
    queryset = CoursePrerequisite.objects.select_related('course', 'prerequisite_course').all()
    serializer_class = CoursePrerequisiteSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHOD()]


class ClinicalFacilityViewSet(viewsets.ModelViewSet):
    queryset = ClinicalFacility.objects.all()
    serializer_class = ClinicalFacilitySerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHOD()]


class ClinicalAllocationViewSet(viewsets.ModelViewSet):
    queryset = ClinicalAllocation.objects.select_related('posting', 'student', 'allocated_by').all()
    serializer_class = ClinicalAllocationSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHOD()]


class ClinicalSkillDefinitionViewSet(viewsets.ModelViewSet):
    queryset = ClinicalSkillDefinition.objects.all()
    serializer_class = ClinicalSkillDefinitionSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHOD()]


class ClinicalSkillLogViewSet(viewsets.ModelViewSet):
    queryset = ClinicalSkillLog.objects.select_related('student', 'skill', 'posting').all()
    serializer_class = ClinicalSkillLogSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsStaffRole()]


class OsceStationViewSet(viewsets.ModelViewSet):
    queryset = OsceStation.objects.all()
    serializer_class = OsceStationSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHOD()]


class OsceScoreViewSet(viewsets.ModelViewSet):
    queryset = OsceScore.objects.select_related('student', 'station').all()
    serializer_class = OsceScoreSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsStaffRole()]


class HoldViewSet(viewsets.ModelViewSet):
    queryset = Hold.objects.select_related('student', 'placed_by', 'lifted_by').all()
    serializer_class = HoldSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHODOrRegistrar()]


class StudentBillItemViewSet(viewsets.ModelViewSet):
    queryset = StudentBillItem.objects.select_related('bill', 'student', 'fee_item').all()
    serializer_class = StudentBillItemSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHODOrRegistrar()]


class ClearanceRecordViewSet(viewsets.ModelViewSet):
    queryset = ClearanceRecord.objects.select_related('student').all()
    serializer_class = ClearanceRecordSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHODOrRegistrar()]


class ClearanceItemViewSet(viewsets.ModelViewSet):
    queryset = ClearanceItem.objects.select_related('clearance').all()
    serializer_class = ClearanceItemSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHODOrRegistrar()]


class GraduationRecordViewSet(viewsets.ModelViewSet):
    queryset = GraduationRecord.objects.select_related('student').all()
    serializer_class = GraduationRecordSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHOD()]


class NmcRecordViewSet(viewsets.ModelViewSet):
    queryset = NmcRecord.objects.select_related('student').all()
    serializer_class = NmcRecordSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHODOrRegistrar()]


class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = AuditLog.objects.all().order_by('-timestamp')
    serializer_class = AuditLogSerializer
    permission_classes = [IsAdminGroup]


class GpaSnapshotViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = GpaSnapshot.objects.select_related('student').all()
    serializer_class = GpaSnapshotSerializer
    permission_classes = [IsAuthenticated]


class ExamSlotViewSet(viewsets.ModelViewSet):
    queryset = ExamSlot.objects.all()
    serializer_class = ExamSlotSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHOD()]


class ClassScheduleViewSet(viewsets.ModelViewSet):
    queryset = ClassSchedule.objects.select_related('course', 'tutor').all()
    serializer_class = ClassScheduleSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHOD()]


class ServiceRequestViewSet(viewsets.ModelViewSet):
    serializer_class = ServiceRequestSerializer

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar'):
            return ServiceRequest.objects.select_related('student').all()
        profile = _student_profile_for_user(user)
        if not profile:
            return ServiceRequest.objects.none()
        return ServiceRequest.objects.filter(student=profile)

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

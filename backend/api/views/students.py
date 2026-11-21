"""
UniFlow SIS — Students domain views.
"""
from django.conf import settings as school_settings


from api.services.account_service import bulk_accounts, destroy_account
from drf_spectacular.utils import extend_schema
from api.serializers.accounts import BulkAccountRequestSerializer, BulkAccountResponseSerializer, DeleteAccountResponseSerializer
from rest_framework import viewsets, status, filters
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from django.shortcuts import get_object_or_404
from django.db.models import Q
from django.db import transaction
from django.contrib.auth.models import User, Group, Permission
from django.contrib.contenttypes.models import ContentType

from api.models import *  # noqa: F403
from api.serializers import *  # noqa: F403
from .permissions import HasUniFlowPermission, IsAdminGroup, IsStaffRole, IsAdminOrHOD, IsAdminOrHODOrRegistrar, IsOwnerOrStaff, require_uniflow_permission, _in_group, _student_profile_for_user



# ─── ViewSets ─────────────────────────────────────────────────────────────────

class StudentViewSet(viewsets.ModelViewSet):
    """
    /api/students/
    CRUD for student profiles.
    - ADMIN: full CRUD
    - HOD / PRINCIPAL / REGISTRAR / TUTOR: read-only
    - STUDENT: own profile only (read-only)
    """

    serializer_class = StudentProfileSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['student_id', 'user__email', 'user__first_name', 'user__last_name']
    ordering_fields = ['student_id', 'level', 'gpa', 'cgpa']
    STUDENT_EDITABLE_FIELDS = {
        'address',
        'phone',
        'national_id',
        'sponsor_type',
        'next_of_kin_name',
        'next_of_kin_phone',
        'next_of_kin_relation',
        'avatar_url',
    }

    def get_object(self):
        lookup = self.kwargs.get(self.lookup_url_kwarg or self.lookup_field)
        queryset = self.filter_queryset(self.get_queryset())
        obj = None
        if lookup is not None and str(lookup).isdigit():
            obj = queryset.filter(pk=lookup).first()
        if obj is None:
            obj = get_object_or_404(queryset, student_id=lookup)
        self.check_object_permissions(self.request, obj)
        return obj

    def filter_queryset(self, queryset):
        queryset = super().filter_queryset(queryset)
        # Allow explicit department filtering via ?department=Nursing
        dept = self.request.query_params.get('department')
        if dept:
            queryset = queryset.filter(department__iexact=dept)
        return queryset

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'Principal', 'Registrar'):
            return StudentProfile.objects.select_related('user').all()
        if _in_group(user, 'HOD', 'Tutor'):
            try:
                staff = user.staff_profile
                if staff.department:
                    return StudentProfile.objects.filter(
                        department__iexact=staff.department
                    ).select_related('user')
            except Exception:
                pass
            return StudentProfile.objects.none()
        # Students see only their own profile
        return StudentProfile.objects.filter(
            firebase_uid=user.username
        ).select_related('user')

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated(), IsOwnerOrStaff()]
        if self.action == 'partial_update':
            return [IsAuthenticated()]
        if self.action == 'promote':
            return [HasUniFlowPermission('students.promote'), IsAdminOrHOD()]
        if self.action == 'bulk_promote':
            return [HasUniFlowPermission('students.promote'), IsAdminOrHOD()]
        if self.action == 'update_standing':
            return [HasUniFlowPermission('students.update_standing'), IsAdminOrHOD()]
        # create / update / destroy
        return [IsAdminGroup()]

    def check_object_permissions(self, request, obj):
        super().check_object_permissions(request, obj)
        if not _in_group(request.user, 'Admin', 'HOD', 'Principal', 'Registrar', 'Tutor'):
            if obj.firebase_uid != request.user.username:
                self.permission_denied(request, message='You may only access your own profile.')

    def partial_update(self, request, *args, **kwargs):
        if _in_group(request.user, 'Admin'):
            return super().partial_update(request, *args, **kwargs)

        lookup = kwargs.get(self.lookup_url_kwarg or self.lookup_field)
        lookup_filter = Q(student_id=lookup)
        if lookup is not None and str(lookup).isdigit():
            lookup_filter |= Q(pk=lookup)
        student = StudentProfile.objects.filter(lookup_filter).select_related('user').first()
        if student is None:
            return Response({'detail': 'Student not found.'}, status=status.HTTP_404_NOT_FOUND)
        if student.firebase_uid != request.user.username:
            return Response({'detail': 'You may only update your own profile.'}, status=status.HTTP_403_FORBIDDEN)

        blocked_fields = sorted(set(request.data.keys()) - self.STUDENT_EDITABLE_FIELDS)
        if blocked_fields:
            return Response(
                {
                    'detail': 'Students may only update editable contact/profile fields.',
                    'blocked_fields': blocked_fields,
                    'allowed_fields': sorted(self.STUDENT_EDITABLE_FIELDS),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = self.get_serializer(student, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    # ── Custom business-logic actions ────────────────────────────────────────

    def _get_student_for_staff_action(self, lookup):
        lookup_filter = Q(student_id=lookup)
        if lookup is not None and str(lookup).isdigit():
            lookup_filter |= Q(pk=lookup)
        return get_object_or_404(StudentProfile.objects.select_related('user'), lookup_filter)

    def _assert_hod_student_scope(self, student):
        if not _in_group(self.request.user, 'HOD') or _in_group(self.request.user, 'Admin'):
            return
        hod_dept = getattr(getattr(self.request.user, 'staff_profile', None), 'department', '') or ''
        student_dept = getattr(student, 'department', '') or ''
        if not hod_dept or hod_dept.casefold() != student_dept.casefold():
            raise PermissionDenied('HODs may only manage students in their department.')

    @action(detail=True, methods=['post'], permission_classes=[require_uniflow_permission('students.promote'), IsAdminOrHOD])
    @transaction.atomic
    def promote(self, request, pk=None):
        """Promote student to the next level."""
        student = self._get_student_for_staff_action(pk)
        self._assert_hod_student_scope(student)
        session = self._promotion_session(request)
        if session is None:
            return Response({'detail': 'academic_session_id required.'}, status=status.HTTP_400_BAD_REQUEST)
        from api.services import PromotionService
        service = PromotionService()
        if request.data.get('check_only'):
            plan_row = service.preview_student_promotion(student, session.id)
            return Response(service.eligibility_result(plan_row))

        plan_row = service.promote_student(student, session.id)
        if plan_row.get('action') != 'promote':
            return Response(
                service.eligibility_result(plan_row),
                status=status.HTTP_400_BAD_REQUEST,
            )
        student.refresh_from_db()
        AuditLog.objects.create(
            user_id=request.user.username, action='STUDENT_PROMOTED',
            entity_name='users', entity_id=student.student_id,
            old_value={'level': plan_row.get('current_level'), 'current_programme_year': plan_row.get('current_year')},
            new_value={'level': student.level, 'current_programme_year': student.current_programme_year},
            details=f"Promoted to {student.level}",
        )
        return Response(StudentProfileSerializer(student).data)

    @action(detail=True, methods=['patch'], url_path='standing', permission_classes=[require_uniflow_permission('students.update_standing'), IsAdminOrHOD])
    @transaction.atomic
    def update_standing(self, request, pk=None):
        """Update a student's academic standing."""
        student = self._get_student_for_staff_action(pk)
        self._assert_hod_student_scope(student)
        new_standing = request.data.get('academic_standing')
        if not new_standing:
            return Response({'detail': 'academic_standing required.'}, status=status.HTTP_400_BAD_REQUEST)
        if student.status == 'Alumni' or student.academic_standing == 'GRADUATED':
            return Response(
                {'detail': 'Graduated alumni records are historical and cannot be changed from Promotions.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        old_standing = student.academic_standing
        student.academic_standing = new_standing
        student.save(update_fields=['academic_standing'])
        AuditLog.objects.create(
            user_id=request.user.username, action='STANDING_UPDATED',
            entity_name='users', entity_id=student.student_id,
            old_value={'academic_standing': old_standing},
            new_value={'academic_standing': new_standing},
        )
        return Response(StudentProfileSerializer(student).data)

    @extend_schema(request=BulkAccountRequestSerializer, responses=BulkAccountResponseSerializer)
    @action(detail=False, methods=['post'], url_path='bulk-create', permission_classes=[IsAdminGroup])
    @transaction.atomic
    def bulk_create(self, request):
        return bulk_accounts(request, 'students', self._create_account_rows)

    @extend_schema(responses={200: DeleteAccountResponseSerializer})
    def destroy(self, request, *args, **kwargs):
        return destroy_account(request, self.get_object())

    def _create_account_rows(self, request):
        """Bulk create students from a list.

        Accepts either { students: [...] } or { users: [...] } for frontend compat.
        Each record can use 'student_id' or 'id' for the student identifier,
        and 'firebase_uid' defaults to that identifier if not provided.
        """
        from django.contrib.auth.models import User as DjangoUser
        records = request.data.get('students', request.data.get('users', []))
        
        if len(records) > 500:
            return Response({'detail': 'Maximum 500 records allowed per creation batch to prevent resource exhaustion.'}, status=status.HTTP_400_BAD_REQUEST)

        created = 0
        skipped = []
        for rec in records:
            student_id = rec.get('student_id', '') or rec.get('studentId', '') or rec.get('id', '')
            if not student_id:
                continue
            email = rec.get('email', f'{student_id}@{school_settings.SCHOOL["ACCOUNT_EMAIL_DOMAIN"]}')
            name = rec.get('name', student_id)
            parts = name.split(' ', 1)
            first_name = parts[0]
            last_name = parts[1] if len(parts) > 1 else ''
            firebase_uid = rec.get('firebase_uid', '') or rec.get('firebaseUid', '') or student_id
            sex = (rec.get('sex', '') or '').upper()
            if sex and sex not in {'MALE', 'FEMALE'}:
                skipped.append({'student_id': student_id, 'reason': 'sex must be MALE or FEMALE'})
                continue
            if StudentProfile.objects.filter(student_id=student_id).exists():
                skipped.append({'student_id': student_id, 'reason': 'student_id exists'})
                continue
            # F1 guard: if a Django user already owns this UID, bail out unless
            # it has no StudentProfile/StaffProfile linkage. Reusing a UID that
            # belongs to a StaffProfile would cross-link student and staff
            # identities.
            existing_user = DjangoUser.objects.filter(username=firebase_uid).first()
            if existing_user is not None:
                if StaffProfile.objects.filter(user=existing_user).exists():
                    skipped.append({
                        'student_id': student_id,
                        'reason': f'firebase_uid {firebase_uid} already belongs to a staff user',
                    })
                    continue
                if StudentProfile.objects.filter(user=existing_user).exists():
                    skipped.append({
                        'student_id': student_id,
                        'reason': f'firebase_uid {firebase_uid} already linked to another student profile',
                    })
                    continue
                # User exists but has no profile — safe to reuse (e.g. dangling
                # account from a previous failed import).
                dj_user = existing_user
            else:
                dj_user = DjangoUser.objects.create(
                    username=firebase_uid,
                    email=email,
                    first_name=first_name,
                    last_name=last_name,
                )
                dj_user.set_unusable_password()
                dj_user.save()
            StudentProfile.objects.create(
                user=dj_user, firebase_uid=firebase_uid, student_id=student_id,
                level=rec.get('level', 100), department=rec.get('department', ''),
                program=rec.get('program', ''),
                date_of_birth=rec.get('date_of_birth') or rec.get('dateOfBirth') or None,
                admission_number=rec.get('admission_number', '') or rec.get('admissionNumber', ''),
                national_id=rec.get('national_id', '') or rec.get('nationalId', ''),
                sex=sex,
                address=rec.get('address', ''),
                sponsor_type=(rec.get('sponsor_type', '') or rec.get('sponsorType', '') or '').upper(),
                admission_year=rec.get('admission_year') or rec.get('admissionYear') or None,
                nmc_index_number=rec.get('nmc_index_number', '') or rec.get('nmcIndexNumber', ''),
                must_change_password=True,
            )
            created += 1
        return Response({'created': created, 'skipped': skipped})

    @action(detail=False, methods=['post'], url_path='bulk-promote', permission_classes=[require_uniflow_permission('students.promote'), IsAdminOrHOD])
    @transaction.atomic
    def bulk_promote(self, request):
        """Promote active students from one level to the next."""
        from_level = request.data.get('from_level')
        to_level = request.data.get('to_level')
        department = request.data.get('department', '')  # optional filter
        session = self._promotion_session(request)

        if not from_level or not to_level:
            return Response({'detail': 'from_level and to_level required.'}, status=status.HTTP_400_BAD_REQUEST)
        if session is None:
            return Response({'detail': 'academic_session_id required.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            from_level_int = int(from_level)
            to_level_int = int(to_level)
        except (TypeError, ValueError):
            return Response({'detail': 'from_level and to_level must be numeric.'}, status=status.HTTP_400_BAD_REQUEST)
        if _in_group(request.user, 'HOD') and not _in_group(request.user, 'Admin'):
            hod_dept = getattr(getattr(request.user, 'staff_profile', None), 'department', '') or ''
            if not hod_dept:
                return Response({'detail': 'HOD department is required for bulk promotion.'}, status=status.HTTP_403_FORBIDDEN)
            if department and department.casefold() != hod_dept.casefold():
                return Response({'detail': 'HODs may only promote students in their department.'}, status=status.HTTP_403_FORBIDDEN)
            department = hod_dept
        from api.services import PromotionService
        return Response(PromotionService().bulk_promote_filtered(
            session.id,
            from_level_int,
            to_level_int,
            department=department,
        ))

    def _promotion_session(self, request):
        session_id = request.data.get('academic_session_id')
        if session_id:
            return AcademicSession.objects.filter(id=session_id).first()
        return AcademicSession.objects.order_by('-start_year').first()



# ─── Onboarding ──────────────────────────────────────────────────────────────

class OnboardingChecklistViewSet(viewsets.ModelViewSet):
    """Student onboarding progress tracking."""
    serializer_class = OnboardingChecklistSerializer
    queryset = OnboardingChecklist.objects.select_related('student__user').all()
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        qs = super().get_queryset()
        user = self.request.user
        # Students see only their own onboarding
        if not _in_group(user, 'Admin', 'HOD', 'Registrar'):
            profile = _student_profile_for_user(user)
            if profile:
                return qs.filter(student=profile)
            return qs.none()
        return qs

    def perform_create(self, serializer):
        """Ownership: non-staff callers cannot create a checklist for someone
        else, and cannot self-mark completion fields True on creation.
        Only `student` + default-False step flags are accepted."""
        user = self.request.user
        step_fields = ['password_changed', 'profile_verified',
                       'documents_uploaded', 'enrollment_confirmed']
        safe_defaults = {f: False for f in step_fields}
        safe_defaults['completed_at'] = None
        if _in_group(user, 'Admin', 'HOD', 'Registrar'):
            # Staff may initialize on behalf of any student, but step flags
            # still start False — they must be flipped via complete_step.
            serializer.save(**safe_defaults)
            return
        profile = _student_profile_for_user(user)
        if not profile:
            raise PermissionDenied('No student profile linked to your account.')
        serializer.save(student=profile, **safe_defaults)

    def perform_update(self, serializer):
        """Updates (PATCH/PUT on the detail endpoint) must not let a client
        flip step flags or completed_at — force those back to server-controlled
        values. Steps flip only through the `complete-step` action."""
        user = self.request.user
        step_fields = ['password_changed', 'profile_verified',
                       'documents_uploaded', 'enrollment_confirmed']
        for field in step_fields + ['completed_at']:
            serializer.validated_data.pop(field, None)
        if _in_group(user, 'Admin', 'HOD', 'Registrar'):
            serializer.save()
            return
        profile = _student_profile_for_user(user)
        if not profile or serializer.instance.student != profile:
            raise PermissionDenied('You may only update your own onboarding.')
        serializer.save(student=profile)

    @action(detail=True, methods=['patch'], url_path='complete-step')
    def complete_step(self, request, pk=None):
        """Mark a single onboarding step as complete."""
        checklist = self.get_object()
        # Non-staff users may only complete their own onboarding steps
        if not _in_group(request.user, 'Admin', 'HOD', 'Registrar'):
            profile = _student_profile_for_user(request.user)
            if not profile or checklist.student != profile:
                return Response({'detail': 'You may only update your own onboarding checklist.'}, status=status.HTTP_403_FORBIDDEN)
        step = request.data.get('step')
        valid_steps = ['password_changed', 'profile_verified', 'documents_uploaded', 'enrollment_confirmed']
        if step not in valid_steps:
            return Response({'detail': f'Invalid step. Choose from: {valid_steps}'},
                            status=status.HTTP_400_BAD_REQUEST)
        setattr(checklist, step, True)
        # Check if all steps are done
        if all(getattr(checklist, s) for s in valid_steps):
            from django.utils import timezone
            checklist.completed_at = timezone.now()
        checklist.save()
        return Response(OnboardingChecklistSerializer(checklist).data)

    @action(detail=False, methods=['get'], url_path='summary', permission_classes=[IsStaffRole])
    def summary(self, request):
        """Admin summary: count of students at each onboarding stage."""
        total = OnboardingChecklist.objects.count()
        completed = OnboardingChecklist.objects.filter(completed_at__isnull=False).count()
        return Response({
            'total': total,
            'completed': completed,
            'pending_password': OnboardingChecklist.objects.filter(password_changed=False).count(),
            'pending_profile': OnboardingChecklist.objects.filter(password_changed=True, profile_verified=False).count(),
            'pending_documents': OnboardingChecklist.objects.filter(profile_verified=True, documents_uploaded=False).count(),
            'pending_enrollment': OnboardingChecklist.objects.filter(documents_uploaded=True, enrollment_confirmed=False).count(),
        })


# ─── Guardian Portal ─────────────────────────────────────────────────────────


# ─── Guardian Portal ─────────────────────────────────────────────────────────

class GuardianViewSet(viewsets.ModelViewSet):
    """Guardian profiles and ward data access."""
    serializer_class = GuardianProfileSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar'):
            return GuardianProfile.objects.select_related('user').prefetch_related('wards').all()
        # Guardians see only their own profile
        return GuardianProfile.objects.filter(
            firebase_uid=user.username
        ).select_related('user').prefetch_related('wards')

    def get_permissions(self):
        if self.action in ('list', 'retrieve', 'dashboard'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('users.manage_guardians'), IsAdminGroup()]

    @action(detail=False, methods=['get'], url_path='dashboard')
    def dashboard(self, request):
        """Aggregated read-only dashboard for the logged-in guardian."""
        try:
            guardian = GuardianProfile.objects.get(firebase_uid=request.user.username)
        except GuardianProfile.DoesNotExist:
            return Response({'detail': 'Guardian profile not found.'}, status=status.HTTP_404_NOT_FOUND)

        wards_data = []
        for ward in guardian.wards.select_related('user').all():
            # Latest GPA
            latest_gpa = GpaSnapshot.objects.filter(student=ward).order_by('-semester_id').first()
            # Outstanding fees
            bills = StudentBill.objects.filter(student=ward)
            outstanding = sum(b.outstanding_amount for b in bills)
            # Active holds
            holds = Hold.objects.filter(student=ward, is_active=True).values_list('type', flat=True)

            wards_data.append({
                'student_id': ward.student_id,
                'name': ward.user.get_full_name() or ward.student_id,
                'level': ward.level,
                'department': ward.department,
                'gpa': ward.gpa,
                'cgpa': ward.cgpa,
                'attendance_missed': ward.attendance_days_missed,
                'outstanding_fees': float(outstanding),
                'holds': list(holds),
                'academic_standing': ward.academic_standing,
                'semester_gpa': latest_gpa.semester_gpa if latest_gpa else None,
            })

        return Response({
            'guardian_name': guardian.user.get_full_name(),
            'wards': wards_data,
        })


# ─── Hostel / Accommodation ──────────────────────────────────────────────────


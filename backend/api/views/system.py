"""
UniFlow SIS — System domain views.
"""

from rest_framework import viewsets, status, filters
from django.http import JsonResponse
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from django.db.models import Q
from django.db import transaction
from django.contrib.auth.models import User, Group, Permission
from django.contrib.contenttypes.models import ContentType

from api.models import *  # noqa: F403
from api.serializers import *  # noqa: F403
from .permissions import IsAdminGroup, IsStaffRole, IsAdminOrHOD, IsAdminOrHODOrRegistrar, IsOwnerOrStaff, _in_group, _student_profile_for_user



class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = AuditLog.objects.all().order_by('-timestamp')
    serializer_class = AuditLogSerializer
    permission_classes = [IsStaffRole]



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



class SystemFeatureFlagViewSet(viewsets.ModelViewSet):
    """Feature flag toggles. Admin writes, all read."""
    queryset = SystemFeatureFlag.objects.all()
    serializer_class = SystemFeatureFlagSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminGroup()]



class RequestTypeConfigViewSet(viewsets.ModelViewSet):
    """Dynamic service request type definitions. Admin writes, all read."""
    queryset = RequestTypeConfig.objects.all()
    serializer_class = RequestTypeConfigSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminGroup()]



class AttendanceRecordViewSet(viewsets.ModelViewSet):
    """Class attendance records. Students read own; tutor+ CRUD."""
    serializer_class = AttendanceRecordSerializer

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Tutor', 'Registrar'):
            return AttendanceRecord.objects.select_related('student', 'offering').all()
        profile = _student_profile_for_user(user)
        if not profile:
            return AttendanceRecord.objects.none()
        return AttendanceRecord.objects.filter(student=profile).select_related('student', 'offering')

    def get_permissions(self):
        if self.action in ('list', 'retrieve', 'summary'):
            return [IsAuthenticated()]
        return [IsStaffRole()]

    @action(detail=False, methods=['post'], url_path='aggregate', permission_classes=[IsStaffRole])
    def aggregate(self, request):
        """POST /api/attendance/aggregate/ — bulk-save attendance records."""
        course_id = request.data.get('course_id')
        date = request.data.get('date')
        records = request.data.get('records', {})  # {studentId: 'PRESENT'|'ABSENT'|'LATE'}
        if not course_id or not date or not records:
            return Response({'detail': 'course_id, date, and records required.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            offering = CourseOffering.objects.get(pk=course_id)
        except CourseOffering.DoesNotExist:
            return Response({'detail': 'Course offering not found.'}, status=status.HTTP_404_NOT_FOUND)
        created = 0
        updated = 0
        for student_id, att_status in records.items():
            try:
                student = StudentProfile.objects.get(pk=student_id)
            except StudentProfile.DoesNotExist:
                continue
            obj, was_created = AttendanceRecord.objects.update_or_create(
                student=student, offering=offering, date=date,
                defaults={'status': att_status, 'recorded_by': request.user},
            )
            if was_created:
                created += 1
            else:
                updated += 1
        return Response({'created': created, 'updated': updated})

    @action(detail=False, methods=['get'], url_path='summary', permission_classes=[IsAuthenticated])
    def summary(self, request):
        """GET /api/attendance/summary/?course=<id> — per-student totals."""
        from django.db.models import Count, Q
        course_id = request.query_params.get('course')
        if not course_id:
            return Response({'detail': 'course query param required.'}, status=status.HTTP_400_BAD_REQUEST)
        qs = AttendanceRecord.objects.filter(offering_id=course_id)
        rows = qs.values('student_id').annotate(
            present=Count('id', filter=Q(status='PRESENT')),
            absent=Count('id', filter=Q(status='ABSENT')),
            late=Count('id', filter=Q(status='LATE')),
        )
        result = {}
        for r in rows:
            result[str(r['student_id'])] = {
                'present': r['present'], 'absent': r['absent'], 'late': r['late']
            }
        return Response(result)

    @action(detail=False, methods=['post'], url_path='debarment-check', permission_classes=[IsStaffRole])
    def debarment_check(self, request):
        """POST /api/attendance/debarment-check/ — check and apply debarments."""
        from django.db.models import Count, Q
        course_id = request.data.get('course_id')
        if not course_id:
            return Response({'detail': 'course_id required.'}, status=status.HTTP_400_BAD_REQUEST)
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

    @action(detail=False, methods=['post'], url_path='bulk-create', permission_classes=[IsAdminGroup])
    @transaction.atomic
    def bulk_create(self, request):
        """Bulk create staff users (tutors, HODs) from a list.

        Accepts { users: [...] } where each record has:
        id, name, email, role (TUTOR/HOD/ADMIN), department, firebase_uid (optional).
        """
        records = request.data.get('users', request.data.get('staff', []))
        created = 0
        role_to_group = {'TUTOR': 'Tutor', 'HOD': 'HOD', 'ADMIN': 'Admin'}
        for rec in records:
            staff_id = rec.get('id', '')
            if not staff_id:
                continue
            email = rec.get('email', f'{staff_id}@ntcbolga.edu')
            name = rec.get('name', staff_id)
            parts = name.split(' ', 1)
            first_name = parts[0]
            last_name = parts[1] if len(parts) > 1 else ''
            firebase_uid = rec.get('firebase_uid', '') or rec.get('firebaseUid', '') or staff_id
            role = rec.get('role', 'TUTOR').upper()
            if role == 'STUDENT':
                continue  # Students should use the student endpoint
            if StaffProfile.objects.filter(firebase_uid=firebase_uid).exists():
                continue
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
                department=rec.get('department', ''),
                program=rec.get('program', ''),
            )
            created += 1
        return Response({'created': created})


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
    Combines group permissions + user-level permission overrides.
    """
    ct = _get_uniflow_ct()
    # Group permissions
    group_perms = set(
        Permission.objects.filter(
            group__user=user, content_type=ct
        ).values_list('codename', flat=True)
    )
    # User-level overrides (added individually)
    user_perms = set(
        user.user_permissions.filter(
            content_type=ct
        ).values_list('codename', flat=True)
    )
    return sorted(group_perms | user_perms)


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
        group_perms = sorted(
            Permission.objects.filter(group__user=target_user, content_type=ct)
            .values_list('codename', flat=True)
        )
        user_overrides = sorted(
            target_user.user_permissions.filter(content_type=ct)
            .values_list('codename', flat=True)
        )
        effective = sorted(set(group_perms) | set(user_overrides))

        return Response({
            'user_id': user_id,
            'base_roles': groups,
            'group_permissions': group_perms,
            'user_overrides': user_overrides,
            'effective_permissions': effective,
        })

    # POST — update permissions
    data = request.data
    base_role = data.get('base_role')
    add_perms = data.get('add_permissions', [])
    remove_perms = data.get('remove_permissions', [])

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

        # Add user-level permission overrides
        if add_perms:
            perms_to_add = Permission.objects.filter(codename__in=add_perms, content_type=ct)
            target_user.user_permissions.add(*perms_to_add)

        # Remove user-level permission overrides
        if remove_perms:
            perms_to_remove = Permission.objects.filter(codename__in=remove_perms, content_type=ct)
            target_user.user_permissions.remove(*perms_to_remove)

    # Return updated state (same shape as GET so frontend can update in-place)
    groups = list(target_user.groups.values_list('name', flat=True))
    group_perms = sorted(
        Permission.objects.filter(group__user=target_user, content_type=ct)
        .values_list('codename', flat=True)
    )
    user_overrides = sorted(
        target_user.user_permissions.filter(content_type=ct)
        .values_list('codename', flat=True)
    )
    effective = sorted(set(group_perms) | set(user_overrides))

    return Response({
        'user_id': user_id,
        'base_roles': groups,
        'group_permissions': group_perms,
        'user_overrides': user_overrides,
        'effective_permissions': effective,
    })




def _inject_permissions(data: dict, user) -> dict:
    """Inject effective permissions into a /me/ response."""
    data['permissions'] = _get_effective_permissions(user)
    return data


# ─── Early Warning ───────────────────────────────────────────────────────────


# ─── Early Warning ───────────────────────────────────────────────────────────

class EarlyWarningConfigViewSet(viewsets.ModelViewSet):
    """Singleton early-warning threshold config."""
    serializer_class = EarlyWarningConfigSerializer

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

    def get_queryset(self):
        qs = EarlyWarningIntervention.objects.select_related('student').all()
        student = self.request.query_params.get('student')
        if student:
            qs = qs.filter(student_id=student) | qs.filter(student__legacy_firestore_id=student) | qs.filter(student__student_id=student)
        return qs


# ─── Onboarding ──────────────────────────────────────────────────────────────


# ─── Hostel / Accommodation ──────────────────────────────────────────────────

class HostelViewSet(viewsets.ModelViewSet):
    """CRUD for hostels."""
    serializer_class = HostelSerializer
    queryset = Hostel.objects.all()
    filter_backends = [filters.SearchFilter]
    search_fields = ['name', 'code']



class RoomViewSet(viewsets.ModelViewSet):
    """CRUD for rooms within hostels."""
    serializer_class = RoomSerializer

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
    """Room allocations — assign students to rooms."""
    serializer_class = RoomAllocationSerializer

    def get_queryset(self):
        qs = RoomAllocation.objects.select_related('student__user', 'room__hostel').all()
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


# ─── Admin System Reset ──────────────────────────────────────────────────────

@api_view(['POST'])
@permission_classes([IsAdminGroup])
def admin_system_reset(request):
    """
    POST /api/v1/system/reset/
    Body: { "action": "clear_registrations" | "reset_assessments" | "full_reset" }

    Deletes transactional data for iterative testing. Keeps user accounts,
    course catalog, and system configuration intact.
    """
    action = request.data.get('action', '')
    valid_actions = ('clear_registrations', 'reset_assessments', 'full_reset', 'full_academic_reset')
    if action not in valid_actions:
        return Response(
            {'detail': f'Invalid action. Must be one of: {", ".join(valid_actions)}'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    deleted = {}

    with transaction.atomic():
        if action == 'clear_registrations':
            deleted['registrations'] = CourseRegistration.objects.all().delete()[0]

        elif action == 'reset_assessments':
            deleted['assessments'] = TutorAssessment.objects.all().delete()[0]

        elif action in ('full_reset', 'full_academic_reset'):
            # Delete in FK-safe order
            from api.models.results import ResitRegistration
            deleted['resit_registrations'] = ResitRegistration.objects.all().delete()[0]
            deleted['gpa_snapshots'] = GpaSnapshot.objects.all().delete()[0]
            deleted['results'] = AcademicResult.objects.all().delete()[0]
            deleted['assessments'] = TutorAssessment.objects.all().delete()[0]
            deleted['registrations'] = CourseRegistration.objects.all().delete()[0]
            # Reset student GPA/CGPA fields
            updated = StudentProfile.objects.all().update(gpa=0, cgpa=0, credits_earned=0)
            deleted['students_reset'] = updated

            if action == 'full_academic_reset':
                # Also wipe course catalog (offerings first, then courses)
                deleted['course_offerings'] = CourseOffering.objects.all().delete()[0]
                deleted['courses'] = Course.objects.all().delete()[0]

        # Audit trail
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
    """Heartbeat endpoint with structured checks for database, Redis, and SMTP.

    Preserves legacy top-level keys (`message`, `version`, `database`) so
    existing frontend consumers (services/api/_shared.ts, services/apiService.ts)
    continue to work. `status` is now `'ok'` when all checks pass, `'degraded'`
    otherwise. HTTP status remains 200 in either case so the frontend's
    `response.ok` probe still reflects reachability.
    """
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
        r = redis_client.from_url(settings.CELERY_BROKER_URL)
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

    overall = 'ok' if all(v == 'ok' for v in checks.values()) else 'degraded'

    return JsonResponse({
        'status': overall,
        'message': 'UniFlow Backend is responsive',
        'version': '1.0.0-stable',
        'database': 'connected' if checks['database'] == 'ok' else 'unavailable',
        'checks': checks,
    })



@api_view(['GET'])
def get_staff_profile(request, staff_id):
    """Staff profile endpoint (legacy stub — replace with full UserViewSet later)."""
    return JsonResponse({
        'id': staff_id,
        'name': 'Prof. Mocked Backend',
        'department': 'Engineering',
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
            'role': auth_map.role,
            'email': auth_map.email or user.email,
            'name': user.get_full_name() or user.username,
        }, user))
    except UserAuthMap.DoesNotExist:
        pass

    # Minimal fallback from Django User
    return Response(_inject_permissions({
        'id': firebase_uid,
        'role': 'ADMIN' if user.is_staff else 'STUDENT',
        'email': user.email,
        'name': user.get_full_name() or user.username,
    }, user))


@api_view(['GET'])
@permission_classes([AllowAny])
def resolve_user_email(request):
    """
    GET /api/v1/auth/resolve-email/?identifier=<id>
    Unauthenticated endpoint used during login to map a short identifier
    (student_id, staff user_doc_id) to an email address.
    Returns {"email": "..."} on success or 404.
    """
    identifier = request.query_params.get('identifier', '').strip()
    if not identifier:
        return Response({'detail': 'identifier is required.'}, status=status.HTTP_400_BAD_REQUEST)

    from django.contrib.auth.models import User as DjangoUser
    from django.db.models import Q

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

    # 3. Match by Django user email directly
    try:
        django_user = DjangoUser.objects.get(Q(email__iexact=identifier) | Q(username__iexact=identifier))
        if django_user.email:
            return Response({'email': django_user.email})
    except DjangoUser.DoesNotExist:
        pass

    return Response({'detail': f'User [{identifier}] not found.'}, status=status.HTTP_404_NOT_FOUND)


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
        group_perms = sorted(
            Permission.objects.filter(group__user=target_user, content_type=ct)
            .values_list('codename', flat=True)
        )
        user_overrides = sorted(
            target_user.user_permissions.filter(content_type=ct)
            .values_list('codename', flat=True)
        )
        effective = sorted(set(group_perms) | set(user_overrides))

        return Response({
            'user_id': user_id,
            'base_roles': groups,
            'group_permissions': group_perms,
            'user_overrides': user_overrides,
            'effective_permissions': effective,
        })

    # POST — update permissions
    data = request.data
    base_role = data.get('base_role')
    add_perms = data.get('add_permissions', [])
    remove_perms = data.get('remove_permissions', [])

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

        # Add user-level permission overrides
        if add_perms:
            perms_to_add = Permission.objects.filter(codename__in=add_perms, content_type=ct)
            target_user.user_permissions.add(*perms_to_add)

        # Remove user-level permission overrides
        if remove_perms:
            perms_to_remove = Permission.objects.filter(codename__in=remove_perms, content_type=ct)
            target_user.user_permissions.remove(*perms_to_remove)

    # Return updated state (same shape as GET so frontend can update in-place)
    groups = list(target_user.groups.values_list('name', flat=True))
    group_perms = sorted(
        Permission.objects.filter(group__user=target_user, content_type=ct)
        .values_list('codename', flat=True)
    )
    user_overrides = sorted(
        target_user.user_permissions.filter(content_type=ct)
        .values_list('codename', flat=True)
    )
    effective = sorted(set(group_perms) | set(user_overrides))

    return Response({
        'user_id': user_id,
        'base_roles': groups,
        'group_permissions': group_perms,
        'user_overrides': user_overrides,
        'effective_permissions': effective,
    })



"""FX1b real API regressions; named guard cases preserve the existing contract."""
import pytest
from django.contrib.auth.models import Group, User
from rest_framework.test import APIClient
from api.models import (ClassSchedule, Course, CourseOffering, CourseRegistration,
                        StudentProfile, StaffProfile, GuardianProfile, UserAuthMap, UserPermissionDeny)

pytestmark = pytest.mark.django_db
URL = '/api/v1/class-schedules/'


def actor(name, role, department=None):
    user = User.objects.create_user(username=name, first_name='Ama', last_name='Tutor')
    user.groups.add(Group.objects.get_or_create(name=role)[0])
    if department is not None:
        StaffProfile.objects.create(user=user, firebase_uid=name, role=role.upper(), department=department)
    client = APIClient()
    client.force_authenticate(user)
    return user, client


def rows(response):
    assert response.status_code == 200, response.data
    return response.data['results'] if isinstance(response.data, dict) else response.data


@pytest.fixture
def cohort():
    tutor, _ = actor('fxb-tutor', 'Tutor', 'Nursing')
    courses = [Course.objects.create(code=f'FXB{i}', title=f'Course {i}', department=dept)
               for i, dept in enumerate(['Nursing', 'Other', 'Nursing'])]
    slots = [ClassSchedule.objects.create(course=c, course_code=c.code, course_title=c.title,
             day_of_week='Monday', start_time='08:00', end_time='09:00', venue=f'Room {i}', tutor=tutor)
             for i, c in enumerate(courses)]
    student_user, client = actor('fxb-student-uid', 'Student')
    student = StudentProfile.objects.create(user=student_user, firebase_uid=student_user.username,
                                           student_id='FXB/26/001', level=100)
    for course, year, kind in [(courses[0], 2026, 'REGULAR'), (courses[2], 2025, 'TRAIL')]:
        offering = CourseOffering.objects.create(course=course, year=year, semester='1', tutor=tutor)
        CourseRegistration.objects.create(student=student, offering=offering, registration_type=kind)
    return courses, slots, student, client, tutor


def test_student_authorization_union_all_periods_and_registration_types(cohort):
    _, slots, _, client, _ = cohort
    assert {r['id'] for r in rows(client.get(URL))} == {slots[0].pk, slots[2].pk}


def test_student_foreign_detail_is_not_visible(cohort):
    _, slots, _, client, _ = cohort
    assert client.get(f'{URL}{slots[1].pk}/').status_code == 404


@pytest.mark.parametrize('query', ['foreign', 'both', 'empty', 'invalid', 'mixed', 'overflow'])
def test_student_query_cannot_widen_scope(cohort, query):
    courses, slots, _, client, _ = cohort
    params = {'foreign': str(courses[1].pk), 'both': f'{courses[0].pk},{courses[1].pk}',
              'empty': '', 'invalid': 'abc,-1,0,1.5', 'mixed': f'bad,{courses[0].pk},0',
              'overflow': '9' * 100}
    expected = {slots[0].pk} if query in ('both', 'mixed') else set()
    assert {r['id'] for r in rows(client.get(URL, {'course_ids': params[query]}))} == expected


def test_parent_cannot_read_ward_timetable(cohort):
    _, slots, student, _, _ = cohort
    parent, client = actor('fxb-parent', 'Parent')
    GuardianProfile.objects.create(user=parent, firebase_uid=parent.username).wards.add(student)
    assert rows(client.get(URL)) == []
    assert client.get(f'{URL}{slots[0].pk}/').status_code == 404


@pytest.mark.parametrize('role', ['Admin', 'HOD', 'Principal', 'Registrar', 'Tutor'])
def test_guard_staff_reads_stay_unfiltered(cohort, role):
    _, slots, _, _, _ = cohort
    _, client = actor(f'fxb-reader-{role}', role, 'Nursing')
    assert {r['id'] for r in rows(client.get(URL))} == {s.pk for s in slots}


@pytest.mark.parametrize('query', ['', 'nonsense', '0,-1', '9' * 100])
def test_staff_explicit_invalid_narrowing_is_empty(cohort, query):
    _, client = actor('fxb-admin-empty', 'Admin')
    assert rows(client.get(URL, {'course_ids': query})) == []


def test_staff_course_narrowing(cohort):
    courses, slots, _, _, _ = cohort
    _, client = actor('fxb-admin-filter', 'Admin')
    assert [r['id'] for r in rows(client.get(URL, {'course_ids': str(courses[1].pk)}))] == [slots[1].pk]


def payload(course, tutor=None):
    return dict(course=course.pk, course_code=course.code, course_title=course.title,
                day_of_week='Tuesday', start_time='09:00', end_time='10:00', venue='New room', tutor=tutor)


@pytest.mark.parametrize('operation', ['create', 'patch', 'put', 'delete', 'move_out', 'move_in'])
def test_hod_cannot_write_foreign_side_of_slot(cohort, operation):
    courses, slots, _, _, _ = cohort
    _, client = actor('fxb-hod-foreign', 'HOD', 'Nursing')
    before = list(ClassSchedule.objects.order_by('pk').values())
    if operation == 'create':
        response = client.post(URL, payload(courses[1]), format='json')
    elif operation == 'delete':
        response = client.delete(f'{URL}{slots[1].pk}/')
    else:
        slot = slots[0] if operation == 'move_out' else slots[1]
        course = courses[1] if operation in ('patch', 'put', 'move_out') else courses[0]
        method = client.put if operation == 'put' else client.patch
        response = method(f'{URL}{slot.pk}/', payload(course), format='json')
    assert response.status_code == 403, response.data
    assert list(ClassSchedule.objects.order_by('pk').values()) == before


@pytest.mark.parametrize('department', ['Nursing', ' nUrSiNg '])
@pytest.mark.parametrize('operation', ['create', 'patch', 'put', 'delete'])
def test_guard_hod_own_department_writes(cohort, department, operation):
    courses, slots, _, _, _ = cohort
    _, client = actor('fxb-hod-own', 'HOD', department)
    if operation == 'create':
        response = client.post(URL, payload(courses[0]), format='json')
    else:
        method = {'patch': client.patch, 'put': client.put, 'delete': client.delete}[operation]
        response = method(f'{URL}{slots[0].pk}/', **({} if operation == 'delete' else {'data': payload(courses[0]), 'format': 'json'}))
    assert response.status_code in (200, 201, 204), getattr(response, 'data', None)


@pytest.mark.parametrize('department', [None, ''])
def test_hod_without_scope_refused(cohort, department):
    courses, _, _, _, _ = cohort
    _, client = actor('fxb-hod-blank', 'HOD', department)
    response = client.post(URL, payload(courses[0]), format='json')
    assert response.status_code == 400, response.data
    assert 'HOD account has no department assigned.' in str(response.data)


@pytest.mark.parametrize('dual', [False, True])
def test_guard_admin_foreign_write_and_null_tutor(cohort, dual):
    courses, _, _, _, _ = cohort
    user, client = actor('fxb-admin-write', 'Admin')
    if dual:
        user.groups.add(Group.objects.get_or_create(name='HOD')[0])
    response = client.post(URL, payload(courses[1]), format='json')
    assert response.status_code == 201, response.data
    assert response.data['tutor'] is None


@pytest.mark.parametrize('role', ['Student', 'Parent', 'Tutor', 'Principal', 'Registrar'])
@pytest.mark.parametrize('operation', ['create', 'patch', 'delete'])
def test_guard_nonwriters_still_cannot_write(cohort, role, operation):
    courses, slots, _, _, _ = cohort
    _, client = actor(f'fxb-denied-{role}', role)
    if operation == 'create':
        response = client.post(URL, payload(courses[0]), format='json')
    elif operation == 'patch':
        response = client.patch(f'{URL}{slots[0].pk}/', {'venue': 'No'}, format='json')
    else:
        response = client.delete(f'{URL}{slots[0].pk}/')
    assert response.status_code == 403, response.data


def test_guard_hod_permission_deny_still_applies(cohort):
    from django.contrib.auth.models import Permission
    courses, _, _, _, _ = cohort
    user, client = actor('fxb-hod-deny', 'HOD', 'Nursing')
    permission = Permission.objects.get(codename='scheduling.manage_class_schedules')
    UserPermissionDeny.objects.create(user=user, permission=permission)
    assert client.post(URL, payload(courses[0]), format='json').status_code == 403


@pytest.mark.parametrize('role', ['Student', 'Registrar', 'Principal', 'HOD'])
def test_schedule_tutor_name_without_full_staff_directory(cohort, role):
    _, slots, student, student_client, tutor = cohort
    client = student_client if role == 'Student' else actor('fxb-name-'+role, role, 'Other')[1]
    response = client.get(f'{URL}{slots[0].pk}/')
    assert response.status_code == 200
    assert response.data.get('tutor_name') == 'Ama Tutor'
    staff = rows(client.get('/api/v1/staff-profiles/'))
    assert all(s['user_id'] != tutor.pk for s in staff)


def test_tutor_name_matches_staff_serializer(cohort):
    from api.serializers.system import ClassScheduleSerializer, StaffProfileSerializer
    _, slots, _, _, tutor = cohort
    assert ClassScheduleSerializer(slots[0]).data.get('tutor_name') == StaffProfileSerializer(tutor.staff_profile).data['name']
    tutor.first_name = tutor.last_name = ''
    tutor.save()
    assert ClassScheduleSerializer(slots[0]).data.get('tutor_name') == tutor.username
    slots[0].tutor = None
    assert ClassScheduleSerializer(slots[0]).data.get('tutor_name') == ''


@pytest.mark.parametrize('operation', ['create', 'venue_patch', 'course_patch'])
def test_course_metadata_is_authoritative(cohort, operation):
    courses, slots, _, _, _ = cohort
    _, client = actor('fxb-admin-metadata', 'Admin')
    if operation == 'create':
        data = payload(courses[0]); data.update(course_code='SPOOF', course_title='Wrong', tutor_name='Wrong')
        response = client.post(URL, data, format='json')
        expected = courses[0]
    else:
        ClassSchedule.objects.filter(pk=slots[0].pk).update(course_code='STALE', course_title='Old')
        data = {'venue': 'Changed'} if operation == 'venue_patch' else {'course': courses[1].pk}
        response = client.patch(f'{URL}{slots[0].pk}/', data, format='json')
        expected = courses[0] if operation == 'venue_patch' else courses[1]
    assert response.status_code in (200, 201), response.data
    assert (response.data['course_code'], response.data['course_title']) == (expected.code, expected.title)


@pytest.mark.parametrize('branch', ['map', 'group', 'profile'])
def test_me_exposes_canonical_user_pk_without_changing_role(branch):
    user, client = actor('fxb-me-'+branch, 'Tutor', 'Nursing' if branch == 'profile' else None)
    if branch == 'map':
        UserAuthMap.objects.create(user=user, firebase_uid=user.username, user_doc_id='document-999', role='TUTOR')
    response = client.get('/api/v1/me/')
    assert response.status_code == 200, response.data
    assert response.data.get('user_id') == user.pk
    assert response.data['role'] == 'TUTOR'
    assert 'permissions' in response.data and 'denied_permissions' in response.data


def test_local_login_then_me_exposes_same_pk(settings):
    settings.LOCAL_PASSWORD_AUTH_ENABLED = True
    user, _ = actor('fxb-local-tutor', 'Tutor')
    user.set_password('fxb-local-test-password'); user.save()
    UserAuthMap.objects.create(user=user, firebase_uid=user.username, user_doc_id='fxb-local-doc', role='TUTOR')
    client = APIClient()
    login = client.post('/api/v1/auth/local-login/', {'identifier': 'fxb-local-doc', 'password': 'fxb-local-test-password'}, format='json')
    assert login.status_code == 200, login.data
    client.credentials(HTTP_AUTHORIZATION='Bearer '+login.data['token'])
    response = client.get('/api/v1/me/')
    assert response.status_code == 200, response.data
    assert response.data.get('user_id') == user.pk


@pytest.mark.parametrize('kind', ['student', 'staff', 'superuser', 'staff_and_student', 'parent_guard'])
def test_schedule_reads_without_role_groups(cohort, kind):
    courses, slots, ward, _, _ = cohort
    if kind == 'student':
        _, admin = actor('fxb-drift-creator', 'Admin')
        response = admin.post('/api/v1/students/bulk-create/', {'users': [{
            'student_id': 'FXB-NOGROUP', 'firebase_uid': 'fxb-no-group',
            'name': 'No Group Student', 'email': 'fxb-no-group@example.invalid', 'level': 100,
        }]}, format='json')
        assert response.status_code == 200 and response.data['created'] == 1, response.data
        profile = StudentProfile.objects.get(student_id='FXB-NOGROUP')
        user = profile.user
        assert not user.groups.exists()
        offering = CourseOffering.objects.filter(course=courses[0]).first()
        CourseRegistration.objects.create(student=profile, offering=offering)
    else:
        user = User.objects.create_user(username='fxb-drift-'+kind, is_superuser=kind == 'superuser')
        if kind in ('staff', 'staff_and_student'):
            StaffProfile.objects.create(user=user, firebase_uid=user.username, role='TUTOR', department='Nursing')
            # Staff signals normally populate a group; model the documented cached/migrated drift.
            user.groups.clear()
            if kind == 'staff_and_student':
                profile = StudentProfile.objects.create(user=user, firebase_uid=user.username, student_id='FXB-FORMER-STUDENT')
                CourseRegistration.objects.create(student=profile, offering=CourseOffering.objects.filter(course=courses[0]).first())
        if kind == 'parent_guard':
            GuardianProfile.objects.create(user=user, firebase_uid=user.username).wards.add(ward)
        assert not user.groups.exists()
    client = APIClient()
    client.force_authenticate(user)
    expected = {slots[0].pk} if kind == 'student' else (set() if kind == 'parent_guard' else {slot.pk for slot in slots})
    assert {row['id'] for row in rows(client.get(URL))} == expected
    if kind in ('student', 'parent_guard'):
        assert client.get(f'{URL}{slots[1].pk}/').status_code == 404
    else:
        assert client.get(f'{URL}{slots[1].pk}/').status_code == 200
        # Read classification never substitutes for the existing write permissions.
        assert client.patch(f'{URL}{slots[0].pk}/', {'venue': 'Not allowed'}, format='json').status_code == 403

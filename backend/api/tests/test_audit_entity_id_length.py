"""PG2 HTTP audit contracts and student-first ordering, runnable on SQLite."""
from unittest.mock import patch

import pytest
from django.contrib.auth.models import Group, Permission, User
from django.contrib.contenttypes.models import ContentType
from django.db.models.query import QuerySet
from rest_framework.test import APIClient

from api.models import (AcademicConfig, AcademicResult, AcademicSession, AuditLog, Course,
    CourseOffering, CourseRegistration, Department, Programme, ProgrammeCourse, StaffProfile, StudentProfile,
    ClearanceRecord, GraduationRecord)
from api.services.promotion_service import PromotionService
from api.services.result_service import ResultService


def actor(name, role):
    user = User.objects.create_user(username=name, is_staff=True)
    group, _ = Group.objects.get_or_create(name=role)
    user.groups.add(group)
    if role == 'HOD':
        StaffProfile.objects.create(user=user, firebase_uid=name, role='HOD', department='PG2')
        ct, _ = ContentType.objects.get_or_create(app_label='api', model='uniflow_permission')
        for code in ('results.approve_dept', 'results.enter_ca'):
            perm, _ = Permission.objects.get_or_create(content_type=ct, codename=code, defaults={'name': code})
            group.permissions.add(perm)
    return user


def student(uid):
    user = User.objects.create_user(username=uid)
    return StudentProfile.objects.create(user=user, firebase_uid=uid, student_id=uid,
        current_programme_year=1, level=100, cgpa=3, department='PG2')


def post(user, path, payload):
    client = APIClient()
    client.force_authenticate(user)
    return client.post('/api/v1/results/' + path + '/', payload, format='json')


@pytest.mark.django_db
@pytest.mark.parametrize('kind', ['dept', 'principal', 'auto', 'publish'])
@pytest.mark.parametrize('large', [True, False])
def test_audit_id_list_http(kind, large):
    user = actor('pg2-' + kind, 'HOD' if kind == 'dept' else 'Admin')
    s = student('PG2-AUDIT')
    course = Course.objects.create(code='PG2AUDIT', title='Audit fixture', credits=3, department='PG2')
    offering = CourseOffering.objects.create(course=course, year=2024, semester='1')
    CourseRegistration.objects.create(student=s, offering=offering)
    AcademicConfig.objects.create(academic_year='2024/2025', semester='1', auto_publish_on_final_approval=kind == 'auto')
    ids = []
    limit = AuditLog._meta.get_field('entity_id').max_length
    while not ids or (large and len(','.join(map(str, ids))) <= limit):
        # Distinct student/mount identities are normal batch result rows. Empty
        # semester_id exercises the supported legacy row without GPA work here;
        # full GPA is covered by the PG class-size case and service suites.
        row_student = s if not ids else student('PG2-AUDIT-' + str(len(ids)))
        CourseRegistration.objects.get_or_create(student=row_student, offering=offering)
        row = AcademicResult.objects.create(student=row_student, course_code=course.code, mount_id=str(offering.pk),
            semester_id='', exam_score=80, score=80,
            status='SUBMITTED' if kind == 'dept' else 'PRINCIPAL_APPROVED' if kind == 'publish' else 'DEPT_APPROVED')
        ids.append(row.pk)
    requested = [str(pk) for pk in ids] if kind == 'dept' else ids
    if kind == 'dept':
        writer_ids = requested
    else:
        candidates = AcademicResult.objects.filter(id__in=ids)
        candidates = (candidates.filter(status__in=['PRINCIPAL_APPROVED', 'APPROVED'])
            if kind == 'publish' else candidates.filter(status='DEPT_APPROVED'))
        writer_ids = list(candidates.order_by(*AcademicResult._meta.ordering).values_list('id', flat=True))
    route = 'dept-approve' if kind == 'dept' else 'publish' if kind == 'publish' else 'principal-approve'
    response = post(user, route, {'ids': requested})
    assert response.status_code == 200, response.data
    assert response.data['approved' if kind != 'publish' else 'published'] == len(ids)
    if kind in ('principal', 'auto'):
        assert response.data['approved_ids'] == writer_ids
    action = 'RESULT_DEPT_APPROVED' if kind == 'dept' else 'RESULT_PUBLISHED' if kind == 'publish' else 'RESULT_PRINCIPAL_APPROVED'
    audit = AuditLog.objects.get(action=action)
    assert len(audit.entity_id) <= limit
    assert audit.entity_id == ('batch' if large else ','.join(map(str, writer_ids)))
    assert audit.new_value == ({'ids': list(map(str, writer_ids))} if large else None)
    if kind == 'auto':
        automatic = AuditLog.objects.get(action='AUTO_PUBLISH_ON_FINAL_APPROVAL')
        assert len(automatic.entity_id) <= limit
        assert automatic.entity_id == ('batch' if large else ','.join(map(str, writer_ids)))
        assert automatic.new_value == {'published': writer_ids}


def assert_student_first(trace, pks, following):
    assert trace, 'no lock trace'
    assert trace[0] == ('students', sorted(pks)), trace
    assert following in [entry[0] for entry in trace[1:]], trace


def trace_helper(trace):
    original = getattr(ResultService, 'lock_students', None)
    def wrapped(*args, **kwargs):
        assert original is not None, 'lock_students is a new contract'
        rows = original(*args, **kwargs)
        trace.append(('students', [row.pk for row in rows]))
        return rows
    return patch.object(ResultService, 'lock_students', side_effect=wrapped, create=True)


@pytest.fixture
def upload_data():
    user = actor('pg2-upload', 'HOD')
    people = [student('PG2-Z'), student('PG2-M'), student('PG2-A')]
    course = Course.objects.create(code='PG2UPLOAD', title='Upload fixture', department='PG2')
    department = Department.objects.create(code='PG2', name='PG2')
    programme = Programme.objects.create(name='PG2 Diploma', department=department, duration_years=3)
    ProgrammeCourse.objects.create(programme=programme, course=course, level_id=100, semester_number=1)
    offering = CourseOffering.objects.create(course=course, year=2024, semester='1', tutor=user, programme_id=str(programme.pk), level=100)
    for person in people:
        person.program = str(programme.pk); person.save(update_fields=['program'])
        CourseRegistration.objects.create(student=person, offering=offering)
    def record(person, **kwargs):
        return dict(student=person.pk, course_code=course.code, mount_id=str(offering.pk),
            semester_id=offering.standard_semester_id, quiz_score=20, **kwargs)
    return user, people, offering, record


@pytest.mark.django_db
def test_upload_student_lock_order(upload_data):
    user, people, offering, record = upload_data
    records = [record(people[2]), record(people[0]), record(people[1])]
    records[1].pop('student'); records[1]['student_id'] = people[0].student_id
    trace = []
    original = QuerySet.select_for_update
    def locking(query, *args, **kwargs):
        if query.model is AcademicResult:
            trace.append(('result', None))
        return original(query, *args, **kwargs)
    with trace_helper(trace), patch.object(QuerySet, 'select_for_update', locking):
        response = post(user, 'bulk-upload', {'records': records})
    assert response.status_code == 200, response.data
    assert response.data == {'created': 3, 'updated': 0, 'errors': []}
    assert_student_first(trace, [p.pk for p in people], 'result')


def test_order_assertion_negative_control():
    with pytest.raises(AssertionError):
        assert_student_first([('result', None), ('students', [1, 2])], [2, 1], 'result')
    assert_student_first([('students', [1, 2]), ('result', None)], [2, 1], 'result')


@pytest.mark.django_db
@pytest.mark.parametrize('filtered', [False, True])
def test_promotion_student_lock_order(filtered):
    people = [student('PG2-Z'), student('PG2-A')]
    session = AcademicSession.objects.create(start_year=2024, label='2024/2025', bypass_attendance_check=True)
    trace = []
    original = StudentProfile.save
    def save(person, *args, **kwargs):
        trace.append(('save', person.pk))
        return original(person, *args, **kwargs)
    with trace_helper(trace), patch.object(StudentProfile, 'save', save):
        service = PromotionService()
        if filtered:
            response = service.bulk_promote_filtered(session.pk, 100, 200, department='PG2')
            assert response['promoted'] == 2
        else:
            response = service.promote_students(session.pk, students=StudentProfile.objects.filter(pk__in=[p.pk for p in people]))
            assert set(response['promoted']) == {p.student_id for p in people}
    assert_student_first(trace, [p.pk for p in people], 'save')


@pytest.mark.django_db
def test_upload_resolution_is_frozen_after_prepass(upload_data):
    user, people, offering, record = upload_data
    original = QuerySet.select_for_update
    created = []
    def locking(query, *args, **kwargs):
        if query.model is AcademicResult and not created:
            late = student('PG2-LATE')
            late.program = people[0].program; late.save(update_fields=['program'])
            CourseRegistration.objects.create(student=late, offering=offering)
            created.append(late)
        return original(query, *args, **kwargs)
    late_record = record(people[0]); late_record.pop('student'); late_record['student_id'] = 'PG2-LATE'
    with patch.object(QuerySet, 'select_for_update', locking):
        response = post(user, 'bulk-upload', {'records': [record(people[0]), late_record]})
    assert response.status_code == 200, response.data
    assert created
    assert response.data == {'created': 1, 'updated': 0, 'errors': ['Row 2: Student not found (pk=None, id=PG2-LATE)']}
    assert not AcademicResult.objects.filter(student=created[0]).exists()


@pytest.mark.django_db
def test_upload_missing_pk_falls_back_to_student_id(upload_data):
    user, people, offering, record = upload_data
    payload = record(people[0]); payload.update(student=99999999, student_id=people[0].student_id)
    response = post(user, 'bulk-upload', {'records': [payload]})
    assert response.status_code == 200
    assert response.data == {'created': 1, 'updated': 0, 'errors': []}


@pytest.mark.django_db
def test_bulk_graduation_student_lock_order():
    user = actor('pg2-graduate', 'Admin')
    department = Department.objects.create(code='PG2GRAD', name='PG2 Graduation')
    programme = Programme.objects.create(name='PG2 Graduation Diploma', department=department, duration_years=3)
    session = AcademicSession.objects.create(start_year=2024, label='2024/2025')
    course = Course.objects.create(code='PG2GRAD', title='Graduation fixture', department=department.name)
    offering = CourseOffering.objects.create(course=course, year=2024, semester='1', level=300, programme_id=str(programme.pk))
    people = [student('PG2-GRAD-Z'), student('PG2-GRAD-A')]
    for person in people:
        person.program = str(programme.pk); person.current_programme_year = 3; person.level = 300
        person.save(update_fields=['program', 'current_programme_year', 'level'])
        ClearanceRecord.objects.create(student=person, student_name=person.student_id, is_fully_cleared=True)
        CourseRegistration.objects.create(student=person, offering=offering)
        AcademicResult.objects.create(student=person, course_code=course.code, mount_id=str(offering.pk),
            semester_id=offering.standard_semester_id, score=80, exam_score=80, status='PUBLISHED')
    requested = [people[1].pk, people[0].pk]
    trace = []
    original = GraduationRecord.save
    def save(record, *args, **kwargs):
        trace.append(('graduation', record.student_id))
        return original(record, *args, **kwargs)
    client = APIClient(); client.force_authenticate(user)
    with trace_helper(trace), patch.object(GraduationRecord, 'save', save):
        response = client.post('/api/v1/graduation-records/bulk-graduate/', {
            'academic_session_id': session.pk, 'dry_run': False, 'preview_student_ids': requested}, format='json')
    assert response.status_code == 200, response.data
    assert [row['studentPk'] for row in response.data['graduated']] == requested, response.data
    assert_student_first(trace, requested, 'graduation')
    assert sum(entry[0] == 'students' for entry in trace) == 1

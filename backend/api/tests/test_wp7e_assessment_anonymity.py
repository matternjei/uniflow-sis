"""WP7e real endpoint contracts; run with api.tests.wp7_isolation."""
from datetime import datetime, timedelta, timezone as dt_timezone
import pytest
from django.contrib.auth.models import Group, Permission, User
from django.test import Client
from rest_framework.test import APIClient
from api.models import AcademicConfig, AssessmentConfig, Course, CourseOffering, CourseRegistration, StudentProfile, TutorAssessment

pytestmark = pytest.mark.django_db
URL = '/api/v1/tutor-assessments/'
ANONYMOUS_KEYS = {'course_id', 'tutor_id', 'semester', 'year', 'responses', 'question_comments', 'comments', 'timestamp'}

def actor(name, group):
    user = User.objects.create_user(username=name, is_staff=group != 'Student')
    user.groups.add(Group.objects.get_or_create(name=group)[0])
    return user

def api(user):
    client = APIClient()
    client.force_authenticate(user)
    return client

def rows(response):
    assert response.status_code == 200, response.data
    return response.data['results'] if isinstance(response.data, dict) else response.data

@pytest.fixture
def data():
    users = {role: actor(role.lower(), role) for role in ('Tutor', 'HOD', 'Admin')}
    users['OtherTutor'] = actor('other-tutor', 'Tutor')
    students = []
    for letter in ('A', 'B'):
        user = actor('firebase-'+letter, 'Student')
        students.append(StudentProfile.objects.create(user=user, firebase_uid=user.username, student_id='INSTITUTION-'+letter))
    offerings = []
    for index in range(3):
        course = Course.objects.create(code='ANON'+str(index), title='Anonymity course', credits=3)
        offerings.append(CourseOffering.objects.create(course=course, year=2026, semester='1', tutor=users['OtherTutor'] if index == 2 else users['Tutor']))
    for student in students:
        for offering in offerings:
            CourseRegistration.objects.create(student=student, offering=offering)
    assessments = []
    for student, offering, comment in ((students[0], offerings[0], 'Clear explanations.'), (students[1], offerings[0], 'Useful materials.'), (students[1], offerings[2], 'Good pacing.')):
        assessments.append(TutorAssessment.objects.create(student=student, course_id=str(offering.pk), tutor_id=offering.tutor.username, semester='1', year=2026, responses={'rating':3}, comments=comment, legacy_firestore_id='identified-'+student.student_id+'-'+str(offering.pk)))
    TutorAssessment.objects.all().update(timestamp=datetime(2026, 11, 20, 23, 30, tzinfo=dt_timezone(timedelta(hours=-2))))
    AcademicConfig.objects.create(academic_year='2026/2027', semester='1', is_open=True)
    AssessmentConfig.objects.update_or_create(semester='1', defaults={'is_active':True, 'questions':[]})
    return users, students, offerings, assessments

@pytest.mark.parametrize('role', ['Tutor', 'HOD'])
def test_staff_list_has_exact_anonymous_keys(data, role):
    users, _, _, _ = data
    response = api(users[role]).get(URL)
    assert isinstance(response.data, list)
    assert len(response.data) == (2 if role == 'Tutor' else 3)
    for row in rows(response):
        assert set(row) == ANONYMOUS_KEYS

@pytest.mark.parametrize('role', ['Tutor', 'HOD'])
def test_staff_timestamp_is_date_only_at_utc_boundary(data, role):
    users, _, _, _ = data
    assert all(row['timestamp'] == '2026-11-21' for row in rows(api(users[role]).get(URL)))

@pytest.mark.parametrize('role', ['Tutor', 'HOD'])
def test_staff_numeric_detail_is_refused(data, role):
    users, _, _, assessments = data
    assert api(users[role]).get(URL+str(assessments[0].pk)+'/').status_code == 404

@pytest.mark.parametrize('selector', ['institution', 'firebase', 'pk', 'unknown'])
def test_hod_student_filter_cannot_identify_or_narrow(data, selector):
    users, students, _, _ = data
    value = {'institution':students[0].student_id, 'firebase':students[0].firebase_uid, 'pk':students[0].pk, 'unknown':'not-a-student'}[selector]
    assert len(rows(api(users['HOD']).get(URL, {'student':value}))) == 3

@pytest.mark.parametrize('role', ['Tutor', 'HOD'])
def test_staff_large_list_is_one_uncapped_response_and_ignores_pages(data, role):
    users, students, _, _ = data
    TutorAssessment.objects.bulk_create([TutorAssessment(student=students[0], course_id='legacy-'+str(n), tutor_id=users['Tutor'].username, semester='1', year=2026, responses={'rating':3}, comments='Bulk record '+str(n)) for n in range(60)])
    response = api(users[role]).get(URL, {'page_size':1, 'page':2})
    assert isinstance(response.data, list)
    assert len(response.data) == (62 if role == 'Tutor' else 63)
    assert len({row['comments'] for row in response.data}) == len(response.data)

def test_staff_order_is_stable_and_not_timestamp_order(data):
    users, _, _, assessments = data
    client = api(users['HOD'])
    before = [row['comments'] for row in rows(client.get(URL))]
    for index, assessment in enumerate(assessments):
        TutorAssessment.objects.filter(pk=assessment.pk).update(timestamp=datetime(2026,11,21, index+1, tzinfo=dt_timezone.utc))
    forward = [row['comments'] for row in rows(client.get(URL))]
    for index, assessment in enumerate(assessments):
        TutorAssessment.objects.filter(pk=assessment.pk).update(timestamp=datetime(2026,11,21, 23-index, tzinfo=dt_timezone.utc))
    backward = [row['comments'] for row in rows(client.get(URL))]
    assert before == forward == backward

def payload(offerings, student):
    return {'id':'eval-client-readonly-id', 'student':student.pk, 'student_id':student.student_id, 'course_id':str(offerings[1].pk), 'tutor_id':offerings[1].tutor.username, 'semester':'1', 'year':2001, 'responses':{'rating':3}, 'question_comments':{}, 'comments':'Useful sessions.', 'timestamp':'2001-01-01T00:00:00Z'}

def test_hod_without_profile_cannot_seed_another_student(data):
    users, students, offerings, _ = data
    response = api(users['HOD']).post(URL, payload(offerings, students[1]), format='json')
    assert response.status_code == 403
    assert not TutorAssessment.objects.filter(course_id=str(offerings[1].pk)).exists()

def test_hybrid_hod_can_only_submit_as_self(data):
    users, students, offerings, _ = data
    own = StudentProfile.objects.create(user=users['HOD'], firebase_uid=users['HOD'].username, student_id='HYBRID-HOD')
    CourseRegistration.objects.create(student=own, offering=offerings[1])
    response = api(users['HOD']).post(URL, payload(offerings, students[1]), format='json')
    assert response.status_code == 201, response.data
    result = TutorAssessment.objects.get(course_id=str(offerings[1].pk))
    assert result.student_id == own.pk
    assert not TutorAssessment.objects.filter(student=students[1], course_id=str(offerings[1].pk)).exists()

@pytest.mark.parametrize('role', ['Tutor','HOD'])
@pytest.mark.parametrize('path', ['list','change'])
def test_django_admin_rejects_teaching_staff_even_with_model_grants(data, role, path):
    users, _, _, assessments = data
    user = users[role]
    user.user_permissions.add(*Permission.objects.filter(content_type__app_label='api', content_type__model='tutorassessment'))
    client = Client()
    client.force_login(user)
    suffix = '' if path == 'list' else str(assessments[0].pk)+'/change/'
    assert client.get('/admin/api/tutorassessment/'+suffix).status_code == 403

@pytest.mark.parametrize('extra_hod', [False,True])
def test_regression_admin_retains_authors_filters_detail_and_pagination(data, extra_hod):
    users, students, _, assessments = data
    if extra_hod: users['Admin'].groups.add(Group.objects.get(name='HOD'))
    client = api(users['Admin'])
    response = client.get(URL, {'student':students[0].student_id,'tutor':users['Tutor'].username,'page_size':1})
    assert isinstance(response.data, dict) and response.data['count'] == 1
    row = rows(response)[0]
    assert row['student'] == students[0].pk and 'T' in row['timestamp'] and row['id'] == assessments[0].pk
    assert client.get(URL+str(assessments[0].pk)+'/').status_code == 200

def test_regression_student_own_gate_data_and_foreign_detail(data):
    _, students, _, assessments = data
    client = api(students[0].user)
    response = client.get(URL, {'student':students[1].student_id,'page_size':1})
    assert isinstance(response.data, dict) and response.data['count'] == 1
    assert rows(response)[0]['student'] == students[0].pk
    assert rows(response)[0]['course_id'] == assessments[0].course_id
    assert client.get(URL+str(assessments[1].pk)+'/').status_code == 404

def test_regression_tutor_scope_and_hod_tutor_filter(data):
    users, students, _, _ = data
    assert len(rows(api(users['Tutor']).get(URL, {'tutor':users['OtherTutor'].username,'student':students[1].pk}))) == 2
    assert len(rows(api(users['HOD']).get(URL, {'tutor':users['OtherTutor'].username}))) == 1

@pytest.mark.parametrize('role', ['Admin','Student'])
def test_regression_create_preserves_write_validation_and_ownership(data, role):
    users, students, offerings, _ = data
    user = users['Admin'] if role == 'Admin' else students[0].user
    response = api(user).post(URL, payload(offerings, students[1]), format='json')
    assert response.status_code == 201, response.data
    expected = students[1] if role == 'Admin' else students[0]
    assert response.data['student'] == expected.pk
    assert response.data['year'] == 2026 and response.data['semester'] == '1'

def test_regression_admin_model_access(data):
    users, _, _, _ = data
    users['Admin'].user_permissions.add(*Permission.objects.filter(content_type__app_label='api', content_type__model='tutorassessment'))
    client = Client();client.force_login(users['Admin'])
    assert client.get('/admin/api/tutorassessment/').status_code == 200

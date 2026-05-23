import pytest
from decimal import Decimal
from django.urls import reverse
from rest_framework.test import APIClient
from api.models import (
    AcademicSession, Semester, Course, CourseOffering, 
    StudentProfile, AcademicResult, StudentProgrammeYearHistory, GradeScale,
    AcademicConfig, StaffProfile, InstitutionSettings,
)
from django.contrib.auth.models import User, Group

@pytest.fixture
def api_client():
    return APIClient()

@pytest.fixture
def setup_transcript_data():
    # 1. Create sessions and semesters
    session1 = AcademicSession.objects.create(start_year=2024, label="2024/2025")
    session2 = AcademicSession.objects.create(start_year=2025, label="2025/2026")
    
    sem1 = Semester.objects.create(academic_session=session1, sequence=1, label="FIRST SEMESTER", semester_type='REGULAR')
    sem2 = Semester.objects.create(academic_session=session1, sequence=2, label="SECOND SEMESTER", semester_type='REGULAR')
    sem3 = Semester.objects.create(academic_session=session2, sequence=1, label="FIRST SEMESTER", semester_type='REGULAR')

    # 2. Create courses
    c1 = Course.objects.create(code="NUR101", title="Intro to Nursing", credits=3)
    c2 = Course.objects.create(code="NUR102", title="Anatomy", credits=4)
    c3 = Course.objects.create(code="NUR201", title="Pathology", credits=3)
    c4 = Course.objects.create(code="NUR202", title="Pharmacology", credits=3)

    # 3. Create offerings
    co1 = CourseOffering.objects.create(course=c1, semester='1', year=2024, grading_type='STANDARD')
    co2 = CourseOffering.objects.create(course=c2, semester='1', year=2024, grading_type='STANDARD')
    co3 = CourseOffering.objects.create(course=c1, semester='2', year=2024, grading_type='STANDARD')
    co4 = CourseOffering.objects.create(course=c3, semester='1', year=2025, grading_type='STANDARD')

    # 4. Create student
    # Note: _student_profile_for_user expects user.username == student.firebase_uid
    username = "student1"
    user = User.objects.create_user(username=username, password="password")
    student = StudentProfile.objects.create(user=user, student_id="STU100", firebase_uid=username, program="RGN")
    
    # 5. Programme History
    StudentProgrammeYearHistory.objects.create(student=student, academic_session=session1, programme_year=1)
    StudentProgrammeYearHistory.objects.create(student=student, academic_session=session2, programme_year=2)

    # 6. Results
    # Year 1, Sem 1
    # 2024_2025_1 string concept
    s1_id = "2024_2025_1"
    AcademicResult.objects.create(
        student=student, course_code="NUR101", score=40.0, exam_score=40.0, 
        status='PUBLISHED', semester_id=s1_id, mount_id=co1.id, 
        grade_letter='E', grade_point=Decimal('0.00'), attempt_number=1, is_active_for_gpa=False
    )
    AcademicResult.objects.create(
        student=student, course_code="NUR102", score=72.0, exam_score=72.0, 
        status='PUBLISHED', semester_id=s1_id, mount_id=co2.id,
        grade_letter='B', grade_point=Decimal('3.00'), attempt_number=1, is_active_for_gpa=True
    )
    
    # Year 1, Sem 2 (Resit of NUR101)
    s2_id = "2024_2025_2"
    AcademicResult.objects.create(
        student=student, course_code="NUR101", score=80.0, exam_score=80.0, 
        status='PUBLISHED', semester_id=s2_id, mount_id=co3.id,
        grade_letter='A', grade_point=Decimal('4.00'), attempt_number=2, is_active_for_gpa=True
    )

    # Year 2, Sem 1
    s3_id = "2025_2026_1"
    AcademicResult.objects.create(
        student=student, course_code="NUR201", score=76.0, exam_score=76.0, 
        status='PUBLISHED', semester_id=s3_id, mount_id=co4.id,
        grade_letter='B+', grade_point=Decimal('3.50'), attempt_number=1, is_active_for_gpa=True
    )

    return student

@pytest.mark.django_db
def test_transcript_view_as_student(api_client, setup_transcript_data):
    student = setup_transcript_data
    api_client.force_authenticate(user=student.user)
    
    url = reverse('student-transcript', kwargs={'student_id': student.student_id})
    response = api_client.get(url)
    
    assert response.status_code == 200
    data = response.data
    
    assert data['student_id'] == student.student_id
    assert data['programme'] == "RGN"
    assert len(data['years']) == 2
    
    # Assert fields: grading_scales and glossary
    assert 'grading_scales' in data
    assert 'glossary' in data
    assert 'CC' in data['glossary']
    assert 'GPA' in data['glossary']
    assert 'CGPA' in data['glossary']
    
    # Year 1
    year1 = data['years'][0]
    # Sem 1 Year 1
    sem1 = year1['semesters'][0]
    # Cumulative credits count only active attempts for GPA/CGPA.
    assert sem1['semester_credit_count'] == 7
    assert sem1['cumulative_credit_count'] == 4
    
    # Sem 2 Year 1
    sem2 = year1['semesters'][1]
    assert sem2['cumulative_credit_count'] == 7
    
    # Year 2, Sem 1
    sem3 = data['years'][1]['semesters'][0]
    assert sem3['cumulative_credit_count'] == 10
    
    # Retake Verification:
    # NUR101 attempt 1 was 40.0 (E), attempt 2 was 80.0 (A).
    # Active credits: NUR102 (4) + NUR101 (3) + NUR201 (3) = 10
    # Points: NUR102(3.0*4) + NUR101(4.0*3) + NUR201(3.5*3) = 12 + 12 + 10.5 = 34.5
    # CGPA: 34.5 / 10 = 3.4500
    assert Decimal(data['final_cgpa']) == Decimal('3.4500')
    assert data['total_credits_earned'] == 10 # Only active credits count Toward earned (E is not earned)

@pytest.mark.django_db
def test_transcript_view_derives_session_label_without_programme_history(api_client):
    course = Course.objects.create(code="NUR301", title="Community Nursing", credits=3)
    offering = CourseOffering.objects.create(course=course, semester='1', year=2025, grading_type='STANDARD')
    user = User.objects.create_user(username="student-no-history", password="password")
    student = StudentProfile.objects.create(user=user, student_id="STU-NH", firebase_uid=user.username)
    AcademicResult.objects.create(
        student=student,
        course_code="NUR301",
        score=88.0,
        exam_score=58.0,
        status='PUBLISHED',
        semester_id="2025_2026_1",
        mount_id=offering.id,
        grade_letter='A',
        grade_point=Decimal('4.00'),
        attempt_number=1,
        is_active_for_gpa=True,
    )
    api_client.force_authenticate(user=student.user)

    response = api_client.get(reverse('student-transcript', kwargs={'student_id': student.student_id}))

    assert response.status_code == 200
    assert response.data['years'][0]['academic_session_label'] == "2025/2026"

@pytest.mark.django_db
def test_transcript_view_labels_resit_semester_from_metadata(api_client):
    session = AcademicSession.objects.create(start_year=2024, label="2024/2025")
    Semester.objects.create(
        academic_session=session,
        sequence=1,
        semester_number=1,
        label="FIRST SEMESTER",
        semester_type='REGULAR',
    )
    Semester.objects.create(
        academic_session=session,
        sequence=3,
        semester_number=1,
        label="FIRST SEMESTER RESIT",
        semester_type='RESIT',
    )
    course = Course.objects.create(code="NUR155", title="Resit Course", credits=3)
    offering = CourseOffering.objects.create(
        course=course,
        semester='1',
        year=2024,
        grading_type='STANDARD',
        semester_type='RESIT',
    )
    user = User.objects.create_user(username="resit-student", password="password")
    student = StudentProfile.objects.create(user=user, student_id="STU-RS", firebase_uid=user.username, program="RM")
    StudentProgrammeYearHistory.objects.create(student=student, academic_session=session, programme_year=1)
    AcademicResult.objects.create(
        student=student,
        course_code="NUR155",
        score=50.0,
        exam_score=80.0,
        status='PUBLISHED',
        semester_id="2024_2025_1_RESIT",
        mount_id=offering.id,
        registration_type='TRAIL',
        grade_letter='D',
        grade_point=Decimal('1.00'),
        attempt_number=2,
        is_active_for_gpa=True,
    )
    api_client.force_authenticate(user=student.user)

    response = api_client.get(reverse('student-transcript', kwargs={'student_id': student.student_id}))

    assert response.status_code == 200
    semester = response.data['years'][0]['semesters'][0]
    assert semester['semester_label'] == "FIRST SEMESTER (RESIT)"
    assert semester['semester_type'] == "RESIT"
    assert semester['sequence'] == 3
    assert response.data['programme'] == "RM"

@pytest.mark.django_db
def test_transcript_view_unauthorized(api_client, setup_transcript_data):
    # Create another student
    other_username = "other_student"
    other_user = User.objects.create_user(username=other_username, password="password")
    StudentProfile.objects.create(user=other_user, student_id="STU999", firebase_uid=other_username)
    api_client.force_authenticate(user=other_user)
    
    student = setup_transcript_data # STU100
    url = reverse('student-transcript', kwargs={'student_id': student.student_id})
    response = api_client.get(url)
    
    # A STUDENT role user cannot fetch another student's transcript
    assert response.status_code == 403

@pytest.mark.django_db
def test_transcript_view_empty_results(api_client):
    username = "new_student"
    user = User.objects.create_user(username=username, password="password")
    student = StudentProfile.objects.create(user=user, student_id="STU200", firebase_uid=username)
    api_client.force_authenticate(user=user)
    
    url = reverse('student-transcript', kwargs={'student_id': student.student_id})
    response = api_client.get(url)
    
    # A student with no published results returns years: [] with HTTP 200
    assert response.status_code == 200
    assert response.data['years'] == []
    assert Decimal(response.data['final_cgpa']) == 0
    assert response.data['total_credits_earned'] == 0

@pytest.mark.django_db
def test_transcript_view_queries(api_client, setup_transcript_data):
    from django.db import connection
    from django.test.utils import CaptureQueriesContext
    
    student = setup_transcript_data
    api_client.force_authenticate(user=student.user)
    url = reverse('student-transcript', kwargs={'student_id': student.student_id})
    
    with CaptureQueriesContext(connection) as queries:
        response = api_client.get(url)
        assert response.status_code == 200
    
    # Keep the endpoint bounded: identity checks, prefetched student/result/history
    # data, grade scales, course metadata, and institution settings must stay
    # constant regardless of transcript size.
    query_count = len(queries)
    print(f"\nActual Query Count: {query_count}")
    assert query_count <= 9

@pytest.mark.django_db
def test_transcript_view_as_staff(api_client, setup_transcript_data):
    admin = User.objects.create_superuser(username="admin_user", password="password", email="admin@test.com")
    group, _ = Group.objects.get_or_create(name='Admin')
    admin.groups.add(group)
    
    api_client.force_authenticate(user=admin)
    
    student = setup_transcript_data
    url = reverse('student-transcript', kwargs={'student_id': student.student_id})
    response = api_client.get(url)
    
    assert response.status_code == 200
    assert response.data['student_id'] == student.student_id


@pytest.mark.django_db
def test_regular_transcript_rejects_tutor(api_client, setup_transcript_data):
    student = setup_transcript_data
    url = reverse('student-transcript', kwargs={'student_id': student.student_id})
    tutor = _role_user("regular_tutor", "Tutor")

    api_client.force_authenticate(user=tutor)
    response = api_client.get(url)

    assert response.status_code == 403


@pytest.mark.django_db
def test_regular_transcript_management_roles(api_client, setup_transcript_data):
    student = setup_transcript_data
    student.department = "Nursing"
    student.save(update_fields=['department'])
    url = reverse('student-transcript', kwargs={'student_id': student.student_id})

    for role in ("Registrar", "Principal"):
        api_client.force_authenticate(user=_role_user(f"regular_{role.lower()}", role))
        response = api_client.get(url)
        assert response.status_code == 200

    own_hod = _role_user("regular_hod_nursing", "HOD", department="Nursing")
    api_client.force_authenticate(user=own_hod)
    response = api_client.get(url)
    assert response.status_code == 200

    other_hod = _role_user("regular_hod_midwifery", "HOD", department="Midwifery")
    api_client.force_authenticate(user=other_hod)
    response = api_client.get(url)
    assert response.status_code == 403


def _role_user(username, group_name, *, department='Nursing', is_staff=True):
    user = User.objects.create_user(username=username, password="password", email=f"{username}@test.com")
    user.is_staff = is_staff
    user.save(update_fields=['is_staff'])
    group, _ = Group.objects.get_or_create(name=group_name)
    user.groups.add(group)
    if group_name in {'Admin', 'HOD', 'Tutor'}:
        role = {'Admin': 'ADMIN', 'HOD': 'HOD', 'Tutor': 'TUTOR'}[group_name]
        StaffProfile.objects.create(
            user=user,
            firebase_uid=username,
            role=role,
            department=department,
        )
    return user


@pytest.mark.django_db
def test_official_transcript_admin_only_endpoint_returns_institution_and_biodata(api_client, setup_transcript_data):
    student = setup_transcript_data
    student.department = "Nursing"
    student.sex = "FEMALE"
    student.save(update_fields=['department', 'sex'])
    InstitutionSettings.objects.update_or_create(
        pk=1,
        defaults={
            'name': 'Bolgatanga Nursing Training College',
            'address': 'P.O. Box 45, Bolgatanga',
            'contact': '+233000000000',
            'website': 'ntcbolga.edu.gh',
            'email': 'registrar@ntcbolga.edu.gh',
            'head_of_institution': 'The Principal',
        },
    )
    admin = _role_user("official_admin", "Admin")
    api_client.force_authenticate(user=admin)

    response = api_client.get(reverse('student-official-transcript', kwargs={'student_id': student.student_id}))

    assert response.status_code == 200
    assert response.data['student_id'] == student.student_id
    assert response.data['gender'] == "FEMALE"
    assert response.data['institution']['name'] == 'Bolgatanga Nursing Training College'
    assert response.data['institution']['head_of_institution'] == 'The Principal'


@pytest.mark.django_db
def test_official_transcript_rejects_non_admin_hod_roles(api_client, setup_transcript_data):
    student = setup_transcript_data
    url = reverse('student-official-transcript', kwargs={'student_id': student.student_id})

    blocked_users = [
        student.user,
        _role_user("official_tutor", "Tutor"),
        _role_user("official_registrar", "Registrar"),
        _role_user("official_principal", "Principal"),
    ]

    for user in blocked_users:
        api_client.force_authenticate(user=user)
        response = api_client.get(url)
        assert response.status_code == 403


@pytest.mark.django_db
def test_official_transcript_hod_department_scope(api_client, setup_transcript_data):
    student = setup_transcript_data
    student.department = "Nursing"
    student.save(update_fields=['department'])
    url = reverse('student-official-transcript', kwargs={'student_id': student.student_id})

    own_hod = _role_user("hod_nursing", "HOD", department="Nursing")
    api_client.force_authenticate(user=own_hod)
    response = api_client.get(url)
    assert response.status_code == 200

    other_hod = _role_user("hod_midwifery", "HOD", department="Midwifery")
    api_client.force_authenticate(user=other_hod)
    response = api_client.get(url)
    assert response.status_code == 403

@pytest.mark.django_db
def test_student_demote(api_client, setup_transcript_data):
    # Setup staff user
    admin = User.objects.create_superuser(username="admin_demote", password="password")
    group, _ = Group.objects.get_or_create(name='Admin')
    admin.groups.add(group)
    api_client.force_authenticate(user=admin)

    student = setup_transcript_data # Starts at Year 2 based on setup_transcript_data
    # Ensure setup_transcript_data set it to 2.
    student.current_programme_year = 2
    student.save()

    # Setup active config for demotion session tagging
    session2 = AcademicSession.objects.get(label="2025/2026")
    AcademicConfig.objects.create(
        academic_year="2025/2026",
        semester="1",
        is_open=True
    )

    url = reverse('student-demote', kwargs={'student_id': student.student_id})
    response = api_client.post(url)

    assert response.status_code == 200
    assert response.data['status'] == 'Demotion successful'
    
    # Refresh from DB
    student.refresh_from_db()
    assert student.current_programme_year == 1
    
    # Check history
    history = StudentProgrammeYearHistory.objects.filter(
        student=student, 
        academic_session=session2
    ).first()
    assert history is not None
    assert history.programme_year == 1

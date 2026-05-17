from decimal import Decimal

import pytest
from django.contrib.auth.models import Group, User
from django.urls import reverse
from rest_framework.test import APIClient

from api.models import (
    AcademicResult,
    AuditLog,
    Course,
    CourseOffering,
    CourseRegistration,
    GpaSnapshot,
    StaffProfile,
    StudentProfile,
)


@pytest.fixture
def api_client():
    return APIClient()


def make_user(username, group_name=None):
    user = User.objects.create_user(username=username, password='password', is_staff=bool(group_name))
    if group_name:
        group, _ = Group.objects.get_or_create(name=group_name)
        user.groups.add(group)
    return user


def make_staff(username, group_name, department='Nursing'):
    user = make_user(username, group_name)
    StaffProfile.objects.create(
        user=user,
        firebase_uid=username,
        role='HOD' if group_name == 'HOD' else 'ADMIN',
        department=department,
        sex='MALE',
    )
    return user


def make_student(student_id='S-CORR-1', department='Nursing'):
    user = User.objects.create_user(
        username=f'{student_id.lower()}-uid',
        password='password',
        first_name='Test',
        last_name=student_id,
    )
    return StudentProfile.objects.create(
        user=user,
        firebase_uid=user.username,
        student_id=student_id,
        department=department,
        program='RGN',
        level=100,
        sex='FEMALE',
    )


def make_registered_course(student, code='NUR-CORR', department='Nursing', semester_type='REGULAR', registration_type='REGULAR'):
    course = Course.objects.create(code=code, title=f'{code} Title', credits=3, department=department)
    offering = CourseOffering.objects.create(
        course=course,
        semester='1',
        year=2025,
        level=100,
        semester_type=semester_type,
        grading_type='STANDARD',
    )
    CourseRegistration.objects.create(
        student=student,
        offering=offering,
        registration_type=registration_type,
    )
    return offering


@pytest.mark.django_db
def test_result_correction_requires_admin_or_hod(api_client):
    student = make_student()
    offering = make_registered_course(student)
    tutor = make_user('correction-tutor', 'Tutor')
    api_client.force_authenticate(user=tutor)

    response = api_client.post(
        reverse('result-correct'),
        {
            'student_id': student.student_id,
            'offering_id': offering.id,
            'quiz_score': 10,
            'midsem_score': 20,
            'exam_score': 50,
        },
        format='json',
    )

    assert response.status_code == 403


@pytest.mark.django_db
def test_admin_can_create_and_update_registered_regular_result_without_duplicates(api_client):
    admin = make_staff('correction-admin', 'Admin')
    student = make_student()
    offering = make_registered_course(student)
    api_client.force_authenticate(user=admin)

    payload = {
        'student_id': student.student_id,
        'offering_id': offering.id,
        'quiz_score': 50,
        'midsem_score': 60,
        'exam_score': 70,
        'quiz_max': 100,
        'midsem_max': 100,
        'exam_max': 100,
    }
    first = api_client.post(reverse('result-correct'), payload, format='json')
    second = api_client.post(reverse('result-correct'), {**payload, 'exam_score': 80}, format='json')

    assert first.status_code == 200
    assert first.data['created'] is True
    assert second.status_code == 200
    assert second.data['created'] is False
    assert AcademicResult.objects.filter(
        student=student,
        course_code=offering.course.code,
        semester_id=offering.standard_semester_id,
    ).count() == 1
    result = AcademicResult.objects.get(student=student, course_code=offering.course.code)
    assert result.status == 'SUBMITTED'
    assert result.exam_score == 80
    assert result.is_ca_published is False
    assert AuditLog.objects.filter(action='RESULT_CORRECTED', entity_id=str(result.id)).exists()


@pytest.mark.django_db
def test_hod_can_correct_only_students_in_their_department(api_client):
    hod = make_staff('correction-hod', 'HOD', department='Nursing')
    own_student = make_student('S-CORR-HOD-1', department='Nursing')
    other_student = make_student('S-CORR-HOD-2', department='Midwifery')
    own_offering = make_registered_course(own_student, code='NUR-HOD')
    other_offering = make_registered_course(other_student, code='MID-HOD', department='Midwifery')
    api_client.force_authenticate(user=hod)

    own_response = api_client.post(
        reverse('result-correct'),
        {'student_id': own_student.student_id, 'offering_id': own_offering.id, 'quiz_score': 10, 'midsem_score': 20, 'exam_score': 50},
        format='json',
    )
    other_response = api_client.post(
        reverse('result-correct'),
        {'student_id': other_student.student_id, 'offering_id': other_offering.id, 'quiz_score': 10, 'midsem_score': 20, 'exam_score': 50},
        format='json',
    )

    assert own_response.status_code == 200
    assert other_response.status_code == 403


@pytest.mark.django_db
def test_correcting_published_result_resets_publication_and_gpa_state(api_client):
    admin = make_staff('correction-published-admin', 'Admin')
    student = make_student()
    offering = make_registered_course(student, code='NUR-PUB')
    result = AcademicResult.objects.create(
        student=student,
        course_code=offering.course.code,
        semester_id=offering.standard_semester_id,
        mount_id=str(offering.id),
        quiz_score=90,
        midsem_score=90,
        exam_score=90,
        quiz_max=100,
        midsem_max=100,
        exam_max=100,
        status='PUBLISHED',
        score=90,
        grade='A',
        grade_letter='A',
        grade_point=Decimal('4.00'),
        is_ca_published=True,
        is_viewed=True,
        is_active_for_gpa=True,
    )
    assert GpaSnapshot.objects.filter(student=student, semester_id=offering.standard_semester_id).exists()
    student.gpa = 4.0
    student.cgpa = 4.0
    student.credits_earned = 3
    student.save(update_fields=['gpa', 'cgpa', 'credits_earned'])
    api_client.force_authenticate(user=admin)

    response = api_client.post(
        reverse('result-correct'),
        {
            'student_id': student.student_id,
            'offering_id': offering.id,
            'quiz_score': 40,
            'midsem_score': 50,
            'exam_score': 60,
        },
        format='json',
    )

    assert response.status_code == 200
    result.refresh_from_db()
    student.refresh_from_db()
    assert result.status == 'SUBMITTED'
    assert result.is_ca_published is False
    assert result.is_viewed is False
    assert result.is_active_for_gpa is False
    assert not GpaSnapshot.objects.filter(student=student, semester_id=offering.standard_semester_id).exists()
    assert student.gpa == 0.0
    assert student.cgpa == 0.0
    assert student.credits_earned == 0


@pytest.mark.django_db
def test_result_correction_cannot_change_locked_max_scores(api_client):
    admin = make_staff('correction-max-lock-admin', 'Admin')
    student = make_student('S-CORR-MAX')
    offering = make_registered_course(student, code='NUR-MAXLOCK')
    result = AcademicResult.objects.create(
        student=student,
        course_code=offering.course.code,
        semester_id=offering.standard_semester_id,
        mount_id=str(offering.id),
        quiz_score=12,
        midsem_score=20,
        exam_score=70,
        quiz_max=15,
        midsem_max=25,
        exam_max=100,
        status='PUBLISHED',
        score=76,
        grade='B+',
        is_ca_published=True,
        is_active_for_gpa=True,
    )
    api_client.force_authenticate(user=admin)

    for field, value in (
        ('quiz_max', 20),
        ('midsem_max', 30),
        ('exam_max', 90),
    ):
        response = api_client.post(
            reverse('result-correct'),
            {
                'student_id': student.student_id,
                'offering_id': offering.id,
                'quiz_score': 12,
                'midsem_score': 20,
                'exam_score': 70,
                'quiz_max': 15,
                'midsem_max': 25,
                'exam_max': 100,
                field: value,
            },
            format='json',
        )
        result.refresh_from_db()
        assert response.status_code == 400
        assert result.status == 'PUBLISHED'
        assert result.quiz_max == 15
        assert result.midsem_max == 25
        assert result.exam_max == 100


@pytest.mark.django_db
def test_resit_correction_uses_single_score_and_keeps_regular_attempt_separate(api_client):
    admin = make_staff('correction-resit-admin', 'Admin')
    student = make_student()
    regular_offering = make_registered_course(student, code='NUR-RESIT')
    resit_offering = CourseOffering.objects.create(
        course=regular_offering.course,
        semester='1',
        year=2025,
        level=100,
        semester_type='RESIT',
        grading_type='STANDARD',
    )
    CourseRegistration.objects.create(student=student, offering=resit_offering, registration_type='TRAIL')
    regular_result = AcademicResult.objects.create(
        student=student,
        course_code=regular_offering.course.code,
        semester_id=regular_offering.standard_semester_id,
        mount_id=str(regular_offering.id),
        quiz_score=10,
        midsem_score=15,
        exam_score=20,
        status='PUBLISHED',
    )
    api_client.force_authenticate(user=admin)

    response = api_client.post(
        reverse('result-correct'),
        {'student_id': student.student_id, 'offering_id': resit_offering.id, 'exam_score': 72},
        format='json',
    )

    assert response.status_code == 200
    regular_result.refresh_from_db()
    assert regular_result.mount_id == str(regular_offering.id)
    assert regular_result.status == 'PUBLISHED'
    resit_result = AcademicResult.objects.get(student=student, mount_id=str(resit_offering.id))
    assert resit_result.registration_type == 'RESIT'
    assert resit_result.quiz_score is None
    assert resit_result.midsem_score is None
    assert resit_result.exam_score == 72
    assert resit_result.score == 50
    assert resit_result.status == 'SUBMITTED'


@pytest.mark.django_db
def test_result_correction_validates_score_bounds(api_client):
    admin = make_staff('correction-bounds-admin', 'Admin')
    student = make_student()
    offering = make_registered_course(student, code='NUR-BOUNDS')
    api_client.force_authenticate(user=admin)

    response = api_client.post(
        reverse('result-correct'),
        {
            'student_id': student.student_id,
            'offering_id': offering.id,
            'quiz_score': 12,
            'midsem_score': 20,
            'exam_score': 105,
            'exam_max': 100,
        },
        format='json',
    )

    assert response.status_code == 400
    assert AcademicResult.objects.filter(student=student, course_code=offering.course.code).count() == 0

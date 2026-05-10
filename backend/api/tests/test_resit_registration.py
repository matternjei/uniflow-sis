"""
Phase 6 tests: resit registration validation

Cases:
1. Student with prior published E grade CAN register for a resit (201)
2. Student with a passing grade CANNOT register for a resit (400)
3. Student with no prior result CANNOT register for a resit (400)
4. Fee gate still blocks resit registration when unpaid (400 with fee_status)
"""

import datetime
import pytest
from django.urls import reverse
from rest_framework.test import APIClient
from django.contrib.auth.models import User

from api.models import (
    AcademicResult,
    StudentProfile,
    Course,
    CourseOffering,
    ResitMount,
    SystemFeatureFlag,
    FeeItem,
    AcademicConfig,
)


# ─── Fixtures ────────────────────────────────────────────────────────────────

@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def course(db):
    return Course.objects.create(
        code='NUR101',
        title='Fundamentals of Nursing',
        credits=3,
        department='Nursing',
    )


@pytest.fixture
def offering(db, course):
    """A resit-type offering with registration open."""
    AcademicConfig.objects.create(
        academic_year='2025/2026',
        semester='1',
        is_open=True,
        fee_gate_open=True,
    )
    return CourseOffering.objects.create(
        course=course,
        semester='1',
        year=2025,
        is_registration_open=True,
        semester_type='RESIT',
    )


@pytest.fixture
def resit_mount(db, course, offering):
    """Active ResitMount required by Gate 2 in the view."""
    admin = User.objects.create_user(username='admin_resit_mount_t', password='pw')
    return ResitMount.objects.create(
        course_code=course.code,
        course_title=course.title,
        semester_id=offering.standard_semester_id,
        date=datetime.date.today(),
        venue='Exam Hall',
        mounted_by=admin,
        is_active=True,
    )


@pytest.fixture
def student_client(db, api_client):
    user = User.objects.create_user(username='resit_student', password='pw')
    student = StudentProfile.objects.create(
        user=user,
        student_id='STU_RESIT01',
        firebase_uid='resit_student',
    )
    api_client.force_authenticate(user=user)
    return api_client, student


def _post_trail_registration(client, student, offering):
    """Helper: POST registration_type=TRAIL for the given student/offering."""
    url = reverse('registration-list')
    return client.post(url, {
        'student': student.pk,
        'offering': offering.pk,
        'registration_type': 'TRAIL',
    })


# ─── Tests ───────────────────────────────────────────────────────────────────

@pytest.mark.django_db
def test_student_with_failing_grade_can_register_resit(student_client, offering, resit_mount):
    """A student with a prior PUBLISHED E grade passes the resit gate (201)."""
    client, student = student_client
    ar = AcademicResult.objects.create(
        student=student,
        course_code=offering.course.code,
        status='PUBLISHED',
    )
    # bypass model save() which auto-computes grade_letter from score
    AcademicResult.objects.filter(pk=ar.pk).update(grade_letter='E')

    response = _post_trail_registration(client, student, offering)

    assert response.status_code == 201


@pytest.mark.django_db
def test_student_with_passing_grade_cannot_register_resit(student_client, offering, resit_mount):
    """A student with a passing grade (non-E) is rejected by the resit gate (400)."""
    client, student = student_client
    AcademicResult.objects.create(
        student=student,
        course_code=offering.course.code,
        grade_letter='B',
        status='PUBLISHED',
    )

    response = _post_trail_registration(client, student, offering)

    assert response.status_code == 400
    assert 'no failing grade' in response.data['detail'].lower()


@pytest.mark.django_db
def test_student_with_no_prior_result_cannot_register_resit(student_client, offering, resit_mount):
    """A student with no prior result for this course is rejected (400)."""
    client, student = student_client

    response = _post_trail_registration(client, student, offering)

    assert response.status_code == 400
    assert 'no failing grade' in response.data['detail'].lower()


@pytest.mark.django_db
def test_fee_gate_blocks_resit_registration_when_unpaid(student_client, offering, resit_mount):
    """The fee gate fires before the resit gate; an unpaid student is blocked (400) even with an E grade."""
    client, student = student_client

    # Student qualifies for resit
    AcademicResult.objects.create(
        student=student,
        course_code=offering.course.code,
        grade_letter='E',
        status='PUBLISHED',
    )

    # Enable the fee gate and create an active FeeItem for this semester
    SystemFeatureFlag.objects.create(key='fee_gate_enabled', enabled=True)
    FeeItem.objects.create(
        name='Resit Exam Fee',
        amount='50.00',
        semester_id=offering.standard_semester_id,
        is_active=True,
    )
    # Student has no bill → blocked

    response = _post_trail_registration(client, student, offering)

    assert response.status_code == 400
    assert 'No fee record' in str(response.data[0])

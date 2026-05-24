"""
Phase 6 tests: resit registration validation

Cases:
1. Student with prior published E grade CAN register for a resit (201)
2. Student with a passing grade CANNOT register for a resit (400)
3. Student with no prior result CANNOT register for a resit (400)
4. Fee gate still blocks resit registration when unpaid (400 with fee_status)
"""

import datetime
import json
import pytest
from decimal import Decimal
from django.urls import reverse
from rest_framework.test import APIClient
from django.contrib.auth.models import Group, User

from api.models import (
    AcademicResult,
    StudentProfile,
    Course,
    CourseOffering,
    CourseRegistration,
    ResitMount,
    ResitRegistration,
    SystemFeatureFlag,
    FeeItem,
    StudentBill,
    PaymentRecord,
    AcademicConfig,
    GpaSnapshot,
)
from api.services.gpa_service import GPAService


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


def _post_resit_mount_registration(client, resit_mount):
    """Helper: POST to the student-facing resit mount registration endpoint."""
    url = reverse('resit-register-student', args=[resit_mount.pk])
    return client.post(url, {})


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
def test_resit_mount_registers_against_exact_failed_source_attempt(student_client, resit_mount):
    """A source-scoped resit mount links the registration to that failed attempt."""
    client, student = student_client
    failed_result = AcademicResult.objects.create(
        student=student,
        course_code=resit_mount.course_code,
        exam_score=46,
        score=46,
        status='PUBLISHED',
        mount_id='regular-2025-nur101',
    )
    AcademicResult.objects.create(
        student=student,
        course_code=resit_mount.course_code,
        exam_score=72,
        score=72,
        status='PUBLISHED',
        mount_id='regular-2026-nur101',
    )
    resit_mount.original_mount_id = failed_result.mount_id
    resit_mount.save(update_fields=['original_mount_id'])

    response = _post_resit_mount_registration(client, resit_mount)

    assert response.status_code == 201
    registration = ResitRegistration.objects.get(pk=response.data['id'])
    assert registration.original_result_id == failed_result.id


@pytest.mark.django_db
def test_resit_mount_without_source_uses_latest_result_status(student_client, resit_mount):
    """Legacy resit mounts still reject a student whose latest course result is passing."""
    client, student = student_client
    AcademicResult.objects.create(
        student=student,
        course_code=resit_mount.course_code,
        exam_score=46,
        score=46,
        status='PUBLISHED',
        mount_id='regular-2025-nur101',
    )
    AcademicResult.objects.create(
        student=student,
        course_code=resit_mount.course_code,
        exam_score=72,
        score=72,
        status='PUBLISHED',
        mount_id='regular-2026-nur101',
    )

    response = _post_resit_mount_registration(client, resit_mount)

    assert response.status_code == 400
    assert 'no failing grade' in response.data['detail'].lower()
    assert not ResitRegistration.objects.filter(
        student=student, resit_mount=resit_mount
    ).exists()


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
    assert 'No fee record' in str(response.data['detail'])


@pytest.mark.django_db
def test_student_resit_mount_registration_enforces_resit_fee_gate(student_client, offering, resit_mount):
    """The student-facing resit endpoint blocks unpaid students and admits paid students."""
    unpaid_client, unpaid_student = student_client
    paid_user = User.objects.create_user(username='resit_student_paid', password='pw')
    paid_student = StudentProfile.objects.create(
        user=paid_user,
        student_id='STU_RESIT02',
        firebase_uid='resit_student_paid',
    )
    paid_client = APIClient()
    paid_client.force_authenticate(user=paid_user)

    resit_semester_id = f'{offering.standard_semester_id}_RESIT'
    resit_mount.semester_id = resit_semester_id
    resit_mount.save(update_fields=['semester_id'])
    SystemFeatureFlag.objects.update_or_create(
        key='fee_gate_enabled',
        defaults={'enabled': True},
    )
    FeeItem.objects.create(
        name='Resit Exam Fee',
        amount='50.00',
        semester_id=resit_semester_id,
        is_active=True,
    )

    for student in (unpaid_student, paid_student):
        AcademicResult.objects.create(
            student=student,
            course_code=offering.course.code,
            exam_score=46,
            score=46,
            status='PUBLISHED',
            semester_id=offering.standard_semester_id,
        )

    StudentBill.objects.create(
        student=unpaid_student,
        semester_id=resit_semester_id,
        total_amount=Decimal('50.00'),
        paid_amount=Decimal('0.00'),
        outstanding_amount=Decimal('50.00'),
        status='UNPAID',
    )
    paid_bill = StudentBill.objects.create(
        student=paid_student,
        semester_id=resit_semester_id,
        total_amount=Decimal('50.00'),
        paid_amount=Decimal('0.00'),
        outstanding_amount=Decimal('50.00'),
        status='UNPAID',
    )
    PaymentRecord.objects.create(
        student=paid_student,
        student_bill=paid_bill,
        amount=Decimal('50.00'),
        reference='RESIT-FEE-PAID-02',
        description='Manual payment',
        channel='CASH',
        semester_id=resit_semester_id,
    )

    unpaid_response = _post_resit_mount_registration(unpaid_client, resit_mount)
    paid_response = _post_resit_mount_registration(paid_client, resit_mount)

    assert unpaid_response.status_code == 400
    assert 'UNPAID' in str(unpaid_response.data)
    assert paid_response.status_code == 201
    assert ResitRegistration.objects.filter(
        student=paid_student,
        resit_mount=resit_mount,
    ).exists()


@pytest.mark.django_db
def test_resit_registration_feeds_results_entry_roster(api_client, student_client, offering, resit_mount):
    client, student = student_client
    failed_result = AcademicResult.objects.create(
        student=student,
        course_code=offering.course.code,
        exam_score=46,
        score=46,
        status='PUBLISHED',
        semester_id='2025_2026_1',
    )
    ResitRegistration.objects.create(
        student=student,
        resit_mount=resit_mount,
        original_result=failed_result,
    )
    admin = User.objects.create_user(username='admin_roster', password='pw', is_staff=True)
    admin.groups.add(Group.objects.get_or_create(name='Admin')[0])
    api_client.force_authenticate(user=admin)

    response = api_client.get(
        reverse('registration-list'),
        {'course_id': offering.pk, 'for_results_entry': 1},
    )

    assert response.status_code == 200
    assert response.data[0]['student'] == student.pk
    assert response.data[0]['student_id_number'] == student.student_id
    assert response.data[0]['registration_type'] == 'RESIT'


@pytest.mark.django_db
def test_resit_bulk_upload_accepts_resit_registration_without_course_registration(api_client, student_client, offering, resit_mount):
    _client, student = student_client
    failed_result = AcademicResult.objects.create(
        student=student,
        course_code=offering.course.code,
        exam_score=46,
        score=46,
        status='PUBLISHED',
        semester_id='2025_2026_1',
    )
    ResitRegistration.objects.create(
        student=student,
        resit_mount=resit_mount,
        original_result=failed_result,
    )
    admin = User.objects.create_user(username='admin_resit_upload', password='pw', is_staff=True)
    admin.groups.add(Group.objects.get_or_create(name='Admin')[0])
    api_client.force_authenticate(user=admin)

    response = api_client.post(
        '/api/v1/results/bulk-upload/',
        data=json.dumps({'records': [{
            'student_id': student.student_id,
            'course_code': offering.course.code,
            'semester_id': '2025_2026_1_RESIT',
            'mount_id': str(offering.id),
            'registration_type': 'RESIT',
            'exam_score': 82,
            'status': 'SUBMITTED',
        }]}),
        content_type='application/json',
    )

    assert response.status_code == 200
    assert response.data['errors'] == []
    result = AcademicResult.objects.get(
        student=student,
        course_code=offering.course.code,
        semester_id='2025_2026_1_RESIT',
    )
    assert result.registration_type == 'RESIT'
    assert result.mount_id == str(offering.id)
    assert result.exam_score == 82
    assert result.score == 50


@pytest.mark.django_db
def test_resit_gpa_recalc_uses_latest_active_attempt(student_client):
    _client, student = student_client
    fam = Course.objects.create(code='FAM311', title='Family Care', credits=3, department='Nursing')
    nur = Course.objects.create(code='NUR102', title='Nursing Resit GPA', credits=3, department='Nursing')
    fam_offering = CourseOffering.objects.create(course=fam, semester='1', year=2025)
    nur_offering = CourseOffering.objects.create(course=nur, semester='1', year=2025)
    CourseRegistration.objects.create(student=student, offering=fam_offering)
    CourseRegistration.objects.create(student=student, offering=nur_offering)

    AcademicResult.objects.create(
        student=student,
        course_code=fam.code,
        exam_score=70,
        score=70,
        grade='B',
        grade_letter='B',
        grade_point='3.00',
        status='PUBLISHED',
        semester_id='2025_2026_1',
        is_active_for_gpa=True,
    )
    AcademicResult.objects.create(
        student=student,
        course_code=nur.code,
        exam_score=46,
        score=46,
        grade='E',
        grade_letter='E',
        grade_point='0.00',
        status='PUBLISHED',
        semester_id='2025_2026_1',
        is_active_for_gpa=False,
    )
    AcademicResult.objects.create(
        student=student,
        course_code=nur.code,
        exam_score=82,
        score=50,
        grade='D',
        grade_letter='D',
        grade_point='1.00',
        status='PUBLISHED',
        registration_type='RESIT',
        semester_id='2025_2026_1_RESIT',
        is_active_for_gpa=True,
    )

    GPAService().update_student_gpa(student, '2025_2026_1_RESIT')

    student.refresh_from_db()
    snapshot = GpaSnapshot.objects.get(student=student, semester_id='2025_2026_1_RESIT')
    assert student.gpa == 1.0
    assert student.cgpa == 2.0
    assert student.credits_earned == 6
    assert snapshot.semester_gpa == 1.0
    assert snapshot.cgpa == 2.0
    assert snapshot.credits_attempted == 6

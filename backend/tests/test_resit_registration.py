"""
Integration tests — resit (TRAIL) registration validation (Phase 6).

Business rules under test:
  1. Student with published grade_letter='E' CAN register for a resit course.
  2. Student with a passing grade CANNOT register (400).
  3. Student with no prior result CANNOT register (400).
  4. Fee gate still applies to resit registrations when enabled.
"""
import datetime
import pytest
from api.models import (
    Course, CourseOffering, AcademicResult, ResitMount,
    SystemFeatureFlag, FeeItem, StudentBill,
)
from .factories import CourseOfferingFactory, StudentProfileFactory


# ── Fixtures ──────────────────────────────────────────────────────────────────

@pytest.fixture
def resit_course(db):
    return Course.objects.create(
        code='RESIT101', title='Resit Test Course', credits=3, department='Nursing',
    )


@pytest.fixture
def regular_offering(resit_course, tutor_user):
    """The original offering the student sat in."""
    return CourseOffering.objects.create(
        course=resit_course, tutor=tutor_user,
        semester='1', year=2024,
        is_registration_open=True,
        semester_type='REGULAR',
    )


@pytest.fixture
def resit_offering(resit_course, tutor_user):
    """The RESIT offering the student is trying to register for."""
    return CourseOffering.objects.create(
        course=resit_course, tutor=tutor_user,
        semester='RESIT', year=2024,
        is_registration_open=True,
        semester_type='RESIT',
    )


@pytest.fixture
def resit_mount(resit_offering):
    """Active ResitMount required by the second gate."""
    return ResitMount.objects.create(
        course_code='RESIT101',
        course_title='Resit Test Course',
        semester_id=resit_offering.standard_semester_id,
        date=datetime.date(2024, 8, 15),
        venue='Main Hall',
        mounted_by=None,
        is_active=True,
    )


@pytest.fixture
def fee_gate_off(db):
    flag, _ = SystemFeatureFlag.objects.get_or_create(
        key='fee_gate_enabled', defaults={'enabled': False},
    )
    flag.enabled = False
    flag.save()
    return flag


@pytest.fixture
def fee_gate_on(db):
    flag, _ = SystemFeatureFlag.objects.get_or_create(
        key='fee_gate_enabled', defaults={'enabled': False},
    )
    flag.enabled = True
    flag.save()
    return flag


@pytest.fixture
def resit_academic_config(resit_offering):
    """Open AcademicConfig for the resit semester."""
    from api.models import AcademicConfig
    sid = resit_offering.standard_semester_id
    parts = sid.split('_')
    return AcademicConfig.objects.create(
        academic_year=f'{parts[0]}/{parts[1]}',
        semester=parts[2],
        is_open=True,
    )


def _trail_payload(student_pk, offering_pk, semester_id):
    return {
        'student': student_pk,
        'offering': offering_pk,
        'registration_type': 'TRAIL',
        'semester_id': semester_id,
    }


# ── Tests ─────────────────────────────────────────────────────────────────────

@pytest.mark.django_db
class TestResitRegistration:

    def test_allowed_with_failing_grade(
        self, student_client, student_profile, resit_offering, resit_mount, fee_gate_off, resit_academic_config,
    ):
        """Student with published grade_letter='E' CAN register for the resit."""
        # Create as DRAFT then update() to PUBLISHED to bypass the post_save signal,
        # which would overwrite grade_letter based on score computation.
        result = AcademicResult.objects.create(
            student=student_profile,
            course_code='RESIT101',
            status='DRAFT',
            grade_letter='E',
        )
        AcademicResult.objects.filter(pk=result.pk).update(status='PUBLISHED')
        payload = _trail_payload(
            student_profile.pk, resit_offering.pk,
            resit_offering.standard_semester_id,
        )
        resp = student_client.post('/api/v1/registrations/', payload, format='json')
        assert resp.status_code == 201, resp.data

    def test_blocked_with_passing_grade(
        self, student_client, student_profile, resit_offering, resit_mount, fee_gate_off, resit_academic_config,
    ):
        """Student with a passing grade CANNOT register for the resit (400)."""
        result = AcademicResult.objects.create(
            student=student_profile,
            course_code='RESIT101',
            status='DRAFT',
            grade_letter='B',
        )
        AcademicResult.objects.filter(pk=result.pk).update(status='PUBLISHED')
        payload = _trail_payload(
            student_profile.pk, resit_offering.pk,
            resit_offering.standard_semester_id,
        )
        resp = student_client.post('/api/v1/registrations/', payload, format='json')
        assert resp.status_code == 400
        assert 'failing grade' in resp.data['detail']

    def test_blocked_with_no_prior_result(
        self, student_client, student_profile, resit_offering, resit_mount, fee_gate_off, resit_academic_config,
    ):
        """Student with no prior result for this course CANNOT register (400)."""
        payload = _trail_payload(
            student_profile.pk, resit_offering.pk,
            resit_offering.standard_semester_id,
        )
        resp = student_client.post('/api/v1/registrations/', payload, format='json')
        assert resp.status_code == 400
        assert 'failing grade' in resp.data['detail']

    def test_fee_gate_still_applies(
        self, student_client, student_profile, resit_offering, resit_mount, fee_gate_on, resit_academic_config,
    ):
        """Fee gate still blocks resit registration when enabled and bill not PAID."""
        # Grade gate must pass first
        result = AcademicResult.objects.create(
            student=student_profile,
            course_code='RESIT101',
            status='DRAFT',
            grade_letter='E',
        )
        AcademicResult.objects.filter(pk=result.pk).update(status='PUBLISHED')
        # Active FeeItem for the resit semester
        FeeItem.objects.create(
            name='Resit Fee',
            amount=200,
            semester_id=resit_offering.standard_semester_id,
            is_active=True,
        )
        # No StudentBill → fee gate blocks
        payload = _trail_payload(
            student_profile.pk, resit_offering.pk,
            resit_offering.standard_semester_id,
        )
        resp = student_client.post('/api/v1/registrations/', payload, format='json')
        assert resp.status_code == 400

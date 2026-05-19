"""
Workflow audit — Course-to-Published Results.

Tests the full approval chain:
  Admin mounts CourseOffering → Student registers → Tutor enters CA
  → HOD dept-approves → Admin principal-approves → Results published

Reuses fixtures from conftest.py and factories from factories.py.
Focuses on bulk action endpoints, permission boundaries, student visibility,
and state machine guard rails NOT covered by test_api_results.py.
"""

import pytest
from api.models import AcademicResult, AcademicConfig, CourseOffering, CourseRegistration, Course, SystemFeatureFlag
from .factories import (
    AcademicResultFactory, CourseFactory, CourseOfferingFactory,
    CourseRegistrationFactory, StudentBillFactory, StudentProfileFactory,
    FeeItemFactory,
)


# ── Section 1: Course Mounting ───────────────────────────────────────────────

def ensure_result_registration(student, course_code, semester_id, tutor=None):
    parts = semester_id.split('_')
    course, _ = Course.objects.get_or_create(
        code=course_code,
        defaults={'title': course_code, 'credits': 3, 'department': student.department or 'Nursing'},
    )
    offering, _ = CourseOffering.objects.get_or_create(
        course=course,
        year=int(parts[0]),
        semester=parts[2],
        level=student.level,
        semester_type='REGULAR',
        programme_id='',
        defaults={'tutor': tutor, 'is_registration_open': True},
    )
    CourseRegistration.objects.get_or_create(student=student, offering=offering)
    return offering


@pytest.mark.django_db
class TestCourseMounting:
    """Admin/HOD can mount course offerings; students can only read."""

    def test_admin_can_create_course(self, admin_client):
        resp = admin_client.post('/api/v1/courses/', {
            'code': 'WF_101',
            'title': 'Workflow Test Course',
            'credits': 3,
            'department': 'Nursing',
        }, format='json')
        assert resp.status_code == 201
        assert Course.objects.filter(code='WF_101').exists()

    def test_admin_can_create_offering(self, admin_client, course, tutor_user):
        resp = admin_client.post('/api/v1/course-offerings/', {
            'course': course.pk,
            'tutor': tutor_user.pk,
            'semester': '2',
            'year': 2025,
            'capacity': 40,
            'type': 'CORE',
        }, format='json')
        assert resp.status_code == 201

    def test_duplicate_offering_upserted(self, admin_client, offering):
        """Same course+semester+year triggers upsert, not rejection."""
        resp = admin_client.post('/api/v1/course-offerings/', {
            'course': offering.course.pk,
            'tutor': offering.tutor.pk,
            'semester': offering.semester,
            'year': offering.year,
            'capacity': 30,
        }, format='json')
        assert resp.status_code in (200, 201)
        offering.refresh_from_db()
        assert offering.capacity == 30

    def test_student_can_list_offerings(self, student_client, offering):
        resp = student_client.get('/api/v1/course-offerings/')
        assert resp.status_code == 200

    def test_student_cannot_create_offering(self, student_client, course, tutor_user):
        resp = student_client.post('/api/v1/course-offerings/', {
            'course': course.pk,
            'tutor': tutor_user.pk,
            'semester': '2',
            'year': 2025,
            'capacity': 40,
        }, format='json')
        assert resp.status_code in (401, 403)


# ── Section 2: Course Registration ───────────────────────────────────────────

@pytest.mark.django_db
class TestCourseRegistration:
    """Student registers for offerings; duplicate blocked."""

    @staticmethod
    def _create_paid_bill(student_profile, offering):
        """Create a PAID StudentBill matching the offering's semester."""
        return StudentBillFactory(
            student=student_profile,
            semester_id=offering.standard_semester_id,
            status='PAID',
        )

    @staticmethod
    def _open_semester(offering):
        """Create an open AcademicConfig for the offering's semester."""
        sid = offering.standard_semester_id
        parts = sid.split('_')
        return AcademicConfig.objects.create(
            academic_year=f'{parts[0]}/{parts[1]}',
            semester=parts[2],
            is_open=True,
            fee_gate_open=True,
        )

    def test_student_can_register(self, student_client, student_profile, offering):
        self._open_semester(offering)
        self._create_paid_bill(student_profile, offering)
        resp = student_client.post('/api/v1/registrations/finalize/', {
            'student': student_profile.pk,
            'offerings': [offering.pk],
        }, format='json')
        assert resp.status_code == 200
        assert CourseRegistration.objects.filter(
            student=student_profile, offering=offering
        ).exists()

    def test_registration_blocked_without_paid_bill(
        self, student_client, student_profile, offering
    ):
        """Registration blocked when fee gate flag is on and bill is not PAID."""
        self._open_semester(offering)
        SystemFeatureFlag.objects.create(key='fee_gate_enabled', enabled=True)
        FeeItemFactory(semester_id=offering.standard_semester_id, is_active=True)

        resp = student_client.post('/api/v1/registrations/', {
            'student': student_profile.pk,
            'offering': offering.pk,
            'registration_type': 'REGULAR',
        }, format='json')
        assert resp.status_code == 400

    def test_duplicate_registration_rejected(
        self, student_client, student_profile, offering
    ):
        self._create_paid_bill(student_profile, offering)
        CourseRegistrationFactory(student=student_profile, offering=offering)
        resp = student_client.post('/api/v1/registrations/', {
            'student': student_profile.pk,
            'offering': offering.pk,
            'registration_type': 'REGULAR',
        }, format='json')
        assert resp.status_code == 400

    def test_student_sees_only_own_registrations(
        self, student_client, student_profile, offering
    ):
        # Own registration
        CourseRegistrationFactory(student=student_profile, offering=offering)
        # Another student's registration
        other_reg = CourseRegistrationFactory()
        resp = student_client.get('/api/v1/registrations/')
        assert resp.status_code == 200
        ids = [r['id'] for r in resp.data['results']]
        assert other_reg.pk not in ids

    def test_unauthenticated_cannot_list_registrations(self, anon_client):
        resp = anon_client.get('/api/v1/registrations/')
        assert resp.status_code in (401, 403)


# ── Section 3: Result Status Machine — Bulk Action Endpoints ────────────────

@pytest.mark.django_db
class TestResultStatusMachine:
    """Tests the bulk approval endpoints: dept-approve, principal-approve, publish, dept-return."""

    def test_dept_approve_transitions_submitted(self, admin_client, student_profile):
        result = AcademicResultFactory(
            student=student_profile, status='SUBMITTED'
        )
        resp = admin_client.post('/api/v1/results/dept-approve/', {
            'ids': [result.pk],
        }, format='json')
        assert resp.status_code == 200
        assert resp.data['approved'] == 1
        result.refresh_from_db()
        assert result.status == 'DEPT_APPROVED'

    def test_dept_approve_ignores_draft(self, admin_client, student_profile):
        """dept-approve only transitions SUBMITTED, not DRAFT."""
        result = AcademicResultFactory(
            student=student_profile, status='DRAFT'
        )
        resp = admin_client.post('/api/v1/results/dept-approve/', {
            'ids': [result.pk],
        }, format='json')
        assert resp.status_code == 200
        assert resp.data['approved'] == 0
        result.refresh_from_db()
        assert result.status == 'DRAFT'

    def test_principal_approve_transitions_dept_approved(
        self, admin_client, student_profile
    ):
        result = AcademicResultFactory(
            student=student_profile, status='DEPT_APPROVED'
        )
        resp = admin_client.post('/api/v1/results/principal-approve/', {
            'ids': [result.pk],
        }, format='json')
        assert resp.status_code == 200
        assert resp.data['approved'] == 1
        result.refresh_from_db()
        assert result.status == 'PRINCIPAL_APPROVED'

    def test_principal_approve_ignores_submitted(
        self, admin_client, student_profile
    ):
        """Cannot skip dept step — principal-approve ignores SUBMITTED."""
        result = AcademicResultFactory(
            student=student_profile, status='SUBMITTED'
        )
        resp = admin_client.post('/api/v1/results/principal-approve/', {
            'ids': [result.pk],
        }, format='json')
        assert resp.status_code == 200
        assert resp.data['approved'] == 0
        result.refresh_from_db()
        assert result.status == 'SUBMITTED'

    def test_publish_transitions_principal_approved(
        self, admin_client, student_profile
    ):
        result = AcademicResultFactory(
            student=student_profile, status='PRINCIPAL_APPROVED'
        )
        resp = admin_client.post('/api/v1/results/publish/', {
            'ids': [result.pk],
        }, format='json')
        assert resp.status_code == 200
        assert resp.data['published'] == 1
        result.refresh_from_db()
        assert result.status == 'PUBLISHED'

    def test_publish_ignores_dept_approved(self, admin_client, student_profile):
        """Cannot skip principal step — publish ignores DEPT_APPROVED."""
        result = AcademicResultFactory(
            student=student_profile, status='DEPT_APPROVED'
        )
        resp = admin_client.post('/api/v1/results/publish/', {
            'ids': [result.pk],
        }, format='json')
        assert resp.status_code == 200
        assert resp.data['published'] == 0
        result.refresh_from_db()
        assert result.status == 'DEPT_APPROVED'

    def test_dept_return_sets_status_and_reason(
        self, admin_client, student_profile
    ):
        result = AcademicResultFactory(
            student=student_profile, status='SUBMITTED'
        )
        resp = admin_client.post('/api/v1/results/dept-return/', {
            'ids': [result.pk],
            'reason': 'Scores inconsistent with attendance',
        }, format='json')
        assert resp.status_code == 200
        assert resp.data['returned'] == 1
        result.refresh_from_db()
        assert result.status == 'DEPT_RETURNED'
        assert result.return_reason == 'Scores inconsistent with attendance'
        assert result.returned_by_tier == 'DEPT'

    def test_bulk_approve_multiple_results(self, admin_client, student_profile):
        r1 = AcademicResultFactory(
            student=student_profile, status='SUBMITTED', course_code='BLK001'
        )
        r2 = AcademicResultFactory(
            student=student_profile, status='SUBMITTED', course_code='BLK002'
        )
        resp = admin_client.post('/api/v1/results/dept-approve/', {
            'ids': [r1.pk, r2.pk],
        }, format='json')
        assert resp.status_code == 200
        assert resp.data['approved'] == 2
        r1.refresh_from_db()
        r2.refresh_from_db()
        assert r1.status == 'DEPT_APPROVED'
        assert r2.status == 'DEPT_APPROVED'

    def test_full_chain_draft_to_published(self, admin_client, student_profile):
        """Complete workflow: DRAFT → SUBMITTED → DEPT_APPROVED → PRINCIPAL_APPROVED → PUBLISHED."""
        result = AcademicResultFactory(
            student=student_profile, status='DRAFT', course_code='CHAIN101'
        )
        ensure_result_registration(student_profile, 'CHAIN101', result.semester_id)
        # Step 1: DRAFT → SUBMITTED (via bulk-upload)
        admin_client.post('/api/v1/results/bulk-upload/', {
            'records': [{
                'student': student_profile.pk,
                'course_code': 'CHAIN101',
                'status': 'SUBMITTED',
                'semester_id': result.semester_id,
            }],
        }, format='json')
        result.refresh_from_db()
        assert result.status == 'SUBMITTED'

        # Step 2: SUBMITTED → DEPT_APPROVED
        admin_client.post('/api/v1/results/dept-approve/', {
            'ids': [result.pk],
        }, format='json')
        result.refresh_from_db()
        assert result.status == 'DEPT_APPROVED'

        # Step 3: DEPT_APPROVED → PRINCIPAL_APPROVED
        admin_client.post('/api/v1/results/principal-approve/', {
            'ids': [result.pk],
        }, format='json')
        result.refresh_from_db()
        assert result.status == 'PRINCIPAL_APPROVED'

        # Step 4: PRINCIPAL_APPROVED → PUBLISHED
        admin_client.post('/api/v1/results/publish/', {
            'ids': [result.pk],
        }, format='json')
        result.refresh_from_db()
        assert result.status == 'PUBLISHED'


# ── Section 4: Student Visibility ────────────────────────────────────────────

@pytest.mark.django_db
class TestStudentVisibility:
    """Students only see PUBLISHED and BOARD_APPROVED results."""

    def test_student_cannot_see_draft_results(
        self, student_client, student_profile
    ):
        AcademicResultFactory(
            student=student_profile, status='DRAFT', course_code='VIS001'
        )
        resp = student_client.get('/api/v1/results/')
        assert resp.status_code == 200
        codes = [r['course_code'] for r in resp.data['results']]
        assert 'VIS001' not in codes

    def test_student_can_see_submitted_results_for_ca_visibility(
        self, student_client, student_profile
    ):
        # Immediate CA Visibility: students see SUBMITTED results so the
        # frontend can display quiz/midsem scores (is_ca_published flag).
        AcademicResultFactory(
            student=student_profile, status='SUBMITTED', course_code='VIS002',
            is_ca_published=True,
        )
        resp = student_client.get('/api/v1/results/')
        assert resp.status_code == 200
        codes = [r['course_code'] for r in resp.data['results']]
        assert 'VIS002' in codes

    def test_student_can_see_dept_approved_results_for_ca_visibility(
        self, student_client, student_profile
    ):
        # Immediate CA Visibility: students see DEPT_APPROVED results too.
        AcademicResultFactory(
            student=student_profile, status='DEPT_APPROVED', course_code='VIS003',
            is_ca_published=True,
        )
        resp = student_client.get('/api/v1/results/')
        assert resp.status_code == 200
        codes = [r['course_code'] for r in resp.data['results']]
        assert 'VIS003' in codes

    def test_student_can_see_published_results(
        self, student_client, student_profile
    ):
        AcademicResultFactory(
            student=student_profile, status='PUBLISHED', course_code='VIS004'
        )
        resp = student_client.get('/api/v1/results/')
        assert resp.status_code == 200
        codes = [r['course_code'] for r in resp.data['results']]
        assert 'VIS004' in codes

    def test_student_can_see_board_approved_results(
        self, student_client, student_profile
    ):
        AcademicResultFactory(
            student=student_profile, status='BOARD_APPROVED', course_code='VIS005'
        )
        resp = student_client.get('/api/v1/results/')
        assert resp.status_code == 200
        codes = [r['course_code'] for r in resp.data['results']]
        assert 'VIS005' in codes

    def test_student_cannot_see_other_students_results(
        self, student_client, student_profile
    ):
        other = AcademicResultFactory(status='PUBLISHED', course_code='OTHER001')
        resp = student_client.get('/api/v1/results/')
        assert resp.status_code == 200
        ids = [r['id'] for r in resp.data['results']]
        assert other.pk not in ids


# ── Section 5: Permission Boundaries ─────────────────────────────────────────

@pytest.mark.django_db
class TestPermissions:
    """Role-based access control on result actions."""

    def test_anon_cannot_list_results(self, anon_client):
        resp = anon_client.get('/api/v1/results/')
        assert resp.status_code in (401, 403)

    def test_student_cannot_create_results(
        self, student_client, student_profile
    ):
        resp = student_client.post('/api/v1/results/', {
            'student': student_profile.pk,
            'course_code': 'PERM001',
            'score': 50,
            'grade': 'C',
            'status': 'DRAFT',
            'semester_id': '2024_2025_1',
        }, format='json')
        assert resp.status_code in (401, 403)

    def test_tutor_can_create_draft_result(
        self, tutor_client, tutor_user, student_profile
    ):
        course = Course.objects.create(code='PERM002', title='Permissions Test', credits=3)
        offering = CourseOffering.objects.create(
            course=course, tutor=tutor_user, semester='1', year=2024,
        )
        CourseRegistration.objects.create(student=student_profile, offering=offering)
        resp = tutor_client.post('/api/v1/results/bulk-upload/', {
            'records': [{
                'student': student_profile.pk,
                'course_code': 'PERM002',
                'quiz_score': 15,
                'midsem_score': 20,
                'status': 'DRAFT',
                'semester_id': '2024_2025_1',
            }],
        }, format='json')
        assert resp.status_code == 200
        assert AcademicResult.objects.filter(course_code='PERM002').exists()

    def test_student_cannot_dept_approve(
        self, student_client, student_profile
    ):
        result = AcademicResultFactory(
            student=student_profile, status='SUBMITTED'
        )
        resp = student_client.post('/api/v1/results/dept-approve/', {
            'ids': [result.pk],
        }, format='json')
        assert resp.status_code in (401, 403)

    def test_hod_can_dept_approve(self, hod_client, staff_profile, student_profile, course):
        result = AcademicResultFactory(
            student=student_profile, status='SUBMITTED',
            course_code=course.code,
        )
        resp = hod_client.post('/api/v1/results/dept-approve/', {
            'ids': [result.pk],
        }, format='json')
        assert resp.status_code == 200
        assert resp.data['approved'] == 1

    def test_admin_can_principal_approve(self, admin_client, student_profile):
        result = AcademicResultFactory(
            student=student_profile, status='DEPT_APPROVED'
        )
        resp = admin_client.post('/api/v1/results/principal-approve/', {
            'ids': [result.pk],
        }, format='json')
        assert resp.status_code == 200
        assert resp.data['approved'] == 1

    def test_admin_can_publish(self, admin_client, student_profile):
        result = AcademicResultFactory(
            student=student_profile, status='PRINCIPAL_APPROVED'
        )
        resp = admin_client.post('/api/v1/results/publish/', {
            'ids': [result.pk],
        }, format='json')
        assert resp.status_code == 200
        assert resp.data['published'] == 1

    def test_student_cannot_call_publish(
        self, student_client, student_profile
    ):
        result = AcademicResultFactory(
            student=student_profile, status='PRINCIPAL_APPROVED'
        )
        resp = student_client.post('/api/v1/results/publish/', {
            'ids': [result.pk],
        }, format='json')
        assert resp.status_code in (401, 403)

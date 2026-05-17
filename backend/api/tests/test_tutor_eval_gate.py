"""
Tests for the server-side tutor-evaluation gate:

  1. Student with pending evaluations cannot see PUBLISHED rows for the
     active semester via /api/v1/results/.
  2. Same student gets HTTP 423 on /api/v1/students/<id>/transcript/.
  3. After all evaluations are submitted, both endpoints return the
     published payload.
  4. Staff (Admin/HOD/Tutor) always see the full set.
  5. TutorAssessment POST rejected when AssessmentConfig.is_active=False.
  6. TutorAssessment POST rejected when student is not registered.
  7. TutorAssessment POST normalizes course_id to str(offering.id) when
     a legacy Firestore id or course code is submitted.
"""
from decimal import Decimal

from django.contrib.auth.models import User, Group
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from api.models import (
    StudentProfile,
    Course, CourseOffering, CourseRegistration,
    AcademicResult, AcademicConfig,
    AssessmentConfig, TutorAssessment,
    SystemFeatureFlag,
)


def _group(name):
    return Group.objects.get_or_create(name=name)[0]


def _student(uid, student_id, level=100):
    u = User.objects.create_user(username=uid, password='x')
    u.groups.add(_group('Student'))
    profile = StudentProfile.objects.create(
        user=u, firebase_uid=uid, student_id=student_id,
        level=level, status='Active',
    )
    return u, profile


def _staff(uid, group_name):
    u = User.objects.create_user(username=uid, password='x', is_staff=True)
    u.groups.add(_group(group_name))
    return u


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class TutorEvalGateBaseTests(TestCase):
    """Gate enforcement on the student list + transcript endpoints."""

    def setUp(self):
        self.student_u, self.student = _student('uid_gate_s', 'GATE1')
        self.tutor_u = _staff('uid_gate_tutor', 'Tutor')
        self.admin_u = _staff('uid_gate_admin', 'Admin')

        self.course_a = Course.objects.create(code='NUR101', title='Intro', credits=3)
        self.course_b = Course.objects.create(code='NUR102', title='Skills', credits=3)

        self.offering_a = CourseOffering.objects.create(
            course=self.course_a, semester='1', year=2025, level=100,
        )
        self.offering_b = CourseOffering.objects.create(
            course=self.course_b, semester='1', year=2025, level=100,
        )

        CourseRegistration.objects.create(student=self.student, offering=self.offering_a)
        CourseRegistration.objects.create(student=self.student, offering=self.offering_b)

        # Active assessment window — semester '1' matches AcademicConfig below.
        AssessmentConfig.objects.update_or_create(
            semester='1', defaults={'is_active': True, 'questions': []},
        )
        AcademicConfig.objects.create(
            academic_year='2025/2026', semester='1', is_open=True, fee_gate_open=True,
        )

        # Two published results for the active semester, one for a prior semester.
        AcademicResult.objects.create(
            student=self.student, course_code='NUR101',
            quiz_score=80, midsem_score=80, exam_score=80,
            status='PUBLISHED', semester_id='2025_2026_1',
        )
        AcademicResult.objects.create(
            student=self.student, course_code='NUR102',
            quiz_score=70, midsem_score=70, exam_score=70,
            status='PUBLISHED', semester_id='2025_2026_1',
        )
        AcademicResult.objects.create(
            student=self.student, course_code='OLD100',
            quiz_score=60, midsem_score=60, exam_score=60,
            status='PUBLISHED', semester_id='2024_2025_2',
        )

        self.client = APIClient()

    # ─── 1. Results list hides PUBLISHED for active semester ──────────────────
    def test_student_pending_hides_published_active_semester(self):
        self.client.force_authenticate(user=self.student_u)
        resp = self.client.get('/api/v1/results/')
        self.assertEqual(resp.status_code, 200)
        rows = resp.json().get('results', resp.json())
        semester_ids = {r['semester_id'] for r in rows}
        self.assertNotIn('2025_2026_1', semester_ids)
        self.assertIn('2024_2025_2', semester_ids)

    # ─── 2. Transcript returns 423 ────────────────────────────────────────────
    def test_student_pending_transcript_423(self):
        self.client.force_authenticate(user=self.student_u)
        resp = self.client.get(f'/api/v1/students/{self.student.student_id}/transcript/')
        self.assertEqual(resp.status_code, 423, resp.content)
        body = resp.json()
        self.assertEqual(body.get('pending_semester'), '1')
        self.assertEqual(body.get('pending_count'), 2)

    # ─── 3. After evaluations, both endpoints return full set ─────────────────
    def test_after_submission_gate_lifts(self):
        TutorAssessment.objects.create(
            student=self.student, course_id=str(self.offering_a.id),
            tutor_id='t', semester='1', year=2025, responses={},
        )
        TutorAssessment.objects.create(
            student=self.student, course_id=str(self.offering_b.id),
            tutor_id='t', semester='1', year=2025, responses={},
        )
        self.client.force_authenticate(user=self.student_u)
        resp = self.client.get('/api/v1/results/')
        rows = resp.json().get('results', resp.json())
        semester_ids = {r['semester_id'] for r in rows}
        self.assertIn('2025_2026_1', semester_ids)

        transcript = self.client.get(
            f'/api/v1/students/{self.student.student_id}/transcript/'
        )
        self.assertEqual(transcript.status_code, 200, transcript.content)

    # ─── 4. Staff always bypass the gate ──────────────────────────────────────
    def test_staff_bypass_gate(self):
        self.client.force_authenticate(user=self.admin_u)
        resp = self.client.get('/api/v1/results/')
        rows = resp.json().get('results', resp.json())
        self.assertTrue(any(r['semester_id'] == '2025_2026_1' for r in rows))

        transcript = self.client.get(
            f'/api/v1/students/{self.student.student_id}/transcript/'
        )
        self.assertEqual(transcript.status_code, 200, transcript.content)


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class TutorAssessmentCreateGuardsTests(TestCase):
    """Harden perform_create: window, registration, and id normalization."""

    def setUp(self):
        self.student_u, self.student = _student('uid_pc_s', 'PC1')
        self.other_u, self.other = _student('uid_pc_o', 'PC2')

        self.tutor_u = _staff('uid_tutor', 'Tutor')
        course = Course.objects.create(code='NUR200', title='Adv', credits=3)
        self.offering = CourseOffering.objects.create(
            course=course, semester='1', year=2025, level=100,
            legacy_firestore_id='legacy_offering_abc',
            tutor=self.tutor_u,
        )
        CourseRegistration.objects.create(student=self.student, offering=self.offering)
        # self.other is NOT registered — used to drive the rejection case.

        self.client = APIClient()
        self.client.force_authenticate(user=self.student_u)

    def _base_payload(self, **overrides):
        # Mirror the real client payload — student PK is included but the
        # server stamps it from the auth token regardless.
        data = {
            'student': self.student.pk,
            'course_id': str(self.offering.id),
            'tutor_id': 'uid_tutor',
            'semester': '1',
            'year': 2025,
            'responses': {'q1': 4},
            'comments': '',
        }
        data.update(overrides)
        return data

    def test_rejects_when_window_closed(self):
        # No AssessmentConfig row at all → closed.
        resp = self.client.post(
            '/api/v1/tutor-assessments/', data=self._base_payload(), format='json'
        )
        self.assertEqual(resp.status_code, 400, resp.content)

    def test_rejects_when_not_registered(self):
        AssessmentConfig.objects.update_or_create(
            semester='1', defaults={'is_active': True, 'questions': []},
        )
        self.client.force_authenticate(user=self.other_u)
        resp = self.client.post(
            '/api/v1/tutor-assessments/', data=self._base_payload(), format='json'
        )
        self.assertEqual(resp.status_code, 400, resp.content)

    def test_normalizes_legacy_id_to_pk(self):
        AssessmentConfig.objects.update_or_create(
            semester='1', defaults={'is_active': True, 'questions': []},
        )
        resp = self.client.post(
            '/api/v1/tutor-assessments/',
            data=self._base_payload(course_id='legacy_offering_abc'),
            format='json',
        )
        self.assertEqual(resp.status_code, 201, resp.content)
        row = TutorAssessment.objects.get(student=self.student)
        self.assertEqual(row.course_id, str(self.offering.id))

    def test_rejects_semester_mismatch(self):
        AssessmentConfig.objects.update_or_create(
            semester='2', defaults={'is_active': True, 'questions': []},
        )
        resp = self.client.post(
            '/api/v1/tutor-assessments/',
            data=self._base_payload(semester='1'),
            format='json',
        )
        self.assertEqual(resp.status_code, 400, resp.content)


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class TutorEvalAdminFeatureFlagTests(TestCase):
    """Admin SystemFeatureFlag('student_lecturer_assessment') is the outer kill
    switch — when OFF, the backend gate must no-op regardless of HOD's
    AssessmentConfig.is_active. Mirrors the frontend AssessmentGate behavior."""

    def setUp(self):
        self.student_u, self.student = _student('uid_ff_s', 'FF1')

        course = Course.objects.create(code='NUR301', title='Pharm', credits=3)
        offering = CourseOffering.objects.create(
            course=course, semester='1', year=2025, level=100,
        )
        CourseRegistration.objects.create(student=self.student, offering=offering)

        AssessmentConfig.objects.update_or_create(
            semester='1', defaults={'is_active': True, 'questions': []},
        )
        AcademicConfig.objects.create(
            academic_year='2025/2026', semester='1', is_open=True, fee_gate_open=True,
        )
        AcademicResult.objects.create(
            student=self.student, course_code='NUR301',
            quiz_score=80, midsem_score=80, exam_score=80,
            status='PUBLISHED', semester_id='2025_2026_1',
        )

        self.client = APIClient()
        self.client.force_authenticate(user=self.student_u)

    def test_admin_flag_off_bypasses_gate(self):
        SystemFeatureFlag.objects.create(
            key='student_lecturer_assessment', enabled=False
        )
        resp = self.client.get('/api/v1/results/')
        rows = resp.json().get('results', resp.json())
        self.assertTrue(
            any(r['semester_id'] == '2025_2026_1' for r in rows),
            'Admin kill switch OFF must bypass the evaluation gate.',
        )

    def test_admin_flag_on_enforces_gate(self):
        SystemFeatureFlag.objects.create(
            key='student_lecturer_assessment', enabled=True
        )
        resp = self.client.get('/api/v1/results/')
        rows = resp.json().get('results', resp.json())
        self.assertFalse(
            any(r['semester_id'] == '2025_2026_1' for r in rows),
            'Admin flag ON + HOD config active + pending eval must hide row.',
        )

    def test_missing_flag_row_preserves_legacy_enforcement(self):
        # No SystemFeatureFlag row at all — gate should still enforce
        # (legacy behavior for deployments that never toggled the flag).
        resp = self.client.get('/api/v1/results/')
        rows = resp.json().get('results', resp.json())
        self.assertFalse(
            any(r['semester_id'] == '2025_2026_1' for r in rows)
        )


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class TutorEvalGateActiveSemesterTests(TestCase):
    """The gate follows the active academic semester, not a stale config semester."""

    def setUp(self):
        self.student_u, self.student = _student('uid_active_s', 'AS1')
        self.tutor_u = _staff('uid_active_tutor', 'Tutor')
        course = Course.objects.create(code='NUR402', title='Leadership', credits=3)
        self.offering = CourseOffering.objects.create(
            course=course, semester='2', year=2026, level=400,
            tutor=self.tutor_u,
        )
        CourseRegistration.objects.create(student=self.student, offering=self.offering)
        AssessmentConfig.objects.update_or_create(
            semester='1', defaults={'is_active': True, 'questions': []},
        )
        AcademicConfig.objects.create(
            academic_year='2026/2027', semester='2', is_open=True, fee_gate_open=True,
        )
        AcademicResult.objects.create(
            student=self.student, course_code='NUR402',
            quiz_score=80, midsem_score=80, exam_score=80,
            status='PUBLISHED', semester_id='2026_2027_2',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.student_u)

    def test_gate_uses_active_academic_semester_when_config_semester_is_stale(self):
        resp = self.client.get('/api/v1/results/')
        rows = resp.json().get('results', resp.json())
        self.assertFalse(any(r['semester_id'] == '2026_2027_2' for r in rows))

        transcript = self.client.get(
            f'/api/v1/students/{self.student.student_id}/transcript/'
        )
        self.assertEqual(transcript.status_code, 423, transcript.content)
        self.assertEqual(transcript.json().get('pending_semester'), '2')

    def test_submission_accepts_active_academic_semester(self):
        resp = self.client.post(
            '/api/v1/tutor-assessments/',
            data={
                'student': self.student.pk,
                'course_id': str(self.offering.id),
                'tutor_id': self.tutor_u.username,
                'semester': '2',
                'year': 2026,
                'responses': {},
                'comments': '',
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 201, resp.content)


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class AssessmentConfigToggleRoundTripTests(TestCase):
    """The HOD 'Global Assessment Gate' toggle in AdminAssessmentConfig.tsx
    writes is_active via PATCH /api/v1/assessment-config/<id>/.

    The frontend apiFetch wrapper converts outgoing JSON camelCase → snake_case,
    so the wire payload lands as {"is_active": false, ...}. The serializer
    MUST accept that field — otherwise the toggle silently no-ops (the bug
    we shipped the 2026-04-19 fix for)."""

    def setUp(self):
        AssessmentConfig.objects.update_or_create(
            semester='1', defaults={'is_active': True, 'questions': []},
        )
        hod_u = User.objects.create_user(username='hod_patch', password='x', is_staff=True)
        hod_u.groups.add(_group('HOD'))
        self.client = APIClient()
        self.client.force_authenticate(user=hod_u)

    def test_patch_with_snake_case_body_persists_is_active(self):
        cfg = AssessmentConfig.objects.get(semester='1')
        payload = {
            'id': cfg.id,
            'is_active': False,  # what apiFetch produces after camelToSnake
            'semester': cfg.semester,
            'questions': cfg.questions,
            'updated_by': '',
        }
        resp = self.client.patch(
            f'/api/v1/assessment-config/{cfg.id}/',
            data=payload,
            format='json',
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        body = resp.json()
        self.assertIn('is_active', body)
        self.assertFalse(body['is_active'])
        cfg.refresh_from_db()
        self.assertFalse(cfg.is_active)

    def test_patch_flipping_back_on_also_persists(self):
        cfg = AssessmentConfig.objects.get(semester='1')
        cfg.is_active = False
        cfg.save()
        resp = self.client.patch(
            f'/api/v1/assessment-config/{cfg.id}/',
            data={'is_active': True},
            format='json',
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        cfg.refresh_from_db()
        self.assertTrue(cfg.is_active)


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class TutorIdValidationTests(TestCase):
    """Student cannot submit evaluation with a tutor_id that doesn't match
    the offering's assigned tutor."""

    def setUp(self):
        self.student_u, self.student = _student('uid_tv_s', 'TV1')
        self.real_tutor = User.objects.create_user(
            username='uid_real_tutor', password='x', is_staff=True,
        )
        self.real_tutor.groups.add(_group('Tutor'))

        self.wrong_tutor = User.objects.create_user(
            username='uid_wrong_tutor', password='x', is_staff=True,
        )
        self.wrong_tutor.groups.add(_group('Tutor'))

        course = Course.objects.create(code='NUR400', title='Ethics', credits=3)
        self.offering = CourseOffering.objects.create(
            course=course, semester='1', year=2025, level=100,
            tutor=self.real_tutor,
        )
        CourseRegistration.objects.create(student=self.student, offering=self.offering)

        AssessmentConfig.objects.update_or_create(
            semester='1', defaults={'is_active': True, 'questions': []},
        )

        self.client = APIClient()
        self.client.force_authenticate(user=self.student_u)

    def _payload(self, **overrides):
        data = {
            'student': self.student.pk,
            'course_id': str(self.offering.id),
            'tutor_id': self.real_tutor.username,
            'semester': '1',
            'year': 2025,
            'responses': {'q1': 5},
            'comments': '',
        }
        data.update(overrides)
        return data

    def test_correct_tutor_accepted(self):
        resp = self.client.post(
            '/api/v1/tutor-assessments/',
            data=self._payload(year=2024),
            format='json',
        )
        self.assertEqual(resp.status_code, 201, resp.content)
        assessment = TutorAssessment.objects.get()
        self.assertEqual(assessment.course_id, str(self.offering.id))
        self.assertEqual(assessment.year, self.offering.year)
        self.assertEqual(assessment.semester, self.offering.semester)

    def test_wrong_tutor_rejected(self):
        resp = self.client.post(
            '/api/v1/tutor-assessments/',
            data=self._payload(tutor_id=self.wrong_tutor.username),
            format='json',
        )
        self.assertEqual(resp.status_code, 400, resp.content)
        self.assertIn('tutor_id', str(resp.content))

    def test_offering_with_no_tutor_rejected(self):
        self.offering.tutor = None
        self.offering.save()
        resp = self.client.post(
            '/api/v1/tutor-assessments/',
            data=self._payload(tutor_id='anyone'),
            format='json',
        )
        self.assertEqual(resp.status_code, 400, resp.content)
        self.assertIn('no assigned tutor', str(resp.content))

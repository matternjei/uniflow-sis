"""
Tests for:
1. The student-facing exam-score / total / grade gate (must be hidden until PUBLISHED).
2. bulk_upload max-score precedence: incoming record > AssessmentComponent > 100.0.
3. AssessmentComponent write permission for assigned tutors.
"""
import json
from django.test import TestCase, override_settings
from django.contrib.auth.models import User, Group
from rest_framework.test import APIClient
from api.models import (
    StudentProfile, AcademicResult, AssessmentComponent, Course, CourseOffering,
    CourseRegistration, Department, Programme,
)


@override_settings(
    DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}},
)
class TestStudentExamGate(TestCase):
    """Students must not see exam_score, score, grade before PUBLISHED —
    even in the raw API response, not just in JSX."""

    def setUp(self):
        self.student_user = User.objects.create_user(
            username='student_eg', password='testpass', first_name='Gate', last_name='Test',
        )
        self.profile = StudentProfile.objects.create(
            user=self.student_user, firebase_uid='student_eg',
            student_id='NTC-EG1', level=100, status='Active',
        )
        # Model.save() recomputes score/grade from quiz/midsem/exam + maxes.
        # 15/20*15 + 20/30*25 + 45/100*60 ≈ 54.92 → grade E.
        self.result = AcademicResult.objects.create(
            student=self.profile, course_code='NUR201',
            semester_id='2025_2026_1',
            quiz_score=15, midsem_score=20, exam_score=45,
            quiz_max=20, midsem_max=30, exam_max=100,
            status='DEPT_APPROVED', is_ca_published=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.student_user)

    def _get_row(self):
        resp = self.client.get('/api/v1/results/')
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        rows = data.get('results', data) if isinstance(data, dict) else data
        return next(r for r in rows if r['course_code'] == 'NUR201')

    def test_exam_fields_hidden_pre_publish(self):
        row = self._get_row()
        self.assertIsNone(row['exam_score'])
        self.assertIsNone(row['score'])
        self.assertIsNone(row['grade'])
        # CA data stays visible — is_ca_published=True
        self.assertEqual(row['quiz_score'], 15)
        self.assertEqual(row['midsem_score'], 20)

    def test_exam_fields_revealed_once_published(self):
        self.result.status = 'PUBLISHED'
        self.result.save(update_fields=['status'])
        self.result.refresh_from_db()
        row = self._get_row()
        self.assertEqual(row['exam_score'], 45)
        self.assertEqual(row['score'], self.result.score)
        self.assertEqual(row['grade'], self.result.grade)
        self.assertIsNotNone(row['score'])
        self.assertTrue(row['grade'])


@override_settings(
    DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}},
)
class TestBulkUploadMaxScorePrecedence(TestCase):
    """Incoming record wins → AssessmentComponent → 100.0 fallback chain."""

    def setUp(self):
        self.tutor_user = User.objects.create_user(
            username='tutor_max', password='testpass', is_staff=True,
        )
        self.tutor_user.groups.add(Group.objects.get_or_create(name='Tutor')[0])
        self.admin_user = User.objects.create_user(
            username='admin_max', password='testpass', is_staff=True,
        )
        self.admin_user.groups.add(Group.objects.get_or_create(name='Admin')[0])

        self.student_user = User.objects.create_user(username='stu_max', password='testpass')
        self.department = Department.objects.create(name='Nursing', code='NUR')
        self.programme = Programme.objects.create(
            name='Diploma Nursing',
            award_type='DIPLOMA',
            duration_years=3,
            department=self.department,
        )
        self.profile = StudentProfile.objects.create(
            user=self.student_user, firebase_uid='stu_max',
            student_id='NTC-MAX1', level=100, status='Active',
            department='Nursing', program=self.programme.name,
        )
        course = Course.objects.create(code='NUR301', title='Nursing 301', credits=3, department='Nursing')
        self.offering = CourseOffering.objects.create(course=course, tutor=self.tutor_user, year=2025, semester='1')
        CourseRegistration.objects.create(student=self.profile, offering=self.offering)

        self.client = APIClient()
        self.client.force_authenticate(user=self.tutor_user)

    def _upload(self, extra: dict):
        rec = {
            'student_id': 'NTC-MAX1',
            'course_code': 'NUR301',
            'semester_id': '2025_2026_1',
            'quiz_score': 10, 'midsem_score': 15,
            'status': 'DRAFT',
            'mount_id': 'OFF-MAX-1',
        }
        rec.update(extra)
        return self.client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({'records': [rec]}),
            content_type='application/json',
        )

    def test_incoming_record_wins_over_assessment_component(self):
        # AC says quiz_max=10 — the old bug would clobber the record to 10.
        AssessmentComponent.objects.create(
            mount_id='OFF-MAX-1', component_id='quiz',
            label='Quiz', weight=15, max_score=10,
        )
        self.client.force_authenticate(user=self.admin_user)
        resp = self._upload({'quiz_max': 20, 'midsem_max': 30, 'exam_max': 100})
        self.assertEqual(resp.status_code, 200, resp.content)
        row = AcademicResult.objects.get(student=self.profile, course_code='NUR301')
        self.assertEqual(row.quiz_max, 20)
        self.assertEqual(row.midsem_max, 30)
        self.assertEqual(row.exam_max, 100)

    def test_falls_back_to_assessment_component_when_record_omits(self):
        AssessmentComponent.objects.create(
            mount_id='OFF-MAX-1', component_id='quiz',
            label='Quiz', weight=15, max_score=15,
        )
        AssessmentComponent.objects.create(
            mount_id='OFF-MAX-1', component_id='midsem',
            label='Mid-Semester', weight=25, max_score=35,
        )
        # Omit all max fields from record — should pick up from AC.
        resp = self._upload({})
        self.assertEqual(resp.status_code, 200, resp.content)
        row = AcademicResult.objects.get(student=self.profile, course_code='NUR301')
        self.assertEqual(row.quiz_max, 15)
        self.assertEqual(row.midsem_max, 35)
        # No exam AC — hard fallback.
        self.assertEqual(row.exam_max, 100.0)

    def test_falls_back_to_100_when_nothing_is_set(self):
        resp = self._upload({})
        self.assertEqual(resp.status_code, 200, resp.content)
        row = AcademicResult.objects.get(student=self.profile, course_code='NUR301')
        self.assertEqual(row.quiz_max, 100.0)
        self.assertEqual(row.midsem_max, 100.0)
        self.assertEqual(row.exam_max, 100.0)

    def test_released_ca_max_scores_are_locked_but_scores_can_be_corrected(self):
        AcademicResult.objects.create(
            student=self.profile, course_code='NUR301', semester_id='2025_2026_1',
            mount_id='OFF-MAX-1', quiz_score=10, midsem_score=15,
            quiz_max=20, midsem_max=30, exam_max=100,
            status='SUBMITTED', is_ca_published=True,
        )
        self.client.force_authenticate(user=self.admin_user)
        resp = self._upload({
            'quiz_score': 12, 'midsem_score': 16,
            'quiz_max': 25, 'midsem_max': 30,
            'status': 'SUBMITTED',
        })
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertTrue(resp.json()['errors'])
        row = AcademicResult.objects.get(student=self.profile, course_code='NUR301')
        self.assertEqual(row.quiz_score, 10)
        self.assertEqual(row.quiz_max, 20)

        resp = self._upload({
            'quiz_score': 12, 'midsem_score': 16,
            'quiz_max': 20, 'midsem_max': 30,
            'status': 'SUBMITTED',
        })
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertEqual(resp.json()['errors'], [])
        row.refresh_from_db()
        self.assertEqual(row.quiz_score, 12)
        self.assertEqual(row.midsem_score, 16)
        self.assertEqual(row.quiz_max, 20)

    def test_regular_exam_above_100_is_rejected_with_row_context(self):
        self.client.force_authenticate(user=self.admin_user)
        resp = self._upload({
            'quiz_score': 12, 'midsem_score': 16,
            'exam_score': 101,
            'quiz_max': 20, 'midsem_max': 30, 'exam_max': 100,
            'status': 'SUBMITTED',
        })
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertIn('NUR301', resp.json()['errors'][0])
        self.assertIn('Exam Raw Score=101', resp.json()['errors'][0])

    def test_resit_is_single_score_out_of_100_and_caps_after_acceptance(self):
        self.client.force_authenticate(user=self.admin_user)
        course = Course.objects.create(code='RES101', title='Resit Nursing', credits=3, department='Nursing')
        offering = CourseOffering.objects.create(
            course=course, tutor=self.tutor_user, year=2025, semester='1',
            semester_type='RESIT',
        )
        CourseRegistration.objects.create(
            student=self.profile,
            offering=offering,
            registration_type='TRAIL',
        )
        resp = self.client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({'records': [{
                'student_id': 'NTC-MAX1',
                'course_code': 'RES101',
                'semester_id': '2025_2026_1_RESIT',
                'mount_id': str(offering.id),
                'registration_type': 'RESIT',
                'exam_score': 101,
                'status': 'SUBMITTED',
            }]}),
            content_type='application/json',
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertIn('Score / 100=101', resp.json()['errors'][0])

        resp = self.client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({'records': [{
                'student_id': 'NTC-MAX1',
                'course_code': 'RES101',
                'semester_id': '2025_2026_1_RESIT',
                'mount_id': str(offering.id),
                'registration_type': 'RESIT',
                'exam_score': 87,
                'status': 'SUBMITTED',
            }]}),
            content_type='application/json',
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertEqual(resp.json()['errors'], [])
        row = AcademicResult.objects.get(student=self.profile, course_code='RES101')
        self.assertIsNone(row.quiz_score)
        self.assertIsNone(row.midsem_score)
        self.assertEqual(row.exam_score, 87)
        self.assertEqual(row.score, 50)


@override_settings(
    DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}},
)
class TestAcademicResultMountScoping(TestCase):
    def setUp(self):
        tutor_group, _ = Group.objects.get_or_create(name='Tutor')
        self.tutor_user = User.objects.create_user(
            username='tutor_scope', password='testpass', is_staff=True,
        )
        self.tutor_user.groups.add(tutor_group)

        self.student_user = User.objects.create_user(username='stu_scope', password='testpass')
        self.profile = StudentProfile.objects.create(
            user=self.student_user, firebase_uid='stu_scope',
            student_id='NTC-SCOPE1', level=300, status='Active',
        )
        course = Course.objects.create(code='PED313', title='Paediatric Nursing I', credits=3)
        self.locked_mount = CourseOffering.objects.create(
            course=course, tutor=self.tutor_user, year=2027, semester='1',
            level=300, programme_id='2',
        )
        self.editable_mount = CourseOffering.objects.create(
            course=course, tutor=self.tutor_user, year=2027, semester='1',
            level=300, programme_id='1',
        )
        AcademicResult.objects.create(
            student=self.profile,
            course_code='PED313',
            semester_id='2027_2028_1',
            mount_id=str(self.locked_mount.id),
            quiz_score=25,
            midsem_score=25,
            quiz_max=50,
            midsem_max=50,
            status='SUBMITTED',
            is_ca_published=True,
        )

        self.client = APIClient()
        self.client.force_authenticate(user=self.tutor_user)

    def _rows(self, mount_id):
        resp = self.client.get(
            '/api/v1/results/',
            {
                'course_code': 'PED313',
                'semester_id': '2027_2028_1',
                'mount_id': str(mount_id),
            },
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        payload = resp.json()
        return payload.get('results', payload) if isinstance(payload, dict) else payload

    def test_duplicate_course_code_results_are_filtered_by_mount_id(self):
        locked_rows = self._rows(self.locked_mount.id)
        editable_rows = self._rows(self.editable_mount.id)

        self.assertEqual(len(locked_rows), 1)
        self.assertEqual(locked_rows[0]['mount_id'], str(self.locked_mount.id))
        self.assertEqual(editable_rows, [])


@override_settings(
    DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}},
)
class TestAssessmentComponentPermissions(TestCase):
    """Assigned tutors may write AssessmentComponents for their own mounts.
    Unassigned tutors must be blocked."""

    def setUp(self):
        tutor_group, _ = Group.objects.get_or_create(name='Tutor')
        self.assigned_tutor = User.objects.create_user(
            username='assigned_t', password='testpass', is_staff=True,
        )
        self.assigned_tutor.groups.add(tutor_group)
        self.other_tutor = User.objects.create_user(
            username='other_t', password='testpass', is_staff=True,
        )
        self.other_tutor.groups.add(tutor_group)

        course = Course.objects.create(code='NUR401', title='Nursing 401', credits=3)
        self.offering = CourseOffering.objects.create(
            course=course, tutor=self.assigned_tutor, year=2025, semester='1',
        )

    def _payload(self):
        return {
            'mount_id': str(self.offering.id),
            'component_id': 'quiz',
            'label': 'Quiz',
            'weight': 15,
            'max_score': 20,
        }

    def test_assigned_tutor_can_create(self):
        client = APIClient()
        client.force_authenticate(user=self.assigned_tutor)
        resp = client.post(
            '/api/v1/assessment-components/',
            data=json.dumps(self._payload()),
            content_type='application/json',
        )
        self.assertEqual(resp.status_code, 201, resp.content)
        self.assertTrue(
            AssessmentComponent.objects.filter(
                mount_id=str(self.offering.id), component_id='quiz', max_score=20,
            ).exists()
        )

    def test_unassigned_tutor_cannot_create(self):
        client = APIClient()
        client.force_authenticate(user=self.other_tutor)
        resp = client.post(
            '/api/v1/assessment-components/',
            data=json.dumps(self._payload()),
            content_type='application/json',
        )
        self.assertEqual(resp.status_code, 403)

    def test_list_filters_by_mount_id(self):
        other_course = Course.objects.create(code='NUR402', title='Nursing 402', credits=3)
        other_offering = CourseOffering.objects.create(
            course=other_course, tutor=self.other_tutor, year=2025, semester='1',
        )
        AssessmentComponent.objects.create(
            mount_id=str(self.offering.id), component_id='quiz',
            label='Quiz', weight=15, max_score=15,
        )
        AssessmentComponent.objects.create(
            mount_id=str(other_offering.id), component_id='exam',
            label='Final Exam', weight=60, max_score=60,
        )

        client = APIClient()
        client.force_authenticate(user=self.assigned_tutor)
        resp = client.get(f'/api/v1/assessment-components/?mount_id={self.offering.id}')

        self.assertEqual(resp.status_code, 200, resp.content)
        rows = resp.json().get('results', resp.json())
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['mount_id'], str(self.offering.id))
        self.assertEqual(rows[0]['component_id'], 'quiz')

    def test_list_filters_by_legacy_mount_alias(self):
        other_course = Course.objects.create(code='NUR403', title='Nursing 403', credits=3)
        other_offering = CourseOffering.objects.create(
            course=other_course, tutor=self.other_tutor, year=2025, semester='1',
        )
        AssessmentComponent.objects.create(
            mount_id=str(self.offering.id), component_id='midsem',
            label='Mid-Semester', weight=25, max_score=25,
        )
        AssessmentComponent.objects.create(
            mount_id=str(other_offering.id), component_id='exam',
            label='Final Exam', weight=60, max_score=60,
        )

        client = APIClient()
        client.force_authenticate(user=self.assigned_tutor)
        resp = client.get(f'/api/v1/assessment-components/?mount={self.offering.id}')

        self.assertEqual(resp.status_code, 200, resp.content)
        rows = resp.json().get('results', resp.json())
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['mount_id'], str(self.offering.id))
        self.assertEqual(rows[0]['component_id'], 'midsem')

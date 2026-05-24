"""
Tests for the bulk-upload upsert endpoint.
Verifies that:
1. Results are created when they don't exist
2. Results are updated (not duplicated) on re-upload
3. Students are resolved by student_id (index string)
4. is_ca_published is correctly set
"""
import json
from django.db import IntegrityError, transaction
from django.test import TestCase, override_settings
from django.contrib.auth.models import User, Group, Permission
from django.contrib.contenttypes.models import ContentType
from rest_framework.test import APIClient
from api.models import StudentProfile, AcademicResult, Course, CourseOffering, CourseRegistration, Department, Programme, StaffProfile, UserPermissionDeny


@override_settings(
    DATABASES={
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': ':memory:',
        }
    },
)
class TestBulkUpload(TestCase):

    def setUp(self):
        # Create tutor user
        self.tutor_user = User.objects.create_user(
            username='tutor1', password='testpass', email='tutor@test.com',
            is_staff=True,
        )
        tutor_group, _ = Group.objects.get_or_create(name='Tutor')
        self.tutor_user.groups.add(tutor_group)
        self.admin_user = User.objects.create_user(
            username='admin1', password='testpass', email='admin@test.com',
            is_staff=True,
        )
        admin_group, _ = Group.objects.get_or_create(name='Admin')
        self.admin_user.groups.add(admin_group)

        # Create student
        self.student_user = User.objects.create_user(
            username='student1', password='testpass',
            first_name='John', last_name='Doe'
        )
        dept = Department.objects.create(name='Nursing', code='NUR-BULK')
        programme = Programme.objects.create(name='Diploma Bulk', award_type='DIPLOMA', department=dept)
        self.student_profile = StudentProfile.objects.create(
            user=self.student_user,
            firebase_uid='student1',
            student_id='NTC001',
            level=100,
            status='Active',
            department='Nursing',
            program=str(programme.id),
        )

        course = Course.objects.create(code='NUR101', title='Nursing 101')
        self.offering = CourseOffering.objects.create(
            course=course, semester='1', year=2025, level=100,
            tutor=self.tutor_user,
        )
        CourseRegistration.objects.create(student=self.student_profile, offering=self.offering)

        self.client = APIClient()
        self.client.force_authenticate(user=self.tutor_user)

    def _deny_permission(self, codename):
        content_type = ContentType.objects.get(app_label='api', model='uniflow_permission')
        permission = Permission.objects.get(content_type=content_type, codename=codename)
        UserPermissionDeny.objects.create(user=self.tutor_user, permission=permission)

    def test_bulk_upload_requires_ca_permission_for_ca_fields(self):
        self._deny_permission('results.enter_ca')
        response = self.client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC001',
                    'course_code': 'NUR101',
                    'semester_id': '2025_2026_1',
                    'quiz_score': 25,
                    'status': 'DRAFT',
                }]
            }),
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 403)
        self.assertIn('results.enter_ca', response.json()['detail'])

    def test_bulk_upload_requires_exam_permission_for_exam_fields(self):
        self._deny_permission('results.enter_exam')
        response = self.client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC001',
                    'course_code': 'NUR101',
                    'semester_id': '2025_2026_1',
                    'exam_score': 70,
                    'status': 'DRAFT',
                }]
            }),
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 403)
        self.assertIn('results.enter_exam', response.json()['detail'])

    def test_bulk_upload_requires_submit_permission_for_submitted_status(self):
        self._deny_permission('results.submit')
        response = self.client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC001',
                    'course_code': 'NUR101',
                    'semester_id': '2025_2026_1',
                    'status': 'SUBMITTED',
                }]
            }),
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 403)
        self.assertIn('results.submit', response.json()['detail'])

    def test_create_new_result_via_bulk_upload(self):
        """First upload should create a new result."""
        response = self.client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC001',
                    'course_code': 'NUR101',
                    'semester_id': '2025_2026_1',
                    'quiz_score': 25,
                    'midsem_score': 40,
                    'score': 40,
                    'grade': 'E',
                    'status': 'SUBMITTED',
                    'is_ca_published': True,
                }]
            }),
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['created'], 1)
        self.assertEqual(data['updated'], 0)

        # Verify result exists
        result = AcademicResult.objects.get(
            student=self.student_profile, course_code='NUR101'
        )
        self.assertEqual(result.quiz_score, 25)
        self.assertEqual(result.midsem_score, 40)
        self.assertEqual(result.status, 'SUBMITTED')
        self.assertTrue(result.is_ca_published)

    def test_upsert_updates_existing_result(self):
        """Second upload for same student+course should update, not duplicate."""
        # First upload
        self.client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC001',
                    'course_code': 'NUR101',
                    'semester_id': '2025_2026_1',
                    'quiz_score': 20,
                    'midsem_score': 30,
                    'score': 30,
                    'grade': 'E',
                    'status': 'DRAFT',
                    'is_ca_published': False,
                }]
            }),
            content_type='application/json',
        )

        # Second upload (update scores + status)
        response = self.client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC001',
                    'course_code': 'NUR101',
                    'semester_id': '2025_2026_1',
                    'quiz_score': 30,
                    'midsem_score': 45,
                    'score': 45,
                    'grade': 'D',
                    'status': 'SUBMITTED',
                    'is_ca_published': True,
                }]
            }),
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['created'], 0)
        self.assertEqual(data['updated'], 1)

        # Verify no duplicates
        count = AcademicResult.objects.filter(
            student=self.student_profile, course_code='NUR101'
        ).count()
        self.assertEqual(count, 1)

        # Verify updated values
        result = AcademicResult.objects.get(
            student=self.student_profile, course_code='NUR101'
        )
        self.assertEqual(result.quiz_score, 30)
        self.assertEqual(result.midsem_score, 45)
        self.assertEqual(result.status, 'SUBMITTED')
        self.assertTrue(result.is_ca_published)

    def test_database_rejects_duplicate_result_identity(self):
        AcademicResult.objects.create(
            student=self.student_profile,
            course_code='NUR101',
            semester_id='2025_2026_1',
            mount_id=str(self.offering.id),
            registration_type='REGULAR',
            status='DRAFT',
        )
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                AcademicResult.objects.create(
                    student=self.student_profile,
                    course_code='NUR101',
                    semester_id='2025_2026_1',
                    mount_id=str(self.offering.id),
                    registration_type='REGULAR',
                    status='DRAFT',
                )

    def test_student_can_see_submitted_quiz_midsem(self):
        """After tutor submits, student should see results with quiz/midsem scores."""
        # Tutor uploads
        self.client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC001',
                    'course_code': 'NUR101',
                    'semester_id': '2025_2026_1',
                    'quiz_score': 7.5,
                    'midsem_score': 12.5,
                    'score': 20,
                    'grade': 'E',
                    'status': 'SUBMITTED',
                    'is_ca_published': True,
                }]
            }),
            content_type='application/json',
        )

        # Switch to student
        student_client = APIClient()
        student_client.force_authenticate(user=self.student_user)

        response = student_client.get('/api/v1/results/')
        self.assertEqual(response.status_code, 200)

        results = response.json().get('results', response.json())
        if isinstance(results, dict):
            results = results.get('results', [])

        self.assertTrue(len(results) > 0, 'Student should see at least one result')
        result = results[0]
        self.assertEqual(result['quiz_score'], 7.5)
        self.assertEqual(result['midsem_score'], 12.5)
        self.assertTrue(result['is_ca_published'])

    def test_explicit_null_exam_clears_final_score(self):
        AcademicResult.objects.create(
            student=self.student_profile,
            course_code='NUR101',
            semester_id='2025_2026_1',
            quiz_score=10,
            midsem_score=20,
            exam_score=50,
            score=60,
            grade='C',
            status='DRAFT',
        )

        admin_client = APIClient()
        admin_client.force_authenticate(user=self.admin_user)
        response = admin_client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC001',
                    'course_code': 'NUR101',
                    'semester_id': '2025_2026_1',
                    'quiz_score': 12,
                    'midsem_score': 21,
                    'exam_score': None,
                    'score': None,
                    'grade': '',
                    'status': 'DRAFT',
                    'is_ca_published': False,
                }]
            }),
            content_type='application/json',
        )

        self.assertEqual(response.status_code, 200)
        result = AcademicResult.objects.get(
            student=self.student_profile,
            course_code='NUR101',
        )
        self.assertEqual(result.quiz_score, 12)
        self.assertEqual(result.midsem_score, 21)
        self.assertIsNone(result.exam_score)
        self.assertIsNone(result.score)
        self.assertEqual(result.grade, '')
        self.assertFalse(result.exam_entered)

    def test_exam_score_marks_exam_entered(self):
        """Saving an exam score should set the final-result gate flag."""
        admin_client = APIClient()
        admin_client.force_authenticate(user=self.admin_user)

        response = admin_client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC001',
                    'course_code': 'NUR101',
                    'semester_id': '2025_2026_1',
                    'quiz_score': 12,
                    'midsem_score': 21,
                    'exam_score': 70,
                    'quiz_max': 15,
                    'midsem_max': 25,
                    'exam_max': 100,
                    'status': 'SUBMITTED',
                    'is_ca_published': True,
                }]
            }),
            content_type='application/json',
        )

        self.assertEqual(response.status_code, 200)
        result = AcademicResult.objects.get(
            student=self.student_profile,
            course_code='NUR101',
        )
        self.assertEqual(result.exam_score, 70)
        self.assertTrue(result.exam_entered)
        self.assertIsNotNone(result.score)
        self.assertNotEqual(result.grade, '')


@override_settings(
    DATABASES={
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': ':memory:',
        }
    },
)
class TestBulkUploadStatusAllowList(TestCase):
    """bulk_upload must not be usable to bypass the approval workflow.

    PUBLISHED / BOARD_APPROVED / ARCHIVED are terminal and reachable only via
    their dedicated endpoints (which trigger GPA recompute + notifications).
    Intermediate states are restricted by role.
    """

    def setUp(self):
        self.student_user = User.objects.create_user(
            username='student_allow', password='testpass',
            first_name='Jane', last_name='Doe',
        )
        self.student_profile = StudentProfile.objects.create(
            user=self.student_user, firebase_uid='student_allow',
            student_id='NTC777', level=100, status='Active',
            department='Nursing',
        )
        dept = Department.objects.create(name='Nursing', code='NUR-ALLOW')
        programme = Programme.objects.create(name='Diploma Allow', award_type='DIPLOMA', department=dept)
        self.student_profile.program = str(programme.id)
        self.student_profile.save(update_fields=['program'])

        self.tutor = User.objects.create_user(username='t_allow', password='x', is_staff=True)
        self.tutor.groups.add(Group.objects.get_or_create(name='Tutor')[0])

        self.hod = User.objects.create_user(username='h_allow', password='x', is_staff=True)
        self.hod.groups.add(Group.objects.get_or_create(name='HOD')[0])

        self.admin = User.objects.create_user(username='a_allow', password='x', is_staff=True)
        self.admin.groups.add(Group.objects.get_or_create(name='Admin')[0])

        course = Course.objects.create(code='NUR_ALLOW', title='Allow Test', department='Nursing')
        self.offering = CourseOffering.objects.create(
            course=course, semester='1', year=2025, level=100,
            tutor=self.tutor,
        )
        CourseRegistration.objects.create(student=self.student_profile, offering=self.offering)
        StaffProfile.objects.create(user=self.hod, firebase_uid='h_allow', role='HOD', department='Nursing')

    def _post_as(self, user, requested_status):
        client = APIClient()
        client.force_authenticate(user=user)
        return client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC777',
                    'course_code': 'NUR_ALLOW',
                    'semester_id': '2025_2026_1',
                    'quiz_score': 10, 'midsem_score': 20,
                    'status': requested_status,
                }]
            }),
            content_type='application/json',
        )

    def _assert_rejected(self, response, requested_status):
        self.assertEqual(response.status_code, 200)
        data = response.json()
        # Row rejected -> 0 created/updated and an error reported
        self.assertEqual(data['created'], 0)
        self.assertEqual(data['updated'], 0)
        self.assertEqual(len(data['errors']), 1)
        self.assertIn(repr(requested_status), data['errors'][0])
        # DB must not have been written
        self.assertFalse(
            AcademicResult.objects.filter(
                student=self.student_profile, course_code='NUR_ALLOW'
            ).exists()
        )

    def _assert_accepted(self, response, expected_status):
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['created'] + data['updated'], 1)
        self.assertEqual(data['errors'], [])
        row = AcademicResult.objects.get(
            student=self.student_profile, course_code='NUR_ALLOW'
        )
        self.assertEqual(row.status, expected_status)

    def test_tutor_cannot_set_published(self):
        self._assert_rejected(self._post_as(self.tutor, 'PUBLISHED'), 'PUBLISHED')

    def test_tutor_cannot_set_dept_approved(self):
        self._assert_rejected(self._post_as(self.tutor, 'DEPT_APPROVED'), 'DEPT_APPROVED')

    def test_tutor_can_set_submitted(self):
        self._assert_accepted(self._post_as(self.tutor, 'SUBMITTED'), 'SUBMITTED')

    def test_hod_cannot_set_published(self):
        """HOD bypass guard — must route through publish endpoint for GPA+email."""
        self._assert_rejected(self._post_as(self.hod, 'PUBLISHED'), 'PUBLISHED')

    def test_hod_can_set_dept_approved(self):
        self._assert_accepted(self._post_as(self.hod, 'DEPT_APPROVED'), 'DEPT_APPROVED')

    def test_admin_cannot_set_published(self):
        """Even Admin must route through publish endpoint — the grading sheet
        upload must never trigger a PUBLISHED flip because that skips
        ResultService (GPA recompute + student-notification email)."""
        self._assert_rejected(self._post_as(self.admin, 'PUBLISHED'), 'PUBLISHED')

    def test_admin_cannot_set_board_approved(self):
        self._assert_rejected(self._post_as(self.admin, 'BOARD_APPROVED'), 'BOARD_APPROVED')

    def test_admin_can_set_principal_approved(self):
        self._assert_accepted(self._post_as(self.admin, 'PRINCIPAL_APPROVED'), 'PRINCIPAL_APPROVED')

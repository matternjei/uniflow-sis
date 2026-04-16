"""
Tests for the bulk-upload upsert endpoint.
Verifies that:
1. Results are created when they don't exist
2. Results are updated (not duplicated) on re-upload
3. Students are resolved by student_id (index string)
4. is_ca_published is correctly set
"""
import json
from django.test import TestCase, override_settings
from django.contrib.auth.models import User, Group
from rest_framework.test import APIClient
from api.models import StudentProfile, AcademicResult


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

        # Create student
        self.student_user = User.objects.create_user(
            username='student1', password='testpass',
            first_name='John', last_name='Doe'
        )
        self.student_profile = StudentProfile.objects.create(
            user=self.student_user,
            firebase_uid='student1',
            student_id='NTC001',
            level=100,
            status='Active',
        )

        self.client = APIClient()
        self.client.force_authenticate(user=self.tutor_user)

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

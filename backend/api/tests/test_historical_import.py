from django.contrib.auth.models import Group, User
from django.test import TestCase
from rest_framework.test import APIClient

from api.models import AcademicResult, StudentProfile


class HistoricalImportTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username='hist_admin', password='x')
        admin_group, _ = Group.objects.get_or_create(name='Admin')
        self.admin.groups.add(admin_group)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def post_import(self, mode, records):
        return self.client.post(
            '/api/v1/results/historical-import/',
            {'mode': mode, 'records': records},
            format='json',
        )

    def test_current_student_mode_creates_active_profile_and_published_result(self):
        response = self.post_import('CURRENT_STUDENT', [{
            'studentId': 'hist001',
            'studentName': 'Ama Current',
            'courseCode': 'NUR101',
            'totalScore': 72,
            'academicYear': '2024/2025',
            'semester': '1',
            'level': 200,
            'currentProgrammeYear': 2,
            'programme': 'RGN',
        }])

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['created'], 1)
        self.assertEqual(response.data['students_created'], 1)
        profile = StudentProfile.objects.get(student_id='HIST001')
        self.assertEqual(profile.status, 'Active')
        self.assertEqual(profile.level, 200)
        self.assertEqual(profile.current_programme_year, 2)
        self.assertEqual(profile.program, 'RGN')
        result = AcademicResult.objects.get(student=profile, course_code='NUR101')
        self.assertEqual(result.status, 'PUBLISHED')
        self.assertEqual(result.semester_id, '2024_2025_1')
        self.assertEqual(result.score, 72)
        self.assertEqual(result.exam_score, 72)

    def test_alumni_with_scores_creates_alumni_profile_and_result(self):
        response = self.post_import('ALUMNI_WITH_SCORES', [{
            'studentId': 'alum001',
            'studentName': 'Kojo Alumni',
            'courseCode': 'MID201',
            'examScore': 80,
            'academicYear': '2020/2021',
            'semester': '2',
            'programme': 'RM',
        }])

        self.assertEqual(response.status_code, 200)
        profile = StudentProfile.objects.get(student_id='ALUM001')
        self.assertEqual(profile.status, 'Alumni')
        self.assertEqual(profile.level, 400)
        self.assertTrue(AcademicResult.objects.filter(student=profile, course_code='MID201').exists())

    def test_alumni_service_only_creates_profile_without_results(self):
        response = self.post_import('ALUMNI_SERVICE_ONLY', [{
            'studentId': 'alumsvc001',
            'studentName': 'Service Only',
            'programme': 'RGN',
        }])

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['created'], 0)
        profile = StudentProfile.objects.get(student_id='ALUMSVC001')
        self.assertEqual(profile.status, 'Alumni')
        self.assertFalse(AcademicResult.objects.filter(student=profile).exists())

    def test_unknown_missing_student_id_is_reported(self):
        response = self.post_import('CURRENT_STUDENT', [{
            'studentName': 'No Identifier',
            'courseCode': 'NUR101',
            'totalScore': 60,
            'academicYear': '2024/2025',
            'semester': '1',
        }])

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['created'], 0)
        self.assertIn('Missing student ID', response.data['errors'][0])

    def test_existing_student_profile_is_preserved(self):
        user = User.objects.create_user(username='EXIST001', first_name='Existing', last_name='Student')
        existing = StudentProfile.objects.create(
            user=user,
            firebase_uid='EXIST001',
            student_id='EXIST001',
            status='Active',
            level=200,
            current_programme_year=2,
            program='RGN',
        )

        response = self.post_import('ALUMNI_WITH_SCORES', [{
            'studentId': 'EXIST001',
            'studentName': 'Changed Name',
            'courseCode': 'NUR301',
            'totalScore': 65,
            'academicYear': '2023/2024',
            'semester': '1',
            'level': 400,
            'programme': 'RM',
        }])

        self.assertEqual(response.status_code, 200)
        existing.refresh_from_db()
        self.assertEqual(existing.status, 'Active')
        self.assertEqual(existing.level, 200)
        self.assertEqual(existing.current_programme_year, 2)
        self.assertEqual(existing.program, 'RGN')

    def test_grade_only_academic_row_is_rejected_without_profile_creation(self):
        response = self.post_import('CURRENT_STUDENT', [{
            'studentId': 'GRADEONLY001',
            'studentName': 'Grade Only',
            'courseCode': 'NUR401',
            'grade': 'B',
            'academicYear': '2023/2024',
            'semester': '2',
        }])

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['created'], 0)
        self.assertIn('Grade-only historical rows are not accepted', response.data['errors'][0])
        self.assertFalse(StudentProfile.objects.filter(student_id='GRADEONLY001').exists())

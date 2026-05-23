from django.contrib.auth.models import Group, User
from django.test import TestCase
from rest_framework.test import APIClient

from api.models import (
    AcademicResult,
    AcademicSession,
    Course,
    CourseOffering,
    CourseRegistration,
    Department,
    Programme,
    ProgrammeCourse,
    StudentProfile,
)
from api.services import PromotionService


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

    def post_completion_import(self, records):
        return self.client.post(
            '/api/v1/results/historical-import/',
            {
                'mode': 'CURRENT_STUDENT',
                'records': records,
                'createCompletionRegistrations': True,
            },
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

    def test_completion_import_creates_registration_and_published_result(self):
        dept = Department.objects.create(name='Registered General Nursing', code='RGN')
        programme = Programme.objects.create(
            name='Diploma in Registered General Nursing',
            award_type='DIPLOMA',
            duration_years=3,
            department=dept,
        )
        course = Course.objects.create(code='CHN311', title='Community Health Nursing', credits=3, department='RGN')
        ProgrammeCourse.objects.create(
            programme=programme,
            course=course,
            level_id=300,
            semester_number=1,
            is_compulsory=True,
        )
        user = User.objects.create_user(username='HISTREG001', first_name='Historical', last_name='Student')
        profile = StudentProfile.objects.create(
            user=user,
            firebase_uid='HISTREG001',
            student_id='HISTREG001',
            status='Active',
            level=300,
            current_programme_year=3,
            program=programme.name,
        )

        response = self.post_completion_import([{
            'studentId': profile.student_id,
            'studentName': 'Historical Student',
            'programme': programme.name,
            'courseCode': course.code,
            'totalScore': 60,
            'grade': 'C',
            'academicYear': '2027/2028',
            'semester': '1',
        }])

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['created'], 1)
        self.assertEqual(response.data['offerings_created'], 1)
        self.assertEqual(response.data['registrations_created'], 1)
        offering = CourseOffering.objects.get(course=course, programme_id=str(programme.id))
        self.assertEqual(offering.year, 2027)
        self.assertEqual(offering.level, 300)
        self.assertEqual(offering.semester, '1')
        self.assertEqual(offering.semester_type, 'REGULAR')
        self.assertFalse(offering.is_registration_open)
        self.assertTrue(CourseRegistration.objects.filter(student=profile, offering=offering).exists())
        result = AcademicResult.objects.get(student=profile, course_code=course.code)
        self.assertEqual(result.status, 'PUBLISHED')
        self.assertEqual(result.score, 60)
        self.assertEqual(result.grade, 'C')
        self.assertEqual(result.mount_id, str(offering.id))

    def test_completion_import_is_idempotent(self):
        dept = Department.objects.create(name='Registered General Nursing', code='RGN')
        programme = Programme.objects.create(
            name='BSc in Registered General Nursing',
            award_type='BSC',
            duration_years=4,
            department=dept,
        )
        course = Course.objects.create(code='FAM311', title='Family Health Nursing', credits=3, department='RGN')
        ProgrammeCourse.objects.create(
            programme=programme,
            course=course,
            level_id=300,
            semester_number=1,
            is_compulsory=True,
        )
        user = User.objects.create_user(username='HISTREG002')
        profile = StudentProfile.objects.create(
            user=user,
            firebase_uid='HISTREG002',
            student_id='HISTREG002',
            status='Active',
            level=300,
            current_programme_year=3,
            program=programme.name,
        )
        record = {
            'studentId': profile.student_id,
            'studentName': 'Historical Student',
            'programme': programme.name,
            'courseCode': course.code,
            'totalScore': 60,
            'grade': 'C',
            'academicYear': '2027/2028',
            'semester': '1',
        }

        first = self.post_completion_import([record])
        second = self.post_completion_import([record])

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(second.data['created'], 0)
        self.assertEqual(second.data['skipped'], 1)
        self.assertEqual(second.data['registrations_skipped'], 1)
        self.assertEqual(CourseRegistration.objects.filter(student=profile, offering__course=course).count(), 1)
        self.assertEqual(AcademicResult.objects.filter(student=profile, course_code=course.code).count(), 1)

    def test_completion_import_clears_promotion_required_course_gap(self):
        session = AcademicSession.objects.create(
            start_year=2027,
            label='2027/2028',
            resit_window_closed=True,
            bypass_attendance_check=True,
        )
        dept = Department.objects.create(name='Registered General Nursing', code='RGN')
        programme = Programme.objects.create(
            name='BSc in Registered General Nursing',
            award_type='BSC',
            duration_years=4,
            department=dept,
        )
        course = Course.objects.create(code='OBS311', title='Obstetric Nursing I', credits=3, department='RGN')
        ProgrammeCourse.objects.create(
            programme=programme,
            course=course,
            level_id=300,
            semester_number=1,
            is_compulsory=True,
        )
        user = User.objects.create_user(username='PROMHIST001')
        profile = StudentProfile.objects.create(
            user=user,
            firebase_uid='PROMHIST001',
            student_id='PROMHIST001',
            status='Active',
            level=300,
            current_programme_year=3,
            program=programme.name,
            cgpa=2.5,
        )

        before = PromotionService().card_status(profile, session)
        self.assertIn('Required level 300 courses not registered: OBS311.', before['reason'])

        response = self.post_completion_import([{
            'studentId': profile.student_id,
            'studentName': 'Promotion Historical',
            'programme': programme.name,
            'courseCode': course.code,
            'totalScore': 60,
            'grade': 'C',
            'academicYear': '2027/2028',
            'semester': '1',
        }])

        self.assertEqual(response.status_code, 200)
        after = PromotionService().card_status(profile, session)
        self.assertNotIn('Required level 300 courses not registered', after['reason'])

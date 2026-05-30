from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth.models import Group, User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework.test import APIClient

from api.models import (
    AcademicResult,
    Course,
    CourseRegistration,
    Department,
    Programme,
    ProgrammeCourse,
    StudentProfile,
)
from api.services.gpa_service import GPAService


class HistoricalImportTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username='hist_admin', password='x')
        admin_group, _ = Group.objects.get_or_create(name='Admin')
        self.admin.groups.add(admin_group)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def csv_file(self, content, name='historical.csv'):
        data = content.encode('utf-8') if isinstance(content, str) else content
        return SimpleUploadedFile(name, data, content_type='text/csv')

    def post_import(self, mode, csv_content, *, name='historical.csv'):
        return self.client.post(
            '/api/v1/results/historical-import/',
            {'mode': mode, 'file': self.csv_file(csv_content, name=name)},
            format='multipart',
        )

    def post_validate(self, mode, csv_content, *, name='historical.csv'):
        return self.client.post(
            '/api/v1/results/historical-import-validate/',
            {'mode': mode, 'file': self.csv_file(csv_content, name=name)},
            format='multipart',
        )

    def score_csv(self, rows, header=None):
        header = header or (
            'Student ID,Student Name,Email,Programme Code,Level,Current Programme Year,'
            'Academic Year,Semester,Course Code,Course Title,Credit Hours,Total Score,'
            'Registration Type (REGULAR/RESIT/TRAIL),Attempt Number'
        )
        return '\n'.join([header, *rows])

    def old_score_csv(self, rows):
        header = (
            'Student ID,Student Name,Email,Programme Code,Level,Current Programme Year,'
            'Academic Year,Semester,Course Code,Course Title,Credit Hours,CA Score,'
            'Exam Score,Total Score,Grade,Registration Type,Attempt Number'
        )
        return self.score_csv(rows, header=header)

    def service_csv(self, rows):
        return '\n'.join(['Student ID,Student Name,Email,Programme Code', *rows])

    def create_programme_course(self, code='NUR101', semester=1, level=200, credits=3):
        dept = Department.objects.create(name='Registered General Nursing', code='RGN')
        programme = Programme.objects.create(
            name='Registered General Nursing',
            award_type='DIPLOMA',
            duration_years=3,
            department=dept,
        )
        course = Course.objects.create(
            code=code,
            title=f'{code} Catalog Course',
            credits=credits,
            department='RGN',
        )
        ProgrammeCourse.objects.create(
            programme=programme,
            course=course,
            level_id=level,
            semester_number=semester,
            is_compulsory=True,
        )
        return programme, course

    def test_total_only_current_student_imports_and_computes_grade(self):
        _programme, course = self.create_programme_course(code='NUR101', semester=1, level=200, credits=3)
        response = self.post_import('CURRENT_STUDENT', self.score_csv([
            f'HIST001,Ama Current,ama@example.com,RGN,200,2,2024/2025,1,{course.code},Ignored Uploaded Title,3,72,REGULAR,1',
        ]))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['created'], 1)
        self.assertEqual(response.data['students_created'], 1)
        self.assertEqual(response.data['registrations_created'], 1)
        profile = StudentProfile.objects.get(student_id='HIST001')
        self.assertEqual(profile.status, 'Active')
        self.assertEqual(profile.level, 200)
        self.assertEqual(profile.current_programme_year, 2)
        result = AcademicResult.objects.get(student=profile, course_code=course.code)
        self.assertEqual(result.status, 'PUBLISHED')
        self.assertEqual(result.semester_id, '2024_2025_1')
        self.assertEqual(result.score, 72)
        self.assertIsNone(result.exam_score)
        self.assertTrue(result.historical_total_score_only)
        self.assertEqual(result.grade, 'B')
        self.assertEqual(result.grade_letter, 'B')
        self.assertEqual(result.grade_point, Decimal('3.00'))
        self.assertEqual(result.historical_course_title, '')
        self.assertIsNone(result.historical_credit_hours)
        self.assertEqual(result.registration_type, 'REGULAR')
        self.assertEqual(result.attempt_number, 1)
        self.assertTrue(result.mount_id)
        self.assertTrue(CourseRegistration.objects.filter(student=profile, offering_id=result.mount_id).exists())

    def test_current_student_mode_rejects_unmapped_catalog_course(self):
        self.create_programme_course(code='NUR101', semester=1, level=200)
        response = self.post_import('CURRENT_STUDENT', self.score_csv([
            'HISTUNMAPPED001,Unmapped Current,u@example.com,RGN,200,2,2024/2025,1,OLD999,Old Course,3,72,REGULAR,1',
        ]))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['created'], 0)
        self.assertEqual(response.data['validation_summary']['rejected_rows'], 1)
        self.assertIn('not mapped', response.data['errors'][0]['message'])
        self.assertFalse(StudentProfile.objects.filter(student_id='HISTUNMAPPED001').exists())

    def test_current_student_credit_mismatch_is_rejected(self):
        self.create_programme_course(code='NUR101', semester=1, level=200, credits=3)
        response = self.post_validate('CURRENT_STUDENT', self.score_csv([
            'CREDITBAD001,Credit Bad,creditbad@example.com,RGN,200,2,2024/2025,1,NUR101,Fundamentals,4,72,REGULAR,1',
        ]))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['valid_rows'], 0)
        self.assertIn('must match catalog value 3', response.data['errors'][0]['message'])

    def test_alumni_with_scores_accepts_legacy_unmapped_course_code(self):
        response = self.post_import('ALUMNI_WITH_SCORES', self.score_csv([
            'LEGACYALUM001,Legacy Alumni,legacy@example.com,Retired Programme,400,4,1998/1999,1,OLD999,Old Nursing,3,68,REGULAR,1',
        ]))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['created'], 1)
        self.assertEqual(response.data['errors'], [])
        profile = StudentProfile.objects.get(student_id='LEGACYALUM001')
        self.assertEqual(profile.status, 'Alumni')
        result = AcademicResult.objects.get(student=profile, course_code='OLD999')
        self.assertEqual(result.score, 68)
        self.assertIsNone(result.exam_score)
        self.assertEqual(result.grade, 'C+')
        self.assertEqual(result.grade_letter, 'C+')
        self.assertEqual(result.historical_course_title, 'Old Nursing')
        self.assertEqual(result.historical_credit_hours, Decimal('3.0'))
        self.assertEqual(result.mount_id, '')

    def test_alumni_service_only_creates_profile_without_results(self):
        response = self.post_import('ALUMNI_SERVICE_ONLY', self.service_csv([
            'ALUMSVC001,Service Only,service@example.com,RGN',
        ]))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['created'], 0)
        profile = StudentProfile.objects.get(student_id='ALUMSVC001')
        self.assertEqual(profile.status, 'Alumni')
        self.assertFalse(AcademicResult.objects.filter(student=profile).exists())

    def test_csv_parser_handles_quoted_commas(self):
        response = self.post_validate('ALUMNI_WITH_SCORES', self.score_csv([
            'QUOTE001,"Amina, Alumni",amina@example.com,Legacy,400,4,2020/2021,1,OLD301,"Nursing, Midwifery and Ethics",3,72,REGULAR,1',
        ]))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['total_rows'], 1)
        self.assertEqual(response.data['valid_rows'], 1)
        self.assertEqual(response.data['errors'], [])

    def test_utf8_bom_csv_parses(self):
        content = ('\ufeff' + self.score_csv([
            'BOM001,Bom Student,bom@example.com,Legacy,400,4,2020/2021,1,OLD301,Old Course,3,72,REGULAR,1',
        ])).encode('utf-8')
        response = self.client.post(
            '/api/v1/results/historical-import-validate/',
            {'mode': 'ALUMNI_WITH_SCORES', 'file': self.csv_file(content)},
            format='multipart',
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['valid_rows'], 1)

    def test_file_size_limit(self):
        oversized = SimpleUploadedFile(
            'large.csv',
            b'a' * (10 * 1024 * 1024 + 1),
            content_type='text/csv',
        )
        response = self.client.post(
            '/api/v1/results/historical-import-validate/',
            {'mode': 'ALUMNI_WITH_SCORES', 'file': oversized},
            format='multipart',
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn('File too large', response.data['detail'])

    def test_validation_endpoint_reports_counts_without_writes(self):
        self.create_programme_course(code='NUR101', semester=1, level=200)
        response = self.post_validate('CURRENT_STUDENT', self.score_csv([
            'VALID001,Valid Student,valid@example.com,RGN,200,2,2024/2025,1,NUR101,Fundamentals,3,72,REGULAR,1',
            'BAD001,Bad Student,bad@example.com,RGN,200,2,2024/2025,1,OLD999,Old Course,3,72,REGULAR,1',
        ]))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['total_rows'], 2)
        self.assertEqual(response.data['valid_rows'], 1)
        self.assertEqual(response.data['rejected_rows'], 1)
        self.assertEqual(StudentProfile.objects.count(), 0)
        self.assertEqual(AcademicResult.objects.count(), 0)

    def test_invalid_total_score_is_rejected(self):
        response = self.post_validate('ALUMNI_WITH_SCORES', self.score_csv([
            'BADTOTAL001,Bad Total,badtotal@example.com,Legacy,400,4,2020/2021,1,OLD301,Old Course,3,abc,REGULAR,1',
        ]))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['valid_rows'], 0)
        self.assertIn('total_score value "abc" is not a valid number', response.data['errors'][0]['message'])

    def test_ca_exam_and_grade_are_not_required(self):
        response = self.post_validate('ALUMNI_WITH_SCORES', self.score_csv([
            'TOTALONLY001,Total Only,totalonly@example.com,Legacy,400,4,2020/2021,1,OLD301,Old Course,3,72,REGULAR,1',
        ]))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['valid_rows'], 1)
        self.assertEqual(response.data['errors'], [])

    def test_uploaded_grade_is_ignored_and_recomputed(self):
        response = self.post_import('ALUMNI_WITH_SCORES', self.old_score_csv([
            'GRADEIGNORE001,Grade Ignore,gradeignore@example.com,Legacy,400,4,2020/2021,1,OLD301,Old Course,3,30,42,72,E,REGULAR,1',
        ]))

        self.assertEqual(response.status_code, 200)
        result = AcademicResult.objects.get(student__student_id='GRADEIGNORE001', course_code='OLD301')
        self.assertEqual(result.score, 72)
        self.assertEqual(result.grade, 'B')
        self.assertEqual(result.grade_letter, 'B')

    def test_registration_type_and_attempt_default(self):
        header = (
            'Student ID,Student Name,Email,Programme Code,Level,Current Programme Year,'
            'Academic Year,Semester,Course Code,Course Title,Credit Hours,Total Score'
        )
        response = self.post_import('ALUMNI_WITH_SCORES', self.score_csv([
            'DEFAULT001,Default Attempt,default@example.com,Legacy,400,4,2020/2021,1,OLD301,Old Course,3,72',
        ], header=header))

        self.assertEqual(response.status_code, 200)
        result = AcademicResult.objects.get(student__student_id='DEFAULT001', course_code='OLD301')
        self.assertEqual(result.registration_type, 'REGULAR')
        self.assertEqual(result.attempt_number, 1)

    def test_alumni_legacy_credit_hours_up_to_sixty_validate(self):
        response = self.post_validate('ALUMNI_WITH_SCORES', self.score_csv([
            'BIGCREDIT001,Big Credit,bigcredit@example.com,Legacy,400,4,2020/2021,1,OLD601,Legacy Block,60,72,REGULAR,1',
        ]))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['valid_rows'], 1)

    def test_regular_and_resit_same_course_semester_are_not_duplicate(self):
        regular = self.post_import('ALUMNI_WITH_SCORES', self.score_csv([
            'RESIT001,Resit Student,resit@example.com,Legacy,400,4,2020/2021,1,OLD301,Old Course,3,72,REGULAR,1',
        ]))
        resit = self.post_import('ALUMNI_WITH_SCORES', self.score_csv([
            'RESIT001,Resit Student,resit@example.com,Legacy,400,4,2020/2021,1,OLD301,Old Course,3,55,RESIT,1',
        ]))

        self.assertEqual(regular.status_code, 200)
        self.assertEqual(resit.status_code, 200)
        profile = StudentProfile.objects.get(student_id='RESIT001')
        self.assertEqual(AcademicResult.objects.filter(student=profile, course_code='OLD301').count(), 2)
        self.assertTrue(AcademicResult.objects.filter(student=profile, registration_type='REGULAR', attempt_number=1).exists())
        self.assertTrue(AcademicResult.objects.filter(student=profile, registration_type='RESIT', attempt_number=1).exists())

    def test_duplicate_import_is_skipped_by_full_identity(self):
        csv_content = self.score_csv([
            'DUP001,Duplicate Student,dup@example.com,Legacy,400,4,2020/2021,1,OLD301,Old Course,3,72,REGULAR,1',
        ])

        first = self.post_import('ALUMNI_WITH_SCORES', csv_content)
        second = self.post_import('ALUMNI_WITH_SCORES', csv_content)

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(first.data['created'], 1)
        self.assertEqual(second.data['created'], 0)
        self.assertEqual(second.data['skipped'], 1)

    def test_gpa_recalculation_is_once_per_student_semester(self):
        rows = []
        for idx in range(10):
            student_id = 'GPA001' if idx < 5 else 'GPA002'
            rows.append(
                f'{student_id},GPA Student {idx},gpa{idx}@example.com,Legacy,400,4,2020/2021,1,OLD{idx},Old Course {idx},3,72,REGULAR,1'
            )

        with patch('api.services.gpa_service.GPAService.update_student_gpa') as update_gpa:
            response = self.post_import('ALUMNI_WITH_SCORES', self.score_csv(rows))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['created'], 10)
        self.assertEqual(update_gpa.call_count, 2)

    def test_alumni_legacy_title_and_credits_feed_transcript_and_gpa(self):
        response = self.post_import('ALUMNI_WITH_SCORES', self.score_csv([
            'LEGACYGPA001,Legacy GPA,legacygpa@example.com,Legacy,400,4,2020/2021,1,OLD777,Legacy Specialist Nursing,4,80,REGULAR,1',
        ]))
        self.assertEqual(response.status_code, 200)

        profile = StudentProfile.objects.get(student_id='LEGACYGPA001')
        GPAService().update_student_gpa(profile, '2020_2021_1')
        profile.refresh_from_db()
        self.assertEqual(profile.gpa, 4.0)
        self.assertEqual(profile.cgpa, 4.0)
        self.assertEqual(profile.credits_earned, 4)

        transcript = self.client.get('/api/v1/students/LEGACYGPA001/transcript/')
        self.assertEqual(transcript.status_code, 200)
        row = transcript.data['years'][0]['semesters'][0]['results'][0]
        self.assertEqual(row['course_title'], 'Legacy Specialist Nursing')
        self.assertEqual(row['credit_units'], 4.0)
        self.assertEqual(row['grade_letter'], 'A')

from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth.models import Group, User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework.test import APIClient

from api.models import (
    AcademicResult,
    Course,
    CourseOffering,
    CourseRegistration,
    Department,
    Programme,
    ProgrammeCourse,
    StudentProfile,
)
from api.services.gpa_service import GPAService
from api.services.promotion_rules import resolve_programme_for_student
from api.services.promotion_service import PromotionService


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

    def test_gpa_recalculation_is_batched_per_student(self):
        rows = []
        for idx in range(10):
            student_id = 'GPA001' if idx < 5 else 'GPA002'
            rows.append(
                f'{student_id},GPA Student {idx},gpa{idx}@example.com,Legacy,400,4,2020/2021,1,OLD{idx},Old Course {idx},3,72,REGULAR,1'
            )

        with patch.object(GPAService, 'update_historical_gpas') as update_gpa:
            response = self.post_import('ALUMNI_WITH_SCORES', self.score_csv(rows))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['created'], 10)
        self.assertEqual(update_gpa.call_count, 2)
        self.assertEqual(
            [(call.args[0].student_id, call.args[1]) for call in update_gpa.call_args_list],
            [('GPA001', {'2020_2021_1'}), ('GPA002', {'2020_2021_1'})],
        )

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

    def wp3_row(self, student='WP3', *, programme='RGN', level='200', year='2',
                course='NUR101', credits='3', score='72', attempt='1'):
        return f'{student},Example Student,,{programme},{level},{year},2024/2025,1,{course},Example Course,{credits},{score},REGULAR,{attempt}'

    def wp3_existing_student(self, student_id, programme):
        user = User.objects.create_user(username=student_id)
        return StudentProfile.objects.create(
            user=user, firebase_uid=student_id, student_id=student_id,
            program=programme, level=200, current_programme_year=2,
        )

    def wp3_snapshot(self):
        return tuple(list(model.objects.order_by('pk').values_list('pk', flat=True)) for model in (
            User, StudentProfile, AcademicResult, CourseOffering, CourseRegistration,
        ))

    def wp3_assert_rejected(self, response, field_or_message):
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data['created'], 0)
        self.assertEqual(response.data['validation_summary']['rejected_rows'], 1)
        self.assertTrue(
            any(field_or_message in row['message'] for row in response.data['errors']),
            response.data['errors'],
        )

    def test_wp3_blank_level_and_year_defaults(self):
        self.create_programme_course()
        for mode, prefix, default_level, default_year in (
            ('CURRENT_STUDENT', 'CURRENT', 100, 1),
            ('ALUMNI_WITH_SCORES', 'ALUMNI', 400, 4),
        ):
            for suffix, level, year, expected in (
                ('BLANK', '', '', (default_level, default_year)),
                ('DERIVED', '300', '', (300, 3)),
                ('SPACE', '   ', '   ', (default_level, default_year)),
            ):
                with self.subTest(mode=mode, suffix=suffix):
                    student_id = prefix + suffix
                    response = self.post_import(mode, self.score_csv([self.wp3_row(student_id, level=level, year=year)]))
                    self.assertEqual(response.status_code, 200, response.content)
                    self.assertEqual(response.data['created'], 1)
                    profile = StudentProfile.objects.get(student_id=student_id)
                    self.assertEqual((profile.level, profile.current_programme_year), expected)

    def test_wp3_omitted_level_and_year_default_and_attempt_stays_one(self):
        self.create_programme_course()
        header = (
            'Student ID,Student Name,Programme Code,Academic Year,Semester,Course Code,'
            'Course Title,Credit Hours,Total Score'
        )
        for mode, student_id, expected in (
            ('CURRENT_STUDENT', 'CURROMIT', (100, 1)),
            ('ALUMNI_WITH_SCORES', 'ALUMOMIT', (400, 4)),
        ):
            with self.subTest(mode=mode):
                response = self.post_import(mode, self.score_csv([
                    f'{student_id},Example Student,RGN,2024/2025,1,NUR101,Example Course,3,72',
                ], header=header))
                self.assertEqual(response.status_code, 200, response.content)
                self.assertEqual(response.data['created'], 1)
                profile = StudentProfile.objects.get(student_id=student_id)
                self.assertEqual((profile.level, profile.current_programme_year), expected)
                self.assertEqual(AcademicResult.objects.get(student=profile).attempt_number, 1)

    def test_wp3_blank_and_whitespace_attempt_stay_one(self):
        for suffix, attempt in (('EMPTY', ''), ('SPACE', '   ')):
            with self.subTest(attempt=attempt):
                student_id = f'ATTEMPT{suffix}'
                response = self.post_import('ALUMNI_WITH_SCORES', self.score_csv([
                    self.wp3_row(student_id, attempt=attempt),
                ]))
                self.assertEqual(response.status_code, 200, response.content)
                self.assertEqual(response.data['created'], 1)
                self.assertEqual(AcademicResult.objects.get(student__student_id=student_id).attempt_number, 1)

    def test_wp3_invalid_level_or_year_rejects_new_and_existing_student_rows(self):
        programme, _ = self.create_programme_course()
        existing = self.wp3_existing_student('WP3EXISTING', str(programme.pk))
        before = self.wp3_snapshot()
        cases = [
            *(({'level': value}, 'level') for value in ('abc', '250', '0', '-100')),
            *(({'year': value}, 'current_programme_year') for value in ('x', '0', '-1', '5')),
        ]
        for mode in ('CURRENT_STUDENT', 'ALUMNI_WITH_SCORES'):
            for student_id in ('WP3NEW', existing.student_id):
                for fields, field_name in cases:
                    with self.subTest(mode=mode, student=student_id, fields=fields):
                        response = self.post_import(mode, self.score_csv([self.wp3_row(student_id, **fields)]))
                        self.wp3_assert_rejected(response, field_name)
                        self.assertEqual(self.wp3_snapshot(), before)
        existing.refresh_from_db()
        self.assertEqual((existing.program, existing.level, existing.current_programme_year), (str(programme.pk), 200, 2))

    def test_wp3_nan_rejected_before_catalogue_credit_check(self):
        self.create_programme_course()
        before = self.wp3_snapshot()
        cases = [
            ('CURRENT_STUDENT', {'credits': 'NaN'}, 'credit_hours'),
            ('CURRENT_STUDENT', {'score': 'nan'}, 'total_score'),
            ('ALUMNI_WITH_SCORES', {'credits': 'NaN'}, 'credit_hours'),
            ('ALUMNI_WITH_SCORES', {'score': 'nan'}, 'total_score'),
        ]
        for mode, fields, field_name in cases:
            with self.subTest(mode=mode, fields=fields):
                content = self.score_csv([self.wp3_row(**fields)])
                validation = self.post_validate(mode, content)
                self.assertEqual(validation.status_code, 200, validation.content)
                self.assertEqual(validation.data['rejected_rows'], 1)
                message = f'{field_name} value "{next(iter(fields.values()))}" is not a valid number'
                self.assertEqual(validation.data['errors'], [{'row': 2, 'message': message}])
                # The old current-student credit path replaces the NaN with catalogue credits.
                # Other cases use validate to detect acceptance without provoking a persistence error.
                if mode == 'CURRENT_STUDENT' and field_name == 'credit_hours':
                    self.wp3_assert_rejected(self.post_import(mode, content), message)
                self.assertEqual(self.wp3_snapshot(), before)

    def test_wp3_ambiguous_programmes_name_both_ids_and_offer_unique_aliases(self):
        first, course = self.create_programme_course()
        dept = Department.objects.create(name='Second Department', code='SECOND')
        second = Programme.objects.create(name='Second Programme', department=dept, award_type='DIPLOMA')
        ProgrammeCourse.objects.create(programme=second, course=course, level_id=200, semester_number=1)
        before = self.wp3_snapshot()

        def reject(alias):
            response = self.post_import('CURRENT_STUDENT', self.score_csv([self.wp3_row(programme=alias)]))
            self.wp3_assert_rejected(response, f'programme_code "{alias}" matches several programmes')
            message = response.data['errors'][0]['message']
            for programme in (first, second):
                self.assertIn(f'{programme.name} (id {programme.pk})', message)
            self.assertEqual(self.wp3_snapshot(), before)
            return message

        second.department = first.department
        second.save(update_fields=['department'])
        message = reject('rgn')
        self.assertIn(f'use "{first.pk}"', message)
        self.assertIn(f'use "{second.pk}"', message)

        second.department = dept
        first.name = 'Alpha'
        second.name = 'ALPHA'
        first.save(update_fields=['name'])
        second.save(update_fields=['department', 'name'])
        reject('alpha')

        first.legacy_firestore_id = 'duplicate-legacy'
        second.legacy_firestore_id = 'duplicate-legacy'
        first.save(update_fields=['legacy_firestore_id'])
        second.save(update_fields=['legacy_firestore_id'])
        reject('duplicate-legacy')

        second.name = str(first.pk)
        second.save(update_fields=['name'])
        reject(str(first.pk))

    def test_wp3_explicit_programme_typo_never_falls_back_to_existing_profile(self):
        programme, _ = self.create_programme_course()
        student = self.wp3_existing_student('WP3EXISTING', str(programme.pk))
        before = self.wp3_snapshot()
        response = self.post_import('CURRENT_STUDENT', self.score_csv([
            self.wp3_row(student.student_id, programme='rgn-typo'),
        ]))
        self.wp3_assert_rejected(response, 'Could not resolve programme "rgn-typo"')
        self.assertEqual(self.wp3_snapshot(), before)

    def test_wp3_existing_profile_programme_mismatch_is_rejected(self):
        programme, course = self.create_programme_course()
        other = Programme.objects.create(name='Different Diploma', department=programme.department, award_type='DIPLOMA')
        ProgrammeCourse.objects.create(programme=other, course=course, level_id=200, semester_number=1)
        student = self.wp3_existing_student('WP3EXISTING', str(programme.pk))
        before = self.wp3_snapshot()
        response = self.post_import('CURRENT_STUDENT', self.score_csv([
            self.wp3_row(student.student_id, programme=str(other.pk)),
        ]))
        self.wp3_assert_rejected(response, f"programme {other.name} does not match the student's programme {programme.name}")
        self.assertEqual(self.wp3_snapshot(), before)

    def wp3_assert_canonical_programme(self, student_id, programme, stored_value):
        profile = StudentProfile.objects.get(student_id=student_id)
        self.assertEqual(profile.program, stored_value)
        self.assertEqual(resolve_programme_for_student(profile).pk, programme.pk)
        promotion = PromotionService()
        self.assertEqual(promotion._duration_for(profile, promotion._programme_duration_cache()), programme.duration_years)

    def test_wp3_new_profile_stores_safe_programme_name(self):
        programme, _ = self.create_programme_course()
        response = self.post_import('CURRENT_STUDENT', self.score_csv([self.wp3_row()]))
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data['created'], 1)
        self.wp3_assert_canonical_programme('WP3', programme, programme.name)

    def test_wp3_canonical_id_avoids_name_shadowed_by_another_legacy_id(self):
        programme, _ = self.create_programme_course()
        dept = Department.objects.create(name='Later Department', code='LATER')
        Programme.objects.create(
            name='Later Programme', department=dept, award_type='DIPLOMA',
            legacy_firestore_id=programme.name, duration_years=4,
        )
        response = self.post_import('CURRENT_STUDENT', self.score_csv([self.wp3_row()]))
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data['created'], 1)
        self.wp3_assert_canonical_programme('WP3', programme, str(programme.pk))

    def test_wp3_duration_shadow_rejects_only_different_duration(self):
        programme, _ = self.create_programme_course()
        dept = Department.objects.create(name='Later Department', code='LATER')
        shadow = Programme.objects.create(
            name='ZZZ Later Programme', department=dept, award_type='DIPLOMA',
            legacy_firestore_id=str(programme.pk), duration_years=4,
        )
        programme.name = str(shadow.pk)
        programme.save(update_fields=['name'])
        promotion = PromotionService()
        before = self.wp3_snapshot()
        self.assertEqual(resolve_programme_for_student(StudentProfile(program=programme.name)).pk, shadow.pk)
        self.assertEqual(promotion._programme_duration_cache()[str(programme.pk)], shadow.duration_years)
        response = self.post_import('CURRENT_STUDENT', self.score_csv([self.wp3_row()]))
        self.wp3_assert_rejected(response, f'programme {programme.name} (id {programme.pk}) cannot be stored unambiguously')
        self.assertEqual(self.wp3_snapshot(), before)

    def test_wp3_same_duration_shadow_accepts_canonical_identity(self):
        programme, _ = self.create_programme_course()
        programme.legacy_firestore_id = 'RGN'
        programme.save(update_fields=['legacy_firestore_id'])
        dept = Department.objects.create(name='Later Department', code='LATER')
        shadow = Programme.objects.create(
            name='ZZZ Later Programme', department=dept, award_type='DIPLOMA',
            legacy_firestore_id=str(programme.pk), duration_years=programme.duration_years,
        )
        programme.name = str(shadow.pk)
        programme.save(update_fields=['name'])
        response = self.post_import('CURRENT_STUDENT', self.score_csv([self.wp3_row()]))
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data['created'], 1)
        profile = StudentProfile.objects.get(student_id='WP3')
        self.assertEqual(resolve_programme_for_student(profile).pk, programme.pk)

    def test_wp3_later_programme_conflict_rejects_in_both_row_orders(self):
        first, _ = self.create_programme_course()
        dept = Department.objects.create(name='Other Department', code='OTHER')
        second = Programme.objects.create(name='Other Diploma', department=dept, award_type='DIPLOMA')
        course = Course.objects.create(code='NUR102', title='Other Course', department='OTHER')
        ProgrammeCourse.objects.create(programme=second, course=course, level_id=200, semester_number=1)
        for student_id, entries in (
            ('BATCHPQ', [(first, 'NUR101'), (second, 'NUR102')]),
            ('BATCHQP', [(second, 'NUR102'), (first, 'NUR101')]),
        ):
            with self.subTest(student=student_id):
                response = self.post_import('CURRENT_STUDENT', self.score_csv([
                    self.wp3_row(student_id, programme=str(programme.pk), course=code)
                    for programme, code in entries
                ]))
                self.assertEqual(response.status_code, 200, response.content)
                self.assertEqual(response.data['created'], 1)
                self.assertEqual(response.data['errors'][0]['row'], 3)
                self.assertIn('in an earlier row', response.data['errors'][0]['message'])
                expected, code = entries[0]
                self.wp3_assert_canonical_programme(student_id, expected, expected.name)
                result = AcademicResult.objects.get(student__student_id=student_id)
                self.assertEqual(result.course_code, code)
                self.assertEqual(CourseOffering.objects.get(pk=result.mount_id).programme_id, str(expected.pk))

    def test_wp3_unique_aliases_and_casefolded_duplicate_aliases_for_same_pk_resolve(self):
        programme, _ = self.create_programme_course()
        for number, alias in enumerate(('rgn', programme.name.lower(), str(programme.pk))):
            response = self.post_validate('CURRENT_STUDENT', self.score_csv([
                self.wp3_row(f'ALIAS{number}', programme=alias),
            ]))
            self.assertEqual(response.status_code, 200, response.content)
            self.assertEqual(response.data['valid_rows'], 1)
            self.assertEqual(response.data['errors'], [])
        programme.name = 'RGN'
        programme.legacy_firestore_id = 'rgn'
        programme.save(update_fields=['name', 'legacy_firestore_id'])
        response = self.post_validate('CURRENT_STUDENT', self.score_csv([self.wp3_row(programme=' RgN ')]))
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data['valid_rows'], 1)
        self.assertEqual(response.data['errors'], [])

    def test_wp3_blank_unresolved_and_ambiguous_stored_programmes_remain_intact(self):
        programme, _ = self.create_programme_course()
        Programme.objects.create(name='Other Programme', department=programme.department, award_type='DIPLOMA')
        for number, stored in enumerate(('', 'missing', 'RGN')):
            student = self.wp3_existing_student(f'KEEP{number}', stored)
            response = self.post_import('CURRENT_STUDENT', self.score_csv([
                self.wp3_row(student.student_id, programme=str(programme.pk)),
            ]))
            self.assertEqual(response.status_code, 200, response.content)
            self.assertEqual(response.data['created'], 1)
            student.refresh_from_db()
            self.assertEqual(student.program, stored)

    def test_wp3_duplicate_names_can_be_selected_by_unambiguous_id(self):
        programme, course = self.create_programme_course()
        other = Programme.objects.create(
            name=programme.name, department=programme.department, award_type='DIPLOMA',
        )
        ProgrammeCourse.objects.create(programme=other, course=course, level_id=200, semester_number=1)
        response = self.post_import('CURRENT_STUDENT', self.score_csv([
            self.wp3_row(programme=str(other.pk)),
        ]))
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data['created'], 1)
        result = AcademicResult.objects.get(student__student_id='WP3')
        self.assertEqual(CourseOffering.objects.get(pk=result.mount_id).programme_id, str(other.pk))

    def test_wp3_infinity_and_boundary_safeguards(self):
        self.create_programme_course(credits=0)
        for value in ('inf', '-inf'):
            for fields in ({'credits': value}, {'score': value}):
                response = self.post_validate('ALUMNI_WITH_SCORES', self.score_csv([self.wp3_row(**fields)]))
                self.assertEqual(response.status_code, 200, response.content)
                self.assertEqual(response.data['rejected_rows'], 1)
        for mode, student_id, credits, score in (
            ('CURRENT_STUDENT', 'ZEROCAT', '0', '100'),
            ('ALUMNI_WITH_SCORES', 'ZEROALUM', '0', '0'),
            ('ALUMNI_WITH_SCORES', 'SIXTY', '60', '100'),
        ):
            response = self.post_import(mode, self.score_csv([
                self.wp3_row(student_id, credits=credits, score=score),
            ]))
            self.assertEqual(response.status_code, 200, response.content)
            self.assertEqual(response.data['created'], 1)
            result = AcademicResult.objects.get(student__student_id=student_id)
            self.assertEqual(result.score, int(score))
            self.assertIsNone(result.exam_score)
            self.assertTrue(result.historical_total_score_only)
            if mode == 'ALUMNI_WITH_SCORES':
                self.assertEqual(result.historical_credit_hours, Decimal(credits))

    def test_wp3_service_only_ignores_level_and_year_and_preserves_free_text(self):
        response = self.post_import('ALUMNI_SERVICE_ONLY', (
            'Student ID,Student Name,Email,Programme Code,Level,Current Programme Year\n'
            'ONLY,Service Alumni,,Retired Diploma,abc,999'
        ))
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data['errors'], [])
        profile = StudentProfile.objects.get(student_id='ONLY')
        self.assertEqual((profile.program, profile.level, profile.current_programme_year), ('Retired Diploma', 400, 4))
        self.assertFalse(AcademicResult.objects.filter(student=profile).exists())

    def test_wp3_validate_import_parity_and_independent_valid_sibling(self):
        self.create_programme_course()
        before = self.wp3_snapshot()
        content = self.score_csv([self.wp3_row('REJECTED', course='UNMAPPED'), self.wp3_row('VALID')])
        validation = self.post_validate('CURRENT_STUDENT', content)
        self.assertEqual(validation.status_code, 200, validation.content)
        self.assertEqual(validation.data['rejected_rows'], 1)
        self.assertEqual(self.wp3_snapshot(), before)
        imported = self.post_import('CURRENT_STUDENT', content)
        self.assertEqual(imported.status_code, 200, imported.content)
        self.assertEqual(imported.data['errors'], validation.data['errors'])
        self.assertEqual(imported.data['created'], 1)
        self.assertEqual(imported.data['offerings_created'], 1)
        self.assertEqual(imported.data['registrations_created'], 1)
        self.assertEqual(list(AcademicResult.objects.values_list('student__student_id', flat=True)), ['VALID'])
        self.assertEqual(list(CourseRegistration.objects.values_list('student__student_id', flat=True)), ['VALID'])
        self.assertFalse(User.objects.filter(username='REJECTED').exists())
        self.assertFalse(StudentProfile.objects.filter(student_id='REJECTED').exists())

    def test_wp3_numeric_name_that_resolves_to_another_programme_uses_id(self):
        programme, _ = self.create_programme_course()
        dept = Department.objects.create(name='Other Department', code='OTHER')
        other = Programme.objects.create(name='Other Diploma', department=dept, award_type='DIPLOMA')
        programme.name = str(other.pk)
        programme.save(update_fields=['name'])
        self.assertEqual(resolve_programme_for_student(StudentProfile(program=programme.name)).pk, other.pk)
        response = self.post_import('CURRENT_STUDENT', self.score_csv([self.wp3_row()]))
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data['created'], 1)
        self.wp3_assert_canonical_programme('WP3', programme, str(programme.pk))

    def test_wp3_programme_name_too_long_for_profile_uses_id(self):
        programme, _ = self.create_programme_course()
        programme.name = 'N' * 101
        programme.save(update_fields=['name'])
        self.assertEqual(resolve_programme_for_student(StudentProfile(program=programme.name)).pk, programme.pk)
        response = self.post_import('CURRENT_STUDENT', self.score_csv([self.wp3_row()]))
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data['created'], 1)
        self.wp3_assert_canonical_programme('WP3', programme, str(programme.pk))

    def test_wp3_existing_department_alias_is_resolved_and_preserved(self):
        programme, course = self.create_programme_course()
        dept = Department.objects.create(name='Other Department', code='OTHER')
        other = Programme.objects.create(name='Other Diploma', department=dept, award_type='DIPLOMA')
        other_course = Course.objects.create(code='NUR102', title='Other Course', department='OTHER')
        ProgrammeCourse.objects.create(programme=other, course=other_course, level_id=200, semester_number=1)
        student = self.wp3_existing_student('OLDALIAS', 'RGN')
        response = self.post_import('CURRENT_STUDENT', self.score_csv([
            self.wp3_row(student.student_id, programme=str(programme.pk), course=course.code),
        ]))
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data['created'], 1)
        student.refresh_from_db()
        self.assertEqual(student.program, 'RGN')

        before = self.wp3_snapshot()
        response = self.post_import('CURRENT_STUDENT', self.score_csv([
            self.wp3_row(student.student_id, programme='OTHER', course=other_course.code),
        ]))
        self.wp3_assert_rejected(response, f"does not match the student's programme {programme.name}")
        self.assertEqual(self.wp3_snapshot(), before)
        student.refresh_from_db()
        self.assertEqual((student.program, student.level, student.current_programme_year), ('RGN', 200, 2))

    def test_wp3_checks_storage_once_per_programme_per_request(self):
        programme, course = self.create_programme_course()
        content = self.score_csv([
            self.wp3_row('CACHE1', course=course.code),
            self.wp3_row('CACHE2', course=course.code, programme=str(programme.pk)),
        ])
        with patch.object(PromotionService, '_duration_for', side_effect=PromotionService()._duration_for) as duration:
            validation = self.post_validate('CURRENT_STUDENT', content)
            self.assertEqual(validation.data['valid_rows'], 2)
            self.assertEqual(duration.call_count, 1)
        with patch.object(PromotionService, '_duration_for', side_effect=PromotionService()._duration_for) as duration:
            imported = self.post_import('CURRENT_STUDENT', content)
            self.assertEqual(imported.data['created'], 2)
            self.assertEqual(duration.call_count, 1)

    def test_wp3_historical_validate_and_import_remain_admin_only(self):
        content = self.score_csv([self.wp3_row()])
        for role in ('HOD', 'Registrar', 'Tutor'):
            with self.subTest(role=role):
                user = User.objects.create_user(username=f'wp3_{role}')
                user.groups.add(Group.objects.get_or_create(name=role)[0])
                self.client.force_authenticate(user)
                self.assertEqual(self.post_validate('CURRENT_STUDENT', content).status_code, 403)
                self.assertEqual(self.post_import('CURRENT_STUDENT', content).status_code, 403)

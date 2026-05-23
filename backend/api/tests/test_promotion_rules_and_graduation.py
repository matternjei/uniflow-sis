from decimal import Decimal

from django.contrib.auth.models import Group, User
from django.test import TestCase
from rest_framework.test import APIClient

from api.models import (
    AcademicResult,
    AcademicSession,
    ClearanceRecord,
    Course,
    CourseOffering,
    CourseRegistration,
    Department,
    GraduationRecord,
    Hold,
    Programme,
    PromotionRuleConfig,
    StudentProfile,
)
from api.services.promotion_rules import get_resolved_promotion_rules


def _admin_user():
    user = User.objects.create_user(username='rules-admin', password='x')
    group, _ = Group.objects.get_or_create(name='Admin')
    user.groups.add(group)
    return user


def _student(student_id, programme, cgpa=2.5):
    user = User.objects.create_user(username=f'{student_id.lower()}-uid', password='x')
    return StudentProfile.objects.create(
        user=user,
        firebase_uid=user.username,
        student_id=student_id,
        program=str(programme.id),
        department=programme.department.name,
        current_programme_year=programme.duration_years,
        level=programme.duration_years * 100,
        cgpa=cgpa,
        status='Active',
        academic_standing='GOOD_STANDING',
    )


class PromotionRuleResolutionTests(TestCase):
    def setUp(self):
        self.department = Department.objects.create(name='Nursing', code='NUR')
        self.programme = Programme.objects.create(
            name='Diploma Nursing',
            award_type='DIPLOMA',
            duration_years=3,
            department=self.department,
            min_cgpa_for_graduation=1.8,
        )
        self.session = AcademicSession.objects.create(start_year=2026, label='2026/2027')

    def test_resolution_merges_system_programme_and_session_overrides(self):
        PromotionRuleConfig.objects.filter(scope='SYSTEM').update(
            cgpa_withdrawal=Decimal('1.00'),
            cgpa_repeat=Decimal('1.50'),
            cgpa_promotion=Decimal('1.50'),
            cgpa_graduation=Decimal('1.50'),
            failed_courses_repeat=3,
            failed_courses_withdrawal=3,
            carry_forward_limit=2,
            attendance_days_limit=21,
        )
        PromotionRuleConfig.objects.create(
            scope='PROGRAMME',
            programme=self.programme,
            cgpa_promotion=Decimal('1.70'),
            cgpa_graduation=Decimal('2.00'),
        )
        PromotionRuleConfig.objects.create(
            scope='SESSION',
            programme=self.programme,
            academic_session=self.session,
            carry_forward_limit=1,
        )

        rules = get_resolved_promotion_rules(self.programme, self.session)

        self.assertEqual(rules['cgpa_withdrawal'], Decimal('1.00'))
        self.assertEqual(rules['cgpa_promotion'], Decimal('1.70'))
        self.assertEqual(rules['cgpa_graduation'], Decimal('2.00'))
        self.assertEqual(rules['carry_forward_limit'], 1)
        self.assertEqual(rules['attendance_days_limit'], 21)

    def test_graduation_cgpa_falls_back_to_programme_field_when_config_null(self):
        PromotionRuleConfig.objects.filter(scope='SYSTEM').update(cgpa_graduation=None)
        rules = get_resolved_promotion_rules(self.programme, self.session)
        self.assertEqual(rules['cgpa_graduation'], Decimal('1.8'))


class PromotionRuleApiTests(TestCase):
    def setUp(self):
        self.admin = _admin_user()
        self.client = APIClient()

    def test_promotion_rules_are_admin_only_and_system_row_cannot_be_deleted(self):
        regular = User.objects.create_user(username='regular-user', password='x')
        self.client.force_authenticate(user=regular)
        response = self.client.get('/api/v1/promotion-rules/')
        self.assertEqual(response.status_code, 403)

        self.client.force_authenticate(user=self.admin)
        response = self.client.get('/api/v1/promotion-rules/')
        self.assertEqual(response.status_code, 200)
        system = PromotionRuleConfig.objects.get(scope='SYSTEM')
        response = self.client.delete(f'/api/v1/promotion-rules/{system.id}/')
        self.assertEqual(response.status_code, 400)


class GraduationRuleTests(TestCase):
    def setUp(self):
        self.admin = _admin_user()
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)
        self.department = Department.objects.create(name='Midwifery', code='MID')
        self.programme = Programme.objects.create(
            name='BSc Midwifery',
            award_type='BSC',
            duration_years=4,
            department=self.department,
            min_cgpa_for_graduation=1.5,
        )
        self.session = AcademicSession.objects.create(start_year=2026, label='2026/2027')
        self.course = Course.objects.create(code='MID401', title='Advanced Midwifery', credits=3, department='Midwifery')
        self.offering = CourseOffering.objects.create(
            course=self.course,
            semester='1',
            year=2026,
            level=400,
            programme_id=str(self.programme.id),
        )

    def _make_graduation_ready_student(self, student_id, cgpa=2.5):
        student = _student(student_id, self.programme, cgpa=cgpa)
        ClearanceRecord.objects.create(
            student=student,
            student_name=student.user.get_full_name() or student.student_id,
            is_fully_cleared=True,
        )
        CourseRegistration.objects.create(student=student, offering=self.offering)
        AcademicResult.objects.create(
            student=student,
            course_code=self.course.code,
            score=70,
            exam_score=70,
            grade='B',
            status='PUBLISHED',
            semester_id='2026_2027_1',
            mount_id=str(self.offering.id),
        )
        return student

    def test_graduation_blocks_registered_course_without_published_pass(self):
        student = _student('GR001', self.programme, cgpa=2.5)
        ClearanceRecord.objects.create(student=student, student_name='Graduate One', is_fully_cleared=True)
        CourseRegistration.objects.create(student=student, offering=self.offering)

        response = self.client.post('/api/v1/graduation-records/graduate/', {'student': student.id}, format='json')

        self.assertEqual(response.status_code, 400)
        self.assertIn('unresolved registered courses', response.json()['detail'])
        self.assertIn('MID401', response.json()['detail'])

    def test_graduation_uses_configured_cgpa_message_after_courses_passed(self):
        student = _student('GR002', self.programme, cgpa=1.8)
        ClearanceRecord.objects.create(student=student, student_name='Graduate Two', is_fully_cleared=True)
        CourseRegistration.objects.create(student=student, offering=self.offering)
        AcademicResult.objects.create(
            student=student,
            course_code='MID401',
            score=70,
            exam_score=70,
            grade='B',
            status='PUBLISHED',
            semester_id='2026_2027_1',
            mount_id=str(self.offering.id),
        )
        StudentProfile.objects.filter(pk=student.pk).update(cgpa=1.8)
        PromotionRuleConfig.objects.create(
            scope='PROGRAMME',
            programme=self.programme,
            cgpa_graduation=Decimal('2.00'),
        )

        response = self.client.post('/api/v1/graduation-records/graduate/', {'student': student.id}, format='json')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json()['detail'],
            'Student CGPA (1.8) is below the programme minimum for graduation (2.0).',
        )

    def test_graduation_blocks_uncleared_carry_forward_course(self):
        student = _student('GR003', self.programme, cgpa=2.5)
        ClearanceRecord.objects.create(student=student, student_name='Graduate Three', is_fully_cleared=True)
        CourseRegistration.objects.create(student=student, offering=self.offering)
        AcademicResult.objects.create(
            student=student,
            course_code='MID401',
            score=70,
            exam_score=70,
            grade='B',
            status='PUBLISHED',
            semester_id='2026_2027_1',
            mount_id=str(self.offering.id),
        )
        AcademicResult.objects.create(
            student=student,
            course_code='MID301',
            score=45,
            exam_score=45,
            grade='E',
            status='PUBLISHED',
            semester_id='2025_2026_1',
            is_carried_forward=True,
        )

        response = self.client.post('/api/v1/graduation-records/graduate/', {'student': student.id}, format='json')

        self.assertEqual(response.status_code, 400)
        self.assertIn('uncleared carry-forward courses', response.json()['detail'])
        self.assertIn('MID301', response.json()['detail'])

    def test_bulk_graduation_dry_run_creates_no_records(self):
        eligible = self._make_graduation_ready_student('GRB001')
        blocked = _student('GRB002', self.programme, cgpa=2.5)

        response = self.client.post(
            '/api/v1/graduation-records/bulk-graduate/',
            {'academic_session_id': self.session.id, 'dry_run': True},
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertTrue(payload['dryRun'])
        self.assertEqual(payload['eligibleCount'], 1)
        self.assertEqual(payload['previewEligibleCount'], 1)
        self.assertEqual(payload['graduatedCount'], 0)
        self.assertEqual(payload['eligible'][0]['studentPk'], eligible.pk)
        self.assertEqual(payload['skipped'][0]['studentId'], blocked.student_id)
        self.assertFalse(GraduationRecord.objects.exists())

    def test_bulk_graduation_confirm_graduates_preview_students(self):
        first = self._make_graduation_ready_student('GRB003', cgpa=2.7)
        second = self._make_graduation_ready_student('GRB004', cgpa=3.1)

        response = self.client.post(
            '/api/v1/graduation-records/bulk-graduate/',
            {
                'academic_session_id': self.session.id,
                'dry_run': False,
                'preview_student_ids': [first.pk, second.pk],
            },
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertFalse(payload['dryRun'])
        self.assertEqual(payload['previewEligibleCount'], 2)
        self.assertEqual(payload['graduatedCount'], 2)
        self.assertEqual(payload['skippedCount'], 0)
        self.assertEqual(GraduationRecord.objects.count(), 2)
        first.refresh_from_db()
        second.refresh_from_db()
        self.assertEqual(first.status, 'Alumni')
        self.assertEqual(second.academic_standing, 'GRADUATED')

    def test_bulk_graduation_confirm_skips_already_graduated_without_duplicate(self):
        student = self._make_graduation_ready_student('GRB005')
        GraduationRecord.objects.create(
            student=student,
            student_name='Existing Graduate',
            cgpa=student.cgpa,
            award='Credit',
            program_name=student.program,
            graduation_year=2026,
            graduated_by='admin',
        )

        response = self.client.post(
            '/api/v1/graduation-records/bulk-graduate/',
            {
                'academic_session_id': self.session.id,
                'dry_run': False,
                'preview_student_ids': [student.pk],
            },
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['graduatedCount'], 0)
        self.assertEqual(payload['skippedCount'], 1)
        self.assertEqual(payload['skipped'][0]['reason'], 'Student already graduated.')
        self.assertEqual(GraduationRecord.objects.filter(student=student).count(), 1)

    def test_bulk_graduation_confirm_rechecks_stale_preview(self):
        student = self._make_graduation_ready_student('GRB006')
        Hold.objects.create(
            student=student,
            student_name='Graduate Blocked',
            type='ACADEMIC',
            reason='Late academic hold',
            blocked_actions=['GRADUATION'],
            placed_by=self.admin,
            placed_by_name='Admin',
        )

        response = self.client.post(
            '/api/v1/graduation-records/bulk-graduate/',
            {
                'academic_session_id': self.session.id,
                'dry_run': False,
                'preview_student_ids': [student.pk],
            },
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['graduatedCount'], 0)
        self.assertEqual(payload['skippedCount'], 1)
        self.assertIn('No longer eligible since preview', payload['skipped'][0]['reason'])
        self.assertFalse(GraduationRecord.objects.filter(student=student).exists())

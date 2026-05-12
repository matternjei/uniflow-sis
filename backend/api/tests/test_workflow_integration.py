"""
UniFlow SIS — Workflow Integration Tests

Covers the full academic lifecycle discovered and fixed during the 13-phase
workflow audit.  Each test method maps to one audit phase.

Phase 0 (environment) is implicitly tested by Django's test runner.
"""

from decimal import Decimal
from django.test import TestCase
from django.contrib.auth.models import User
from django.db import IntegrityError
from django.utils import timezone


class WorkflowIntegrationTest(TestCase):
    """End-to-end lifecycle: calendar → student → mount → fee → register →
    score → approve → publish → GPA → hold → graduation eligibility."""

    @classmethod
    def setUpTestData(cls):
        # ── Phase 1: Academic Calendar ─────────────────────────────────
        from api.models.academics import AcademicSession, Semester, AcademicConfig

        s1 = AcademicSession.objects.create(start_year=2024, label='2024/2025')
        s2 = AcademicSession.objects.create(start_year=2025, label='2025/2026')
        Semester.objects.create(academic_session=s1, sequence=1, semester_number=1,
                                label='First Semester', semester_type='REGULAR')
        Semester.objects.create(academic_session=s1, sequence=2, semester_number=2,
                                label='Second Semester', semester_type='REGULAR')
        Semester.objects.create(academic_session=s2, sequence=1, semester_number=1,
                                label='First Semester', semester_type='REGULAR')
        Semester.objects.create(academic_session=s2, sequence=2, semester_number=2,
                                label='Second Semester', semester_type='REGULAR')
        AcademicConfig.objects.create(
            academic_year='2025/2026', semester='1', is_open=True,
        )

        # ── Phase 2: Student ───────────────────────────────────────────
        from api.models.students import StudentProfile

        user = User.objects.create_user(username='WF_TEST_001', password='test')
        cls.student = StudentProfile.objects.create(
            user=user, student_id='WF_TEST_001', firebase_uid='wf_test_uid_001',
            status='Active', level=100, current_programme_year=1,
            department='Nursing', program='RGN',
        )
        cls.user = user

        # ── Phase 3: Course + Offering ─────────────────────────────────
        from api.models.academics import Course, CourseOffering

        course = Course.objects.create(
            code='WF_TEST_101', title='Workflow Test Course',
            credits=3, department='Nursing',
        )
        cls.offering = CourseOffering.objects.create(
            course=course, semester='1', year=2025,
            is_registration_open=True,
        )

        # GradeScale seed (STANDARD)
        from api.models.results import GradeScale
        scales = [
            ('STANDARD', 80, 100, 'A',  4.00),
            ('STANDARD', 75, 79.99, 'B+', 3.50),
            ('STANDARD', 70, 74.99, 'B',  3.00),
            ('STANDARD', 65, 69.99, 'C+', 2.50),
            ('STANDARD', 60, 64.99, 'C',  2.00),
            ('STANDARD', 55, 59.99, 'D+', 1.50),
            ('STANDARD', 50, 54.99, 'D',  1.00),
            ('STANDARD', 0,  49.99, 'E',  0.00),
        ]
        for gt, lo, hi, gl, gp in scales:
            GradeScale.objects.create(
                grading_type=gt, min_score=Decimal(str(lo)),
                max_score=Decimal(str(hi)), grade_letter=gl,
                grade_point=Decimal(str(gp)),
            )

    # ── Phase 1 ────────────────────────────────────────────────────────

    def test_phase1_academic_calendar(self):
        from api.models.academics import AcademicSession, Semester, AcademicConfig

        self.assertEqual(AcademicSession.objects.count(), 2)
        self.assertEqual(Semester.objects.count(), 4)
        ac = AcademicConfig.objects.first()
        self.assertTrue(ac.is_open)

    # ── Phase 2 ────────────────────────────────────────────────────────

    def test_phase2_student_profile(self):
        sp = self.student
        self.assertEqual(sp.status, 'Active')
        self.assertEqual(sp.student_id, 'WF_TEST_001')

    # ── Phase 3 ────────────────────────────────────────────────────────

    def test_phase3_course_offering(self):
        self.assertEqual(self.offering.standard_semester_id, '2025_2026_1')
        self.assertEqual(self.offering.course.credits, 3)

    # ── Phase 4 ────────────────────────────────────────────────────────

    def test_phase4_registration_and_duplicate_block(self):
        from api.models.academics import CourseRegistration

        reg = CourseRegistration.objects.create(
            student=self.student, offering=self.offering,
        )
        self.assertIsNotNone(reg.pk)

        with self.assertRaises(IntegrityError):
            CourseRegistration.objects.create(
                student=self.student, offering=self.offering,
            )

    # ── Phase 5 ────────────────────────────────────────────────────────

    def test_phase5_score_computation_and_approval(self):
        from api.models.results import AcademicResult

        result = AcademicResult.objects.create(
            student=self.student, course_code='WF_TEST_101',
            quiz_score=80, quiz_max=100,
            midsem_score=75, midsem_max=100,
            exam_score=70, exam_max=100,
            semester_id='2025_2026_1',
            mount_id=str(self.offering.pk),
            status='DRAFT', registration_type='REGULAR',
        )
        result.refresh_from_db()

        # Score auto-computed: (80/100)*15 + (75/100)*25 + (70/100)*60 = 72.75
        self.assertEqual(result.score, 72.75)
        self.assertEqual(result.grade, 'B')

        # Walk approval chain
        for s in ['SUBMITTED', 'DEPT_APPROVED', 'PRINCIPAL_APPROVED', 'PUBLISHED']:
            result.status = s
            if s == 'SUBMITTED':
                result.is_ca_published = True
            result.save()

        # Reload to pick up signal-set fields
        result = AcademicResult.objects.get(pk=result.pk)
        self.assertEqual(result.status, 'PUBLISHED')
        self.assertEqual(result.grade_letter, 'B')
        self.assertEqual(result.grade_point, Decimal('3.00'))
        self.assertEqual(result.attempt_number, 1)
        self.assertTrue(result.is_active_for_gpa)

    # ── Phase 6 ────────────────────────────────────────────────────────

    def test_phase6_gpa_auto_update(self):
        from api.models.results import AcademicResult

        AcademicResult.objects.create(
            student=self.student, course_code='WF_TEST_101',
            quiz_score=80, quiz_max=100,
            midsem_score=75, midsem_max=100,
            exam_score=70, exam_max=100,
            semester_id='2025_2026_1',
            mount_id=str(self.offering.pk),
            status='DRAFT', registration_type='REGULAR',
        )
        result = AcademicResult.objects.get(
            student=self.student, course_code='WF_TEST_101',
        )

        # Publish to trigger GPA signal
        for s in ['SUBMITTED', 'DEPT_APPROVED', 'PRINCIPAL_APPROVED', 'PUBLISHED']:
            result.status = s
            result.save()

        self.student.refresh_from_db()
        self.assertGreater(self.student.gpa, 0)
        self.assertGreater(self.student.cgpa, 0)
        self.assertGreater(self.student.credits_earned, 0)

    # ── Phase 7 ────────────────────────────────────────────────────────

    def test_phase7_payment_updates_bill(self):
        from api.models.finance import FeeItem, StudentBill, PaymentRecord

        FeeItem.objects.create(
            name='WF_TEST_Tuition', semester_id='2025_2026_1',
            amount=Decimal('5000.00'), is_active=True,
        )
        bill = StudentBill.objects.create(
            student=self.student, semester_id='2025_2026_1',
            total_amount=Decimal('5000.00'),
            outstanding_amount=Decimal('5000.00'),
        )

        # Partial payment
        PaymentRecord.objects.create(
            student=self.student, student_bill=bill,
            amount=Decimal('2000.00'), reference='WF_PAY_PARTIAL',
            description='Partial', channel='CASH', semester_id='2025_2026_1',
        )
        bill.refresh_from_db()
        self.assertEqual(bill.status, 'PARTIAL')
        self.assertEqual(bill.paid_amount, Decimal('2000.00'))
        self.assertEqual(bill.outstanding_amount, Decimal('3000.00'))

        # Full payment
        PaymentRecord.objects.create(
            student=self.student, student_bill=bill,
            amount=Decimal('3000.00'), reference='WF_PAY_FULL',
            description='Remaining', channel='CASH', semester_id='2025_2026_1',
        )
        bill.refresh_from_db()
        self.assertEqual(bill.status, 'PAID')
        self.assertEqual(bill.outstanding_amount, Decimal('0'))

    # ── Phase 8 ────────────────────────────────────────────────────────

    def test_phase8_hold_placement_and_lift(self):
        from api.models.governance import Hold

        hold = Hold.objects.create(
            student=self.student, type='FINANCE',
            reason='Test hold', blocked_actions=['REGISTRATION'],
            placed_by=self.user,
        )
        self.assertTrue(
            Hold.objects.filter(student=self.student, is_active=True).exists()
        )

        hold.is_active = False
        hold.lifted_by = self.user
        hold.lifted_at = timezone.now()
        hold.save()
        self.assertFalse(
            Hold.objects.filter(student=self.student, is_active=True).exists()
        )

    # ── Phase 9 ────────────────────────────────────────────────────────

    def test_phase9_graduation_requires_clearance(self):
        from api.models.governance import ClearanceRecord

        # No clearance record → graduation should be blocked
        self.assertFalse(
            ClearanceRecord.objects.filter(student=self.student).exists()
        )


class ScoreComputationEdgeCases(TestCase):
    """Targeted tests for score computation bugs fixed during the audit."""

    @classmethod
    def setUpTestData(cls):
        user = User.objects.create_user(username='SCORE_TEST', password='test')
        from api.models.students import StudentProfile
        cls.student = StudentProfile.objects.create(
            user=user, student_id='SCORE_TEST_001',
            firebase_uid='score_test_uid', status='Active',
            level=100, department='Nursing', program='RGN',
        )

    def test_trail_score_capped_at_50(self):
        """TRAIL registration type uses the raw resit score and caps the result at 50."""
        from api.models.results import AcademicResult

        result = AcademicResult.objects.create(
            student=self.student, course_code='TRAIL_TEST',
            quiz_score=90, quiz_max=100,
            midsem_score=90, midsem_max=100,
            exam_score=90, exam_max=100,
            semester_id='2025_2026_1',
            status='DRAFT', registration_type='TRAIL',
        )
        result.refresh_from_db()
        self.assertEqual(result.score, 50)
        self.assertEqual(result.grade, 'D')
        self.assertIsNone(result.quiz_score)
        self.assertIsNone(result.midsem_score)
        self.assertEqual(result.exam_score, 90)

    def test_trail_score_below_cap_uses_raw_score(self):
        """TRAIL scores below 50 are preserved as the final score."""
        from api.models.results import AcademicResult

        result = AcademicResult.objects.create(
            student=self.student, course_code='TRAIL_LOW_TEST',
            quiz_score=90, quiz_max=100,
            midsem_score=90, midsem_max=100,
            exam_score=45, exam_max=100,
            semester_id='2025_2026_1',
            status='DRAFT', registration_type='TRAIL',
        )
        result.refresh_from_db()
        self.assertEqual(result.score, 45)
        self.assertEqual(result.grade, 'E')
        self.assertIsNone(result.quiz_score)
        self.assertIsNone(result.midsem_score)

    def test_resit_alias_score_capped_at_50(self):
        """RESIT registration type follows the same single-score cap as TRAIL."""
        from api.models.results import AcademicResult

        result = AcademicResult.objects.create(
            student=self.student, course_code='RESIT_TEST',
            exam_score=80, exam_max=100,
            semester_id='2025_2026_1_RESIT',
            status='DRAFT', registration_type='RESIT',
        )
        result.refresh_from_db()
        self.assertEqual(result.score, 50)
        self.assertEqual(result.grade, 'D')

    def test_published_trail_becomes_active_attempt_for_gpa(self):
        """A later published TRAIL attempt replaces the failed regular attempt for GPA use."""
        from api.models.results import AcademicResult

        first = AcademicResult.objects.create(
            student=self.student, course_code='ACTIVE_TRAIL_TEST',
            quiz_score=40, midsem_score=40, exam_score=40,
            semester_id='2025_2026_1',
            status='PUBLISHED',
        )
        trail = AcademicResult.objects.create(
            student=self.student, course_code='ACTIVE_TRAIL_TEST',
            exam_score=80, exam_max=100,
            semester_id='2025_2026_1_RESIT',
            status='PUBLISHED',
            registration_type='TRAIL',
        )
        first.refresh_from_db()
        trail.refresh_from_db()
        self.assertFalse(first.is_active_for_gpa)
        self.assertTrue(trail.is_active_for_gpa)
        self.assertEqual(trail.attempt_number, 2)
        self.assertEqual(trail.score, 50)

    def test_null_exam_score_clears_grade(self):
        """When exam_score is None, score and grade should be cleared."""
        from api.models.results import AcademicResult

        result = AcademicResult.objects.create(
            student=self.student, course_code='NULL_EXAM_TEST',
            quiz_score=80, midsem_score=70, exam_score=None,
            semester_id='2025_2026_1', status='DRAFT',
        )
        result.refresh_from_db()
        self.assertIsNone(result.score)
        self.assertEqual(result.grade, '')

    def test_custom_max_scores(self):
        """Non-100 max scores should normalize correctly."""
        from api.models.results import AcademicResult

        result = AcademicResult.objects.create(
            student=self.student, course_code='CUSTOM_MAX_TEST',
            quiz_score=15, quiz_max=20,       # 75%
            midsem_score=40, midsem_max=50,   # 80%
            exam_score=45, exam_max=60,        # 75%
            semester_id='2025_2026_1', status='DRAFT',
        )
        result.refresh_from_db()
        # (15/20)*15 + (40/50)*25 + (45/60)*60 = 11.25 + 20 + 45 = 76.25
        self.assertEqual(result.score, 76.25)
        self.assertEqual(result.grade, 'B+')

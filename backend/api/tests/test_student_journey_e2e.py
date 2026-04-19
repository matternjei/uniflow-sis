import pytest
from decimal import Decimal
from django.urls import reverse
from django.contrib.auth.models import User
from rest_framework.test import APIClient
from rest_framework import status
from django.utils import timezone

from api.models.academics import AcademicSession, Semester, AcademicConfig, Course, CourseOffering, CourseRegistration
from api.models.students import StudentProfile
from api.models.finance import FeeItem, StudentBill, PaymentRecord
from api.models.results import AcademicResult, GradeScale
from api.models.governance import ClearanceRecord

@pytest.fixture
def api_client():
    return APIClient()

@pytest.mark.django_db
class TestStudentJourneyE2E:
    @pytest.fixture(autouse=True)
    def setup_data(self):
        # 1. Academic Calendar
        self.session_1 = AcademicSession.objects.create(start_year=2025, label='2025/2026')
        self.sem_1 = Semester.objects.create(
            academic_session=self.session_1, sequence=1, semester_number=1,
            label='First Semester', semester_type='REGULAR'
        )
        self.sem_2 = Semester.objects.create(
            academic_session=self.session_1, sequence=2, semester_number=2,
            label='Second Semester', semester_type='REGULAR'
        )
        self.config = AcademicConfig.objects.create(
            academic_year='2025/2026', semester='1', is_open=True,
        )

        # 2. Grade Scale Seed
        scales = [
            ('STANDARD', 80, 100, 'A', 4.00),
            ('STANDARD', 75, 79.99, 'B+', 3.50),
            ('STANDARD', 70, 74.99, 'B', 3.00),
            ('STANDARD', 65, 69.99, 'C+', 2.50),
            ('STANDARD', 60, 64.99, 'C', 2.00),
            ('STANDARD', 55, 59.99, 'D+', 1.50),
            ('STANDARD', 50, 54.99, 'D', 1.00),
            ('STANDARD', 0, 49.99, 'E', 0.00),
        ]
        for gt, lo, hi, gl, gp in scales:
            GradeScale.objects.create(
                grading_type=gt, min_score=Decimal(str(lo)), max_score=Decimal(str(hi)),
                grade_letter=gl, grade_point=Decimal(str(gp)),
            )

        # 3. Users, Student Profile & Tutor
        self.student_user = User.objects.create_user(username='stu001', password='password123')
        self.student = StudentProfile.objects.create(
            user=self.student_user, student_id='STU001', firebase_uid='uid_stu001',
            status='Active', level=100, current_programme_year=1,
            department='Nursing', program='RGN', gpa=0.0, cgpa=0.0
        )

        self.tutor_user = User.objects.create_user(username='tutor001', password='password123')
        self.hod_user = User.objects.create_user(username='hod001', password='password123')
        self.admin_user = User.objects.create_superuser(username='admin001', password='password123')

        # 4. Course & Mount
        self.course = Course.objects.create(code='NUR101', title='Intro to Nursing', credits=3, department='Nursing')
        self.offering = CourseOffering.objects.create(
            course=self.course, semester='1', year=2025,
            is_registration_open=True,
        )

        # 5. Finance
        self.fee = FeeItem.objects.create(
            name='Tuition Fee 2025', semester_id='2025_2026_1',
            amount=Decimal('1500.00'), is_active=True,
        )
        self.bill = StudentBill.objects.create(
            student=self.student, semester_id='2025_2026_1',
            total_amount=Decimal('1500.00'), outstanding_amount=Decimal('1500.00'),
        )


    def test_full_journey(self, api_client):
        # --- Step 1: Student registration & Fees ---
        # Pay fees so they can register
        PaymentRecord.objects.create(
            student=self.student, student_bill=self.bill, amount=Decimal('1500.00'), 
            reference='PAY101', description='Full Payment', channel='CASH', semester_id='2025_2026_1'
        )
        self.bill.refresh_from_db()
        assert self.bill.status == 'PAID'
        assert self.bill.outstanding_amount == Decimal('0.00')

        # --- Step 2: Student registers for the course ---
        reg = CourseRegistration.objects.create(student=self.student, offering=self.offering)
        assert reg.pk is not None

        # --- Step 3: Tutor enters CA (quiz/midsem) but leaves exam_score blank ---
        result = AcademicResult.objects.create(
            student=self.student, course_code='NUR101',
            quiz_score=13, quiz_max=15,
            midsem_score=20, midsem_max=25,
            exam_score=None, # Not taken yet
            semester_id='2025_2026_1',
            mount_id=str(self.offering.pk),
            status='DRAFT', registration_type='REGULAR',
        )
        result.refresh_from_db()

        # The result score should be None or not finalized since exam_score is None.
        assert result.score is None
        assert result.grade == ''

        # --- Step 4: Tutor releases CA (Sets SUBMITTED & is_ca_published = True) ---
        result.status = 'SUBMITTED'
        result.is_ca_published = True
        result.save()
        
        # Verify from Student API View (Simulated by checking the DB state explicitly)
        result.refresh_from_db()
        assert result.is_ca_published is True
        assert result.status == 'SUBMITTED'
        assert result.score is None  # Total Grade still won't be calculated

        self.student.refresh_from_db()
        # GPA should remain untouched
        assert self.student.gpa == 0.0

        # --- Step 5: Tutor enters Exam and 3-tier Approval begins ---
        # First, add the exam score
        result.exam_score = 50
        result.exam_max = 60
        result.save()
        result.refresh_from_db()
        
        # (13/15)*15 + (20/25)*25 + (50/60)*60 = 13 + 20 + 50 = 83
        assert result.score == 83
        assert result.grade == 'A'

        # Even with the score, GPA isn't calculated because it's not PUBLISHED
        self.student.refresh_from_db()
        assert self.student.gpa == 0.0

        # DEPT/HOD APPROVAL
        result.status = 'DEPT_APPROVED'
        result.save()

        # EXAMS/PRINCIPAL APPROVAL
        result.status = 'PRINCIPAL_APPROVED'
        result.save()

        # PUBLISH (Admin)
        result.status = 'PUBLISHED'
        result.save()

        # --- Step 6: Verify after Publish ---
        result.refresh_from_db()
        assert result.is_active_for_gpa is True
        assert result.grade_letter == 'A'
        assert result.grade_point == Decimal('4.00')

        self.student.refresh_from_db()
        # GPA recalculates because result is PUBLISHED
        assert self.student.gpa > 0.0
        assert self.student.cgpa > 0.0
        assert self.student.gpa == float(Decimal('4.00'))  # Nur101 is the only course

        # --- Step 7: Another Semester Beginning ---
        # Open semantic settings for Sem 2
        self.config.semester = '2'
        self.config.save()

        offering_sem2 = CourseOffering.objects.create(
            course=self.course, semester='2', year=2025,
            is_registration_open=True,
        )

        # Verify new registration works
        reg2 = CourseRegistration.objects.create(student=self.student, offering=offering_sem2)
        assert reg2.pk is not None


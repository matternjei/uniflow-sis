"""
Unit tests for Django models — creation, validation, str methods, constraints.
"""

import pytest
from django.db import IntegrityError
from api.models import (
    StudentProfile, Course, CourseOffering, AcademicResult,
    FeeItem, StudentBill, PaymentRecord, Hold, Department,
    Programme, AuditLog, StaffProfile,
)
from .factories import (
    StudentProfileFactory, CourseFactory, CourseOfferingFactory,
    AcademicResultFactory, FeeItemFactory, StudentBillFactory,
    PaymentRecordFactory, HoldFactory, DepartmentFactory,
    ProgrammeFactory, AuditLogFactory, StaffProfileFactory,
)


# ─── StudentProfile ──────────────────────────────────────────────────────────

@pytest.mark.django_db
class TestStudentProfile:
    def test_create(self):
        student = StudentProfileFactory()
        assert student.pk is not None
        assert student.student_id.startswith('S')
        assert student.status == 'Active'
        assert student.academic_standing == 'GOOD_STANDING'

    def test_str(self):
        student = StudentProfileFactory()
        assert student.student_id in str(student)

    def test_unique_student_id(self):
        StudentProfileFactory(student_id='S9999')
        with pytest.raises(IntegrityError):
            StudentProfileFactory(student_id='S9999')

    def test_unique_firebase_uid(self):
        StudentProfileFactory(firebase_uid='uid-dup')
        with pytest.raises(IntegrityError):
            StudentProfileFactory(firebase_uid='uid-dup')

    def test_defaults(self):
        student = StudentProfileFactory()
        assert student.gpa == 0.0
        assert student.cgpa == 0.0
        assert student.credits_earned == 0
        assert student.level == 100
        assert student.is_deferred is False
        assert student.repeat_count == 0


# ─── Course ──────────────────────────────────────────────────────────────────

@pytest.mark.django_db
class TestCourse:
    def test_create(self):
        course = CourseFactory(code='HAP111', title='Human Anatomy')
        assert course.code == 'HAP111'
        assert course.credits == 3

    def test_str(self):
        course = CourseFactory(code='NUR101', title='Nursing Basics')
        assert 'NUR101' in str(course)
        assert 'Nursing Basics' in str(course)

    def test_unique_code(self):
        CourseFactory(code='DUP001')
        with pytest.raises(IntegrityError):
            CourseFactory(code='DUP001')


# ─── CourseOffering ──────────────────────────────────────────────────────────

@pytest.mark.django_db
class TestCourseOffering:
    def test_create(self):
        offering = CourseOfferingFactory(semester='2', year=2025)
        assert offering.semester == '2'
        assert offering.year == 2025
        assert offering.capacity == 60

    def test_str(self):
        offering = CourseOfferingFactory()
        s = str(offering)
        assert offering.course.code in s

    def test_unique_together(self):
        course = CourseFactory()
        CourseOfferingFactory(course=course, semester='1', year=2025)
        resit = CourseOfferingFactory(course=course, semester='1', year=2025, semester_type='RESIT')
        assert resit.semester_type == 'RESIT'
        with pytest.raises(IntegrityError):
            CourseOfferingFactory(course=course, semester='1', year=2025)


# ─── AcademicResult ──────────────────────────────────────────────────────────

@pytest.mark.django_db
class TestAcademicResult:
    def test_create(self):
        result = AcademicResultFactory(quiz_score=75, midsem_score=75, exam_score=75)
        assert result.score == 75.0
        assert result.grade == 'B+'
        assert result.status == 'DRAFT'

    def test_is_fail_property(self):
        passing = AcademicResultFactory(quiz_score=65, midsem_score=65, exam_score=65)
        failing = AcademicResultFactory(quiz_score=40, midsem_score=40, exam_score=40)
        assert passing.is_fail is False
        assert failing.is_fail is True

    def test_str(self):
        result = AcademicResultFactory(grade='A')
        s = str(result)
        assert 'A' in s
        assert result.student.student_id in s

    def test_status_choices(self):
        for status in ['DRAFT', 'SUBMITTED', 'DEPT_APPROVED', 'PUBLISHED']:
            result = AcademicResultFactory(status=status)
            assert result.status == status


# ─── FeeItem ────────────────────────────────────────────────────────────────

@pytest.mark.django_db
class TestFeeItem:
    def test_create(self):
        fee = FeeItemFactory(name='Tuition', amount=3000.00)
        assert fee.name == 'Tuition'
        assert fee.is_active is True

    def test_str(self):
        fee = FeeItemFactory(name='Exam Fee', amount=500.00, semester_id='2025_1')
        assert 'Exam Fee' in str(fee)


# ─── PaymentRecord ──────────────────────────────────────────────────────────

@pytest.mark.django_db
class TestPaymentRecord:
    def test_create(self):
        payment = PaymentRecordFactory(amount=2500.00, channel='CASH')
        assert payment.amount == 2500.00
        assert payment.channel == 'CASH'

    def test_unique_reference(self):
        PaymentRecordFactory(reference='REF-001')
        with pytest.raises(IntegrityError):
            PaymentRecordFactory(reference='REF-001')


# ─── Hold ────────────────────────────────────────────────────────────────────

@pytest.mark.django_db
class TestHold:
    def test_create(self):
        hold = HoldFactory(type='ACADEMIC', reason='Low GPA')
        assert hold.type == 'ACADEMIC'
        assert hold.is_active is True
        assert 'REGISTRATION' in hold.blocked_actions

    def test_str(self):
        hold = HoldFactory(type='FINANCE')
        assert 'FINANCE' in str(hold)
        assert 'ACTIVE' in str(hold)


# ─── Department & Programme ──────────────────────────────────────────────────

@pytest.mark.django_db
class TestDepartment:
    def test_create(self):
        dept = DepartmentFactory(name='Nursing', code='NUR')
        assert dept.code == 'NUR'

    def test_unique_code(self):
        DepartmentFactory(code='NUR')
        with pytest.raises(IntegrityError):
            DepartmentFactory(code='NUR')


@pytest.mark.django_db
class TestProgramme:
    def test_create(self):
        prog = ProgrammeFactory(name='BSc Nursing', award_type='BSC')
        assert prog.award_type == 'BSC'
        assert prog.duration_years == 3

    def test_str(self):
        prog = ProgrammeFactory(name='Diploma Nursing', award_type='DIPLOMA')
        assert 'Diploma Nursing' in str(prog)


# ─── AuditLog ────────────────────────────────────────────────────────────────

@pytest.mark.django_db
class TestAuditLog:
    def test_create(self):
        log = AuditLogFactory(action='UPDATE', entity_name='Course')
        assert log.action == 'UPDATE'
        assert log.entity_name == 'Course'

    def test_str(self):
        log = AuditLogFactory()
        assert 'CREATE' in str(log)


# ─── StaffProfile ────────────────────────────────────────────────────────────

@pytest.mark.django_db
class TestStaffProfile:
    def test_create(self):
        staff = StaffProfileFactory(role='HOD', department='Midwifery')
        assert staff.role == 'HOD'
        assert staff.department == 'Midwifery'

    def test_str(self):
        staff = StaffProfileFactory(role='TUTOR')
        assert 'TUTOR' in str(staff)

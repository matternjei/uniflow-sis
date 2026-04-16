import pytest
from decimal import Decimal
from api.models.results import GradeScale, AcademicResult
from api.models.academics import Course, CourseOffering
from api.models.students import StudentProfile
from django.contrib.auth.models import User
from api.grade_service import compute_grade, compute_semester_gpa, compute_cgpa_at_semester

@pytest.mark.django_db
def test_compute_grade_standard():
    assert compute_grade(Decimal('72.00'), 'STANDARD') == ('B', Decimal('3.00'))
    assert compute_grade(Decimal('80.00'), 'STANDARD') == ('A', Decimal('4.00'))
    assert compute_grade(Decimal('79.99'), 'STANDARD') == ('B+', Decimal('3.50'))
    assert compute_grade(Decimal('40.00'), 'STANDARD') == ('E', Decimal('0.00'))

@pytest.mark.django_db
def test_compute_grade_vacation():
    assert compute_grade(Decimal('72.00'), 'VACATION_PRACTICAL') == ('B', Decimal('3.00'))
    assert compute_grade(Decimal('64.99'), 'VACATION_PRACTICAL') == ('D', Decimal('1.00'))

@pytest.mark.django_db
def test_compute_grade_patient():
    assert compute_grade(Decimal('90.00'), 'PATIENT_FAMILY_CARE') == ('A', Decimal('4.00'))
    assert compute_grade(Decimal('74.99'), 'PATIENT_FAMILY_CARE') == ('B', Decimal('3.00'))

class MockResult:
    def __init__(self, course_code, gp, active=True, credits=3):
        self.course_code = course_code
        self.grade_point = gp
        self.is_active_for_gpa = active
        self.credit_units = credits

@pytest.mark.django_db
def test_compute_semester_gpa():
    r1 = MockResult('NUR101', Decimal('3.50'), credits=3)
    r2 = MockResult('NUR102', Decimal('2.00'), credits=2)
    r3 = MockResult('NUR103', Decimal('0.00'), active=False, credits=3)
    assert compute_semester_gpa([r1, r2, r3]) == round(Decimal('14.5') / 5, 4)

@pytest.mark.django_db
def test_signal_attempt_tracking():
    user = User.objects.create(username="test_student")
    student = StudentProfile.objects.create(user=user, student_id="STU001", firebase_uid="xyz")
    course = Course.objects.create(code="NUR101", title="Test NUR", credits=3)
    co = CourseOffering.objects.create(course=course, semester='1', year=2024, grading_type='STANDARD')

    # Status transitions to PUBLISHED
    res1 = AcademicResult.objects.create(student=student, course_code="NUR101", mount_id=co.id, status='DRAFT', score=40.0, exam_score=40.0)
    res1.status = 'PUBLISHED'
    res1.save()
    
    res1.refresh_from_db()
    assert res1.is_active_for_gpa is True
    assert res1.attempt_number == 1
    assert res1.grade_letter == 'E'

    # Duplicate save without status change should NOT trigger tracking logic again
    res1.score = 99.0
    res1.exam_score = 99.0
    res1.save()
    res1.refresh_from_db()
    # It should still be 'E' because it didn't transition to PUBLISHED genuinely
    assert res1.grade_letter == 'E'

    res2 = AcademicResult.objects.create(student=student, course_code="NUR101", mount_id=co.id, status='PUBLISHED', score=72.0, exam_score=72.0)
    
    res1.refresh_from_db()
    res2.refresh_from_db()
    
    assert res1.is_active_for_gpa is False
    assert res2.is_active_for_gpa is True
    assert res2.attempt_number == 2
    assert res2.grade_letter == 'B'

@pytest.mark.django_db
def test_compute_cgpa_at_semester():
    user = User.objects.create(username="test_student2")
    student = StudentProfile.objects.create(user=user, student_id="STU002", firebase_uid="abc")
    
    # setup 3 courses
    c1 = Course.objects.create(code="NS1", credits=3)
    c2 = Course.objects.create(code="NS2", credits=4)
    c3 = Course.objects.create(code="NS3", credits=2)
    c4 = Course.objects.create(code="NS4", credits=3)
    
    co1 = CourseOffering.objects.create(course=c1, grading_type='STANDARD', semester='1', year=2024)
    co2 = CourseOffering.objects.create(course=c2, grading_type='STANDARD', semester='1', year=2024)
    co3 = CourseOffering.objects.create(course=c3, grading_type='STANDARD', semester='1', year=2024)
    co4 = CourseOffering.objects.create(course=c4, grading_type='STANDARD', semester='1', year=2024)
    
    # Semester 1
    AcademicResult.objects.create(student=student, course_code="NS1", status='PUBLISHED', score=80.0, semester_id="sem1", mount_id=co1.id, exam_score=80.0) # GP: 4.0 * 3 = 12
    AcademicResult.objects.create(student=student, course_code="NS2", status='PUBLISHED', score=72.0, semester_id="sem1", mount_id=co2.id, exam_score=72.0) # GP: 3.0 * 4 = 12
    
    # Semester 2
    AcademicResult.objects.create(student=student, course_code="NS3", status='PUBLISHED', score=76.0, semester_id="sem2", mount_id=co3.id, exam_score=76.0) # GP: 3.5 * 2 = 7
    # Retake NS1 in sem 2
    AcademicResult.objects.create(student=student, course_code="NS1", status='PUBLISHED', score=85.0, semester_id="sem2", mount_id=co1.id, exam_score=85.0) # GP: 4.0 * 3 = 12. Replaces previous attempt.
    
    # Total credits for CGPA: NS2=4, NS3=2, NS1=3 -> 9 credits
    # Total points: NS2=12, NS3=7, NS1_new=12 -> 31
    # CGPA: 31 / 9 = 3.4444 -> 3.4444
    
    cgpa, total_credits = compute_cgpa_at_semester(student, ["sem1", "sem2"])
    
    assert total_credits == 9
    assert cgpa == round(Decimal('31') / 9, 4)

from api.models.academics import AcademicSession
from api.models.students import StudentProgrammeYearHistory

@pytest.mark.django_db
def test_student_programme_year_demotion():
    user = User.objects.create(username="test_student3")
    student = StudentProfile.objects.create(user=user, student_id="STU003", firebase_uid="xyz2", current_programme_year=1)
    
    sess1 = AcademicSession.objects.create(start_year=2023, label="2023/2024")
    sess2 = AcademicSession.objects.create(start_year=2024, label="2024/2025")
    
    # create original history
    StudentProgrammeYearHistory.objects.create(student=student, academic_session=sess1, programme_year=1)
    
    # simulate demotion (repeating year 1 in next session)
    student.current_programme_year = 1
    student.save()
    hist = StudentProgrammeYearHistory.objects.create(student=student, academic_session=sess2, programme_year=student.current_programme_year)
    
    # verify logic
    histories = list(StudentProgrammeYearHistory.objects.filter(student=student).order_by('academic_session__start_year'))
    assert len(histories) == 2
    assert histories[0].programme_year == 1
    assert histories[0].academic_session == sess1
    assert histories[1].programme_year == 1 # still 1 because demoted
    assert histories[1].academic_session == sess2

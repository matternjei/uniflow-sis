import pytest
from decimal import Decimal
from api.models.results import GradeScale, AcademicResult
from api.models.academics import Course, CourseOffering
from api.models.students import StudentProfile
from django.contrib.auth.models import User
from api.grade_service import compute_grade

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

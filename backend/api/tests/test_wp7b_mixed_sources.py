"""Regression-only: unverified result counts do not mean per-student refusal."""
import pytest
from api.models import AcademicResult, CourseOffering, CourseRegistration, ResitRegistration

@pytest.mark.django_db
def test_same_service_course_mixed_sources_still_clones_and_registers_both():
    from api.tests.test_resit_workflow_setup import WP2AcceptanceTests
    setup = WP2AcceptanceTests()
    setup.setUp()
    AcademicResult.objects.all().delete()
    student_b = setup.students['B']
    student_b.department = 'A'
    student_b.save(update_fields=['department'])
    source = setup.offerings['B']
    CourseRegistration.objects.create(student=setup.students['A'], offering=source)
    for student in setup.students.values():
        AcademicResult.objects.create(
            student=student, course_code=source.course.code, semester_id=setup.source,
            mount_id=str(source.pk), status='PUBLISHED', historical_total_score_only=True, score=35,
        )
    for dry_run in (True, False):
        response = setup.call(dry_run=dry_run)
        assert response.status_code == 200, response.data
        assert response.data['unverified_service_sources'] == 1
        assert response.data['students_with_failures'] == 2
        assert {s['student_id'] for s in response.data['students']} == {'WP2A', 'WP2B'}
    assert CourseOffering.objects.filter(course=source.course, semester_type='RESIT').count() == 1
    assert set(ResitRegistration.objects.values_list('student_id', flat=True)) == {s.pk for s in setup.students.values()}

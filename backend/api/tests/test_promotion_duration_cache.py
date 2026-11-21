"""PG2b: one duration snapshot for locked batch processing."""
from unittest.mock import patch

import pytest
from django.contrib.auth.models import User

from api.models import AcademicSession, Department, Programme, StudentProfile, StudentProgrammeYearHistory
from api.services.promotion_service import PromotionService
from api.services.result_service import ResultService


def cohort(count, *, empty=False, year=1, duration=3):
    if empty:
        Programme.objects.all().delete()
        programme = None
    else:
        department = Department.objects.create(code='PG2B', name='PG2b')
        programme = Programme.objects.create(name='PG2b Diploma', department=department, duration_years=duration)
    session = AcademicSession.objects.create(start_year=2024, label='2024/2025', bypass_attendance_check=True)
    students = []
    for index in range(count):
        uid = f'PG2B-{count-index:02d}'
        students.append(StudentProfile.objects.create(user=User.objects.create_user(username=uid),
            student_id=uid, firebase_uid=uid, program=str(programme.pk) if programme else '',
            department='PG2b', level=year*100, current_programme_year=year, cgpa=3))
    return session, students, programme


@pytest.mark.django_db
@pytest.mark.parametrize('filtered', [False, True])
@pytest.mark.parametrize('count', [3, 6])
@pytest.mark.parametrize('empty', [False, True])
def test_duration_cache_queries_are_constant(filtered, count, empty):
    session, students, _ = cohort(count, empty=empty)
    events = []
    original_cache = PromotionService._programme_duration_cache
    original_lock = ResultService.lock_students
    def cache(service):
        events.append('cache')
        return original_cache(service)
    def lock(**kwargs):
        rows = original_lock(**kwargs)
        events.append('locked')
        return rows
    with patch.object(PromotionService, '_programme_duration_cache', autospec=True, side_effect=cache) as queries, \
            patch.object(ResultService, 'lock_students', side_effect=lock):
        service = PromotionService()
        if filtered:
            result = service.bulk_promote_filtered(session.pk, 100, 200, department='PG2b')
            assert result['promoted'] == count
        else:
            result = service.promote_students(session.pk, students=StudentProfile.objects.filter(pk__in=[s.pk for s in students]))
            assert set(result['promoted']) == {s.student_id for s in students}
    # promote_students retains its two existing pre-lock planning reads; the
    # locked processing phase gets one snapshot, including the filtered
    # method's nested promote_student calls and an actually empty cache.
    assert queries.call_count == (1 if filtered else 3)
    lock_index = events.index('locked')
    assert events[lock_index + 1:] == ['cache']
    for student in students:
        student.refresh_from_db()
        assert (student.current_programme_year, student.level) == (2, 200)
        assert StudentProgrammeYearHistory.objects.get(student=student, academic_session=session).programme_year == 1


@pytest.mark.django_db
@pytest.mark.parametrize('filtered', [False, True])
def test_duration_edit_before_student_lock_is_seen(filtered):
    session, students, programme = cohort(3, year=3, duration=4)
    original_lock = ResultService.lock_students
    def lock(**kwargs):
        # Deterministic stand-in for a programme edit committed during the
        # student-lock acquisition window. Programme rows are not locked by it.
        Programme.objects.filter(pk=programme.pk).update(duration_years=3)
        return original_lock(**kwargs)
    with patch.object(ResultService, 'lock_students', side_effect=lock):
        service = PromotionService()
        if filtered:
            result = service.bulk_promote_filtered(session.pk, 300, 400, department='PG2b')
            assert result['promoted'] == 0
        else:
            result = service.promote_students(session.pk, students=StudentProfile.objects.filter(pk__in=[s.pk for s in students]))
            assert result['promoted'] == []
    assert not StudentProgrammeYearHistory.objects.filter(student__in=students).exists()
    for student in students:
        student.refresh_from_db()
        assert (student.current_programme_year, student.level) == (3, 300)

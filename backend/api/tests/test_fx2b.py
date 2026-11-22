"""FX2b: public command/scan/transcript paths and GPA credit invariants."""
from decimal import Decimal
from io import StringIO
from unittest.mock import patch

import pytest
from django.contrib.auth.models import Group, User
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import connection
from django.db.models import QuerySet
from rest_framework.test import APIClient

from api.models import (AcademicResult, Course, CourseOffering, CourseRegistration,
                        GpaSnapshot, JobRunLog, StudentProfile)
from api.services.gpa_service import GPAService

pytestmark = pytest.mark.django_db
FIRST, SECOND, THIRD = '2024_2025_1', '2024_2025_2', '2024_2025_3'


@pytest.fixture
def state():
    admin = User.objects.create_user(username='fx2b-admin')
    admin.groups.add(Group.objects.get_or_create(name='Admin')[0])
    student = StudentProfile.objects.create(user=User.objects.create_user(username='fx2b'),
                                           student_id='FX2B', firebase_uid='fx2b', status='Active')
    client = APIClient(); client.force_authenticate(admin)
    return student, client


def result(student, code, score=80, *, period=FIRST, credits=3, historical=None,
           active=True, status='PUBLISHED', registered=True, kind='REGULAR'):
    course, _ = Course.objects.get_or_create(code=code, defaults={'title': code, 'credits': credits})
    parts = period.split('_')
    offering, _ = CourseOffering.objects.get_or_create(course=course, year=int(parts[0]), semester=parts[2])
    if registered:
        CourseRegistration.objects.get_or_create(student=student, offering=offering)
    row = AcademicResult.objects.create(student=student, course_code=code, semester_id=period,
        mount_id=str(offering.pk), status='DRAFT', score=score, historical_total_score_only=True,
        historical_credit_hours=historical, registration_type=kind)
    letter, gp = ('A', 4) if score is not None and score >= 80 else ('D', 1) if score is not None and score >= 50 else ('E', 0)
    AcademicResult.objects.filter(pk=row.pk).update(status=status, is_active_for_gpa=active,
                                                   grade=letter, grade_letter=letter, grade_point=gp)
    row.refresh_from_db()
    return row


def snapshot(student, period=FIRST, credits=99):
    return GpaSnapshot.objects.create(student=student, semester_id=period, semester_gpa=.5,
                                     cgpa=.5, credits_attempted=credits)


def command(**options):
    out = StringIO(); call_command('recalc_gpa', stdout=out, **options); return out.getvalue()


def totals(student):
    student.refresh_from_db(); return student.gpa, student.cgpa, student.credits_earned


def test_passed_credits_profile_and_transcript_keep_cgpa_and_attempted(state):
    s, client = state
    result(s, 'PASS', 80, credits=3); result(s, 'FAIL', 40, credits=2)
    GPAService().update_student_gpa(s, FIRST)
    assert totals(s) == (2.4, 2.4, 3)
    snap = GpaSnapshot.objects.get(student=s, semester_id=FIRST)
    assert (snap.semester_gpa, snap.cgpa, snap.credits_attempted) == (2.4, 2.4, 5)
    data = client.get('/api/v1/students/FX2B/transcript/').data
    assert data['total_credits_earned'] == 3
    assert data['final_cgpa'] == '2.4000'
    assert data['years'][0]['semesters'][0]['cumulative_credit_count'] == 5


@pytest.mark.parametrize('change', [{'score': None}, {'grade': 'F'}, {'grade_letter': 'E'}, {'score': 49}])
def test_pass_rule_requires_score_and_both_nonfailing_grades(state, change):
    s, _ = state; row = result(s, 'RULE', 80)
    AcademicResult.objects.filter(pk=row.pk).update(**change)
    GPAService().update_student_gpa(s, FIRST)
    assert totals(s) == (4, 4, 0)
    assert GpaSnapshot.objects.get(student=s).credits_attempted == 3


def test_resit_50_and_historical_credit_override_fractional_sum_once(state):
    s, client = state
    result(s, 'H1', 50, credits=9, historical=Decimal('1.50'), kind='RESIT')
    result(s, 'H2', 80, credits=9, historical=Decimal('1.50'))
    result(s, 'H3', 40, historical=Decimal('2.50'))
    GPAService().update_student_gpa(s, FIRST)
    assert totals(s) == (1.36, 1.36, 3)
    assert GpaSnapshot.objects.get(student=s).credits_attempted == 5
    assert client.get('/api/v1/students/FX2B/transcript/').data['total_credits_earned'] == 3


def test_later_completed_rows_do_not_leak_past_latest_existing_snapshot(state):
    s, _ = state
    result(s, 'EARLY', 80, credits=2); result(s, 'LATE', 80, period=SECOND, credits=9)
    GPAService().update_student_gpa(s, FIRST)
    assert totals(s) == (4, 4, 2)
    assert not GpaSnapshot.objects.filter(student=s, semester_id=SECOND).exists()


def test_eligibility_inactive_unpublished_zero_credit_and_incomplete_period(state):
    s, _ = state
    result(s, 'ACTIVE', 80, credits=2)
    result(s, 'INACTIVE', 80, active=False, registered=False)
    result(s, 'DRAFT', 80, status='DRAFT', registered=False)
    result(s, 'ZERO', 80, credits=0)
    result(s, 'PARTIAL', 80, period=SECOND)
    row = result(s, 'MISSING', 80, period=SECOND, status='DRAFT')
    GPAService().update_student_gpa(s, FIRST)
    assert totals(s) == (4, 4, 2)
    GPAService().update_student_gpa(s, SECOND)
    assert totals(s) == (4, 4, 2)
    assert not GpaSnapshot.objects.filter(student=s, semester_id=SECOND).exists()


def test_all_failing_result_backed_snapshot_is_not_manual_fallback(state):
    s, _ = state; result(s, 'ALLFAIL', 40); snapshot(s)
    GPAService().update_student_gpa(s, FIRST)
    assert totals(s) == (0, 0, 0)
    assert GpaSnapshot.objects.get(student=s).credits_attempted == 3


def test_newer_manual_snapshot_retains_stored_totals(state):
    s, _ = state; result(s, 'FAIL', 40); row = snapshot(s, SECOND, 15)
    row.semester_gpa = 3; row.cgpa = 3.25; row.save()
    GPAService().update_student_gpa(s, FIRST)
    assert totals(s) == (3, 3.25, 15)


def test_command_uses_active_attempts_and_actual_credits(state):
    s, _ = state
    result(s, 'TWO', 80, credits=2); result(s, 'THREE', 50)
    result(s, 'OLD', 40, active=False, registered=False); snapshot(s)
    command(); assert totals(s) == (2.2, 2.2, 5)
    assert GpaSnapshot.objects.get(student=s).cgpa == 2.2


@pytest.mark.parametrize('existing', [(), (SECOND,), (FIRST, THIRD), (FIRST, SECOND, THIRD)])
def test_command_preserves_snapshot_keys_and_includes_earlier_results(state, existing):
    s, _ = state
    result(s, 'FIRST', 80, credits=2); result(s, 'SECOND', 50, period=SECOND)
    result(s, 'THIRD', 80, period=THIRD)
    for period in existing: snapshot(s, period)
    output = command()
    assert set(GpaSnapshot.objects.filter(student=s).values_list('semester_id', flat=True)) == set(existing)
    if existing:
        last = max(existing)
        expected = {FIRST: (4, 4, 2), SECOND: (1, 2.2, 5), THIRD: (4, 2.88, 8)}[last]
        assert totals(s) == expected
    else:
        assert totals(s) == (0, 0, 0)
        assert 'skipped 1' in output.lower()


def test_command_snapshot_only_period_is_not_selected(state):
    s, _ = state; result(s, 'EARLY', 40); snapshot(s, SECOND, 15)
    s.gpa = 3; s.cgpa = 3.25; s.credits_earned = 15; s.save()
    output = command()
    assert totals(s) == (3, 3.25, 15)
    assert list(GpaSnapshot.objects.filter(student=s).values_list('semester_id', flat=True)) == [SECOND]
    assert 'skipped' in output.lower()


def test_command_locks_before_candidate_selection(state):
    s, _ = state; result(s, 'LOCK'); snapshot(s)
    events = []; original_lock = QuerySet.select_for_update; original_filter = QuerySet.filter
    def lock(qs, *args, **kwargs):
        if qs.model is StudentProfile:
            assert connection.in_atomic_block; events.append('lock')
        return original_lock(qs, *args, **kwargs)
    def filtered(qs, *args, **kwargs):
        if qs.model is GpaSnapshot:
            events.append('snapshot')
        return original_filter(qs, *args, **kwargs)
    with patch.object(QuerySet, 'select_for_update', lock), patch.object(QuerySet, 'filter', filtered):
        command()
    assert 'lock' in events and 'snapshot' in events and events.index('lock') < events.index('snapshot')


def test_command_explicit_semester_creates_only_requested_snapshot_and_scopes_students(state):
    s, _ = state; result(s, 'EARLY', 80); result(s, 'REQUEST', 50, period=SECOND)
    other = StudentProfile.objects.create(user=User.objects.create_user(username='other'),
                                        student_id='OTHER', firebase_uid='other', cgpa=3)
    result(other, 'OTHER', 80)
    command(semester=SECOND)
    assert totals(s) == (1, 2.5, 6)
    assert set(GpaSnapshot.objects.filter(student=s).values_list('semester_id', flat=True)) == {SECOND}
    assert totals(other) == (0, 3, 0)


@pytest.mark.parametrize('explicit', [False, True])
def test_command_dry_run_rolls_back_all_rows_and_prints_real_proposed_values(state, explicit):
    s, _ = state; result(s, 'PASS', 80); result(s, 'FAIL', 40, credits=2); snapshot(s)
    s.cgpa = 1; s.save()
    models = [StudentProfile, GpaSnapshot, JobRunLog, AcademicResult]
    before = [list(m.objects.order_by('pk').values()) for m in models]
    output = command(dry_run=True, **({'semester': FIRST} if explicit else {}))
    assert [list(m.objects.order_by('pk').values()) for m in models] == before
    assert '2.4' in output and 'credits' in output.lower() and '3' in output


def test_command_active_only(state):
    s, _ = state; s.status = 'Alumni'; s.cgpa = 3; s.credits_earned = 99; s.save()
    result(s, 'ALUM', 40); snapshot(s)
    command(); assert totals(s) == (0, 3, 99)


def test_integrity_duplicate_groups_count_is_uncapped_and_purge_leaves_results(state):
    s, client = state
    for i in range(22):
        result(s, f'DUP{i:02}', period=FIRST)
        result(s, f'DUP{i:02}', period=SECOND)
    result(s, 'CLEAN'); result(s, 'CLEAN', period=SECOND, active=False)
    result(s, 'DRAFT'); result(s, 'DRAFT', period=SECOND, status='DRAFT')
    response = client.get('/api/v1/system/integrity/scan/')
    assert response.status_code == 200
    assert response.data['counts']['multiple_active_results'] == 22
    labels = response.data['multiple_active_results']
    assert len(labels) == 20 and labels == sorted(labels)
    assert all('FX2B:DUP' in label for label in labels)
    before = list(AcademicResult.objects.order_by('pk').values())
    assert 'multiple_active_results' not in response.data['safe_purge']
    assert client.post('/api/v1/system/integrity/purge/', {}, format='json').status_code == 200
    assert list(AcademicResult.objects.order_by('pk').values()) == before


def test_integrity_clean_and_nonadmin_refused(state):
    s, client = state; result(s, 'SINGLE')
    data = client.get('/api/v1/system/integrity/scan/').data
    assert data['multiple_active_results'] == [] and data['counts']['multiple_active_results'] == 0
    client.force_authenticate(s.user)
    assert client.get('/api/v1/system/integrity/scan/').status_code == 403


@pytest.mark.parametrize('dry_run', [False, True])
def test_command_failed_student_raises_command_error_and_records_failure(state, dry_run):
    s, _ = state; result(s, 'ERROR'); snapshot(s)
    before = list(GpaSnapshot.objects.values())
    with patch.object(GPAService, 'update_student_gpa', side_effect=RuntimeError('recompute failed')):
        with pytest.raises(CommandError, match='failed 1'):
            command(dry_run=dry_run)
    assert list(GpaSnapshot.objects.values()) == before
    assert totals(s) == (0, 0, 0)
    if dry_run:
        assert not JobRunLog.objects.exists()
    else:
        log = JobRunLog.objects.get(command_name='recalc_gpa')
        assert log.status == 'FAILED' and log.records_affected == 0
        assert 'failed 1' in log.output and s.student_id in log.output


@pytest.mark.parametrize('dry_run', [False, True])
def test_command_database_failure_rolls_back_student_and_continues_later_students(state, dry_run):
    first, _ = state
    bad = StudentProfile.objects.create(user=User.objects.create_user(username='fx2b-bad'),
                                        student_id='FX2B-BAD', firebase_uid='fx2b-bad')
    last = StudentProfile.objects.create(user=User.objects.create_user(username='fx2b-last'),
                                         student_id='FX2B-LAST', firebase_uid='fx2b-last')
    for i, student in enumerate([first, bad, last]):
        result(student, f'ISOLATE{i}'); snapshot(student)
    before = [list(model.objects.order_by('pk').values()) for model in [StudentProfile, GpaSnapshot, JobRunLog]]
    original = GPAService.update_student_gpa
    seen = []
    def recompute(service, student, period):
        seen.append(student.student_id)
        original(service, student, period)
        if student.pk == bad.pk:
            # A real SQL error after snapshot/profile writes must roll those back.
            with connection.cursor() as cursor:
                cursor.execute('SELECT missing_fx2b_column FROM api_studentprofile')
    with patch.object(GPAService, 'update_student_gpa', autospec=True, side_effect=recompute):
        error = None
        try:
            command(dry_run=dry_run)
        except CommandError as exc:
            error = exc
    assert seen == [first.student_id, bad.student_id, last.student_id]
    assert error is not None and 'failed 1' in str(error)
    assert not connection.needs_rollback
    assert totals(bad) == (0, 0, 0)
    assert GpaSnapshot.objects.get(student=bad).credits_attempted == 99
    if dry_run:
        assert [list(model.objects.order_by('pk').values()) for model in [StudentProfile, GpaSnapshot, JobRunLog]] == before
    else:
        assert totals(first) == totals(last) == (4, 4, 3)
        log = JobRunLog.objects.get(command_name='recalc_gpa')
        assert log.status == 'FAILED' and log.records_affected == 2
        assert 'failed 1' in log.output and 'skipped 0' in log.output and bad.student_id in log.output

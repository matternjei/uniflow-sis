"""WP7d real endpoint/writer contracts; SQLite and Firebase isolation required."""
import csv
import io
from decimal import Decimal

import pytest
from django.contrib.auth.models import Group, User
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from api.models import (AcademicResult, AcademicSession, Course, CourseOffering,
                        CourseRegistration, GraduationRecord, InstitutionSettings,
                        StudentProfile, StudentProgrammeYearHistory)
from api.services import PromotionService
from api.services.dashboard_analytics_service import AnalyticsFilters, DashboardAnalyticsService
from api.tests.test_transcript_view import setup_transcript_data

pytestmark = pytest.mark.django_db


def student(code='WP7D', current=3):
    user = User.objects.create_user(username=code, first_name=code)
    return StudentProfile.objects.create(user=user, firebase_uid=code, student_id=code,
                                        program='RGN', current_programme_year=current, level=current * 100)


def session(start):
    return AcademicSession.objects.get_or_create(start_year=start, defaults={
        'label': f'{start}/{start + 1}', 'bypass_attendance_check': True, 'resit_window_closed': True})[0]


def result(s, start, score=85, *, code=None, sem='1', resit=False):
    code = code or f'C{start}{sem}'
    course = Course.objects.get_or_create(code=code, defaults={'title': code, 'credits': 3})[0]
    offering = CourseOffering.objects.create(course=course, year=start or 2024, semester=sem,
                                             grading_type='STANDARD', semester_type='RESIT' if resit else 'REGULAR')
    CourseRegistration.objects.create(student=s, offering=offering)
    r = AcademicResult.objects.create(student=s, course_code=code, score=score, exam_score=score,
        status='PUBLISHED', mount_id=str(offering.pk),
        semester_id=f'{start}_{start + 1}_{sem}' + ('_RESIT' if resit else '') if start else '1',
        registration_type='RESIT' if resit else 'REGULAR')
    r.refresh_from_db()
    expected_score = min(score, 50) if resit else score
    points = {85:('A',4), 80:('A',4), 76:('B+',3.5), 72:('B',3), 62:('C',2), 52:('D',1), 50:('D',1), 40:('E',0)}
    assert r.score == expected_score
    assert (r.grade_letter, r.grade_point) == (points[expected_score][0], Decimal(str(points[expected_score][1])))
    assert r.is_active_for_gpa
    return r


def history(s, entries):
    for start, year in entries:
        StudentProgrammeYearHistory.objects.create(student=s, academic_session=session(start), programme_year=year)


def transcript(s, official=False):
    client = APIClient()
    if official:
        user = User.objects.create_user(username='wp7d-admin')
        user.groups.add(Group.objects.get_or_create(name='Admin')[0])
    else:
        user = s.user
    client.force_authenticate(user)
    suffix = 'official-transcript' if official else 'transcript'
    response = client.get(f'/api/v1/students/{s.student_id}/{suffix}/')
    assert response.status_code == 200, response.data
    return dict(response.data)


def pairs(data):
    return [(y['programme_year'], y['academic_session_label']) for y in data['years']]


def expected_pairs(years, starts):
    return [(year, f'{start}/{start + 1}') for year, start in zip(years, starts)]


def writer_shape(batch=False):
    s = student('WRITER', 1)
    service = PromotionService()
    for start, score in ((2024,85),(2025,72)):
        result(s, start, score)
        judged = session(start)
        if batch:
            out = service.promote_students(judged.pk, students=StudentProfile.objects.filter(pk=s.pk))
            assert out['promoted'] == [s.student_id], out
        else:
            out = service.promote_student(s, judged.pk)
            assert out['action'] == 'promote', out
    # The caller intentionally remains stale for both single-student calls.
    if not batch:
        assert s.current_programme_year == 1
    result(s, 2026, 62)
    assert StudentProfile.objects.get(pk=s.pk).current_programme_year == 3
    return s


def test_PF1_real_single_writer_stale_caller_and_cumulative_values():
    s = writer_shape()
    assert list(s.programme_year_history.order_by('academic_session__start_year').values_list('programme_year', flat=True)) == [1,2]
    data = transcript(s)
    assert pairs(data) == expected_pairs([1,2,3], [2024,2025,2026])
    assert [(sem['cumulative_gpa'], sem['cumulative_credit_count']) for y in data['years'] for sem in y['semesters']] == [('4.0000',3),('3.5000',6),('3.0000',9)]
    assert (data['final_cgpa'], data['total_credits_earned']) == ('3.0000',9)


def test_PB1_real_batch_writer():
    s = writer_shape(batch=True)
    assert list(s.programme_year_history.order_by('academic_session__start_year').values_list('programme_year', flat=True)) == [1,2]


def test_PR1_real_repeat_then_promotion():
    s = student('REPEAT', 1)
    for index, score in enumerate([40,40,40,85,85]):
        result(s, 2024, score, code=f'REP{index}')
    out = PromotionService().promote_student(s, session(2024).pk)
    assert (out['action'],out['recommended_standing']) == ('standing','REPEAT'), out
    assert not s.programme_year_history.exists()
    result(s, 2025, 85)
    out = PromotionService().promote_student(s, session(2025).pk)
    assert out['action'] == 'promote', out
    result(s, 2026, 85)
    assert pairs(transcript(s)) == expected_pairs([1,1,2],[2024,2025,2026])


CASES = [
    ('R1',3,[(2024,1),(2025,1),(2026,2)],[2024,2025,2026],[1,1,2]),
    ('N1',3,[],[2025,2026,2027],[1,2,3]),
    ('N2',3,[],[2025,2026],[2,3]),
    ('N3',4,[(2024,3)],[2023,2024,2025],[2,3,4]),
    ('GAP',3,[],[2024,2026],[1,3]),
    ('BOUND',2,[(2024,2)],[2024,2025,2026],[2,2,2]),
    ('BOUND-CAP',3,[(2024,3)],[2024,2025,2026],[3,3,3]),
    ('ROW-NO-RESULTS-A',3,[],[2025,2027],[1,3]),
    ('ROW-NO-RESULTS-B',3,[(2024,1),(2026,2)],[2025,2027],[2,3]),
    ('S1',2,[(2025,2)],[2025],[2]),
    ('M1',2,[(2024,1)],[2024,2025],[1,2]),
    ('CAP',3,[(2024,1),(2025,2)],[2024,2025,2026],[1,2,3]),
    ('DEMOTE',1,[(2024,2),(2025,1)],[2024,2025],[2,1]),
    ('DEMOTE-GAP',1,[(2024,3),(2026,1)],[2024,2025,2026],[3,3,1]),
    ('ABOVE-CURRENT',2,[(2024,3),(2026,4),(2027,2)],[2024,2025,2026,2027],[3,4,4,2]),
    ('LATER-ROW',1,[(2024,2),(2026,1)],[2024,2025],[2,2]),
    ('LATER-ROW-UP',3,[(2024,1),(2026,3)],[2024,2025],[1,2]),
]


@pytest.mark.parametrize('name,current,entries,starts,years', CASES, ids=[c[0] for c in CASES])
def test_session_year_contract(name,current,entries,starts,years):
    s = student(name,current)
    history(s,entries)
    for start in starts:
        result(s,start)
    assert pairs(transcript(s)) == expected_pairs(years,starts)


def r1():
    s = student('R1-MATH')
    history(s,[(2024,1),(2025,1),(2026,2)])
    for start,sem,score,code in ((2024,'1',85,'A101'),(2024,'2',72,'A102'),(2025,'1',52,'A103'),(2026,'1',62,'A201')):
        result(s,start,score,sem=sem,code=code)
    return s


def test_R1_cumulative_math_and_order():
    data = transcript(r1())
    assert pairs(data) == expected_pairs([1,1,2],[2024,2025,2026])
    assert [(sem['cumulative_gpa'],sem['cumulative_credit_count']) for y in data['years'] for sem in y['semesters']] == [('4.0000',3),('3.5000',6),('2.6667',9),('2.5000',12)]


@pytest.mark.parametrize('case',['R1','N1','PF1'])
def test_C1_final_conservation(case):
    s = r1() if case == 'R1' else writer_shape() if case == 'PF1' else student('N1-SUM')
    if case == 'N1':
        for start,score in ((2025,85),(2026,72),(2027,62)):
            result(s,start,score)
    data = transcript(s)
    assert (data['final_cgpa'],data['total_credits_earned']) == (('2.5000',12) if case == 'R1' else ('3.0000',9))


@pytest.mark.parametrize('case',['U1-FIRST','U1-ONLY','U1-YEAR2','UNDATED-DEMOTE'])
def test_undated_rows(case):
    s = student(case,1)
    undated = result(s,None,code='UNDATED')
    if case == 'U1-ONLY':
        data = transcript(s)
        assert pairs(data) == [(1,'Unknown Session')]
    else:
        year = 2 if case in ('U1-YEAR2','UNDATED-DEMOTE') else 1
        history(s,[(2024,year)] + ([(2025,1)] if case == 'UNDATED-DEMOTE' else []))
        result(s,2024)
        if case == 'UNDATED-DEMOTE':
            result(s,2025)
        data = transcript(s)
        assert pairs(data) == expected_pairs([2,1],[2024,2025]) if case == 'UNDATED-DEMOTE' else pairs(data) == expected_pairs([year],[2024])
    occurrences = [[r['result_id'] for sem in y['semesters'] for r in sem['results']] for y in data['years']]
    assert str(undated.pk) in occurrences[0]
    assert sum(str(undated.pk) in group for group in occurrences) == 1


def test_RS1_resit_order_and_active_attempt():
    s = student('RESIT')
    history(s,[(2024,1)])
    regular = result(s,2024,40,sem='2',code='RS101')
    resit = result(s,2024,65,sem='2',code='RS101',resit=True)
    regular.refresh_from_db()
    assert not regular.is_active_for_gpa and resit.is_active_for_gpa
    sems = transcript(s)['years'][0]['semesters']
    assert [sem['semester_type'] for sem in sems] == ['REGULAR','RESIT']
    assert [(sem['cumulative_gpa'],sem['cumulative_credit_count']) for sem in sems] == [('0.0000',0),('1.0000',3)]


@pytest.mark.parametrize('sid,start,only',[
    ('1_2_1',2024,False),
    ('1_2_1',2024,True),
    ('²_³_1',2024,False),
    ('2024_2026_1',2025,False),
    ('2024_²_1',2025,False),
],ids=['U-NONYEAR','U-NONYEAR-ONLY','U-UNICODE','U-BAD-END','U-NONINTEGER-END'])
def test_nonacademic_session_ids_are_undated(sid,start,only):
    s = student('MALFORMED',3)
    if not only:
        history(s,[(start,1)])
        result(s,start,85,code='VALID')
    malformed = result(s,2023,62,code='MALFORMED')
    # Persist the legacy source string without involving unrelated GPA parsers.
    AcademicResult.objects.filter(pk=malformed.pk).update(semester_id=sid)
    client = APIClient(); client.raise_request_exception = False
    client.force_authenticate(s.user)
    response = client.get(f'/api/v1/students/{s.student_id}/transcript/')
    assert response.status_code == 200
    data = response.json()
    assert pairs(data) == ([(1,'Unknown Session')] if only else expected_pairs([1],[start]))
    semesters = data['years'][0]['semesters']
    assert sorted(r['course_code'] for sem in semesters for r in sem['results']) == (['MALFORMED'] if only else ['MALFORMED','VALID'])
    if not only:
        # The valid dated semester precedes the attached undated source row;
        # equal sequence/label ties retain this same order in the frontend.
        assert [(sem['cumulative_gpa'],sem['cumulative_credit_count']) for sem in semesters] == [('4.0000',3),('3.0000',6)]


def test_Q1_query_bound():
    s = r1()
    with CaptureQueriesContext(connection) as captured:
        transcript(s)
    print(f'Q1 regular R1 queries: {len(captured)}')
    assert len(captured) <= 8


def test_OFF1_official_repeat_blocks():
    assert pairs(transcript(r1(),official=True)) == expected_pairs([1,1,2],[2024,2025,2026])


@pytest.mark.parametrize('start,level',[(2024,100),(2025,200)])
def test_DASH_completed_session_counts_filter_rows_and_csv(start,level):
    s = writer_shape()
    students = StudentProfile.objects.filter(pk=s.pk).select_related('user')
    service = DashboardAnalyticsService()
    judged = session(start)
    assert service.level_counts(students,judged)['levels'][0]['level'] == level
    filters = AnalyticsFilters(academic_session_id=judged.pk,level=level)
    data = service.student_rows(students,GraduationRecord.objects.none(),filters)
    assert data['count'] == 1 and data['results'][0]['level'] == level
    exported = list(csv.DictReader(io.StringIO(service.export_student_rows(students,GraduationRecord.objects.none(),filters))))
    assert len(exported) == 1 and int(exported[0]['level']) == level


# Full fixed-cohort payload expectations include all serializer fields.
GLOSSARY = {
    'CC':'Cumulative Credit — running total of credit units completed up to and including this semester.',
    'GPA':'Grade Point Average — weighted average of grade points for the current semester only.',
    'CGPA':'Cumulative Grade Point Average — weighted average of grade points across all completed semesters to date.',
    'FCGPA':'Final Cumulative GPA — CGPA calculated over all semesters in the full programme.',
    '*':'An asterisk beside a result indicates a resit attempt. Only the most recent published attempt counts toward CGPA.',
}
SCALES = [
    ('PATIENT_FAMILY_CARE',80,100,'A',4),('PATIENT_FAMILY_CARE',75,79.99,'B+',3.5),('PATIENT_FAMILY_CARE',70,74.99,'B',3),('PATIENT_FAMILY_CARE',65,69.99,'C+',2.5),('PATIENT_FAMILY_CARE',60,64.99,'C',2),('PATIENT_FAMILY_CARE',55,59.99,'D+',1.5),('PATIENT_FAMILY_CARE',50,54.99,'D',1),('PATIENT_FAMILY_CARE',0,49.99,'E',0),
    ('STANDARD',80,100,'A',4),('STANDARD',75,79.99,'B+',3.5),('STANDARD',70,74.99,'B',3),('STANDARD',65,69.99,'C+',2.5),('STANDARD',60,64.99,'C',2),('STANDARD',55,59.99,'D+',1.5),('STANDARD',50,54.99,'D',1),('STANDARD',0,49.99,'E',0),
    ('VACATION_PRACTICAL',85,100,'A',4),('VACATION_PRACTICAL',70,84.99,'B',3),('VACATION_PRACTICAL',65,69.99,'C',2),('VACATION_PRACTICAL',0,64.99,'D',1),
]


def frozen_payload(s,years,final,credits,period):
    return dict(student_id=s.student_id, student_name=s.user.get_full_name() or s.user.username, programme='RGN',
        date_of_admission=None,date_of_birth=None,gender='',date_of_award=None,period_of_training=period,
        years=years,final_cgpa=final,total_credits_earned=credits,
        grading_scales=[dict(grading_type=t,min_score=f'{lo:.2f}',max_score=f'{hi:.2f}',grade_letter=g,grade_point=f'{gp:.2f}') for t,lo,hi,g,gp in SCALES],
        glossary=GLOSSARY,institution=dict(name='NURSING TRAINING COLLEGE',address='Bolgatanga',contact='+233382097440',website='ntcbolga.com',email='info@ntcbolga.com',head_of_institution='MRS. WINIFRED PORSAA WONDONG'))


def row(pk,code,title,credits,score,letter,point,attempt=1,active=True):
    return dict(result_id=str(pk),course_code=code,course_title=title,credit_units=credits,score=score,
                grade_letter=letter,grade_point=point,attempt_number=attempt,is_active_for_gpa=active,grading_type='STANDARD')


def semester(label,seq,rows,gpa,credits,cumulative,cgpa):
    return dict(semester_label=label,semester_type='REGULAR',sequence=seq,results=rows,semester_gpa=gpa,
                semester_credit_count=credits,cumulative_credit_count=cumulative,cumulative_gpa=cgpa)


def test_G1_full_existing_fixture_freeze(setup_transcript_data):
    s = setup_transcript_data
    InstitutionSettings.objects.update_or_create(pk=1,defaults=frozen_payload(s,[], '0.0000',0,'')['institution'])
    for index,r in enumerate(AcademicResult.objects.filter(student=s).order_by('id'),50001):
        AcademicResult.objects.filter(pk=r.pk).update(id=index)
    expected = frozen_payload(s,[
        dict(programme_year=1,academic_session_label='2024/2025',semesters=[
            semester('FIRST SEMESTER',1,[row(50001,'NUR101','Intro to Nursing',3,'40.00','E','0.00',active=False),row(50002,'NUR102','Anatomy',4,'72.00','B','3.00')],'3.0000',7,4,'3.0000'),
            semester('SECOND SEMESTER',2,[row(50003,'NUR101','Intro to Nursing',3,'80.00','A','4.00',attempt=2)],'4.0000',3,7,'3.4286')]),
        dict(programme_year=2,academic_session_label='2025/2026',semesters=[semester('FIRST SEMESTER',1,[row(50004,'NUR201','Pathology',3,'76.00','B+','3.50')],'3.5000',3,10,'3.4500')]),
    ],'3.4500',10,'2024/2025 - 2025/2026')
    data = transcript(s); data.pop('generated_at')
    assert data == expected


def test_G2_full_three_year_freeze():
    s = student('G2')
    history(s,[(2024,1),(2025,2),(2026,3)])
    InstitutionSettings.objects.update_or_create(pk=1,defaults=frozen_payload(s,[],'0.0000',0,'')['institution'])
    for index,(start,score) in enumerate(((2024,85),(2025,72),(2026,62)),51001):
        r = result(s,start,score)
        AcademicResult.objects.filter(pk=r.pk).update(id=index)
    years = [
        dict(programme_year=1,academic_session_label='2024/2025',semesters=[semester('FIRST SEMESTER',1,[row(51001,'C20241','C20241',3,'85.00','A','4.00')],'4.0000',3,3,'4.0000')]),
        dict(programme_year=2,academic_session_label='2025/2026',semesters=[semester('FIRST SEMESTER',1,[row(51002,'C20251','C20251',3,'72.00','B','3.00')],'3.0000',3,6,'3.5000')]),
        dict(programme_year=3,academic_session_label='2026/2027',semesters=[semester('FIRST SEMESTER',1,[row(51003,'C20261','C20261',3,'62.00','C','2.00')],'2.0000',3,9,'3.0000')]),
    ]
    data = transcript(s); data.pop('generated_at')
    assert data == frozen_payload(s,years,'3.0000',9,'2024/2025 - 2026/2027')

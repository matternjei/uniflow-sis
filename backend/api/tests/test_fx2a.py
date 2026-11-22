"""FX2a real multipart endpoint regressions and explicitly named baseline guards."""
import csv
import io
import re
from pathlib import Path
from decimal import Decimal
import pytest
from django.contrib.auth.models import User, Group
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient
from api.models import (StudentProfile, Department, Programme, ProgrammeCourse, Course,
                        CourseOffering, CourseRegistration, AcademicResult, GpaSnapshot)

pytestmark = pytest.mark.django_db
MODES = ['CURRENT_STUDENT', 'ALUMNI_WITH_SCORES', 'ALUMNI_SERVICE_ONLY']
HEADER = ['Student ID', 'Student Name', 'Programme Code', 'Level', 'Current Programme Year',
          'Academic Year', 'Semester', 'Course Code', 'Course Title', 'Credit Hours',
          'Total Score', 'Registration Type', 'Attempt Number', 'Email']


@pytest.fixture
def env():
    admin = User.objects.create_user(username='fx2-admin')
    admin.groups.add(Group.objects.get_or_create(name='Admin')[0])
    client = APIClient(); client.force_authenticate(admin)
    dep = Department.objects.create(code='FX2', name='FX2 Nursing')
    programme = Programme.objects.create(name='FX2 Nursing', department=dep, duration_years=3, award_type='DIPLOMA')
    courses = []
    for code in ['FX201', 'FX202']:
        course = Course.objects.create(code=code, title=code+' Course', credits=3, department=dep.name)
        ProgrammeCourse.objects.create(programme=programme, course=course, level_id=100, semester_number=1)
        courses.append(course)
    return client, programme, courses


def values(programme, **changes):
    data = dict(zip(HEADER, ['FX2-S1', 'Ama Student', str(programme.pk), '300', '3',
                           '2023/2024', '1', 'FX201', 'Uploaded Title', '3', '72', 'REGULAR', '1', '']))
    return {**data, **changes}


def upload(client, mode, endpoint, rows, headers=HEADER):
    stream = io.StringIO(); writer = csv.writer(stream); writer.writerow(headers)
    for row in rows:
        writer.writerow([row.get(h, '') for h in headers] if isinstance(row, dict) else row)
    file = SimpleUploadedFile('fx2-history.csv', stream.getvalue().encode('utf-8'), content_type='text/csv')
    return client.post('/api/v1/results/historical-import'+('-validate' if endpoint == 'validate' else '')+'/',
                       {'mode': mode, 'file': file}, format='multipart')


def counts():
    return tuple(model.objects.count() for model in [User, StudentProfile, CourseOffering, CourseRegistration, AcademicResult, GpaSnapshot])


def summary(response, endpoint):
    assert response.status_code == 200, response.data
    return response.data if endpoint == 'validate' else response.data['validation_summary']


@pytest.mark.parametrize('mode', MODES)
@pytest.mark.parametrize('endpoint', ['validate', 'import'])
def test_duplicate_read_headers_refuse_file_with_visible_reason(env, mode, endpoint):
    client, programme, _ = env; before = counts()
    response = upload(client, mode, endpoint, [values(programme, **{'Index Number': 'FX2-S1'})], HEADER+['Index Number'])
    assert response.status_code == 400, response.data
    for text in ['Student ID', 'Index Number', 'student_id', 'keep one']:
        assert text in response.data['detail']
    assert response.data['errors'] and counts() == before


@pytest.mark.parametrize('endpoint', ['validate', 'import'])
def test_missing_required_columns_detail_reaches_transport(env, endpoint):
    client, programme, _ = env
    response = upload(client, 'CURRENT_STUDENT', endpoint, [values(programme)], ['Student ID'])
    assert response.status_code == 400
    assert 'student_name' in response.data['detail'] and 'programme_code' in response.data['detail']


@pytest.mark.parametrize('mode', MODES)
@pytest.mark.parametrize('endpoint', ['validate', 'import'])
def test_nonblank_surplus_is_row_error_and_valid_neighbor_survives(env, mode, endpoint):
    client, programme, _ = env
    bad = values(programme, **{'Student ID': 'FX2-BAD'})
    bad_cells = [bad[h] for h in HEADER]+['UNNAMED VALUE']
    response = upload(client, mode, endpoint, [bad_cells, values(programme)])
    data = summary(response, endpoint)
    assert (data['valid_rows'], data['rejected_rows']) == (1, 1), data
    assert any(e['row'] == 2 and e['message'] == 'Row has more values than columns.' for e in data['errors'])
    assert not StudentProfile.objects.filter(student_id='FX2-BAD').exists()
    if endpoint == 'import':
        assert StudentProfile.objects.filter(student_id='FX2-S1').exists()


@pytest.mark.parametrize('mode', MODES)
def test_guard_trailing_blanks_and_unread_duplicate_columns(env, mode):
    client, programme, _ = env
    headers = HEADER+['Remarks', 'Remarks', '', '', 'Quiz Score', 'Quiz Score', 'Exam Score', 'Grade']
    row = values(programme, **{'Quiz Score': 'junk', 'Exam Score': 'bad', 'Grade': 'ZZ'})
    response = upload(client, mode, 'import', [[row.get(h, '') for h in headers]+['', '   ']], headers)
    assert summary(response, 'import')['valid_rows'] == 1
    if mode != 'ALUMNI_SERVICE_ONLY':
        result = AcademicResult.objects.get(); assert result.score == 72 and result.exam_score is None
        assert result.grade_letter == 'B' and result.grade_point == Decimal('3.00')


def test_guard_service_only_ignores_duplicate_scored_columns(env):
    client, programme, _ = env
    response = upload(client, 'ALUMNI_SERVICE_ONLY', 'import', [values(programme, **{'Score': 'bad'})], HEADER+['Score'])
    assert summary(response, 'import')['valid_rows'] == 1
    assert not AcademicResult.objects.exists() and not CourseRegistration.objects.exists()


@pytest.mark.parametrize('mode', MODES)
@pytest.mark.parametrize('endpoint', ['validate', 'import'])
def test_new_blank_name_is_rejected_without_writes(env, mode, endpoint):
    client, programme, _ = env; before = counts()
    response = upload(client, mode, endpoint, [values(programme, **{'Student Name': ''})])
    data = summary(response, endpoint)
    assert data['valid_rows'] == 0 and any(e['message'] == 'student_name is empty' for e in data['errors'])
    assert counts() == before


@pytest.mark.parametrize('mode', MODES)
def test_guard_existing_casefold_profile_blank_name_keeps_name(env, mode):
    client, programme, _ = env
    user = User.objects.create_user(username='existing-uid', first_name='Original', last_name='Name')
    profile = StudentProfile.objects.create(user=user, firebase_uid=user.username, student_id='fx2-s1', program=str(programme.pk))
    response = upload(client, mode, 'import', [values(programme, **{'Student Name': ''})])
    assert summary(response, 'import')['valid_rows'] == 1
    user.refresh_from_db(); assert user.get_full_name() == 'Original Name'
    assert StudentProfile.objects.count() == 1
    if mode != 'ALUMNI_SERVICE_ONLY':assert AcademicResult.objects.get().student_id == profile.pk


@pytest.mark.parametrize('mode', MODES)
@pytest.mark.parametrize('case', [pytest.param('accepted_named', id='guard_named_accepted'), 'rejected_named', 'blank_then_named'])
def test_prospective_name_state_only_uses_accepted_rows(env, mode, case):
    client, programme, _ = env
    first = values(programme); second = values(programme, **{'Course Code': 'FX202', 'Student Name': ''})
    if case == 'rejected_named':first['Programme Code'] = ''
    if case == 'blank_then_named':first['Student Name'] = ''; second = values(programme)
    before = counts()
    validation = upload(client, mode, 'validate', [first, second]); data = summary(validation, 'validate')
    expected = 2 if case == 'accepted_named' else (0 if case == 'rejected_named' else 1)
    assert data['valid_rows'] == expected, data
    assert counts() == before
    imported = upload(client, mode, 'import', [first, second]); assert summary(imported, 'import')['valid_rows'] == expected
    assert StudentProfile.objects.count() == (1 if expected else 0)
    if expected:assert StudentProfile.objects.get().user.get_full_name() == 'Ama Student'


@pytest.mark.parametrize('mode', ['CURRENT_STUDENT', 'ALUMNI_WITH_SCORES'])
@pytest.mark.parametrize('year', ['1/2', '99/100', '0001/0002', '1899/1900', '2100/2101', '２０２３/２０２４'])
def test_invalid_year_rejected_by_both_endpoints(env, mode, year):
    client, programme, _ = env; before = counts()
    for endpoint in ['validate', 'import']:
        response = upload(client, mode, endpoint, [values(programme, **{'Academic Year': year})])
        data = summary(response, endpoint)
        assert data['valid_rows'] == 0 and any('academic_year' in e['message'] for e in data['errors'])
        assert counts() == before


@pytest.mark.parametrize('year', ['2023/2024', '2023-2024', '2023 / 2024', '1900/1901', '2099/2100'])
def test_guard_valid_year_format_and_boundaries(env, year):
    client, programme, _ = env
    response = upload(client, 'CURRENT_STUDENT', 'import', [values(programme, **{'Academic Year': year})])
    assert summary(response, 'import')['valid_rows'] == 1
    result = AcademicResult.objects.get(); assert result.semester_id == year.replace(' ', '').replace('-', '_').replace('/', '_')+'_1'
    assert GpaSnapshot.objects.filter(student=result.student, semester_id=result.semester_id, semester_gpa=3).exists()


@pytest.mark.parametrize('course_level', ['100', pytest.param('200', id='guard_existing_highest'), '', '300', 'junk'])
def test_multilevel_course_selector_is_distinct_from_student_level(env, course_level):
    client, programme, courses = env
    ProgrammeCourse.objects.create(programme=programme, course=courses[0], level_id=200, semester_number=1)
    row = values(programme, **{'Course Level': course_level}); headers = HEADER+['Course Level']
    before = counts(); validation = summary(upload(client, 'CURRENT_STUDENT', 'validate', [row], headers), 'validate')
    assert counts() == before
    imported = upload(client, 'CURRENT_STUDENT', 'import', [row], headers); data = summary(imported, 'import')
    assert data['errors'] == validation['errors']
    if course_level in ['100', '200']:
        assert data['valid_rows'] == 1
        result = AcademicResult.objects.get(); assert CourseOffering.objects.get(pk=result.mount_id).level == int(course_level)
        assert result.student.level == 300 and result.student.current_programme_year == 3
        assert result.score == 72 and GpaSnapshot.objects.get(student=result.student).semester_gpa == 3
    else:
        assert data['valid_rows'] == 0
        expected = ('Course FX201 is mapped at more than one level; add a course_level column.' if not course_level
                    else f'Course FX201 has no level {course_level} mapping; available: 100, 200')
        assert data['errors'] == [{'row': 2, 'message': expected}]
        assert counts() == before


@pytest.mark.parametrize('mode', ['CURRENT_STUDENT', 'ALUMNI_WITH_SCORES'])
def test_guard_single_mapping_or_alumni_ignore_optional_selector(env, mode):
    client, programme, _ = env
    response = upload(client, mode, 'import', [values(programme, **{'course_lvl': 'junk'})], HEADER+['course_lvl'])
    assert summary(response, 'import')['valid_rows'] == 1
    assert StudentProfile.objects.get().level == 300
    if mode == 'CURRENT_STUDENT':assert CourseOffering.objects.get().level == 100


@pytest.mark.parametrize('mode', ['CURRENT_STUDENT', 'ALUMNI_WITH_SCORES'])
@pytest.mark.parametrize('endpoint', ['validate', 'import'])
def test_invalid_copies_do_not_reserve_result_identity(env, mode, endpoint):
    client, programme, _ = env
    bad = values(programme, **{'Total Score': 'bad'})
    response = upload(client, mode, endpoint, [bad, bad, values(programme)])
    data = summary(response, endpoint)
    assert (data['valid_rows'], data['rejected_rows'], data['duplicates_found']) == (1, 2, 0), data
    assert [e['row'] for e in data['errors']] == [2, 3]
    assert all('Duplicate' not in e['message'] for e in data['errors'])


@pytest.mark.parametrize('kind', ['REGULAR', 'TRAIL', 'RESIT'])
def test_guard_registration_default_and_result_type_preserved(env, kind):
    client, programme, _ = env
    response = upload(client, 'CURRENT_STUDENT', 'import', [values(programme, **{'Registration Type': kind})])
    assert summary(response, 'import')['valid_rows'] == 1
    assert CourseRegistration.objects.get().registration_type == 'REGULAR'
    assert AcademicResult.objects.get().registration_type == kind
    assert GpaSnapshot.objects.get().semester_gpa == 3


def test_parse_summary_is_bounded_and_full_errors_retained(env):
    client, programme, _ = env
    # Every header aliases student_id; a long but canonicalizable header exercises the excerpt cap.
    aliases = ['Student No', 'Index Number', 'Student Number', 'Registration Number', 'Student'+' '*2000+'ID']
    response = upload(client, 'ALUMNI_SERVICE_ONLY', 'validate', [values(programme)], HEADER+aliases)
    assert response.status_code == 400, response.data
    assert len(response.data['errors']) == 5
    assert len(response.data['detail']) <= 300
    assert 'and 2 more' in response.data['detail']
    assert 'Student No' in response.data['detail']
    assert ' '*2000 in response.data['errors'][-1]
    long_first = upload(client, 'ALUMNI_SERVICE_ONLY', 'validate', [values(programme)], HEADER+[aliases[-1], *aliases[:-1]])
    assert len(long_first.data['detail']) <= 300 and '…' in long_first.data['detail']
    assert ' '*2000 not in long_first.data['detail']
    assert ' '*2000 in long_first.data['errors'][0]


def test_guard_exact_current_student_template_imports_both_rows(env):
    client, _, _ = env
    source = (Path(__file__).resolve().parents[3] / 'pages' / 'PastRecordsImport.tsx').read_text(encoding='utf-8')
    match = re.search(r'CURRENT_STUDENT:\s*\{.*?template:\s*`(.*?)`', source, re.S)
    assert match is not None, 'Current Student template not found'
    template = match.group(1)
    records = list(csv.DictReader(io.StringIO(template)))
    assert len(records) == 2
    assert all(row['Course Level'] == '' for row in records)
    assert 'Registration Type (REGULAR/RESIT/TRAIL)' in records[0]
    programmes = {}
    for row in records:
        alias = row['Programme Code']
        if alias not in programmes:
            department = Department.objects.create(name='Template '+alias, code='TPL'+str(len(programmes)))
            programmes[alias] = Programme.objects.create(name='Template '+alias, legacy_firestore_id=alias,
                department=department, duration_years=3, award_type='DIPLOMA')
        course = Course.objects.create(code=row['Course Code'], title=row['Course Title'],
                                      credits=int(row['Credit Hours']), department=programmes[alias].department.name)
        ProgrammeCourse.objects.create(programme=programmes[alias], course=course,
                                       level_id=100, semester_number=int(row['Semester']))
    before = counts()
    def send(endpoint):
        file = SimpleUploadedFile('actual-current-template.csv', template.encode('utf-8'), content_type='text/csv')
        return client.post('/api/v1/results/historical-import'+('-validate' if endpoint == 'validate' else '')+'/',
                           {'mode': 'CURRENT_STUDENT', 'file': file}, format='multipart')
    validated = send('validate')
    assert validated.status_code == 200 and validated.data['valid_rows'] == 2, validated.data
    assert validated.data['errors'] == [] and counts() == before
    imported = send('import')
    assert imported.status_code == 200, imported.data
    assert (imported.data['created'], imported.data['students_created'], imported.data['offerings_created'],
            imported.data['registrations_created']) == (2, 2, 2, 2)
    assert imported.data['errors'] == []
    for row in records:
        result = AcademicResult.objects.get(student__student_id=row['Student ID'], course_code=row['Course Code'])
        offering = CourseOffering.objects.get(pk=result.mount_id)
        assert offering.course.code == row['Course Code'] and offering.level == 100
        assert result.student.level == int(row['Level']) and result.score == int(row['Total Score'])

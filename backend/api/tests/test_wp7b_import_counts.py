"""WP7b response counts through the real multipart historical-import endpoint."""
import pytest
from django.contrib.auth.models import Group, User
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient
from api.models import AcademicResult, StudentProfile

pytestmark = pytest.mark.django_db
HEADER = ('Student ID,Student Name,Programme Code,Level,Current Programme Year,'
          'Academic Year,Semester,Course Code,Course Title,Credit Hours,Total Score,Registration Type,Attempt Number')

def row(year=2022, course='A'):
    return f'WP7B,Past Student,Legacy,400,4,{year}/{year+1},1,{course},Course {course},3,70,REGULAR,1'

def post(*rows, mode='ALUMNI_WITH_SCORES'):
    admin, _ = User.objects.get_or_create(username='wp7b-admin')
    admin.groups.add(Group.objects.get_or_create(name='Admin')[0])
    client = APIClient()
    client.force_authenticate(admin)
    upload = SimpleUploadedFile('history.csv', '\n'.join([HEADER, *rows]).encode(), content_type='text/csv')
    response = client.post('/api/v1/results/historical-import/', {'mode': mode, 'file': upload}, format='multipart')
    assert response.status_code == 200, response.data
    return response.data

def test_app_published_attempt_keeps_new_import_inactive():
    student = StudentProfile.objects.create(user=User.objects.create_user(username='WP7B'), student_id='WP7B', firebase_uid='WP7B')
    live = AcademicResult.objects.create(student=student, course_code='A', semester_id='2023_2024_1', score=80, status='DRAFT')
    AcademicResult.objects.filter(pk=live.pk).update(status='PUBLISHED', is_active_for_gpa=True)
    data = post(row())
    assert data['created'] == 1
    assert data['inactive_attempts'] == 1
    live.refresh_from_db()
    assert live.is_active_for_gpa

@pytest.mark.parametrize('years', [(2022, 2023), (2023, 2022)])
def test_newest_historical_wins_and_counts_only_new_rows(years):
    data = post(*(row(y) for y in years))
    assert data['created'] == 2
    assert data['inactive_attempts'] == 1
    assert AcademicResult.objects.get(is_active_for_gpa=True).semester_id == '2023_2024_1'

def test_active_only_import_reports_zero():
    data = post(row())
    assert data['created'] == 1
    assert data['inactive_attempts'] == 0

def test_reimport_does_not_count_preexisting_inactive_rows():
    post(row(2022), row(2023))
    data = post(row(2022), row(2023), row(2024, 'B'))
    assert (data['created'], data['skipped']) == (1, 2)
    assert data['inactive_attempts'] == 0
    assert AcademicResult.objects.filter(is_active_for_gpa=False).count() == 1

def test_service_only_import_reports_zero():
    admin = User.objects.create_user(username='service-admin')
    admin.groups.add(Group.objects.get_or_create(name='Admin')[0])
    client = APIClient()
    client.force_authenticate(admin)
    upload = SimpleUploadedFile('service.csv', b'Student ID,Student Name,Email,Programme Code\nSERVICE,Service Person,service@example.invalid,Legacy', content_type='text/csv')
    response = client.post('/api/v1/results/historical-import/', {'mode': 'ALUMNI_SERVICE_ONLY', 'file': upload}, format='multipart')
    assert response.status_code == 200
    assert response.data['inactive_attempts'] == 0
    assert not AcademicResult.objects.exists()

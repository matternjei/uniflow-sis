"""
API integration tests — StudentProfile endpoints.
"""

import pytest
from api.models import StudentProfile
from .factories import StudentProfileFactory, DepartmentFactory


@pytest.mark.django_db
class TestStudentProfileAPI:
    def test_list_requires_auth(self, anon_client):
        resp = anon_client.get('/api/v1/students/')
        assert resp.status_code in (401, 403)

    def test_list_as_admin(self, admin_client, student_profile):
        resp = admin_client.get('/api/v1/students/')
        assert resp.status_code == 200
        data = resp.json()
        # DRF pagination wraps in 'results'
        results = data.get('results', data)
        assert len(results) >= 1

    def test_retrieve_student(self, admin_client, student_profile):
        resp = admin_client.get(f'/api/v1/students/{student_profile.pk}/')
        assert resp.status_code == 200
        assert resp.json()['student_id'] == student_profile.student_id

    def test_search_by_student_id(self, admin_client, student_profile):
        resp = admin_client.get(f'/api/v1/students/?search={student_profile.student_id}')
        assert resp.status_code == 200

    def test_update_student(self, admin_client, student_profile):
        resp = admin_client.patch(
            f'/api/v1/students/{student_profile.pk}/',
            {'department': 'Midwifery'},
            format='json',
        )
        assert resp.status_code == 200
        student_profile.refresh_from_db()
        assert student_profile.department == 'Midwifery'

    def test_bulk_create_students(self, admin_client, db):
        resp = admin_client.post('/api/v1/students/bulk-create/', {
            'students': [
                {
                    'student_id': 'S9001',
                    'name': 'Jane Doe',
                    'email': 'jane@ntcbolga.edu',
                    'level': 100,
                    'department': 'Nursing',
                    'program': 'Diploma in Registered General Nursing',
                },
                {
                    'student_id': 'S9002',
                    'name': 'John Smith',
                    'email': 'john@ntcbolga.edu',
                    'level': 200,
                    'department': 'Midwifery',
                },
            ]
        }, format='json')
        assert resp.status_code == 200
        assert resp.json()['created'] == 2
        from api.models import StudentProfile
        assert StudentProfile.objects.filter(student_id='S9001').exists()
        assert StudentProfile.objects.filter(student_id='S9002').exists()

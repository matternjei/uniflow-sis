"""
API integration tests — AcademicResult endpoints & approval workflow.
"""

import pytest
from api.models import AcademicResult
from .factories import AcademicResultFactory, StudentProfileFactory


@pytest.mark.django_db
class TestResultsAPI:
    def test_list_requires_auth(self, anon_client):
        resp = anon_client.get('/api/v1/results/')
        assert resp.status_code in (401, 403)

    def test_list_as_admin(self, admin_client, student_profile):
        AcademicResultFactory(student=student_profile, course_code='HAP111')
        resp = admin_client.get('/api/v1/results/')
        assert resp.status_code == 200

    def test_create_draft_result(self, admin_client, student_profile):
        resp = admin_client.post('/api/v1/results/', {
            'student': student_profile.pk,
            'course_code': 'NUR101',
            'quiz_score': 18,
            'midsem_score': 22,
            'score': 40,
            'grade': 'D',
            'status': 'DRAFT',
            'semester_id': '2024_2025_1',
        }, format='json')
        assert resp.status_code == 201
        assert AcademicResult.objects.filter(course_code='NUR101').exists()

    def test_update_result_scores(self, admin_client, student_profile):
        result = AcademicResultFactory(student=student_profile, course_code='HAP111', score=60)
        resp = admin_client.patch(
            f'/api/v1/results/{result.pk}/',
            {'exam_score': 55, 'score': 85, 'grade': 'A'},
            format='json',
        )
        assert resp.status_code == 200
        result.refresh_from_db()
        assert result.score == 85

    def test_approval_workflow_submit(self, admin_client, student_profile):
        result = AcademicResultFactory(
            student=student_profile, course_code='HAP111', status='DRAFT'
        )
        resp = admin_client.patch(
            f'/api/v1/results/{result.pk}/',
            {'status': 'SUBMITTED'},
            format='json',
        )
        assert resp.status_code == 200
        result.refresh_from_db()
        assert result.status == 'SUBMITTED'

    def test_approval_workflow_dept_approve(self, admin_client, student_profile):
        result = AcademicResultFactory(
            student=student_profile, course_code='HAP111', status='SUBMITTED'
        )
        resp = admin_client.patch(
            f'/api/v1/results/{result.pk}/',
            {'status': 'DEPT_APPROVED'},
            format='json',
        )
        assert resp.status_code == 200
        result.refresh_from_db()
        assert result.status == 'DEPT_APPROVED'

    def test_approval_workflow_publish(self, admin_client, student_profile):
        result = AcademicResultFactory(
            student=student_profile, course_code='HAP111', status='DEPT_APPROVED'
        )
        resp = admin_client.patch(
            f'/api/v1/results/{result.pk}/',
            {'status': 'PUBLISHED'},
            format='json',
        )
        assert resp.status_code == 200
        result.refresh_from_db()
        assert result.status == 'PUBLISHED'

    def test_is_fail_on_low_score(self, admin_client, student_profile):
        result = AcademicResultFactory(student=student_profile, score=35)
        assert result.is_fail is True

    def test_filter_by_semester(self, admin_client, student_profile):
        AcademicResultFactory(student=student_profile, semester_id='2024_2025_1')
        AcademicResultFactory(student=student_profile, semester_id='2024_2025_2', course_code='NUR201')
        resp = admin_client.get('/api/v1/results/?semester_id=2024_2025_1')
        assert resp.status_code == 200

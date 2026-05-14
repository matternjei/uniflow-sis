"""
API integration tests — AcademicResult endpoints & approval workflow.
"""

import pytest
from api.models import AcademicResult, Course, CourseOffering, CourseRegistration
from .factories import AcademicResultFactory, StudentProfileFactory


def ensure_result_registration(student, course_code, semester_id, tutor=None):
    parts = semester_id.split('_')
    course, _ = Course.objects.get_or_create(
        code=course_code,
        defaults={'title': course_code, 'credits': 3, 'department': student.department or 'Nursing'},
    )
    offering, _ = CourseOffering.objects.get_or_create(
        course=course,
        year=int(parts[0]),
        semester=parts[2],
        level=student.level,
        semester_type='REGULAR',
        programme_id='',
        defaults={'tutor': tutor, 'is_registration_open': True},
    )
    CourseRegistration.objects.get_or_create(student=student, offering=offering)
    return offering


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
        ensure_result_registration(student_profile, 'NUR101', '2024_2025_1')
        resp = admin_client.post('/api/v1/results/bulk-upload/', {
            'records': [{
                'student': student_profile.pk,
                'course_code': 'NUR101',
                'quiz_score': 18,
                'midsem_score': 22,
                'status': 'DRAFT',
                'semester_id': '2024_2025_1',
            }],
        }, format='json')
        assert resp.status_code == 200
        assert AcademicResult.objects.filter(course_code='NUR101').exists()

    def test_update_result_scores(self, admin_client, student_profile):
        result = AcademicResultFactory(student=student_profile, course_code='HAP111')
        ensure_result_registration(student_profile, 'HAP111', result.semester_id)
        resp = admin_client.post('/api/v1/results/bulk-upload/', {
            'records': [{
                'student': student_profile.pk,
                'course_code': 'HAP111',
                'exam_score': 55,
                'semester_id': result.semester_id,
            }],
        }, format='json')
        assert resp.status_code == 200
        result.refresh_from_db()
        assert result.exam_score == 55

    def test_approval_workflow_submit(self, admin_client, student_profile):
        result = AcademicResultFactory(
            student=student_profile, course_code='HAP111', status='DRAFT'
        )
        ensure_result_registration(student_profile, 'HAP111', result.semester_id)
        resp = admin_client.post('/api/v1/results/bulk-upload/', {
            'records': [{
                'student': student_profile.pk,
                'course_code': 'HAP111',
                'status': 'SUBMITTED',
                'semester_id': result.semester_id,
            }],
        }, format='json')
        assert resp.status_code == 200
        result.refresh_from_db()
        assert result.status == 'SUBMITTED'

    def test_approval_workflow_dept_approve(self, admin_client, student_profile):
        result = AcademicResultFactory(
            student=student_profile, course_code='HAP111', status='SUBMITTED'
        )
        resp = admin_client.post('/api/v1/results/dept-approve/', {
            'ids': [result.pk],
        }, format='json')
        assert resp.status_code == 200
        result.refresh_from_db()
        assert result.status == 'DEPT_APPROVED'

    def test_approval_workflow_publish(self, admin_client, student_profile):
        result = AcademicResultFactory(
            student=student_profile, course_code='HAP111', status='PRINCIPAL_APPROVED'
        )
        resp = admin_client.post('/api/v1/results/publish/', {
            'ids': [result.pk],
        }, format='json')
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

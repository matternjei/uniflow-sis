import pytest
from rest_framework import status
from django.contrib.auth.models import User
from api.models import StudentProfile, CourseOffering, Course, AcademicResult

from rest_framework.test import APIClient

@pytest.mark.django_db
class TestResultsVisibility:
    @pytest.fixture
    def setup_data(self):
        # Create student
        user = User.objects.create_user(username='student1', password='pass', email='s1@test.com')
        profile = StudentProfile.objects.create(user=user, firebase_uid='student1', student_id='ST001')
        
        # Create course & offering
        course = Course.objects.create(code='NUR101', title='Nursing 101', credits=3)
        offering = CourseOffering.objects.create(
            course=course, year=2024, semester='1', 
            is_registration_open=True
        )
        
        # Create results in various statuses
        res_submitted = AcademicResult.objects.create(
            student=profile, course_code='NUR101', semester_id='2024_1',
            quiz_score=10, midsem_score=20, status='SUBMITTED', is_ca_published=True
        )
        res_draft = AcademicResult.objects.create(
            student=profile, course_code='NUR102', semester_id='2024_1',
            quiz_score=5, midsem_score=5, status='DRAFT', is_ca_published=False
        )
        res_published = AcademicResult.objects.create(
            student=profile, course_code='NUR103', semester_id='2024_1',
            quiz_score=15, midsem_score=25, status='PUBLISHED', is_ca_published=True
        )
        
        return user, profile, res_submitted, res_draft, res_published

    def test_student_can_see_submitted_results(self, setup_data):
        client = APIClient()
        user, profile, res_sub, res_draft, res_pub = setup_data
        client.force_authenticate(user=user)
        
        response = client.get('/api/v1/results/')
        assert response.status_code == status.HTTP_200_OK
        
        results = response.data
        if isinstance(results, dict) and 'results' in results:
            results = results['results']
        
        # Student should see SUBMITTED and PUBLISHED, but NOT DRAFT
        result_codes = [r['course_code'] for r in results]
        
        assert 'NUR101' in result_codes # SUBMITTED
        assert 'NUR103' in result_codes # PUBLISHED
        assert 'NUR102' not in result_codes # DRAFT (should remain hidden)
        
        # Verify SUBMITTED result has is_ca_published=True
        sub_res = next(r for r in results if r['course_code'] == 'NUR101')
        assert sub_res['status'] == 'SUBMITTED'
        assert sub_res['is_ca_published'] is True

    def test_student_can_filter_published_results(self, setup_data):
        client = APIClient()
        user, profile, res_sub, res_draft, res_pub = setup_data
        client.force_authenticate(user=user)
        
        # Request strictly PUBLISHED results
        response = client.get('/api/v1/results/?status=PUBLISHED')
        assert response.status_code == status.HTTP_200_OK
        
        results = response.data
        if isinstance(results, dict) and 'results' in results:
            results = results['results']
            
        result_codes = [r['course_code'] for r in results]
        
        assert 'NUR103' in result_codes # PUBLISHED
        assert 'NUR101' not in result_codes # SUBMITTED (should be filtered out)
        assert len(results) == 1

    def test_student_cannot_filter_draft_results(self, setup_data):
        client = APIClient()
        user, profile, res_sub, res_draft, res_pub = setup_data
        client.force_authenticate(user=user)
        
        # Request strictly DRAFT results (which are hidden from students)
        response = client.get('/api/v1/results/?status=DRAFT')
        assert response.status_code == status.HTTP_200_OK
        
        results = response.data
        if isinstance(results, dict) and 'results' in results:
            results = results['results']
            
        assert len(results) == 0 # Should return nothing for forbidden statuses

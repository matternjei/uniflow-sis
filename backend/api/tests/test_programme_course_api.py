from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework.test import APIClient

from api.models import Course, Department, Programme, ProgrammeCourse


class ProgrammeCourseApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='curriculum-admin', password='x')
        self.client = APIClient()
        self.client.force_authenticate(self.user)

        department = Department.objects.create(name='Nursing', code='NUR')
        self.programme_a = Programme.objects.create(
            name='Diploma in Nursing',
            award_type='DIPLOMA',
            department=department,
        )
        self.programme_b = Programme.objects.create(
            name='BSc Nursing',
            award_type='BSC',
            department=department,
        )
        course_a = Course.objects.create(code='NUR101', title='Foundations', credits=3, department='Nursing')
        course_b = Course.objects.create(code='NUR102', title='Practice', credits=3, department='Nursing')
        ProgrammeCourse.objects.create(
            programme=self.programme_a,
            course=course_a,
            level_id=100,
            semester_number=1,
        )
        ProgrammeCourse.objects.create(
            programme=self.programme_b,
            course=course_b,
            level_id=100,
            semester_number=1,
        )

    def test_programme_courses_filter_by_programme(self):
        response = self.client.get(f'/api/v1/programme-courses/?programme={self.programme_a.id}')

        self.assertEqual(response.status_code, 200)
        rows = response.data.get('results', response.data)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['programme'], self.programme_a.id)

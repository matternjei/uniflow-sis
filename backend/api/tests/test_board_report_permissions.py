from django.contrib.auth.models import Group, Permission, User
from django.contrib.contenttypes.models import ContentType
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from api.models import AcademicResult, Course, StaffProfile, StudentProfile


@override_settings(
    DATABASES={
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': ':memory:',
        }
    },
)
class TestBoardReportPermissions(TestCase):
    def setUp(self):
        content_type = ContentType.objects.get(app_label='api', model='uniflow_permission')
        self.analytics_permission = Permission.objects.get(
            content_type=content_type,
            codename='reports.view_analytics',
        )
        for role in ('HOD', 'Principal', 'Tutor'):
            group, _ = Group.objects.get_or_create(name=role)
            group.permissions.add(self.analytics_permission)

        Course.objects.create(code='NUR101', title='Nursing 101', department='Nursing')
        Course.objects.create(code='MID101', title='Midwifery 101', department='Midwifery')
        student_user = User.objects.create_user(username='board_student', password='x')
        student = StudentProfile.objects.create(
            user=student_user,
            firebase_uid='board_student',
            student_id='BOARD001',
            level=100,
            status='Active',
        )
        AcademicResult.objects.create(
            student=student,
            course_code='NUR101',
            semester_id='2025_2026_1',
            score=70,
            status='PUBLISHED',
        )
        AcademicResult.objects.create(
            student=student,
            course_code='MID101',
            semester_id='2025_2026_1',
            score=65,
            status='PUBLISHED',
        )

        self.client = APIClient()

    def _staff_user(self, username, group_name):
        user = User.objects.create_user(username=username, password='x', is_staff=True)
        group, _ = Group.objects.get_or_create(name=group_name)
        user.groups.add(group)
        return user

    def test_board_report_requires_analytics_permission(self):
        user = self._staff_user('board_custom_staff', 'CustomStaff')
        self.client.force_authenticate(user=user)

        response = self.client.get('/api/v1/results/board-report/')

        self.assertEqual(response.status_code, 403)

    def test_board_report_scopes_hod_to_department(self):
        hod = self._staff_user('board_hod', 'HOD')
        StaffProfile.objects.create(user=hod, firebase_uid='board_hod', role='HOD', department='Nursing')
        self.client.force_authenticate(user=hod)

        response = self.client.get('/api/v1/results/board-report/')

        self.assertEqual(response.status_code, 200)
        self.assertEqual([row['course_code'] for row in response.json()], ['NUR101'])

    def test_board_report_allows_principal_global_access(self):
        principal = self._staff_user('board_principal', 'Principal')
        self.client.force_authenticate(user=principal)

        response = self.client.get('/api/v1/results/board-report/')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [row['course_code'] for row in response.json()],
            ['MID101', 'NUR101'],
        )

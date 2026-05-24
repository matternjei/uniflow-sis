from datetime import timedelta

from django.contrib.auth.models import Group, User
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from api.models.academics import (
    AcademicConfig,
    Course,
    CourseOffering,
    CourseRegistration,
    Department,
    Programme,
    ProgrammeCourse,
    RegistrationClearance,
)
from api.models.students import StudentProfile


def group(name: str) -> Group:
    return Group.objects.get_or_create(name=name)[0]


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class LateRegistrationClearanceTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user('admin_late', password='x', is_staff=True)
        self.admin.groups.add(group('Admin'))
        self.student_user = User.objects.create_user('student_late', password='x')
        self.other_user = User.objects.create_user('student_late_other', password='x')

        self.department = Department.objects.create(name='Nursing', code='NUR-LATE')
        self.programme = Programme.objects.create(
            name='BSc Nursing',
            award_type='BSC',
            department=self.department,
            duration_years=4,
        )
        self.course_a = Course.objects.create(code='LATE401', title='Late One', credits=3, department='Nursing')
        self.course_b = Course.objects.create(code='LATE402', title='Late Two', credits=3, department='Nursing')
        ProgrammeCourse.objects.create(programme=self.programme, course=self.course_a, level_id=400, semester_number=1)
        ProgrammeCourse.objects.create(programme=self.programme, course=self.course_b, level_id=400, semester_number=1)
        self.offering_a = CourseOffering.objects.create(
            course=self.course_a,
            semester='1',
            year=2028,
            level=400,
            programme_id=str(self.programme.id),
            is_registration_open=True,
        )
        self.offering_b = CourseOffering.objects.create(
            course=self.course_b,
            semester='1',
            year=2028,
            level=400,
            programme_id=str(self.programme.id),
            is_registration_open=True,
        )
        self.config = AcademicConfig.objects.create(
            academic_year='2028/2029',
            semester='1',
            is_open=True,
            fee_gate_open=True,
        )
        self.student = StudentProfile.objects.create(
            user=self.student_user,
            firebase_uid='student_late',
            student_id='LATE001',
            level=400,
            status='Active',
            department='Nursing',
            program=str(self.programme.id),
        )
        self.other_student = StudentProfile.objects.create(
            user=self.other_user,
            firebase_uid='student_late_other',
            student_id='LATE002',
            level=400,
            status='Active',
            department='Nursing',
            program=str(self.programme.id),
        )
        self.client = APIClient()
        self.client.force_authenticate(self.student_user)
        self.admin_client = APIClient()
        self.admin_client.force_authenticate(self.admin)

    def _finalize(self, client=None):
        return (client or self.client).post(
            '/api/v1/registrations/finalize/',
            {
                'student': self.student.pk,
                'offerings': [self.offering_a.pk, self.offering_b.pk],
            },
            format='json',
        )

    def test_normal_mode_without_deny_preserves_registration_behavior(self):
        response = self._finalize()
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(CourseRegistration.objects.filter(student=self.student).count(), 2)

    def test_manual_deny_blocks_normal_mode(self):
        RegistrationClearance.objects.create(
            student=self.student,
            academic_config=self.config,
            registration_type='REGULAR',
            status='DENIED',
            reason='Disciplinary block',
            granted_by=self.admin,
        )
        response = self._finalize()
        self.assertEqual(response.status_code, 400)
        self.assertIn('Registration denied', response.json()['detail'])

    def test_late_mode_requires_clearance_for_unregistered_student(self):
        self.config.late_registration_mode = True
        self.config.save()
        response = self._finalize()
        self.assertEqual(response.status_code, 400)
        self.assertIn('Late registration requires clearance', response.json()['detail'])

    def test_late_mode_allows_cleared_student_then_locks_changes(self):
        self.config.late_registration_mode = True
        self.config.save()
        RegistrationClearance.objects.create(
            student=self.student,
            academic_config=self.config,
            registration_type='REGULAR',
            status='CLEARED',
            granted_by=self.admin,
        )
        response = self._finalize()
        self.assertEqual(response.status_code, 200, response.content)

        locked = self._finalize()
        self.assertEqual(locked.status_code, 400)
        self.assertIn('Registration locked', locked.json()['detail'])

    def test_schedule_closed_requires_clearance_for_unregistered_student(self):
        self.config.is_open = False
        self.config.fee_gate_open = False
        self.config.registration_close_at = timezone.now() - timedelta(minutes=1)
        self.config.save()
        response = self._finalize()
        self.assertEqual(response.status_code, 400)
        self.assertIn('Late registration requires clearance', response.json()['detail'])

    def test_schedule_closed_allows_cleared_student_then_locks_changes(self):
        self.config.is_open = False
        self.config.fee_gate_open = False
        self.config.registration_close_at = timezone.now() - timedelta(minutes=1)
        self.config.late_registration_mode = True
        self.config.save()
        RegistrationClearance.objects.create(
            student=self.student,
            academic_config=self.config,
            registration_type='REGULAR',
            status='CLEARED',
            granted_by=self.admin,
        )
        response = self._finalize()
        self.assertEqual(response.status_code, 200, response.content)

        locked = self._finalize()
        self.assertEqual(locked.status_code, 400)
        self.assertIn('Registration locked', locked.json()['detail'])

    def test_manual_late_mode_requires_clearance_before_schedule_closes(self):
        self.config.registration_close_at = timezone.now() + timedelta(days=1)
        self.config.late_registration_mode = True
        self.config.save()
        response = self._finalize()
        self.assertEqual(response.status_code, 400)
        self.assertIn('Late registration requires clearance', response.json()['detail'])

    def test_pending_endpoint_returns_unregistered_mounted_cohort_only(self):
        self.config.late_registration_mode = True
        self.config.save()
        RegistrationClearance.objects.create(
            student=self.student,
            academic_config=self.config,
            registration_type='REGULAR',
            status='CLEARED',
            granted_by=self.admin,
        )
        response = self.admin_client.get(
            f'/api/v1/registration-clearances/pending/?academic_config_id={self.config.pk}&registration_type=REGULAR'
        )
        self.assertEqual(response.status_code, 200, response.content)
        student_ids = {row['student_id'] for row in response.json()['students']}
        self.assertEqual(student_ids, {'LATE002'})

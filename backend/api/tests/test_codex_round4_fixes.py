"""
Regression tests for the fourth Codex adversarial-review round
(self-review covering notifications/SMS, backend views sweep, services/async,
and frontend-facing API contract).

Covers no-ship findings F1–F8:
  F1 bulk_create UID collision guard
  F2 /me/ fallback never reports staff-only as ADMIN
  F3 Announcement author/audience/priority enforcement
  F4 ServiceRequest student is always stamped from caller
  F5 OnboardingChecklist ownership + step flags locked at create
  F6 SmsLogViewSet restricted to Admin/HOD (Tutor denied)
  F7 Hold.check_actions rejects cross-student enumeration
  F8 CourseRegistration.destroy blocked when a non-DRAFT result exists
"""
from decimal import Decimal
from datetime import date

from django.test import TestCase, override_settings
from django.contrib.auth.models import User, Group
from rest_framework.test import APIClient

from api.models import (
    StudentProfile, StaffProfile,
    Course, CourseOffering, CourseRegistration,
    AcademicConfig, AcademicResult,
    Announcement, ServiceRequest, OnboardingChecklist,
    SmsLog, Hold,
    AcademicSession, Semester,
)


def _ensure_group(name: str) -> Group:
    return Group.objects.get_or_create(name=name)[0]


@override_settings(
    DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}},
)
class MeRoleFallbackTests(TestCase):
    """F2: /me/ fallback must use Group membership, not is_staff, to derive role."""

    def test_tutor_without_staffprofile_returns_tutor_role(self):
        tutor_user = User.objects.create_user(
            username='tutor_uid', password='x', is_staff=True,
        )
        tutor_user.groups.add(_ensure_group('Tutor'))
        client = APIClient()
        client.force_authenticate(user=tutor_user)
        resp = client.get('/api/v1/me/')
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body['role'], 'TUTOR')
        self.assertNotEqual(body['role'], 'ADMIN')

    def test_hod_without_profile_returns_hod_role(self):
        u = User.objects.create_user(username='hod_uid', password='x', is_staff=True)
        u.groups.add(_ensure_group('HOD'))
        client = APIClient()
        client.force_authenticate(user=u)
        resp = client.get('/api/v1/me/')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()['role'], 'HOD')


@override_settings(
    DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}},
)
class AnnouncementImpersonationTests(TestCase):
    """F3: Tutors cannot post as Admin, cannot target ALL, cannot post URGENT."""

    def setUp(self):
        tutor = User.objects.create_user(
            username='tutor_imp', password='x', is_staff=True,
            first_name='Real', last_name='Tutor',
        )
        tutor.groups.add(_ensure_group('Tutor'))
        self.tutor = tutor
        self.tutor_client = APIClient()
        self.tutor_client.force_authenticate(user=tutor)

        admin = User.objects.create_user(
            username='admin_imp', password='x', is_staff=True,
        )
        admin.groups.add(_ensure_group('Admin'))
        self.admin_client = APIClient()
        self.admin_client.force_authenticate(user=admin)

    def test_tutor_cannot_post_to_all_audience(self):
        resp = self.tutor_client.post(
            '/api/v1/announcements/',
            data={
                'title': 'Fake Admin Notice',
                'content': 'All accounts locked.',
                'audience': 'ALL',
                'priority': 'URGENT',
                'author_name': 'Registrar Office',
                'author_role': 'ADMIN',
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 403)
        self.assertEqual(Announcement.objects.count(), 0)

    def test_tutor_dept_announcement_has_server_stamped_author(self):
        resp = self.tutor_client.post(
            '/api/v1/announcements/',
            data={
                'title': 'Dept Meeting',
                'content': 'Room 301 at 2pm.',
                'audience': 'DEPT',
                'priority': 'NORMAL',
                'author_name': 'SOMEONE ELSE',
                'author_role': 'ADMIN',
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 201)
        a = Announcement.objects.get()
        self.assertEqual(a.author_role, 'TUTOR')
        self.assertIn('Real', a.author_name)
        self.assertNotEqual(a.author_name, 'SOMEONE ELSE')

    def test_tutor_cannot_post_urgent_even_on_dept(self):
        resp = self.tutor_client.post(
            '/api/v1/announcements/',
            data={
                'title': 'x', 'content': 'x',
                'audience': 'DEPT', 'priority': 'URGENT',
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 403)

    def test_admin_can_post_urgent_all(self):
        resp = self.admin_client.post(
            '/api/v1/announcements/',
            data={
                'title': 'Exam Update',
                'content': 'Rescheduled.',
                'audience': 'ALL',
                'priority': 'URGENT',
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 201)


@override_settings(
    DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}},
)
class ServiceRequestOwnershipTests(TestCase):
    """F4: Students cannot file a ServiceRequest under another student's identity."""

    def setUp(self):
        u_a = User.objects.create_user(username='stu_a', password='x')
        self.stu_a = StudentProfile.objects.create(
            user=u_a, firebase_uid='stu_a', student_id='A001',
            level=100, status='Active',
        )
        u_b = User.objects.create_user(username='stu_b', password='x')
        self.stu_b = StudentProfile.objects.create(
            user=u_b, firebase_uid='stu_b', student_id='B001',
            level=100, status='Active',
        )
        self.client_a = APIClient()
        self.client_a.force_authenticate(user=u_a)

    def test_student_cannot_target_other_student(self):
        resp = self.client_a.post(
            '/api/v1/service-requests/',
            data={
                'student': self.stu_b.id,
                'type': 'TRANSCRIPT',
                'notes': 'forged',
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 201)
        sr = ServiceRequest.objects.get()
        self.assertEqual(sr.student_id, self.stu_a.id)
        self.assertNotEqual(sr.student_id, self.stu_b.id)

    def test_student_cannot_self_set_ready_status(self):
        resp = self.client_a.post(
            '/api/v1/service-requests/',
            data={
                'type': 'TRANSCRIPT',
                'status': 'READY',
                'document_url': 'https://evil.example/fake.pdf',
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 201)
        sr = ServiceRequest.objects.get()
        self.assertEqual(sr.status, 'PENDING')
        self.assertEqual(sr.document_url, '')

    def test_student_cannot_patch_request_status_or_document(self):
        sr = ServiceRequest.objects.create(
            student=self.stu_a,
            type='TRANSCRIPT',
            status='PENDING',
        )
        resp = self.client_a.patch(
            f'/api/v1/service-requests/{sr.id}/',
            data={
                'status': 'READY',
                'document_url': 'https://evil.example/fake.pdf',
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 403)
        sr.refresh_from_db()
        self.assertEqual(sr.status, 'PENDING')
        self.assertEqual(sr.document_url, '')

    def test_staff_manager_can_update_status_and_document(self):
        admin = User.objects.create_user(username='admin', password='x')
        admin_group, _ = Group.objects.get_or_create(name='Admin')
        admin.groups.add(admin_group)
        sr = ServiceRequest.objects.create(
            student=self.stu_a,
            type='TRANSCRIPT',
            status='PENDING',
        )
        client = APIClient()
        client.force_authenticate(user=admin)
        resp = client.patch(
            f'/api/v1/service-requests/{sr.id}/',
            data={
                'status': 'READY',
                'document_url': 'https://example.edu/transcript.pdf',
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 200, msg=resp.content)
        sr.refresh_from_db()
        self.assertEqual(sr.status, 'READY')
        self.assertEqual(sr.document_url, 'https://example.edu/transcript.pdf')


@override_settings(
    DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}},
)
class OnboardingChecklistOwnershipTests(TestCase):
    """F5: Students cannot create a checklist for someone else and cannot self-mark complete."""

    def setUp(self):
        u_a = User.objects.create_user(username='ob_a', password='x')
        self.stu_a = StudentProfile.objects.create(
            user=u_a, firebase_uid='ob_a', student_id='OB_A',
            level=100, status='Active',
        )
        u_b = User.objects.create_user(username='ob_b', password='x')
        self.stu_b = StudentProfile.objects.create(
            user=u_b, firebase_uid='ob_b', student_id='OB_B',
            level=100, status='Active',
        )
        self.client_a = APIClient()
        self.client_a.force_authenticate(user=u_a)

    def test_student_cannot_target_other_student(self):
        resp = self.client_a.post(
            '/api/v1/onboarding/',
            data={'student': self.stu_b.id,
                  'password_changed': True, 'profile_verified': True,
                  'documents_uploaded': True, 'enrollment_confirmed': True},
            format='json',
        )
        self.assertEqual(resp.status_code, 201)
        checklist = OnboardingChecklist.objects.get()
        self.assertEqual(checklist.student_id, self.stu_a.id)
        self.assertFalse(checklist.password_changed)
        self.assertFalse(checklist.profile_verified)
        self.assertFalse(checklist.documents_uploaded)
        self.assertFalse(checklist.enrollment_confirmed)
        self.assertIsNone(checklist.completed_at)


@override_settings(
    DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}},
)
class SmsLogAccessTests(TestCase):
    """F6: Tutors must not be able to read SMS logs (phone + PII)."""

    def setUp(self):
        SmsLog.objects.create(recipient='+233555000111', message='hello',
                              status='SENT')
        tutor = User.objects.create_user(
            username='tutor_sms', password='x', is_staff=True,
        )
        tutor.groups.add(_ensure_group('Tutor'))
        self.tutor_client = APIClient()
        self.tutor_client.force_authenticate(user=tutor)

        hod = User.objects.create_user(
            username='hod_sms', password='x', is_staff=True,
        )
        hod.groups.add(_ensure_group('HOD'))
        self.hod_client = APIClient()
        self.hod_client.force_authenticate(user=hod)

    def test_tutor_blocked(self):
        resp = self.tutor_client.get('/api/v1/sms-logs/')
        self.assertEqual(resp.status_code, 403)

    def test_hod_allowed(self):
        resp = self.hod_client.get('/api/v1/sms-logs/')
        self.assertEqual(resp.status_code, 200)


@override_settings(
    DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}},
)
class HoldCheckActionsTests(TestCase):
    """F7: Students cannot enumerate another student's holds."""

    def setUp(self):
        u_a = User.objects.create_user(username='h_a', password='x')
        self.stu_a = StudentProfile.objects.create(
            user=u_a, firebase_uid='h_a', student_id='HA',
            level=100, status='Active',
        )
        u_b = User.objects.create_user(username='h_b', password='x')
        self.stu_b = StudentProfile.objects.create(
            user=u_b, firebase_uid='h_b', student_id='HB',
            level=100, status='Active',
        )
        Hold.objects.create(
            student=self.stu_b, student_name='HB',
            type='FINANCIAL', reason='secret debt',
            placed_by=u_a, is_active=True,
        )
        self.client_a = APIClient()
        self.client_a.force_authenticate(user=u_a)

    def test_student_cannot_probe_other(self):
        resp = self.client_a.get(
            '/api/v1/holds/check-actions/?student_id=HB',
        )
        self.assertEqual(resp.status_code, 403)

    def test_student_can_query_self(self):
        resp = self.client_a.get(
            '/api/v1/holds/check-actions/?student_id=HA',
        )
        self.assertEqual(resp.status_code, 200)


@override_settings(
    DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}},
)
class BulkCreateUidCollisionTests(TestCase):
    """F1: bulk_create must not attach a StudentProfile to a staff user's UID."""

    def setUp(self):
        staff_u = User.objects.create_user(
            username='shared_uid', password='x', is_staff=True,
        )
        staff_u.groups.add(_ensure_group('Tutor'))
        StaffProfile.objects.create(
            user=staff_u, firebase_uid='shared_uid',
            role='TUTOR', department='Nursing',
        )
        admin_u = User.objects.create_user(
            username='adm_bulk', password='x', is_staff=True,
        )
        admin_u.groups.add(_ensure_group('Admin'))
        self.admin_client = APIClient()
        self.admin_client.force_authenticate(user=admin_u)

    def test_collision_is_skipped(self):
        resp = self.admin_client.post(
            '/api/v1/students/bulk-create/',
            data={'students': [{
                'student_id': 'S-NEW-1',
                'firebase_uid': 'shared_uid',
                'name': 'Ghost Student',
            }]},
            format='json',
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()['created'], 0)
        self.assertFalse(
            StudentProfile.objects.filter(student_id='S-NEW-1').exists()
        )


@override_settings(
    DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}},
)
class RegistrationDestroyGuardTests(TestCase):
    """F8: A student cannot drop a registration whose result has left DRAFT."""

    def setUp(self):
        session = AcademicSession.objects.create(
            start_year=2025, label='2025/2026',
        )
        self.semester = Semester.objects.create(
            academic_session=session, semester_number=1, sequence=1,
            label='FIRST SEMESTER',
        )
        AcademicConfig.objects.create(
            academic_year='2025/2026', semester='1',
            is_open=True, fee_gate_open=True,
        )
        self.course = Course.objects.create(
            code='NUR101', title='Fundamentals', credits=3, department='Nursing',
        )
        student_u = User.objects.create_user(username='rg_stu', password='x')
        self.student = StudentProfile.objects.create(
            user=student_u, firebase_uid='rg_stu', student_id='RG1',
            level=100, status='Active', department='Nursing',
        )
        tutor_u = User.objects.create_user(
            username='rg_tut', password='x', is_staff=True,
        )
        tutor_u.groups.add(_ensure_group('Tutor'))
        self.offering = CourseOffering.objects.create(
            course=self.course, tutor=tutor_u,
            semester='1', year=2025, level=100,
            is_registration_open=True, grading_type='STANDARD',
        )
        self.reg = CourseRegistration.objects.create(
            student=self.student, offering=self.offering,
            registration_type='REGULAR',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=student_u)

    def test_destroy_blocked_when_result_submitted(self):
        AcademicResult.objects.create(
            student=self.student, course_code='NUR101',
            semester_id='2025_2026_1', status='SUBMITTED',
        )
        resp = self.client.delete(f'/api/v1/registrations/{self.reg.id}/')
        self.assertEqual(resp.status_code, 400)
        self.assertTrue(
            CourseRegistration.objects.filter(id=self.reg.id).exists()
        )

    def test_destroy_allowed_on_draft_result(self):
        AcademicResult.objects.create(
            student=self.student, course_code='NUR101',
            semester_id='2025_2026_1', status='DRAFT',
        )
        resp = self.client.delete(f'/api/v1/registrations/{self.reg.id}/')
        self.assertEqual(resp.status_code, 204)
        self.assertFalse(
            CourseRegistration.objects.filter(id=self.reg.id).exists()
        )

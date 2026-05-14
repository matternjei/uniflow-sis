"""
Regression: HOD must be able to POST course-offerings (mount courses) without
touching AcademicConfig, which is Admin-only to write.

Before the fix, AdminCourseMounting.handleSaveSession called
saveAcademicConfig({ isOpen: true }) after every mount — an Admin-only PATCH
that caused HOD to get 403 and a "Failed to save" toast even though the
CourseOffering rows were created successfully.
"""
import json

from django.test import TestCase, override_settings
from django.contrib.auth.models import User, Group
from rest_framework.test import APIClient

from api.models import Course, CourseOffering, AcademicConfig, StaffProfile, AuditLog


@override_settings(
    DATABASES={
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': ':memory:',
        }
    },
)
class TestHODCourseMounting(TestCase):
    """HOD can mount courses; AcademicConfig.is_open must not change."""

    def setUp(self):
        self.hod = User.objects.create_user(username='hod_mount', password='x', is_staff=True)
        self.hod.groups.add(Group.objects.get_or_create(name='HOD')[0])
        StaffProfile.objects.create(user=self.hod, firebase_uid='uid_hod_mount', role='HOD', department='Nursing')

        self.admin = User.objects.create_user(username='adm_mount', password='x', is_staff=True)
        self.admin.groups.add(Group.objects.get_or_create(name='Admin')[0])

        self.course1 = Course.objects.create(code='NUR101', title='Anatomy', credits=3, department='Nursing')
        self.course2 = Course.objects.create(code='NUR102', title='Physiology', credits=3, department='Nursing')

        # Pre-existing AcademicConfig row with is_open=False to confirm it is not touched.
        self.config = AcademicConfig.objects.create(
            academic_year='2025/2026', semester='1', is_open=False,
        )

        self.hod_client = APIClient()
        self.hod_client.force_authenticate(user=self.hod)

        self.admin_client = APIClient()
        self.admin_client.force_authenticate(user=self.admin)

    def _offering_payload(self, course):
        return {
            'course': course.id,
            'semester': '2025_2026_1',
            'year': 2025,
            'level': 100,
        }

    def test_hod_can_post_course_offering(self):
        r = self.hod_client.post(
            '/api/v1/course-offerings/',
            data=json.dumps(self._offering_payload(self.course1)),
            content_type='application/json',
        )
        self.assertIn(r.status_code, (200, 201), msg=r.content)
        self.assertEqual(CourseOffering.objects.filter(course=self.course1).count(), 1)


    def test_mount_saves_programme_id_on_create_and_upsert(self):
        tutor_a = User.objects.create_user(username='tutor_prog_a', password='x')
        tutor_b = User.objects.create_user(username='tutor_prog_b', password='x')
        StaffProfile.objects.create(user=tutor_a, firebase_uid='uid_tutor_prog_a', role='TUTOR', department='Nursing')
        StaffProfile.objects.create(user=tutor_b, firebase_uid='uid_tutor_prog_b', role='TUTOR', department='Nursing')

        payload = self._offering_payload(self.course1)
        payload['tutor'] = tutor_a.id
        payload['programme_id'] = '1'
        r_first = self.hod_client.post(
            '/api/v1/course-offerings/',
            data=json.dumps(payload),
            content_type='application/json',
        )
        self.assertIn(r_first.status_code, (200, 201), msg=r_first.content)
        offering = CourseOffering.objects.get(course=self.course1)
        self.assertEqual(offering.programme_id, '1')
        self.assertEqual(r_first.data['programme_id'], '1')

        payload['tutor'] = tutor_b.id
        payload['programme_id'] = '2'
        r_second = self.hod_client.post(
            '/api/v1/course-offerings/',
            data=json.dumps(payload),
            content_type='application/json',
        )
        self.assertEqual(r_second.status_code, 201, msg=r_second.content)
        self.assertEqual(CourseOffering.objects.filter(course=self.course1).count(), 2)
        self.assertTrue(
            CourseOffering.objects.filter(course=self.course1, programme_id='1').exists()
        )
        self.assertTrue(
            CourseOffering.objects.filter(course=self.course1, programme_id='2').exists()
        )
        self.assertEqual(r_second.data['programme_id'], '2')

    def test_hod_mounting_does_not_mutate_academic_config(self):
        """Mounting must not change AcademicConfig.is_open."""
        for course in (self.course1, self.course2):
            self.hod_client.post(
                '/api/v1/course-offerings/',
                data=json.dumps(self._offering_payload(course)),
                content_type='application/json',
            )

        self.config.refresh_from_db()
        self.assertFalse(
            self.config.is_open,
            'AcademicConfig.is_open must remain unchanged after HOD mounts courses',
        )
        self.assertEqual(CourseOffering.objects.count(), 2)

    def test_hod_cannot_patch_academic_config(self):
        """Backend guard: HOD PATCH on academic-config must return 403."""
        r = self.hod_client.patch(
            f'/api/v1/academic-config/{self.config.id}/',
            data=json.dumps({'is_open': True}),
            content_type='application/json',
        )
        self.assertEqual(r.status_code, 403, msg=r.content)
        self.config.refresh_from_db()
        self.assertFalse(self.config.is_open)

    def test_admin_can_patch_academic_config(self):
        """Admin PATCH on academic-config must succeed (regression guard)."""
        r = self.admin_client.patch(
            f'/api/v1/academic-config/{self.config.id}/',
            data=json.dumps({'is_open': True}),
            content_type='application/json',
        )
        self.assertEqual(r.status_code, 200, msg=r.content)
        self.config.refresh_from_db()
        self.assertTrue(self.config.is_open)

    def test_academic_config_current_returns_open_row(self):
        """/academic-config/current/ must return the is_open=True row, not the lexically newest."""
        AcademicConfig.objects.create(academic_year='2026/2027', semester='1', is_open=True)
        # self.config is 2025/2026 sem 1 is_open=False
        r = self.admin_client.get('/api/v1/academic-config/current/')
        self.assertEqual(r.status_code, 200, msg=r.content)
        self.assertEqual(r.data['academic_year'], '2026/2027')
        self.assertEqual(r.data['semester'], '1')

    def test_academic_config_current_404_when_none_open(self):
        """/academic-config/current/ must return 404 when no semester is open."""
        AcademicConfig.objects.all().update(is_open=False)
        r = self.admin_client.get('/api/v1/academic-config/current/')
        self.assertEqual(r.status_code, 404, msg=r.content)

    def test_academic_config_current_prefers_newest_when_multiple_open(self):
        """When multiple rows are open, current/ picks the newest academic_year+semester."""
        AcademicConfig.objects.filter(pk=self.config.pk).update(is_open=True)
        AcademicConfig.objects.create(academic_year='2026/2027', semester='2', is_open=True)
        r = self.hod_client.get('/api/v1/academic-config/current/')
        self.assertEqual(r.status_code, 200, msg=r.content)
        self.assertEqual(r.data['academic_year'], '2026/2027')
        self.assertEqual(r.data['semester'], '2')

    # ── Department scoping on HOD mounts ─────────────────────────────────────

    def test_hod_cannot_mount_course_in_other_department(self):
        """Nursing HOD trying to mount a Midwifery course → 403, no row written."""
        other = Course.objects.create(code='MID101', title='Midwifery I', credits=3, department='Midwifery')
        r = self.hod_client.post(
            '/api/v1/course-offerings/',
            data=json.dumps(self._offering_payload(other)),
            content_type='application/json',
        )
        self.assertEqual(r.status_code, 403, msg=r.content)
        self.assertFalse(CourseOffering.objects.filter(course=other).exists())

    def test_hod_can_mount_course_in_own_department(self):
        """Nursing HOD mounting a Nursing course → 201."""
        r = self.hod_client.post(
            '/api/v1/course-offerings/',
            data=json.dumps(self._offering_payload(self.course1)),
            content_type='application/json',
        )
        self.assertIn(r.status_code, (200, 201), msg=r.content)
        self.assertEqual(CourseOffering.objects.filter(course=self.course1).count(), 1)

    def test_admin_can_mount_course_in_any_department(self):
        """Admin is not department-scoped."""
        other = Course.objects.create(code='MID102', title='Midwifery II', credits=3, department='Midwifery')
        r = self.admin_client.post(
            '/api/v1/course-offerings/',
            data=json.dumps(self._offering_payload(other)),
            content_type='application/json',
        )
        self.assertEqual(r.status_code, 201, msg=r.content)
        self.assertEqual(CourseOffering.objects.filter(course=other).count(), 1)

    def test_hod_cannot_patch_offering_in_other_department(self):
        """HOD PATCH on a Midwifery offering → 403."""
        other = Course.objects.create(code='MID103', title='Midwifery III', credits=3, department='Midwifery')
        offering = CourseOffering.objects.create(
            course=other, semester='2025_2026_1', year=2025, level=100,
        )
        r = self.hod_client.patch(
            f'/api/v1/course-offerings/{offering.id}/',
            data=json.dumps({'type': 'ELECTIVE'}),
            content_type='application/json',
        )
        self.assertEqual(r.status_code, 403, msg=r.content)

    # ── Upsert audit + mount_meta response ───────────────────────────────────

    def test_fresh_mount_creates_audit_log_with_create_action(self):
        """First-time mount emits COURSE_MOUNT_CREATED with old_value=None."""
        self.hod_client.post(
            '/api/v1/course-offerings/',
            data=json.dumps(self._offering_payload(self.course1)),
            content_type='application/json',
        )
        log = AuditLog.objects.filter(action='COURSE_MOUNT_CREATED', entity_name='CourseOffering').first()
        self.assertIsNotNone(log, 'COURSE_MOUNT_CREATED audit log missing')
        self.assertIsNone(log.old_value)
        self.assertEqual(log.user_id, self.hod.username)

    def test_upsert_creates_audit_log_on_overwrite(self):
        """Re-mount with a different tutor → COURSE_MOUNT_UPDATED with before/after."""
        tutor_a = User.objects.create_user(username='tutor_a', password='x')
        tutor_b = User.objects.create_user(username='tutor_b', password='x')
        StaffProfile.objects.create(user=tutor_a, firebase_uid='uid_tutor_a', role='TUTOR', department='Nursing')
        StaffProfile.objects.create(user=tutor_b, firebase_uid='uid_tutor_b', role='TUTOR', department='Nursing')

        payload = self._offering_payload(self.course1)
        payload['tutor'] = tutor_a.id
        self.hod_client.post('/api/v1/course-offerings/', data=json.dumps(payload), content_type='application/json')

        payload['tutor'] = tutor_b.id
        self.hod_client.post('/api/v1/course-offerings/', data=json.dumps(payload), content_type='application/json')

        log = AuditLog.objects.filter(action='COURSE_MOUNT_UPDATED', entity_name='CourseOffering').first()
        self.assertIsNotNone(log, 'COURSE_MOUNT_UPDATED audit log missing')
        self.assertEqual(log.old_value.get('tutor_id'), tutor_a.id)
        self.assertEqual(log.new_value.get('tutor_id'), tutor_b.id)

    def test_upsert_response_includes_mount_meta(self):
        """The POST response body carries mount_meta so the frontend can toast."""
        tutor_a = User.objects.create_user(username='tutor_ma', password='x')
        tutor_b = User.objects.create_user(username='tutor_mb', password='x')
        StaffProfile.objects.create(user=tutor_a, firebase_uid='uid_tutor_ma', role='TUTOR', department='Nursing')
        StaffProfile.objects.create(user=tutor_b, firebase_uid='uid_tutor_mb', role='TUTOR', department='Nursing')

        payload = self._offering_payload(self.course1)
        payload['tutor'] = tutor_a.id
        r_first = self.hod_client.post('/api/v1/course-offerings/', data=json.dumps(payload), content_type='application/json')
        self.assertEqual(r_first.status_code, 201, msg=r_first.content)
        self.assertEqual(r_first.data['mount_meta']['is_update'], False)
        self.assertIsNone(r_first.data['mount_meta']['previous_tutor_id'])

        payload['tutor'] = tutor_b.id
        r_second = self.hod_client.post('/api/v1/course-offerings/', data=json.dumps(payload), content_type='application/json')
        self.assertEqual(r_second.status_code, 200, msg=r_second.content)
        self.assertEqual(r_second.data['mount_meta']['is_update'], True)
        self.assertEqual(r_second.data['mount_meta']['previous_tutor_id'], tutor_a.id)

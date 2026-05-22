import io

from django.contrib.auth.models import Group, Permission, User
from django.contrib.contenttypes.models import ContentType
from django.core.management import call_command
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from api.models import StaffProfile, UserPermissionDeny


PHASE1_PERMISSIONS = [
    'users.assign_roles',
    'results.publish',
    'results.approve_principal',
    'results.approve_dept',
    'fees.record_payment',
    'system.settings',
    'reports.audit_log',
]

PHASE2_PERMISSIONS = [
    'students.promote',
    'students.graduate',
    'students.demote',
    'students.update_standing',
    'academics.manage_sessions',
    'academics.manage_config',
    'academics.manage_courses',
    'academics.manage_programmes',
    'academics.manage_mounting',
    'academics.manage_semesters',
    'academics.promotion_rules',
    'fees.manage_catalog',
    'fees.bulk_adjust',
    'fees.manage_bills',
    'fees.bulk_generate',
    'fees.manage_bill_items',
]

PHASE3_PERMISSIONS = [
    'clinical.manage_postings',
    'clinical.record_attendance',
    'clinical.manage_facilities',
    'clinical.manage_allocations',
    'clinical.manage_skills',
    'clinical.log_skills',
    'clinical.manage_osce_stations',
    'clinical.score_osce',
    'attendance.record',
    'attendance.view_summary',
    'attendance.debarment_check',
    'attendance.manage_corrections',
    'attendance.approve_corrections',
    'students.manage_holds',
    'students.manage_clearance',
    'students.manage_nmc',
    'communications.create_announcements',
    'communications.manage_calendar',
    'communications.view_sms_logs',
    'scheduling.manage_exam_slots',
    'scheduling.manage_class_schedules',
    'accommodation.manage_hostels',
    'accommodation.manage_rooms',
    'accommodation.manage_allocations',
    'early_warning.manage_config',
    'early_warning.manage_interventions',
    'results.correct',
    'results.historical_import',
    'results.manage_gpa_snapshots',
    'results.manage_assessment_config',
    'system.manage_request_types',
    'system.view_job_logs',
    'users.manage_guardians',
]

ENFORCED_PERMISSIONS = PHASE1_PERMISSIONS + PHASE2_PERMISSIONS + PHASE3_PERMISSIONS

HOD_ALLOWED = [
    'results.approve_dept',
    'fees.record_payment',
    'students.promote',
    'students.graduate',
    'students.update_standing',
    'academics.manage_courses',
    'academics.manage_programmes',
    'academics.manage_mounting',
    'academics.manage_semesters',
    'fees.manage_catalog',
    'fees.manage_bills',
    'fees.manage_bill_items',
    'clinical.manage_postings',
    'clinical.record_attendance',
    'clinical.manage_facilities',
    'clinical.manage_allocations',
    'clinical.manage_skills',
    'clinical.log_skills',
    'clinical.manage_osce_stations',
    'clinical.score_osce',
    'attendance.record',
    'attendance.view_summary',
    'attendance.debarment_check',
    'attendance.manage_corrections',
    'students.manage_holds',
    'students.manage_clearance',
    'students.manage_nmc',
    'communications.create_announcements',
    'communications.view_sms_logs',
    'scheduling.manage_exam_slots',
    'scheduling.manage_class_schedules',
    'early_warning.manage_interventions',
    'results.correct',
    'results.manage_gpa_snapshots',
    'results.manage_assessment_config',
]

TUTOR_ALLOWED = [
    'clinical.record_attendance',
    'clinical.log_skills',
    'clinical.score_osce',
    'attendance.record',
    'attendance.view_summary',
    'attendance.debarment_check',
    'attendance.manage_corrections',
    'communications.create_announcements',
    'early_warning.manage_interventions',
]


def _group(name):
    return Group.objects.get_or_create(name=name)[0]


def _permission(codename):
    content_type, _ = ContentType.objects.get_or_create(
        app_label='api',
        model='uniflow_permission',
    )
    permission, _ = Permission.objects.get_or_create(
        content_type=content_type,
        codename=codename,
        defaults={'name': codename},
    )
    return permission


def _staff(username, role, department='Nursing'):
    user = User.objects.create_user(username=username, password='x', is_staff=True)
    user.groups.add(_group(role))
    StaffProfile.objects.create(
        user=user,
        firebase_uid=username,
        role='ADMIN' if role == 'Admin' else role.upper(),
        department=department,
    )
    return user


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class Phase3PermissionHardeningTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        for codename in ENFORCED_PERMISSIONS:
            _permission(codename)

        _group('Admin').permissions.add(*[_permission(codename) for codename in ENFORCED_PERMISSIONS])
        _group('HOD').permissions.add(*[_permission(codename) for codename in HOD_ALLOWED])
        _group('Tutor').permissions.add(*[_permission(codename) for codename in TUTOR_ALLOWED])
        _group('Principal').permissions.add(_permission('results.approve_principal'))
        _group('Student')

    def _assert_post_gate(self, user, url, codename, allowed_statuses=(200, 201, 400, 404, 405)):
        self.client.force_authenticate(user=user)
        allowed = self.client.post(url, data={}, format='json')
        self.assertIn(allowed.status_code, allowed_statuses, allowed.content)

        UserPermissionDeny.objects.create(user=user, permission=_permission(codename))
        denied = self.client.post(url, data={}, format='json')
        self.assertEqual(denied.status_code, 403, denied.content)

    def test_clinical_and_osce_writes_require_phase3_codenames(self):
        tutor = _staff('tutor_phase3_clinical', 'Tutor')
        hod = _staff('hod_phase3_clinical', 'HOD')

        self._assert_post_gate(tutor, '/api/v1/clinical/attendance/', 'clinical.record_attendance')
        self._assert_post_gate(tutor, '/api/v1/osce/scores/', 'clinical.score_osce')
        self._assert_post_gate(hod, '/api/v1/clinical/postings/', 'clinical.manage_postings')

    def test_attendance_actions_require_phase3_codenames(self):
        tutor = _staff('tutor_phase3_attendance', 'Tutor')

        self._assert_post_gate(tutor, '/api/v1/attendance/aggregate/', 'attendance.record')
        self._assert_post_gate(tutor, '/api/v1/attendance/debarment-check/', 'attendance.debarment_check')
        self._assert_post_gate(tutor, '/api/v1/attendance-corrections/', 'attendance.manage_corrections')

        self.client.force_authenticate(user=tutor)
        summary = self.client.get('/api/v1/attendance/summary/')
        self.assertEqual(summary.status_code, 400, summary.content)
        UserPermissionDeny.objects.create(user=tutor, permission=_permission('attendance.view_summary'))
        denied_summary = self.client.get('/api/v1/attendance/summary/')
        self.assertEqual(denied_summary.status_code, 403, denied_summary.content)

    def test_admin_only_attendance_correction_and_accommodation_role_layers(self):
        hod = _staff('hod_phase3_admin_only', 'HOD')
        hod.user_permissions.add(
            _permission('attendance.approve_corrections'),
            _permission('accommodation.manage_hostels'),
            _permission('accommodation.manage_rooms'),
            _permission('accommodation.manage_allocations'),
        )
        self.client.force_authenticate(user=hod)

        self.assertEqual(self.client.post('/api/v1/attendance-corrections/1/approve/', data={}, format='json').status_code, 403)
        self.assertEqual(self.client.post('/api/v1/hostels/', data={}, format='json').status_code, 403)
        self.assertEqual(self.client.post('/api/v1/rooms/', data={}, format='json').status_code, 403)
        self.assertEqual(self.client.post('/api/v1/room-allocations/', data={}, format='json').status_code, 403)

    def test_governance_and_communications_require_phase3_codenames(self):
        hod = _staff('hod_phase3_governance', 'HOD')
        tutor = _staff('tutor_phase3_comms', 'Tutor')

        self._assert_post_gate(hod, '/api/v1/holds/', 'students.manage_holds')
        self._assert_post_gate(hod, '/api/v1/clearance-records/initiate/', 'students.manage_clearance')
        self._assert_post_gate(hod, '/api/v1/nmc-records/', 'students.manage_nmc')
        self._assert_post_gate(tutor, '/api/v1/announcements/', 'communications.create_announcements')

    def test_remaining_admin_endpoints_require_phase3_codenames(self):
        hod = _staff('hod_phase3_remaining', 'HOD')
        admin = _staff('admin_phase3_remaining', 'Admin')

        self._assert_post_gate(hod, '/api/v1/results/correct/', 'results.correct')
        self._assert_post_gate(hod, '/api/v1/gpa-snapshots/save-snapshot/', 'results.manage_gpa_snapshots')
        self._assert_post_gate(hod, '/api/v1/assessment-config/', 'results.manage_assessment_config')
        self._assert_post_gate(hod, '/api/v1/early-warning/interventions/', 'early_warning.manage_interventions')

        self.client.force_authenticate(user=admin)
        UserPermissionDeny.objects.create(user=admin, permission=_permission('system.manage_request_types'))
        UserPermissionDeny.objects.create(user=admin, permission=_permission('users.manage_guardians'))
        UserPermissionDeny.objects.create(user=admin, permission=_permission('results.historical_import'))
        self.client.raise_request_exception = False
        self.assertNotEqual(self.client.post('/api/v1/request-types/', data={}, format='json').status_code, 403)
        self.assertNotEqual(self.client.post('/api/v1/guardians/', data={}, format='json').status_code, 403)
        self.assertNotEqual(self.client.post('/api/v1/results/historical-import/', data={}, format='json').status_code, 403)
        self.assertNotEqual(self.client.get('/api/v1/job-logs/').status_code, 403)
        self.client.raise_request_exception = True

    def test_deny_override_affects_me_for_phase3_codename(self):
        tutor = _staff('tutor_phase3_me', 'Tutor')
        UserPermissionDeny.objects.create(
            user=tutor,
            permission=_permission('clinical.record_attendance'),
        )
        self.client.force_authenticate(user=tutor)

        response = self.client.get('/api/v1/me/')

        self.assertEqual(response.status_code, 200, response.content)
        body = response.json()
        self.assertNotIn('clinical.record_attendance', body['permissions'])
        self.assertIn('clinical.record_attendance', body['denied_permissions'])

    def test_dry_run_command_prints_56_enforced_codenames_without_lockouts(self):
        output = io.StringIO()

        call_command('check_permission_matrix', stdout=output)

        text = output.getvalue()
        for codename in ENFORCED_PERMISSIONS:
            self.assertIn(codename, text)
        self.assertEqual(len(ENFORCED_PERMISSIONS), 56)
        self.assertIn('Unexpected lockouts: none', text)

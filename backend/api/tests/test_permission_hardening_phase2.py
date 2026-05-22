import io

from django.contrib.auth.models import Group, Permission, User
from django.contrib.contenttypes.models import ContentType
from django.core.management import call_command
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from api.models import StaffProfile, StudentProfile, UserPermissionDeny


ENFORCED_PERMISSIONS = [
    'users.assign_roles',
    'results.publish',
    'results.approve_principal',
    'results.approve_dept',
    'fees.record_payment',
    'system.settings',
    'reports.audit_log',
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

HOD_PERMISSIONS = [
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


def _student(student_id, department='Nursing', current_year=1):
    user = User.objects.create_user(username=f'uid_{student_id}', password='x')
    return StudentProfile.objects.create(
        user=user,
        firebase_uid=f'uid_{student_id}',
        student_id=student_id,
        department=department,
        program='General Nursing',
        current_programme_year=current_year,
        level=100 * current_year,
    )


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class Phase2PermissionHardeningTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        for codename in ENFORCED_PERMISSIONS:
            _permission(codename)

        _group('Admin').permissions.add(*[_permission(codename) for codename in ENFORCED_PERMISSIONS])
        _group('HOD').permissions.add(*[_permission(codename) for codename in HOD_PERMISSIONS])
        _group('Principal').permissions.add(_permission('results.approve_principal'))
        _group('Tutor')
        _group('Student')

    def test_hod_promote_requires_codename_and_same_department(self):
        hod = _staff('hod_promote_phase2', 'HOD', department='Nursing')
        same_dept = _student('P2001', department='Nursing')
        cross_dept = _student('P2002', department='Midwifery')
        self.client.force_authenticate(user=hod)

        allowed = self.client.post(f'/api/v1/students/{same_dept.student_id}/promote/', data={}, format='json')
        self.assertEqual(allowed.status_code, 400, allowed.content)

        cross = self.client.post(f'/api/v1/students/{cross_dept.student_id}/promote/', data={}, format='json')
        self.assertEqual(cross.status_code, 403, cross.content)

        UserPermissionDeny.objects.create(user=hod, permission=_permission('students.promote'))
        denied = self.client.post(f'/api/v1/students/{same_dept.student_id}/promote/', data={}, format='json')
        self.assertEqual(denied.status_code, 403, denied.content)

    def test_hod_standing_update_requires_codename_and_same_department(self):
        hod = _staff('hod_standing_phase2', 'HOD', department='Nursing')
        same_dept = _student('S2001', department='Nursing')
        cross_dept = _student('S2002', department='Midwifery')
        self.client.force_authenticate(user=hod)

        allowed = self.client.patch(
            f'/api/v1/students/{same_dept.student_id}/standing/',
            data={'academic_standing': 'PROBATION'},
            format='json',
        )
        self.assertEqual(allowed.status_code, 200, allowed.content)

        cross = self.client.patch(
            f'/api/v1/students/{cross_dept.student_id}/standing/',
            data={'academic_standing': 'PROBATION'},
            format='json',
        )
        self.assertEqual(cross.status_code, 403, cross.content)

        UserPermissionDeny.objects.create(user=hod, permission=_permission('students.update_standing'))
        denied = self.client.patch(
            f'/api/v1/students/{same_dept.student_id}/standing/',
            data={'academic_standing': 'GOOD_STANDING'},
            format='json',
        )
        self.assertEqual(denied.status_code, 403, denied.content)

    def test_admin_bypass_and_admin_only_role_layer_for_phase2(self):
        admin = _staff('admin_phase2_bypass', 'Admin')
        hod = _staff('hod_admin_only_phase2', 'HOD')
        student = _student('D2001', current_year=1)
        for codename in ['academics.manage_sessions', 'students.demote', 'fees.bulk_adjust']:
            UserPermissionDeny.objects.create(user=admin, permission=_permission(codename))

        self.client.force_authenticate(user=admin)
        session_response = self.client.post('/api/v1/academic-sessions/', data={}, format='json')
        self.assertNotEqual(session_response.status_code, 403, session_response.content)
        demote_response = self.client.post(f'/api/v1/students/{student.student_id}/demote/', data={}, format='json')
        self.assertNotEqual(demote_response.status_code, 403, demote_response.content)
        bulk_adjust_response = self.client.post('/api/v1/fees/bulk-adjust/', data={'adjustments': []}, format='json')
        self.assertNotEqual(bulk_adjust_response.status_code, 403, bulk_adjust_response.content)

        hod.user_permissions.add(
            _permission('academics.manage_sessions'),
            _permission('students.demote'),
            _permission('fees.bulk_adjust'),
        )
        self.client.force_authenticate(user=hod)
        self.assertEqual(self.client.post('/api/v1/academic-sessions/', data={}, format='json').status_code, 403)
        self.assertEqual(self.client.post(f'/api/v1/students/{student.student_id}/demote/', data={}, format='json').status_code, 403)
        self.assertEqual(self.client.post('/api/v1/fees/bulk-adjust/', data={'adjustments': []}, format='json').status_code, 403)

    def test_hod_academic_course_writes_require_codename_and_scope(self):
        hod = _staff('hod_course_phase2', 'HOD', department='Nursing')
        self.client.force_authenticate(user=hod)

        allowed = self.client.post(
            '/api/v1/courses/',
            data={'code': 'NUR201', 'title': 'Nursing Care', 'credits': 3, 'department': 'Nursing'},
            format='json',
        )
        self.assertEqual(allowed.status_code, 201, allowed.content)

        cross = self.client.post(
            '/api/v1/courses/',
            data={'code': 'MID201', 'title': 'Midwifery Care', 'credits': 3, 'department': 'Midwifery'},
            format='json',
        )
        self.assertEqual(cross.status_code, 403, cross.content)

        UserPermissionDeny.objects.create(user=hod, permission=_permission('academics.manage_courses'))
        denied = self.client.post(
            '/api/v1/courses/',
            data={'code': 'NUR202', 'title': 'Nursing Practice', 'credits': 3, 'department': 'Nursing'},
            format='json',
        )
        self.assertEqual(denied.status_code, 403, denied.content)

    def test_finance_catalog_bills_and_items_require_codenames(self):
        hod = _staff('hod_finance_phase2', 'HOD', department='Nursing')
        self.client.force_authenticate(user=hod)

        fee = self.client.post(
            '/api/v1/fees/',
            data={'name': 'Tuition', 'amount': '100.00', 'semester_id': '2025_2026_1'},
            format='json',
        )
        self.assertEqual(fee.status_code, 201, fee.content)

        bill_probe = self.client.post('/api/v1/bills/', data={}, format='json')
        self.assertEqual(bill_probe.status_code, 400, bill_probe.content)

        bill_item_probe = self.client.post('/api/v1/bill-items/', data={}, format='json')
        self.assertEqual(bill_item_probe.status_code, 400, bill_item_probe.content)

        UserPermissionDeny.objects.create(user=hod, permission=_permission('fees.manage_catalog'))
        UserPermissionDeny.objects.create(user=hod, permission=_permission('fees.manage_bills'))
        UserPermissionDeny.objects.create(user=hod, permission=_permission('fees.manage_bill_items'))

        self.assertEqual(
            self.client.post('/api/v1/fees/', data={'name': 'Lab', 'amount': '50.00', 'semester_id': '2025_2026_1'}, format='json').status_code,
            403,
        )
        self.assertEqual(
            self.client.post('/api/v1/bills/', data={}, format='json').status_code,
            403,
        )
        self.assertEqual(self.client.post('/api/v1/bill-items/', data={}, format='json').status_code, 403)

    def test_dry_run_command_prints_23_enforced_codenames_without_lockouts(self):
        output = io.StringIO()

        call_command('check_permission_matrix', stdout=output)

        text = output.getvalue()
        for codename in ENFORCED_PERMISSIONS:
            self.assertIn(codename, text)
        self.assertEqual(len(ENFORCED_PERMISSIONS), 23)
        self.assertIn('Unexpected lockouts: none', text)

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


def _staff(username, role):
    user = User.objects.create_user(username=username, password='x', is_staff=True)
    user.groups.add(_group(role))
    StaffProfile.objects.create(
        user=user,
        firebase_uid=username,
        role='ADMIN' if role == 'Admin' else role.upper(),
        department='Nursing',
    )
    return user


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class Phase1PermissionHardeningTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        for codename in PHASE1_PERMISSIONS:
            _permission(codename)

        admin_group = _group('Admin')
        admin_group.permissions.add(*[_permission(codename) for codename in PHASE1_PERMISSIONS])
        _group('HOD').permissions.add(_permission('results.approve_dept'), _permission('fees.record_payment'))
        _group('Principal').permissions.add(_permission('results.approve_principal'))
        _group('Tutor')
        _group('Student')

    def test_admin_bypasses_codename_denies_for_role_assignment(self):
        admin = _staff('admin_perm_bypass', 'Admin')
        target = User.objects.create_user(username='target_perm_user', password='x')
        UserPermissionDeny.objects.create(
            user=admin,
            permission=_permission('users.assign_roles'),
        )
        self.client.force_authenticate(user=admin)

        response = self.client.post('/api/v1/users/target_perm_user/permissions/', data={}, format='json')

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()['user_id'], 'target_perm_user')

    def test_hod_department_approval_requires_codename(self):
        hod = _staff('hod_approve_gate', 'HOD')
        self.client.force_authenticate(user=hod)
        allowed = self.client.post('/api/v1/results/dept-approve/', data={'ids': []}, format='json')
        self.assertEqual(allowed.status_code, 400, allowed.content)

        UserPermissionDeny.objects.create(
            user=hod,
            permission=_permission('results.approve_dept'),
        )
        denied = self.client.post('/api/v1/results/dept-approve/', data={'ids': []}, format='json')
        self.assertEqual(denied.status_code, 403, denied.content)

    def test_principal_approval_requires_codename(self):
        principal = _staff('principal_approve_gate', 'Principal')
        self.client.force_authenticate(user=principal)
        allowed = self.client.post('/api/v1/results/principal-approve/', data={'ids': []}, format='json')
        self.assertEqual(allowed.status_code, 400, allowed.content)

        UserPermissionDeny.objects.create(
            user=principal,
            permission=_permission('results.approve_principal'),
        )
        denied = self.client.post('/api/v1/results/principal-approve/', data={'ids': []}, format='json')
        self.assertEqual(denied.status_code, 403, denied.content)

    def test_hod_payment_write_requires_record_payment_codename(self):
        hod = _staff('hod_payment_gate', 'HOD')
        self.client.force_authenticate(user=hod)
        allowed = self.client.post('/api/v1/payments/', data={}, format='json')
        self.assertEqual(allowed.status_code, 400, allowed.content)

        UserPermissionDeny.objects.create(
            user=hod,
            permission=_permission('fees.record_payment'),
        )
        denied = self.client.post('/api/v1/payments/', data={}, format='json')
        self.assertEqual(denied.status_code, 403, denied.content)

    def test_audit_logs_are_admin_only_after_hardening(self):
        hod = _staff('hod_audit_gate', 'HOD')
        _group('HOD').permissions.add(_permission('reports.audit_log'))
        self.client.force_authenticate(user=hod)
        hod_response = self.client.get('/api/v1/audit-logs/')
        self.assertEqual(hod_response.status_code, 403, hod_response.content)

        admin = _staff('admin_audit_gate', 'Admin')
        self.client.force_authenticate(user=admin)
        admin_response = self.client.get('/api/v1/audit-logs/')
        self.assertEqual(admin_response.status_code, 200, admin_response.content)

    def test_deny_override_subtracts_inherited_permission_from_me(self):
        hod = _staff('hod_deny_me', 'HOD')
        UserPermissionDeny.objects.create(
            user=hod,
            permission=_permission('results.approve_dept'),
        )
        self.client.force_authenticate(user=hod)

        response = self.client.get('/api/v1/me/')

        self.assertEqual(response.status_code, 200, response.content)
        body = response.json()
        self.assertNotIn('results.approve_dept', body['permissions'])
        self.assertIn('results.approve_dept', body['denied_permissions'])

    def test_dry_run_command_prints_active_role_matrix(self):
        output = io.StringIO()

        call_command('check_permission_matrix', stdout=output)

        text = output.getvalue()
        for role in ['Admin', 'HOD', 'Tutor', 'Student', 'Principal']:
            self.assertIn(role, text)
        for codename in PHASE1_PERMISSIONS:
            self.assertIn(codename, text)
        self.assertIn('Unexpected lockouts: none', text)

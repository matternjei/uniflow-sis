from django.contrib.auth.models import Group, User
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from api.models import AuditLog, StaffProfile, UserAuthMap


class LocalPasswordAuthTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='local-admin-uid',
            email='admin@ntcbolga.edu',
            password='not-the-public-test-password',
            first_name='System',
            last_name='Administrator',
        )
        StaffProfile.objects.create(user=self.user, firebase_uid=self.user.username, role='ADMIN')
        UserAuthMap.objects.create(
            user=self.user,
            firebase_uid=self.user.username,
            user_doc_id='admin',
            email=self.user.email,
            role='ADMIN',
        )
        self.client = APIClient()
        cache.clear()

    @override_settings(LOCAL_PASSWORD_AUTH_ENABLED=True)
    def test_local_login_returns_token_and_token_authenticates_api(self):
        response = self.client.post(
            '/api/v1/auth/local-login/',
            {'identifier': 'admin@ntcbolga.edu', 'password': 'not-the-public-test-password'},
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        token = response.data['token']
        self.assertTrue(token.startswith('local:'))
        self.assertEqual(response.data['user']['role'], 'ADMIN')

        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
        me = self.client.get('/api/v1/me/')
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.data['role'], 'ADMIN')

    @override_settings(LOCAL_PASSWORD_AUTH_ENABLED=False)
    def test_local_login_is_disabled_when_setting_is_off(self):
        response = self.client.post(
            '/api/v1/auth/local-login/',
            {'identifier': 'admin@ntcbolga.edu', 'password': '123456'},
            format='json',
        )

        self.assertEqual(response.status_code, 404)

    @override_settings(LOCAL_PASSWORD_AUTH_ENABLED=True)
    def test_shared_fallback_password_is_rejected(self):
        response = self.client.post(
            '/api/v1/auth/local-login/',
            {'identifier': 'admin@ntcbolga.edu', 'password': '123456'},
            format='json',
        )

        self.assertEqual(response.status_code, 401)

    @override_settings(LOCAL_PASSWORD_AUTH_ENABLED=True)
    def test_wrong_password_is_rejected(self):
        response = self.client.post(
            '/api/v1/auth/local-login/',
            {'identifier': 'admin@ntcbolga.edu', 'password': 'wrong'},
            format='json',
        )

        self.assertEqual(response.status_code, 401)

    @override_settings(LOCAL_PASSWORD_AUTH_ENABLED=True)
    def test_failed_login_writes_audit_log_without_password(self):
        response = self.client.post(
            '/api/v1/auth/local-login/',
            {'identifier': 'admin@ntcbolga.edu', 'password': 'wrong-secret'},
            REMOTE_ADDR='203.0.113.10',
            format='json',
        )

        self.assertEqual(response.status_code, 401)
        log = AuditLog.objects.get(action='LOCAL_LOGIN_FAILED')
        self.assertEqual(log.entity_name, 'auth')
        self.assertEqual(log.entity_id, 'admin@ntcbolga.edu')
        self.assertEqual(log.new_value['identifier'], 'admin@ntcbolga.edu')
        self.assertEqual(log.new_value['ip_address'], '203.0.113.10')
        self.assertEqual(log.new_value['reason'], 'bad_password')
        self.assertNotIn('wrong-secret', log.details)
        self.assertNotIn('wrong-secret', str(log.new_value))

    @override_settings(LOCAL_PASSWORD_AUTH_ENABLED=True)
    def test_failed_local_login_is_rate_limited_by_identifier_and_ip(self):
        for _ in range(5):
            response = self.client.post(
                '/api/v1/auth/local-login/',
                {'identifier': 'admin@ntcbolga.edu', 'password': 'wrong'},
                REMOTE_ADDR='198.51.100.7',
                format='json',
            )
            self.assertEqual(response.status_code, 401)

        response = self.client.post(
            '/api/v1/auth/local-login/',
            {'identifier': 'admin@ntcbolga.edu', 'password': 'wrong'},
            REMOTE_ADDR='198.51.100.7',
            format='json',
        )
        self.assertEqual(response.status_code, 429)

    @override_settings(LOCAL_PASSWORD_AUTH_ENABLED=True)
    def test_local_login_supports_principal_account(self):
        principal = User.objects.create_user(
            username='xaFpRNIAMZRYM58pGNpvBiHtHeh2',
            email='principal@ntcbolga.edu',
            password='principal-real-password',
            first_name='College',
            last_name='Principal',
        )
        principal.groups.add(Group.objects.get_or_create(name='Principal')[0])
        StaffProfile.objects.create(
            user=principal,
            firebase_uid=principal.username,
            role='PRINCIPAL',
        )
        UserAuthMap.objects.create(
            user=principal,
            firebase_uid=principal.username,
            user_doc_id='principal',
            email=principal.email,
            role='PRINCIPAL',
        )

        response = self.client.post(
            '/api/v1/auth/local-login/',
            {'identifier': 'principal@ntcbolga.edu', 'password': 'principal-real-password'},
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['user']['role'], 'PRINCIPAL')

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.data['token']}")
        me = self.client.get('/api/v1/me/')
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.data['role'], 'PRINCIPAL')

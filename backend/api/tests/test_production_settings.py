import json
import os
import subprocess
import sys
from pathlib import Path
from textwrap import dedent

from django.test import SimpleTestCase


class TestEnvironmentSensitiveSettings(SimpleTestCase):
    def _production_env(self, overrides=None):
        env = {
            'ENVIRONMENT': 'production',
            'DJANGO_DEBUG': 'false',
            'DJANGO_SECRET_KEY': 'production-secret-for-settings-test',
            'DJANGO_ALLOWED_HOSTS': 'sis.example.edu',
            'CORS_ALLOWED_ORIGINS': 'https://sis.example.edu',
            'CSRF_TRUSTED_ORIGINS': 'https://sis.example.edu',
            'USE_SQLITE_FOR_TESTS': '1',
            'DB_NAME': 'test_db',
            'DB_USER': 'test_user',
            'DB_PASS': 'test_pass',
            'DB_HOST': 'localhost',
            'DB_PORT': '5432',
            'CELERY_BROKER_URL': 'redis://localhost:6379/0',
            'GOOGLE_APPLICATION_CREDENTIALS': 'placeholder-service-account.json',
            'FIREBASE_PROJECT_ID': 'settings-test',
            'EMAIL_BACKEND': 'django.core.mail.backends.smtp.EmailBackend',
            'EMAIL_HOST': 'smtp.example.edu',
            'EMAIL_PORT': '587',
            'DEFAULT_FROM_EMAIL': 'noreply@example.edu',
            'FRONTEND_BASE_URL': 'https://sis.example.edu',
            'LOCAL_PASSWORD_AUTH_ENABLED': 'false',
        }
        if overrides:
            env.update(overrides)
        return env

    def _run_settings(self, env_updates, script):
        backend_dir = Path(__file__).resolve().parents[2]
        os_variables = ('PATH', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP')
        env = {name: os.environ[name] for name in os_variables if name in os.environ}
        env.update(env_updates)
        env.update(
            DJANGO_SETTINGS_MODULE='uniflow.settings',
            PYTHON_DOTENV_DISABLED='1',
            PYTHONDONTWRITEBYTECODE='1',
        )
        command = 'import firebase_admin\nfirebase_admin._apps["settings_test"] = object()\n' + dedent(script)
        return subprocess.run(
            [sys.executable, '-B', '-c', command],
            cwd=backend_dir,
            env=env,
            check=False,
            text=True,
            capture_output=True,
        )

    def _load_settings_snapshot(self, env_updates):
        result = self._run_settings(env_updates, """
            import json
            import uniflow.settings as s
            from django.http import HttpResponse
            from django.middleware.security import SecurityMiddleware
            from django.test import RequestFactory

            requests = RequestFactory()
            middleware = SecurityMiddleware(lambda request: HttpResponse("ok"))
            secure = middleware(requests.get("/", HTTP_HOST="sis.example.edu", HTTP_X_FORWARDED_PROTO="https"))
            plain = middleware(requests.get("/", HTTP_HOST="sis.example.edu"))
            print(json.dumps({
                "SESSION_COOKIE_SECURE": s.SESSION_COOKIE_SECURE,
                "CSRF_COOKIE_SECURE": s.CSRF_COOKIE_SECURE,
                "SECURE_SSL_REDIRECT": s.SECURE_SSL_REDIRECT,
                "SECURE_HSTS_SECONDS": s.SECURE_HSTS_SECONDS,
                "SECURE_HSTS_INCLUDE_SUBDOMAINS": s.SECURE_HSTS_INCLUDE_SUBDOMAINS,
                "SECURE_HSTS_PRELOAD": s.SECURE_HSTS_PRELOAD,
                "CORS_ALLOWED_ORIGINS": s.CORS_ALLOWED_ORIGINS,
                "secure_hsts": secure.get("Strict-Transport-Security"),
                "plain_hsts": plain.get("Strict-Transport-Security"),
                "plain_status": plain.status_code,
            }))
        """)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def test_development_settings_do_not_force_production_https(self):
        snapshot = self._load_settings_snapshot({
            'ENVIRONMENT': 'development',
            'USE_SQLITE_FOR_TESTS': '1',
        })

        self.assertFalse(snapshot['SESSION_COOKIE_SECURE'])
        self.assertFalse(snapshot['CSRF_COOKIE_SECURE'])
        self.assertFalse(snapshot['SECURE_SSL_REDIRECT'])
        self.assertEqual(snapshot['SECURE_HSTS_SECONDS'], 0)
        self.assertIn('http://localhost:3000', snapshot['CORS_ALLOWED_ORIGINS'])

    def test_production_settings_enable_https_and_drop_localhost_cors(self):
        snapshot = self._load_settings_snapshot(self._production_env())

        self.assertTrue(snapshot['SESSION_COOKIE_SECURE'])
        self.assertTrue(snapshot['CSRF_COOKIE_SECURE'])
        self.assertTrue(snapshot['SECURE_SSL_REDIRECT'])
        self.assertEqual(snapshot['SECURE_HSTS_SECONDS'], 31536000)
        self.assertFalse(snapshot['SECURE_HSTS_INCLUDE_SUBDOMAINS'])
        self.assertFalse(snapshot['SECURE_HSTS_PRELOAD'])
        self.assertEqual(snapshot['secure_hsts'], 'max-age=31536000')
        self.assertIsNone(snapshot['plain_hsts'])
        self.assertEqual(snapshot['plain_status'], 301)
        self.assertEqual(snapshot['CORS_ALLOWED_ORIGINS'], ['https://sis.example.edu'])

    def test_production_hsts_flags_are_independent_opt_ins(self):
        cases = (
            ('false', 'false', ''),
            ('true', 'false', '; includeSubDomains'),
            ('false', 'true', '; preload'),
            ('true', 'true', '; includeSubDomains; preload'),
        )
        for include_subdomains, preload, suffix in cases:
            with self.subTest(include_subdomains=include_subdomains, preload=preload):
                snapshot = self._load_settings_snapshot(self._production_env({
                    'SECURE_HSTS_SECONDS': '300',
                    'SECURE_HSTS_INCLUDE_SUBDOMAINS': include_subdomains,
                    'SECURE_HSTS_PRELOAD': preload,
                }))
                self.assertEqual(snapshot['SECURE_HSTS_INCLUDE_SUBDOMAINS'], include_subdomains == 'true')
                self.assertEqual(snapshot['SECURE_HSTS_PRELOAD'], preload == 'true')
                self.assertEqual(snapshot['secure_hsts'], f'max-age=300{suffix}')
                self.assertIsNone(snapshot['plain_hsts'])

    def test_zero_hsts_age_omits_header(self):
        snapshot = self._load_settings_snapshot(self._production_env({
            'SECURE_HSTS_SECONDS': '0',
            'SECURE_HSTS_INCLUDE_SUBDOMAINS': 'true',
            'SECURE_HSTS_PRELOAD': 'true',
        }))
        self.assertIsNone(snapshot['secure_hsts'])
        self.assertIsNone(snapshot['plain_hsts'])

    def test_production_settings_fail_with_improperly_configured(self):
        result = self._run_settings(self._production_env({
            'EMAIL_BACKEND': 'django.core.mail.backends.console.EmailBackend',
        }), 'import uniflow.settings')

        self.assertNotEqual(result.returncode, 0)
        self.assertIn('ImproperlyConfigured', result.stderr)
        self.assertIn('EMAIL_BACKEND cannot be the console backend', result.stderr)

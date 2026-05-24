import json
import os
import subprocess
import sys
from pathlib import Path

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

    def _run_settings_import(self, env_updates):
        backend_dir = Path(__file__).resolve().parents[2]
        env = os.environ.copy()
        env.update(env_updates)
        command = (
            'import firebase_admin; '
            'firebase_admin._apps["settings_test"] = object(); '
            'import uniflow.settings'
        )
        return subprocess.run(
            [sys.executable, '-c', command],
            cwd=backend_dir,
            env=env,
            check=False,
            text=True,
            capture_output=True,
        )

    def _load_settings_snapshot(self, env_updates):
        backend_dir = Path(__file__).resolve().parents[2]
        env = os.environ.copy()
        env.update(env_updates)
        command = (
            'import firebase_admin; '
            'firebase_admin._apps["settings_test"] = object(); '
            'import json; '
            'import uniflow.settings as s; '
            'print(json.dumps({'
            '"SESSION_COOKIE_SECURE": s.SESSION_COOKIE_SECURE, '
            '"CSRF_COOKIE_SECURE": s.CSRF_COOKIE_SECURE, '
            '"SECURE_SSL_REDIRECT": s.SECURE_SSL_REDIRECT, '
            '"SECURE_HSTS_SECONDS": s.SECURE_HSTS_SECONDS, '
            '"CORS_ALLOWED_ORIGINS": s.CORS_ALLOWED_ORIGINS'
            '}))'
        )
        result = subprocess.run(
            [sys.executable, '-c', command],
            cwd=backend_dir,
            env=env,
            check=False,
            text=True,
            capture_output=True,
        )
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
        self.assertGreater(snapshot['SECURE_HSTS_SECONDS'], 0)
        self.assertEqual(snapshot['CORS_ALLOWED_ORIGINS'], ['https://sis.example.edu'])

    def test_production_settings_fail_with_improperly_configured(self):
        result = self._run_settings_import(self._production_env({
            'EMAIL_BACKEND': 'django.core.mail.backends.console.EmailBackend',
        }))

        self.assertNotEqual(result.returncode, 0)
        self.assertIn('ImproperlyConfigured', result.stderr)
        self.assertIn('EMAIL_BACKEND cannot be the console backend', result.stderr)

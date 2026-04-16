"""Phase 1 sanity checks: Celery wired in, email service importable, eager
mode active under tests so no Redis broker is required."""
from django.conf import settings
from django.core import mail
from django.test import TestCase

from api.services.email_service import EmailService, send_result_email_task
from uniflow.celery import app as celery_app


class CeleryWiringTests(TestCase):

    def test_celery_app_loads(self):
        self.assertEqual(celery_app.main, 'uniflow')

    def test_eager_mode_active_in_tests(self):
        self.assertTrue(getattr(settings, 'CELERY_TASK_ALWAYS_EAGER', False))

    def test_django_celery_results_installed(self):
        self.assertIn('django_celery_results', settings.INSTALLED_APPS)


class EmailServiceTests(TestCase):

    def test_send_result_notification_writes_to_outbox(self):
        EmailService().send_result_notification(
            'test@ntcbolga.edu', 'Test Student', 'Anatomy I', 'A',
        )
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn('Anatomy I', mail.outbox[0].body)
        self.assertIn('test@ntcbolga.edu', mail.outbox[0].to)

    def test_result_email_task_runs_eagerly(self):
        result = send_result_email_task.delay(
            'eager@ntcbolga.edu', 'Eager', 'Pharmacology', 'B',
        )
        self.assertTrue(result.successful())
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn('eager@ntcbolga.edu', mail.outbox[0].to)

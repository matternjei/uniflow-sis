"""
PR 8 — Lower-impact automation bundle.

Covers C1 (fee-reminder task), C2 (hold-expiry task), and C3 (manual GPA
recalc endpoint). The two periodic tasks delegate to existing management
commands; we just verify they invoke without raising and write an audit row.
"""
from __future__ import annotations

from decimal import Decimal

from django.contrib.auth.models import Group, User
from django.test import TestCase
from rest_framework.test import APIClient

from api.models.finance import StudentBill
from api.models.governance import Hold
from api.models.results import AcademicResult, GpaSnapshot
from api.models.students import StudentProfile
from api.models.system import AuditLog
from api.services.automation_service import (
    expire_holds_task,
    send_fee_reminders_task,
)

from .test_services import _make_student


class FeeReminderTaskTests(TestCase):
    def test_task_runs_and_audits(self):
        send_fee_reminders_task.delay(min_amount=100.0, dry_run=True).get()
        self.assertEqual(
            AuditLog.objects.filter(action='AUTO_FEE_REMINDERS').count(), 1
        )


class ExpireHoldsTaskTests(TestCase):
    def test_task_runs_and_audits(self):
        expire_holds_task.delay(dry_run=True).get()
        self.assertEqual(
            AuditLog.objects.filter(action='AUTO_EXPIRE_HOLDS').count(), 1
        )


class RecalcGpaEndpointTests(TestCase):
    def setUp(self):
        StudentProfile.objects.all().delete()
        User.objects.exclude(is_superuser=True).delete()
        AcademicResult.objects.all().delete()
        GpaSnapshot.objects.all().delete()
        AuditLog.objects.filter(action='AUTO_RECALC_GPA').delete()

        self.s = _make_student('GPA01', email='gpa01@ntcbolga.edu')
        # Published result so GPAService has something to compute against.
        r = AcademicResult.objects.create(
            student=self.s, course_code='NUR401',
            semester_id='2024_2025_1',
            quiz_score=80, midsem_score=80, exam_score=80,
            quiz_max=100, midsem_max=100, exam_max=100,
            status='PUBLISHED',
        )
        AcademicResult.objects.filter(pk=r.pk).update(
            grade='B', grade_letter='B', grade_point=Decimal('3.00'),
        )

        admin_group, _ = Group.objects.get_or_create(name='Admin')
        admin = User.objects.create_user(username='admin_gpa', password='x')
        admin.groups.add(admin_group)
        self.client = APIClient()
        self.client.force_authenticate(user=admin)

    def test_recalc_endpoint_runs(self):
        resp = self.client.post(
            '/api/v1/automation/recalc-gpa/',
            {'semester_id': '2024_2025_1'},
            format='json',
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        body = resp.json()
        self.assertEqual(body['recalculated'], ['GPA01'])
        self.assertEqual(
            AuditLog.objects.filter(action='AUTO_RECALC_GPA').count(), 1
        )

    def test_recalc_validates_required_field(self):
        resp = self.client.post(
            '/api/v1/automation/recalc-gpa/', {}, format='json',
        )
        self.assertEqual(resp.status_code, 400)

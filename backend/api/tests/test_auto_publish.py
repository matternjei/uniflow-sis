"""
PR 7 — Auto-publish on final approval (opt-in).

Covers the new hook in ``AcademicResultViewSet.principal_approve``:

* default flag (False) preserves the existing two-step approve→publish flow,
* enabling ``AcademicConfig.auto_publish_on_final_approval`` collapses it
  to one step (status flips PRINCIPAL_APPROVED → PUBLISHED in the same call),
* one ``AUTO_PUBLISH_ON_FINAL_APPROVAL`` audit row written when the hook fires.
"""
from __future__ import annotations

from decimal import Decimal

from django.contrib.auth.models import Group, User
from django.test import TestCase
from rest_framework.test import APIClient

from api.models.academics import AcademicConfig
from api.models.results import AcademicResult
from api.models.students import StudentProfile
from api.models.system import AuditLog

from .test_services import _make_student


def _make_dept_approved_result(student, course_code='APR101', semester='2024_2025_1') -> AcademicResult:
    r = AcademicResult.objects.create(
        student=student, course_code=course_code,
        semester_id=semester,
        quiz_score=80, midsem_score=80, exam_score=80,
        quiz_max=100, midsem_max=100, exam_max=100,
        status='DEPT_APPROVED',
    )
    AcademicResult.objects.filter(pk=r.pk).update(
        status='DEPT_APPROVED', grade='B', grade_point=Decimal('3.00'), grade_letter='B',
    )
    return r


class AutoPublishHookTests(TestCase):
    def setUp(self):
        StudentProfile.objects.all().delete()
        User.objects.exclude(is_superuser=True).delete()
        AcademicConfig.objects.all().delete()
        AcademicResult.objects.all().delete()

        self.student = _make_student('AP001', email='ap001@ntcbolga.edu')
        self.r = _make_dept_approved_result(self.student)

        admin_group, _ = Group.objects.get_or_create(name='Admin')
        self.admin = User.objects.create_user(username='admin_pub', password='x')
        self.admin.groups.add(admin_group)
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def _approve(self):
        return self.client.post(
            '/api/v1/results/principal-approve/',
            {'ids': [self.r.id]},
            format='json',
        )

    def test_flag_off_keeps_two_step(self):
        AcademicConfig.objects.create(
            academic_year='2024/2025', semester='1',
            is_open=True, auto_publish_on_final_approval=False,
        )
        resp = self._approve()
        self.assertEqual(resp.status_code, 200, resp.content)
        body = resp.json()
        self.assertEqual(body['auto_published_ids'], [])
        self.r.refresh_from_db()
        self.assertEqual(self.r.status, 'PRINCIPAL_APPROVED')
        self.assertFalse(
            AuditLog.objects.filter(action='AUTO_PUBLISH_ON_FINAL_APPROVAL').exists()
        )

    def test_flag_on_collapses_to_one_step(self):
        AcademicConfig.objects.create(
            academic_year='2024/2025', semester='1',
            is_open=True, auto_publish_on_final_approval=True,
        )
        with self.captureOnCommitCallbacks(execute=True):
            resp = self._approve()
        self.assertEqual(resp.status_code, 200, resp.content)
        body = resp.json()
        self.assertEqual(body['auto_published_ids'], [self.r.id])
        self.r.refresh_from_db()
        self.assertEqual(self.r.status, 'PUBLISHED')
        self.assertEqual(
            AuditLog.objects.filter(
                action='AUTO_PUBLISH_ON_FINAL_APPROVAL',
            ).count(),
            1,
        )

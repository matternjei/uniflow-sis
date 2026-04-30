"""
PR 2 — Auto-debarment automation.

Covers ``AutomationService.apply_debarment_holds`` and the
``POST /api/v1/automation/apply-debarment/`` endpoint:

* over-threshold absences place exactly one ACADEMIC hold per student,
* under-threshold students are not held,
* rerun is idempotent — already-held students appear with
  ``reason='already_held'``,
* dry-run returns the plan but writes nothing,
* one AuditLog row written per commit, attributed to ``system:apply_debarment``.
"""
from __future__ import annotations

from datetime import date, timedelta

from django.contrib.auth.models import Group, User
from django.test import TestCase
from rest_framework.test import APIClient

from api.models.academics import AcademicConfig
from api.models.clinical import ClinicalAttendance, ClinicalPosting
from api.models.governance import Hold
from api.models.students import StudentProfile
from api.models.system import AuditLog
from api.services.automation_service import AutomationService

from .test_services import _make_student


def _make_posting() -> ClinicalPosting:
    return ClinicalPosting.objects.create(
        cohort_label='Y1 2024',
        hospital_name='Bolga Regional',
        ward_name='Medical',
        supervisor_name='Sup. Test',
        start_date=date(2024, 9, 1),
        end_date=date(2025, 6, 30),
    )


def _record_absences(posting, student, n: int) -> None:
    base = date(2024, 10, 1)
    for i in range(n):
        ClinicalAttendance.objects.create(
            posting=posting, student=student,
            date=base + timedelta(days=i), status='ABSENT',
        )


class ApplyDebarmentHoldsServiceTests(TestCase):
    def setUp(self):
        StudentProfile.objects.all().delete()
        User.objects.exclude(is_superuser=True).delete()
        Hold.objects.all().delete()
        AcademicConfig.objects.all().delete()
        AcademicConfig.objects.create(
            academic_year='2024/2025', semester='1',
            is_open=True, absence_debarment_threshold=5,
        )
        self.posting = _make_posting()
        self.over = _make_student('DB001', email='db001@ntcbolga.edu')
        self.under = _make_student('DB002', email='db002@ntcbolga.edu')
        _record_absences(self.posting, self.over, 6)   # over threshold
        _record_absences(self.posting, self.under, 4)  # under threshold

    def test_dry_run_returns_plan_without_writing(self):
        result = AutomationService().apply_debarment_holds(dry_run=True)
        self.assertTrue(result['dry_run'])
        self.assertEqual(result['threshold'], 5)
        self.assertEqual(result['place_count'], 1)
        self.assertEqual(result['skip_count'], 0)
        self.assertFalse(Hold.objects.exists())
        self.assertFalse(AuditLog.objects.filter(action='AUTO_DEBARMENT').exists())

    def test_commit_places_hold_and_writes_audit(self):
        result = AutomationService().apply_debarment_holds(dry_run=False)
        self.assertEqual(result['placed'], ['DB001'])
        holds = Hold.objects.filter(student=self.over, type='ACADEMIC', is_active=True)
        self.assertEqual(holds.count(), 1)
        hold = holds.first()
        self.assertEqual(hold.placed_by_name, 'system:apply_debarment')
        self.assertIn('EXAM_ENTRY', hold.blocked_actions)
        self.assertIn('6 absences', hold.reason)
        # Under-threshold student gets nothing.
        self.assertFalse(Hold.objects.filter(student=self.under).exists())
        # Audit log row.
        rows = AuditLog.objects.filter(action='AUTO_DEBARMENT')
        self.assertEqual(rows.count(), 1)
        self.assertEqual(rows.first().user_id, 'system:apply_debarment')

    def test_rerun_is_idempotent(self):
        AutomationService().apply_debarment_holds(dry_run=False)
        result = AutomationService().apply_debarment_holds(dry_run=False)
        self.assertEqual(result['placed'], [])
        self.assertEqual(result['skip_count'], 1)
        self.assertEqual(result['skipped'][0]['reason'], 'already_held')
        self.assertEqual(
            Hold.objects.filter(student=self.over, type='ACADEMIC').count(), 1
        )
        # Two audit rows total — one per commit, even when zero new holds.
        self.assertEqual(
            AuditLog.objects.filter(action='AUTO_DEBARMENT').count(), 2
        )


class ApplyDebarmentHoldsEndpointTests(TestCase):
    def setUp(self):
        StudentProfile.objects.all().delete()
        User.objects.exclude(is_superuser=True).delete()
        Hold.objects.all().delete()
        AcademicConfig.objects.all().delete()
        AcademicConfig.objects.create(
            academic_year='2024/2025', semester='1',
            is_open=True, absence_debarment_threshold=3,
        )
        self.posting = _make_posting()
        self.s = _make_student('EP010', email='ep010@ntcbolga.edu')
        _record_absences(self.posting, self.s, 4)

        admin_group, _ = Group.objects.get_or_create(name='Admin')
        self.admin = User.objects.create_user(username='admin_dbtests', password='x')
        self.admin.groups.add(admin_group)
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def test_admin_can_apply(self):
        resp = self.client.post(
            '/api/v1/automation/apply-debarment/',
            {'dry_run': False}, format='json',
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()['placed'], ['EP010'])

    def test_unauthenticated_blocked(self):
        anon = APIClient()
        resp = anon.post(
            '/api/v1/automation/apply-debarment/',
            {'dry_run': True}, format='json',
        )
        self.assertIn(resp.status_code, (401, 403))

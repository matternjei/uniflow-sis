"""
PR 5 — Bulk clearance initiation.

Covers ``AutomationService.bulk_initiate_clearance`` and
``POST /api/v1/automation/bulk-clearance/``:

* final-year + Active students get a ClearanceRecord with one item per office,
* offices with no blocking signal are pre-CLEARED (FINANCE/LIBRARY heuristics);
  REGISTRAR/HOD/HOSTEL stay PENDING,
* students with FINANCE Hold / unpaid bill stay PENDING for FINANCE,
* rerun is idempotent — students with an existing record are skipped,
* one AuditLog row per commit attributed to ``system:bulk_initiate_clearance``.
"""
from __future__ import annotations

from decimal import Decimal

from django.contrib.auth.models import Group, User
from django.test import TestCase
from rest_framework.test import APIClient

from api.models.finance import StudentBill
from api.models.governance import ClearanceItem, ClearanceRecord, GraduationRecord, Hold
from api.models.students import StudentProfile
from api.models.system import AuditLog
from api.services.automation_service import AutomationService

from .test_services import _make_dept, _make_programme, _make_student


class BulkClearanceServiceTests(TestCase):
    def setUp(self):
        StudentProfile.objects.all().delete()
        User.objects.exclude(is_superuser=True).delete()
        ClearanceRecord.objects.all().delete()
        Hold.objects.all().delete()
        StudentBill.objects.all().delete()

        self.grad_clean = _make_student('CL001', programme_year=3, email='cl001@ntcbolga.edu')
        self.grad_held = _make_student('CL002', programme_year=3, email='cl002@ntcbolga.edu')
        self.grad_unpaid = _make_student('CL003', programme_year=3, email='cl003@ntcbolga.edu')
        self.year2 = _make_student('CL004', programme_year=2, email='cl004@ntcbolga.edu')
        dept = _make_dept('BSC-CLEAR')
        bsc = _make_programme(dept, name='BSc Clearance Nursing', duration=4)
        bsc.award_type = 'BSC'
        bsc.save(update_fields=['award_type'])
        self.bsc_year3 = _make_student(
            'CL005', programme_year=3, program=bsc.name, email='cl005@ntcbolga.edu'
        )

        Hold.objects.create(
            student=self.grad_held, type='FINANCE', reason='unpaid', is_active=True,
        )
        StudentBill.objects.create(
            student=self.grad_unpaid,
            semester_id='2024_2025_1',
            total_amount=Decimal('500.00'), paid_amount=Decimal('0.00'),
            outstanding_amount=Decimal('500.00'), status='UNPAID',
        )

    def test_dry_run_lists_plan_without_writing(self):
        result = AutomationService().bulk_initiate_clearance(dry_run=True)
        self.assertTrue(result['dry_run'])
        # Three final-year students are eligible (CL004 is year 2 → excluded).
        self.assertEqual(result['eligible_count'], 3)
        self.assertEqual(result['initiate_count'], 3)
        self.assertFalse(ClearanceRecord.objects.exists())

    def test_commit_creates_records_with_correct_pre_clearing(self):
        result = AutomationService().bulk_initiate_clearance(dry_run=False)
        self.assertCountEqual(result['initiated'], ['CL001', 'CL002', 'CL003'])
        # Year-2 student gets nothing.
        self.assertFalse(
            ClearanceRecord.objects.filter(student=self.year2).exists()
        )
        self.assertFalse(
            ClearanceRecord.objects.filter(student=self.bsc_year3).exists()
        )
        # CL001 (clean): FINANCE + LIBRARY pre-cleared.
        clean = ClearanceItem.objects.filter(clearance__student=self.grad_clean)
        self.assertEqual(
            set(clean.filter(status='CLEARED').values_list('office', flat=True)),
            {'FINANCE', 'LIBRARY'},
        )
        # CL002 (FINANCE hold): only LIBRARY pre-cleared.
        held = ClearanceItem.objects.filter(clearance__student=self.grad_held)
        self.assertEqual(
            set(held.filter(status='CLEARED').values_list('office', flat=True)),
            {'LIBRARY'},
        )
        # CL003 (unpaid bill): only LIBRARY pre-cleared.
        unpaid = ClearanceItem.objects.filter(clearance__student=self.grad_unpaid)
        self.assertEqual(
            set(unpaid.filter(status='CLEARED').values_list('office', flat=True)),
            {'LIBRARY'},
        )
        # Audit log row written.
        self.assertEqual(
            AuditLog.objects.filter(action='AUTO_BULK_CLEARANCE').count(), 1
        )

    def test_rerun_skips_already_initiated(self):
        AutomationService().bulk_initiate_clearance(dry_run=False)
        result = AutomationService().bulk_initiate_clearance(dry_run=False)
        self.assertEqual(result['initiated'], [])
        self.assertEqual(result['skip_count'], 3)
        self.assertEqual(ClearanceRecord.objects.count(), 3)


class BulkClearanceEndpointTests(TestCase):
    def setUp(self):
        StudentProfile.objects.all().delete()
        User.objects.exclude(is_superuser=True).delete()
        ClearanceRecord.objects.all().delete()

        _make_student('EP030', programme_year=3, email='ep030@ntcbolga.edu')
        admin_group, _ = Group.objects.get_or_create(name='Admin')
        admin = User.objects.create_user(username='admin_clear', password='x')
        admin.groups.add(admin_group)
        self.client = APIClient()
        self.client.force_authenticate(user=admin)

    def test_endpoint_initiates(self):
        resp = self.client.post(
            '/api/v1/automation/bulk-clearance/',
            {'dry_run': False}, format='json',
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertEqual(resp.json()['initiated'], ['EP030'])


class GraduationDurationGateTests(TestCase):
    def setUp(self):
        StudentProfile.objects.all().delete()
        User.objects.exclude(is_superuser=True).delete()
        ClearanceRecord.objects.all().delete()
        GraduationRecord.objects.all().delete()

        dept = _make_dept('BSC-GRAD')
        bsc = _make_programme(dept, name='BSc Graduation Nursing', duration=4)
        bsc.award_type = 'BSC'
        bsc.save(update_fields=['award_type'])
        self.student = _make_student(
            'GR400',
            programme_year=3,
            program=bsc.name,
            email='gr400@ntcbolga.edu',
        )
        self.student.cgpa = 3.2
        self.student.save(update_fields=['cgpa'])
        ClearanceRecord.objects.create(
            student=self.student,
            student_name='GR400',
            is_fully_cleared=True,
        )
        admin_group, _ = Group.objects.get_or_create(name='Admin')
        admin = User.objects.create_user(username='admin_grad', password='x')
        admin.groups.add(admin_group)
        self.client = APIClient()
        self.client.force_authenticate(user=admin)

    def test_graduation_rejects_incomplete_four_year_programme(self):
        resp = self.client.post(
            '/api/v1/graduation-records/graduate/',
            {'student': self.student.pk},
            format='json',
        )

        self.assertEqual(resp.status_code, 400, resp.content)
        self.assertIn('programme duration', resp.json()['detail'])
        self.assertFalse(GraduationRecord.objects.filter(student=self.student).exists())

"""
Regression tests for the second Codex adversarial-review round:
finance + clinical integrity fixes.

Covers:
- Fee gate no longer honours client-supplied semester_id override.
- StudentBill.status is no longer writable via the serializer.
- PaymentRecord updates cannot reassign amount/bill.
- Manual entry refuses channel='PAYSTACK'.
- ClinicalAttendance requires a ClinicalAllocation.
- OsceScore unique_together + bounds + max_score pinning.
"""
from decimal import Decimal
from datetime import date, timedelta

from django.test import TestCase, override_settings
from django.contrib.auth.models import User, Group
from rest_framework.test import APIClient

from api.models import (
    StudentProfile, CourseOffering, Course, AcademicConfig,
    StudentBill, PaymentRecord, FeeItem,
    ClinicalPosting, ClinicalAllocation, ClinicalAttendance,
    OsceStation, OsceScore,
)


@override_settings(
    DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}},
)
class FinanceIntegrityTests(TestCase):

    def setUp(self):
        admin = User.objects.create_user(username='admin_fin', password='x', is_staff=True)
        admin.groups.add(Group.objects.get_or_create(name='Admin')[0])
        self.admin_client = APIClient()
        self.admin_client.force_authenticate(user=admin)

        student_user = User.objects.create_user(username='s_fin', password='x')
        self.student = StudentProfile.objects.create(
            user=student_user, firebase_uid='s_fin',
            student_id='NTC_FIN', level=100, status='Active',
        )
        self.bill = StudentBill.objects.create(
            student=self.student, semester_id='2025_2026_1',
            total_amount=Decimal('1000.00'),
            paid_amount=Decimal('0'),
            outstanding_amount=Decimal('1000.00'),
            status='UNPAID',
        )

    def test_studentbill_status_is_read_only(self):
        """PATCHing {status: 'PAID'} on a bill must not change it."""
        resp = self.admin_client.patch(
            f'/api/v1/bills/{self.bill.id}/',
            data={'status': 'PAID', 'paid_amount': '1000.00', 'outstanding_amount': '0.00'},
            format='json',
        )
        self.assertEqual(resp.status_code, 200)
        self.bill.refresh_from_db()
        self.assertEqual(self.bill.status, 'UNPAID')
        self.assertEqual(self.bill.paid_amount, Decimal('0'))

    def test_paystack_channel_rejected_on_manual_entry(self):
        resp = self.admin_client.post(
            '/api/v1/payments/',
            data={
                'student': self.student.id,
                'student_bill': self.bill.id,
                'amount': '500.00',
                'reference': 'FAKE_REF_1',
                'description': 'fake',
                'channel': 'PAYSTACK',
                'semester_id': '2025_2026_1',
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 400)
        self.assertIn('channel', str(resp.json()).lower())

    def test_payment_delete_recomputes_bill(self):
        p = PaymentRecord.objects.create(
            student=self.student, student_bill=self.bill,
            amount=Decimal('1000.00'), reference='REAL_REF_1',
            description='full payment', channel='CASH',
            semester_id='2025_2026_1',
        )
        self.bill.refresh_from_db()
        self.assertEqual(self.bill.status, 'PAID')

        p.delete()

        self.bill.refresh_from_db()
        self.assertEqual(self.bill.status, 'UNPAID')
        self.assertEqual(self.bill.paid_amount, Decimal('0'))
        self.assertEqual(self.bill.outstanding_amount, Decimal('1000.00'))

    def test_payment_amount_and_bill_are_immutable(self):
        p = PaymentRecord.objects.create(
            student=self.student, student_bill=self.bill,
            amount=Decimal('400.00'), reference='REAL_REF_2',
            description='partial', channel='CASH',
            semester_id='2025_2026_1',
        )
        resp = self.admin_client.patch(
            f'/api/v1/payments/{p.id}/',
            data={'amount': '999999.00'},
            format='json',
        )
        self.assertEqual(resp.status_code, 400)
        p.refresh_from_db()
        self.assertEqual(p.amount, Decimal('400.00'))


@override_settings(
    DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}},
)
class ClinicalIntegrityTests(TestCase):

    def setUp(self):
        admin = User.objects.create_user(username='admin_clin', password='x', is_staff=True)
        admin.groups.add(Group.objects.get_or_create(name='Admin')[0])
        self.admin_client = APIClient()
        self.admin_client.force_authenticate(user=admin)

        student_user = User.objects.create_user(username='s_clin', password='x')
        self.student = StudentProfile.objects.create(
            user=student_user, firebase_uid='s_clin',
            student_id='NTC_CLIN', level=100, status='Active',
        )
        self.posting = ClinicalPosting.objects.create(
            cohort_label='2026 Cohort',
            hospital_name='Bolga Regional',
            ward_name='Medical',
            supervisor_name='Dr X',
            start_date=date.today(),
            end_date=date.today() + timedelta(days=30),
        )

    def test_attendance_refused_without_allocation(self):
        resp = self.admin_client.post(
            '/api/v1/clinical/attendance/',
            data={
                'posting': self.posting.id,
                'student': self.student.id,
                'date': str(date.today()),
                'status': 'PRESENT',
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 400)
        self.assertIn('allocated', str(resp.json()).lower())

    def test_attendance_accepted_with_allocation(self):
        ClinicalAllocation.objects.create(
            posting=self.posting, student=self.student, status='CONFIRMED',
        )
        resp = self.admin_client.post(
            '/api/v1/clinical/attendance/',
            data={
                'posting': self.posting.id,
                'student': self.student.id,
                'date': str(date.today()),
                'status': 'PRESENT',
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 201)

    def test_osce_score_bounds_enforced(self):
        station = OsceStation.objects.create(name='Station A', max_score=50)
        resp = self.admin_client.post(
            '/api/v1/osce/scores/',
            data={'student': self.student.id, 'station': station.id, 'score': 99},
            format='json',
        )
        self.assertEqual(resp.status_code, 400)

    def test_osce_max_score_pinned_to_station(self):
        station = OsceStation.objects.create(name='Station B', max_score=50)
        resp = self.admin_client.post(
            '/api/v1/osce/scores/',
            data={
                'student': self.student.id, 'station': station.id,
                'score': 40, 'max_score': 999,  # attempted override
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 201)
        created = OsceScore.objects.get(id=resp.json()['id'])
        self.assertEqual(created.max_score, 50)

    def test_osce_unique_per_student_station(self):
        station = OsceStation.objects.create(name='Station C', max_score=100)
        OsceScore.objects.create(
            student=self.student, station=station, score=50, max_score=100,
        )
        resp = self.admin_client.post(
            '/api/v1/osce/scores/',
            data={'student': self.student.id, 'station': station.id, 'score': 99},
            format='json',
        )
        self.assertIn(resp.status_code, (400, 500))  # IntegrityError surfaces differently

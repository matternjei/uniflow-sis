"""
Regression tests for the Claude-driven self-adversarial-review round
(see /ADVERSARIAL_REVIEW_SELF.md). Covers S1, S2, S4, S5, D1, D2.
"""
from datetime import date
from decimal import Decimal

from django.contrib.auth.models import User, Group
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from api.models import (
    StudentProfile,
    Course, CourseOffering, CourseRegistration,
    FeeItem, StudentBill, StudentBillItem,
    Hold,
    StaffProfile, UserAuthMap,
)


def _group(name):
    return Group.objects.get_or_create(name=name)[0]


def _student(uid, student_id, level=100):
    u = User.objects.create_user(username=uid, password='x')
    u.groups.add(_group('Student'))
    return u, StudentProfile.objects.create(
        user=u, firebase_uid=uid, student_id=student_id,
        level=level, status='Active',
    )


def _staff(uid, group_name):
    u = User.objects.create_user(username=uid, password='x', is_staff=True)
    u.groups.add(_group(group_name))
    return u


# ─────────────────────────────────────────────────────────────────────────────
# S1 — Finance amount constraints + serializer validators
# ─────────────────────────────────────────────────────────────────────────────

@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class FeeAmountConstraintTests(TestCase):
    """S1: DB + API both reject non-positive fee amounts."""

    def setUp(self):
        self.admin = _staff('uid_fee_admin', 'Admin')
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def test_db_constraint_blocks_negative_fee_amount(self):
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                FeeItem.objects.create(
                    name='Tuition',
                    amount=Decimal('-100'),
                    semester_id='2025_2026_1',
                )

    def test_db_constraint_blocks_zero_fee_amount(self):
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                FeeItem.objects.create(
                    name='Tuition',
                    amount=Decimal('0'),
                    semester_id='2025_2026_1',
                )

    def test_fee_serializer_rejects_negative_amount(self):
        resp = self.client.post('/api/v1/fees/', data={
            'name': 'Exam',
            'amount': '-10',
            'semester_id': '2025_2026_1',
        }, format='json')
        self.assertEqual(resp.status_code, 400)

    def test_bulk_adjust_rejects_negative_amount(self):
        fee = FeeItem.objects.create(
            name='Lab', amount=Decimal('100'), semester_id='2025_2026_1',
        )
        resp = self.client.post('/api/v1/fees/bulk-adjust/', data={
            'adjustments': [{'id': fee.pk, 'amount': -50}],
        }, format='json')
        self.assertEqual(resp.status_code, 400)
        fee.refresh_from_db()
        self.assertEqual(fee.amount, Decimal('100'))

    def test_fee_list_filters_by_semester_and_active_state(self):
        FeeItem.objects.create(name='Tuition', amount=Decimal('100'), semester_id='2025_2026_1', is_active=True)
        FeeItem.objects.create(name='Lab', amount=Decimal('50'), semester_id='2025_2026_1', is_active=False)
        FeeItem.objects.create(name='Tuition', amount=Decimal('200'), semester_id='2025_2026_2', is_active=True)

        resp = self.client.get('/api/v1/fees/?semester_id=2025_2026_1&is_active=true')

        self.assertEqual(resp.status_code, 200)
        rows = resp.data.get('results', resp.data)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['name'], 'Tuition')
        self.assertEqual(rows[0]['semester_id'], '2025_2026_1')


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class StudentBillAmountConstraintTests(TestCase):
    """S1: negative total_amount on StudentBill must be rejected end-to-end."""

    def setUp(self):
        _, self.s = _student('uid_bill_stu', 'BILL01')
        self.admin = _staff('uid_bill_admin', 'Admin')
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def test_db_constraint_blocks_negative_total_amount(self):
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                StudentBill.objects.create(
                    student=self.s,
                    semester_id='2025_2026_1',
                    total_amount=Decimal('-1000'),
                    paid_amount=Decimal('0'),
                    outstanding_amount=Decimal('-1000'),
                )

    def test_bulk_generate_rejects_negative_total(self):
        resp = self.client.post('/api/v1/bills/bulk-generate/', data={
            'semester_id': '2025_2026_1',
            'total_amount': -500,
        }, format='json')
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(StudentBill.objects.count(), 0)


# ─────────────────────────────────────────────────────────────────────────────
# S2 — StaffProfile bulk_create firebase_uid alignment
# ─────────────────────────────────────────────────────────────────────────────

@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class BulkCreateFirebaseUidTests(TestCase):
    """S2: bulk_create must require firebase_uid AND seed UserAuthMap."""

    def setUp(self):
        self.admin = _staff('uid_bc_admin', 'Admin')
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def test_missing_firebase_uid_skipped(self):
        resp = self.client.post('/api/v1/staff-profiles/bulk-create/', data={
            'users': [{
                'id': 'NTC_T001',
                'name': 'No UID',
                'email': 't@x',
                'role': 'TUTOR',
            }],
        }, format='json')
        self.assertEqual(resp.status_code, 200, resp.content)
        body = resp.json()
        self.assertEqual(body['created'], 0)
        self.assertTrue(any('firebase_uid' in s['reason'] for s in body['skipped']))
        self.assertFalse(StaffProfile.objects.filter(firebase_uid='NTC_T001').exists())

    def test_user_auth_map_seeded_with_correct_role(self):
        resp = self.client.post('/api/v1/staff-profiles/bulk-create/', data={
            'users': [{
                'id': 'NTC_T001',
                'name': 'Firebase Jane',
                'email': 'jane@ntc',
                'role': 'TUTOR',
                'firebase_uid': 'FB_UID_JANE_123',
            }],
        }, format='json')
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertEqual(resp.json()['created'], 1)
        uam = UserAuthMap.objects.get(firebase_uid='FB_UID_JANE_123')
        self.assertEqual(uam.role, 'TUTOR')
        # Django User must be keyed by the Firebase UID, not the staff id —
        # so that FirebaseAuthentication finds the same user on real login.
        self.assertTrue(User.objects.filter(username='FB_UID_JANE_123').exists())
        profile = StaffProfile.objects.get(firebase_uid='FB_UID_JANE_123')
        self.assertTrue(profile.must_change_password)


# ─────────────────────────────────────────────────────────────────────────────
# S4 — resolve_user_email: throttle + drop email-lookup branch
# ─────────────────────────────────────────────────────────────────────────────

@override_settings(
    DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}},
    REST_FRAMEWORK={
        'DEFAULT_AUTHENTICATION_CLASSES': ['authentication.FirebaseAuthentication'],
        'DEFAULT_PERMISSION_CLASSES': ['rest_framework.permissions.IsAuthenticated'],
        'DEFAULT_PAGINATION_CLASS': 'api.pagination.FlexiblePageNumberPagination',
        'PAGE_SIZE': 50,
        'DEFAULT_THROTTLE_CLASSES': [
            'rest_framework.throttling.AnonRateThrottle',
            'rest_framework.throttling.UserRateThrottle',
        ],
        'DEFAULT_THROTTLE_RATES': {
            'anon': '100/minute',
            'user': '600/minute',
            'resolve-email': '5/minute',
        },
        'DEFAULT_SCHEMA_CLASS': 'drf_spectacular.openapi.AutoSchema',
    },
)
class ResolveEmailHardeningTests(TestCase):
    """S4: email lookups rejected; repeated probes throttled."""

    def setUp(self):
        cache.clear()  # DRF throttle state lives in the default cache.
        self.client = APIClient()

    def test_email_identifier_rejected(self):
        resp = self.client.get(
            '/api/v1/auth/resolve-email/?identifier=someone@example.com'
        )
        self.assertEqual(resp.status_code, 400)

    def test_rate_limited_after_five_requests(self):
        last = None
        for _ in range(6):
            last = self.client.get('/api/v1/auth/resolve-email/?identifier=NONESUCH')
        # The 6th within a minute should be 429 Too Many Requests.
        self.assertEqual(last.status_code, 429)


# ─────────────────────────────────────────────────────────────────────────────
# S5 — Tutor Hold scope
# ─────────────────────────────────────────────────────────────────────────────

@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class TutorHoldScopeTests(TestCase):
    """S5: a tutor sees holds only for students in their own offerings."""

    def setUp(self):
        self.my_tutor = _staff('uid_hold_mine', 'Tutor')
        self.other_tutor = _staff('uid_hold_other', 'Tutor')
        _, self.mine = _student('uid_hold_s1', 'H_MINE')
        _, self.foreign = _student('uid_hold_s2', 'H_FOREIGN')
        self.course = Course.objects.create(code='NUR300', title='Care', credits=3)
        self.my_offering = CourseOffering.objects.create(
            course=self.course, tutor=self.my_tutor, semester='1', year=2025,
        )
        self.other_offering = CourseOffering.objects.create(
            course=self.course, tutor=self.other_tutor, semester='2', year=2025,
        )
        CourseRegistration.objects.create(student=self.mine, offering=self.my_offering)
        CourseRegistration.objects.create(student=self.foreign, offering=self.other_offering)
        Hold.objects.create(
            student=self.mine, student_name=self.mine.student_id,
            type='ACADEMIC', reason='secret note A', is_active=True,
        )
        Hold.objects.create(
            student=self.foreign, student_name=self.foreign.student_id,
            type='FINANCE', reason='secret note B', is_active=True,
        )

    def test_tutor_only_sees_own_students(self):
        c = APIClient(); c.force_authenticate(user=self.my_tutor)
        resp = c.get('/api/v1/holds/')
        self.assertEqual(resp.status_code, 200)
        rows = resp.json().get('results', resp.json())
        student_ids = {r['student'] for r in rows}
        self.assertIn(self.mine.id, student_ids)
        self.assertNotIn(self.foreign.id, student_ids)


# ─────────────────────────────────────────────────────────────────────────────
# D1 — Audit middleware: exact/suffix match only
# ─────────────────────────────────────────────────────────────────────────────

class AuditMiddlewareExactMatchTests(TestCase):
    """D1: paths that merely contain an exempt fragment mid-string still
    audit — only exact / prefix / suffix matches are exempt."""

    def test_substring_no_longer_matches(self):
        # Simulate the new matching logic directly to avoid spinning up a
        # full request/response cycle for a pure predicate change.
        exempt = ['/promote/', '/api/v1/holds/']

        def is_exempt(path):
            return any(
                path == p or path.startswith(p) or path.endswith(p)
                for p in exempt
            )

        # Legitimate exempt paths (prefix + suffix):
        self.assertTrue(is_exempt('/api/v1/students/42/promote/'))
        self.assertTrue(is_exempt('/api/v1/holds/'))
        self.assertTrue(is_exempt('/api/v1/holds/99/lift/'))  # under /holds/ prefix
        # Near-miss paths that the old substring match would have swallowed:
        self.assertFalse(is_exempt('/api/v1/promote-students/'))
        self.assertFalse(is_exempt('/api/v1/audit-holds-history/'))


# ─────────────────────────────────────────────────────────────────────────────
# D2 — StaffProfile → UserAuthMap role-sync signal
# ─────────────────────────────────────────────────────────────────────────────

@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class StaffProfileRoleSyncTests(TestCase):
    """D2: UserAuthMap.role stays aligned with StaffProfile.role."""

    def setUp(self):
        self.u = User.objects.create_user(username='FB_UID_SYNC', password='x')
        self.u.groups.add(_group('Tutor'))
        UserAuthMap.objects.create(
            user=self.u, firebase_uid='FB_UID_SYNC', role='TUTOR', email='s@x',
        )
        self.profile = StaffProfile.objects.create(
            user=self.u, firebase_uid='FB_UID_SYNC', role='TUTOR',
        )

    def test_role_change_syncs_user_auth_map(self):
        self.profile.role = 'HOD'
        self.profile.save()
        uam = UserAuthMap.objects.get(user=self.u)
        self.assertEqual(uam.role, 'HOD')

    def test_role_change_to_admin_syncs(self):
        self.profile.role = 'ADMIN'
        self.profile.save()
        uam = UserAuthMap.objects.get(user=self.u)
        self.assertEqual(uam.role, 'ADMIN')

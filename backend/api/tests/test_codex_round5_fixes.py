"""
Regression tests for the fifth Codex adversarial-review round
(Claude-driven self-review after Codex quota exhaustion).

Covers no-ship and medium findings F15–F26:

  HIGH:
  F15 PaymentViewSet rejects bill/student mismatch
  F16 PaymentRecord refuses non-positive amounts
  F17 TutorAssessment student stamped from caller
  F18 Hostel/Room/RoomAllocation not readable by students (cohort),
      students see only their own allocation
  F19 user_permissions POST syncs UserAuthMap.role + writes AuditLog
  F20 _extract_role no longer auto-promotes 'admin-*' / 'hod-*' emails

  MEDIUM:
  F21 Attendance summary action restricted to staff
  F22 Tutors can only touch attendance on offerings they teach
  F23 ClinicalAttendance tutors scoped to postings they supervise
  F24 admin_system_reset requires a confirm_token and a non-prod env
  F25 AuditMiddleware redacts sensitive keys + drops auth/webhook bodies
  F26 GpaSnapshot.save-snapshot rejects out-of-range GPA + writes AuditLog
"""
import hashlib
import json
from datetime import date, time, timedelta
from decimal import Decimal

from django.conf import settings
from django.contrib.auth.models import User, Group
from django.test import TestCase, RequestFactory, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from api.models import (
    StudentProfile,
    AcademicSession, Semester, AcademicConfig,
    CourseOffering, Course, CourseRegistration,
    AttendanceRecord, AttendanceCorrection,
    ClassSchedule, ExamSlot,
    Hostel, Room, RoomAllocation,
    StudentBill, StudentBillItem, PaymentRecord, FeeItem,
    TutorAssessment, AssessmentConfig, AssessmentComponent,
    UserAuthMap,
    AuditLog, SystemFeatureFlag,
    Hold, ClearanceRecord, ClearanceItem, GraduationRecord, ServiceRequest,
    ClinicalPosting, ClinicalAllocation,
    AcademicResult, GpaSnapshot, StaffProfile, StudentProgrammeYearHistory,
)
from authentication import _extract_role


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


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class PaymentCrossStudentGuardTests(TestCase):
    """F15: bill.student must match the student being credited."""

    def setUp(self):
        _, self.alice = _student('uid_alice', 'ALICE01')
        _, self.bob = _student('uid_bob', 'BOB01')
        self.alice.department = 'Nursing'
        self.alice.save(update_fields=['department'])
        self.bob.department = 'Midwifery'
        self.bob.save(update_fields=['department'])
        self.alice_bill = StudentBill.objects.create(
            student=self.alice, semester_id='2025_2026_1',
            total_amount=Decimal('1000'), paid_amount=Decimal('0'),
            outstanding_amount=Decimal('1000'), status='UNPAID',
        )
        self.bob_bill = StudentBill.objects.create(
            student=self.bob, semester_id='2025_2026_1',
            total_amount=Decimal('1000'), paid_amount=Decimal('0'),
            outstanding_amount=Decimal('1000'), status='UNPAID',
        )
        self.admin = _staff('uid_admin_pay', 'Admin')
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def test_mismatched_bill_and_student_rejected(self):
        resp = self.client.post('/api/v1/payments/', data={
            'student': self.bob.pk,
            'student_bill': self.alice_bill.pk,
            'amount': '100.00',
            'reference': 'PAY_MISMATCH_1',
            'description': 'attempt',
            'channel': 'CASH',
            'semester_id': '2025_2026_1',
        }, format='json')
        self.assertEqual(resp.status_code, 400)
        self.assertIn('student_bill', resp.json())

    def test_matching_bill_and_student_accepted(self):
        resp = self.client.post('/api/v1/payments/', data={
            'student': self.alice.pk,
            'student_bill': self.alice_bill.pk,
            'amount': '50.00',
            'reference': 'PAY_OK_1',
            'description': 'ok',
            'channel': 'CASH',
            'semester_id': '2025_2026_1',
        }, format='json')
        self.assertEqual(resp.status_code, 201, resp.content)
        pay = PaymentRecord.objects.get(reference='PAY_OK_1')
        self.assertEqual(pay.student_id, self.alice.id)

    def test_bill_only_payment_binds_student_and_defaults_description(self):
        resp = self.client.post('/api/v1/payments/', data={
            'student_bill': self.alice_bill.pk,
            'amount': '50.00',
            'reference': 'PAY_BILL_ONLY_1',
            'channel': 'CASH',
            'semester_id': '2025_2026_1',
        }, format='json')
        self.assertEqual(resp.status_code, 201, resp.content)
        pay = PaymentRecord.objects.get(reference='PAY_BILL_ONLY_1')
        self.assertEqual(pay.student_id, self.alice.id)
        self.assertEqual(pay.description, 'Manual payment')

    def test_hod_finance_reads_and_writes_are_department_scoped(self):
        hod = _staff('uid_hod_pay', 'HOD')
        StaffProfile.objects.create(user=hod, firebase_uid='uid_hod_pay', role='HOD', department='Nursing')
        self.client.force_authenticate(user=hod)

        list_resp = self.client.get('/api/v1/bills/')
        self.assertEqual(list_resp.status_code, 200)
        rows = list_resp.json().get('results', list_resp.json())
        student_ids = {row['student'] for row in rows}
        self.assertIn(self.alice.id, student_ids)
        self.assertNotIn(self.bob.id, student_ids)

        create_resp = self.client.post('/api/v1/payments/', data={
            'student': self.bob.pk,
            'student_bill': self.bob_bill.pk,
            'amount': '50.00',
            'reference': 'PAY_HOD_CROSS_DEPT',
            'description': 'blocked',
            'channel': 'CASH',
            'semester_id': '2025_2026_1',
        }, format='json')
        self.assertEqual(create_resp.status_code, 400)
        self.assertFalse(PaymentRecord.objects.filter(reference='PAY_HOD_CROSS_DEPT').exists())

    def test_fully_paid_bill_rejects_extra_payment(self):
        PaymentRecord.objects.create(
            student=self.alice,
            student_bill=self.alice_bill,
            amount=Decimal('1000.00'),
            reference='PAY_FULL_1',
            description='full',
            channel='CASH',
            semester_id='2025_2026_1',
        )
        self.alice_bill.refresh_from_db()
        resp = self.client.post('/api/v1/payments/', data={
            'student_bill': self.alice_bill.pk,
            'amount': '1.00',
            'reference': 'PAY_OVER_1',
            'channel': 'CASH',
            'semester_id': '2025_2026_1',
        }, format='json')
        self.assertEqual(resp.status_code, 400)
        self.assertIn('amount', resp.json())

    def test_bill_item_list_filters_by_bill(self):
        fee = FeeItem.objects.create(name='Tuition', amount=Decimal('1000'), semester_id='2025_2026_1')
        StudentBillItem.objects.create(
            bill=self.alice_bill, student=self.alice, semester_id='2025_2026_1',
            fee_item=fee, fee_name='Tuition', amount=Decimal('1000'),
        )
        StudentBillItem.objects.create(
            bill=self.bob_bill, student=self.bob, semester_id='2025_2026_1',
            fee_item=fee, fee_name='Tuition', amount=Decimal('1000'),
        )
        resp = self.client.get('/api/v1/bill-items/', {'bill': self.alice_bill.pk})
        self.assertEqual(resp.status_code, 200, resp.content)
        body = resp.json()
        self.assertEqual(body['count'], 1)
        self.assertEqual(body['results'][0]['bill'], self.alice_bill.pk)


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class PaymentAmountValidationTests(TestCase):
    """F16: amount must be > 0."""

    def setUp(self):
        _, self.s = _student('uid_amt', 'AMT01')
        self.bill = StudentBill.objects.create(
            student=self.s, semester_id='2025_2026_1',
            total_amount=Decimal('1000'), paid_amount=Decimal('0'),
            outstanding_amount=Decimal('1000'), status='UNPAID',
        )
        self.admin = _staff('uid_admin_amt', 'Admin')
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def test_negative_amount_rejected(self):
        resp = self.client.post('/api/v1/payments/', data={
            'student': self.s.pk, 'student_bill': self.bill.pk,
            'amount': '-10.00', 'reference': 'NEG1', 'description': 'bad',
            'channel': 'CASH', 'semester_id': '2025_2026_1',
        }, format='json')
        self.assertEqual(resp.status_code, 400)

    def test_zero_amount_rejected(self):
        resp = self.client.post('/api/v1/payments/', data={
            'student': self.s.pk, 'student_bill': self.bill.pk,
            'amount': '0', 'reference': 'ZERO1', 'description': 'bad',
            'channel': 'CASH', 'semester_id': '2025_2026_1',
        }, format='json')
        self.assertEqual(resp.status_code, 400)


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class TutorAssessmentImpersonationTests(TestCase):
    """F17: student POST cannot set another student's PK."""

    def setUp(self):
        self.alice_u, self.alice = _student('uid_ta_alice', 'TA_A')
        self.bob_u, self.bob = _student('uid_ta_bob', 'TA_B')
        # Gate preconditions — active config + both students registered for
        # the same offering (impersonation attempt must fail closed, not on
        # an unrelated precondition).
        AssessmentConfig.objects.update_or_create(
            semester='1', defaults={'is_active': True, 'questions': []},
        )
        tutor_u = _staff('uid_tutor', 'Tutor')
        course = Course.objects.create(code='NUR101', title='Nursing', credits=3)
        self.offering = CourseOffering.objects.create(
            course=course, semester='1', year=2025, level=100,
            tutor=tutor_u,
        )
        CourseRegistration.objects.create(student=self.alice, offering=self.offering)
        CourseRegistration.objects.create(student=self.bob, offering=self.offering)
        self.client = APIClient()
        self.client.force_authenticate(user=self.alice_u)

    def test_student_cannot_impersonate_other(self):
        resp = self.client.post('/api/v1/tutor-assessments/', data={
            'student': self.bob.pk,
            'course_id': str(self.offering.id),
            'tutor_id': 'uid_tutor',
            'semester': '1',
            'year': 2025,
            'responses': {'q1': 4},
            'comments': 'hi',
        }, format='json')
        self.assertEqual(resp.status_code, 201, resp.content)
        row = TutorAssessment.objects.get(course_id=str(self.offering.id))
        # The server should have overwritten student to Alice's profile.
        self.assertEqual(row.student_id, self.alice.id)
        self.assertNotEqual(row.student_id, self.bob.id)


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class HostelExposureTests(TestCase):
    """F18: students cannot enumerate hostels/rooms; they only see own allocation."""

    def setUp(self):
        self.student_u, self.student = _student('uid_h_stu', 'H_STU')
        self.other_u, self.other = _student('uid_h_other', 'H_OTH')
        self.admin = _staff('uid_h_admin', 'Admin')
        self.hostel = Hostel.objects.create(name='North', code='NH', capacity=50)
        self.room1 = Room.objects.create(hostel=self.hostel, room_number='101', capacity=2)
        self.room2 = Room.objects.create(hostel=self.hostel, room_number='102', capacity=2)
        RoomAllocation.objects.create(
            student=self.student, room=self.room1, semester_id='2025_2026_1',
        )
        RoomAllocation.objects.create(
            student=self.other, room=self.room2, semester_id='2025_2026_1',
        )

    def test_student_cannot_list_hostels(self):
        c = APIClient(); c.force_authenticate(user=self.student_u)
        resp = c.get('/api/v1/hostels/')
        self.assertEqual(resp.status_code, 403)

    def test_student_cannot_list_rooms(self):
        c = APIClient(); c.force_authenticate(user=self.student_u)
        resp = c.get('/api/v1/rooms/')
        self.assertEqual(resp.status_code, 403)

    def test_student_only_sees_own_allocation(self):
        c = APIClient(); c.force_authenticate(user=self.student_u)
        resp = c.get('/api/v1/room-allocations/')
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        rows = data.get('results', data)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['student'], self.student.id)

    def test_admin_sees_both(self):
        c = APIClient(); c.force_authenticate(user=self.admin)
        resp = c.get('/api/v1/room-allocations/')
        self.assertEqual(resp.status_code, 200)
        rows = resp.json().get('results', resp.json())
        self.assertEqual(len(rows), 2)


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class UserPermissionsSyncTests(TestCase):
    """F19: POST /users/<uid>/permissions/ must sync UserAuthMap + AuditLog."""

    def setUp(self):
        self.admin = _staff('uid_perm_admin', 'Admin')
        self.target = User.objects.create_user(username='uid_perm_target', password='x')
        self.target.groups.add(_group('Tutor'))
        UserAuthMap.objects.create(
            user=self.target, firebase_uid='uid_perm_target', role='TUTOR', email='t@x',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def test_role_change_updates_userauthmap_and_auditlog(self):
        resp = self.client.post(
            f'/api/v1/users/uid_perm_target/permissions/',
            data={'base_role': 'HOD'}, format='json',
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        uam = UserAuthMap.objects.get(user=self.target)
        self.assertEqual(uam.role, 'HOD')
        self.assertTrue(
            AuditLog.objects.filter(
                action='ROLE_PERMISSIONS_CHANGED',
                entity_id=str(self.target.pk),
            ).exists()
        )


class ExtractRoleEmailSubstringTests(TestCase):
    """F20: substring match in email must no longer auto-promote."""

    def test_admin_substring_does_not_promote_without_user(self):
        role = _extract_role({'email': 'admin-student@school.gh'}, user=None)
        self.assertEqual(role, 'STUDENT')

    def test_hod_substring_does_not_promote_without_user(self):
        role = _extract_role({'email': 'hod-intern@school.gh'}, user=None)
        self.assertEqual(role, 'STUDENT')

    def test_explicit_claim_still_wins(self):
        role = _extract_role({'email': 'whoever@x', 'role': 'ADMIN'}, user=None)
        self.assertEqual(role, 'ADMIN')


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class AttendanceScopeTests(TestCase):
    """F21 + F22: summary is staff-only; tutors scoped to their offerings."""

    def setUp(self):
        self.tutor = _staff('uid_att_tutor', 'Tutor')
        self.other_tutor = _staff('uid_att_other', 'Tutor')
        self.student_u, self.student = _student('uid_att_stu', 'ATT_STU')
        self.course = Course.objects.create(code='NUR210', title='Foo', credits=3)
        self.my_offering = CourseOffering.objects.create(
            course=self.course, tutor=self.tutor, semester='1', year=2025,
        )
        self.other_offering = CourseOffering.objects.create(
            course=self.course, tutor=self.other_tutor, semester='2', year=2025,
        )

    def test_student_cannot_read_attendance_summary(self):
        c = APIClient(); c.force_authenticate(user=self.student_u)
        resp = c.get(f'/api/v1/attendance/summary/?course={self.my_offering.id}')
        self.assertEqual(resp.status_code, 403)

    def test_tutor_cannot_aggregate_foreign_offering(self):
        c = APIClient(); c.force_authenticate(user=self.tutor)
        resp = c.post('/api/v1/attendance/aggregate/', data={
            'course_id': self.other_offering.id,
            'date': str(date.today()),
            'records': {str(self.student.id): 'PRESENT'},
        }, format='json')
        self.assertEqual(resp.status_code, 403)

    def test_tutor_can_aggregate_own_offering(self):
        c = APIClient(); c.force_authenticate(user=self.tutor)
        resp = c.post('/api/v1/attendance/aggregate/', data={
            'course_id': self.my_offering.id,
            'date': str(date.today()),
            'records': {str(self.student.id): 'PRESENT'},
        }, format='json')
        self.assertEqual(resp.status_code, 200, resp.content)

    def test_aggregate_uses_server_date_and_audit_fields(self):
        c = APIClient(); c.force_authenticate(user=self.tutor)
        resp = c.post('/api/v1/attendance/aggregate/', data={
            'course_id': self.my_offering.id,
            'date': '2001-01-01',
            'records': {str(self.student.id): 'LATE'},
        }, format='json', REMOTE_ADDR='127.0.0.42')
        self.assertEqual(resp.status_code, 200, resp.content)
        row = AttendanceRecord.objects.get(student=self.student, offering=self.my_offering)
        self.assertEqual(row.date, timezone.localdate())
        self.assertEqual(row.status, 'LATE')
        self.assertEqual(row.recorded_by, self.tutor)
        self.assertIsNotNone(row.marked_at)
        self.assertEqual(row.ip_address, '127.0.0.42')

    def test_duplicate_same_day_submission_conflicts_without_overwrite(self):
        AttendanceRecord.objects.create(
            student=self.student,
            offering=self.my_offering,
            date=timezone.localdate(),
            status='PRESENT',
            recorded_by=self.tutor,
        )
        c = APIClient(); c.force_authenticate(user=self.tutor)
        resp = c.post('/api/v1/attendance/aggregate/', data={
            'course_id': self.my_offering.id,
            'records': {str(self.student.id): 'ABSENT'},
        }, format='json')
        self.assertEqual(resp.status_code, 409)
        row = AttendanceRecord.objects.get(student=self.student, offering=self.my_offering)
        self.assertEqual(row.status, 'PRESENT')

    def test_attendance_rows_are_immutable(self):
        row = AttendanceRecord.objects.create(
            student=self.student,
            offering=self.my_offering,
            date=timezone.localdate(),
            status='PRESENT',
            recorded_by=self.tutor,
        )
        c = APIClient(); c.force_authenticate(user=self.tutor)
        patch_resp = c.patch(f'/api/v1/attendance/{row.id}/', data={'status': 'ABSENT'}, format='json')
        delete_resp = c.delete(f'/api/v1/attendance/{row.id}/')
        self.assertEqual(patch_resp.status_code, 405)
        self.assertEqual(delete_resp.status_code, 405)
        row.refresh_from_db()
        self.assertEqual(row.status, 'PRESENT')

    def test_correction_requires_reason_and_admin_approval_changes_effective_summary_only(self):
        admin = _staff('uid_att_admin', 'Admin')
        row = AttendanceRecord.objects.create(
            student=self.student,
            offering=self.my_offering,
            date=timezone.localdate(),
            status='PRESENT',
            recorded_by=self.tutor,
        )
        c = APIClient(); c.force_authenticate(user=self.tutor)
        missing_reason = c.post('/api/v1/attendance-corrections/', data={
            'original_attendance': row.id,
            'new_status': 'ABSENT',
            'reason': '',
        }, format='json')
        self.assertEqual(missing_reason.status_code, 400)
        create_resp = c.post('/api/v1/attendance-corrections/', data={
            'original_attendance': row.id,
            'new_status': 'ABSENT',
            'reason': 'Marked wrong status during verification.',
        }, format='json')
        self.assertEqual(create_resp.status_code, 201, create_resp.content)
        correction = AttendanceCorrection.objects.get()
        admin_client = APIClient(); admin_client.force_authenticate(user=admin)
        approve_resp = admin_client.post(f'/api/v1/attendance-corrections/{correction.id}/approve/', data={}, format='json')
        self.assertEqual(approve_resp.status_code, 200, approve_resp.content)
        row.refresh_from_db()
        self.assertEqual(row.status, 'PRESENT')
        summary = admin_client.get(f'/api/v1/attendance/summary/?course={self.my_offering.id}')
        self.assertEqual(summary.status_code, 200)
        self.assertEqual(summary.json()[str(self.student.id)], {'present': 0, 'absent': 1, 'late': 0})


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class ClinicalAttendanceScopeTests(TestCase):
    """F23: clinical attendance tutors restricted to postings they supervise."""

    def setUp(self):
        self.supervisor = _staff('uid_cl_sup', 'Tutor')
        self.random_tutor = _staff('uid_cl_rand', 'Tutor')
        self.student_u, self.student = _student('uid_cl_stu', 'CL_STU')
        self.posting = ClinicalPosting.objects.create(
            cohort_label='Batch A', hospital_name='Regional', ward_name='Medical',
            supervisor_name='Sup', supervisor=self.supervisor,
            start_date=date.today(), end_date=date.today() + timedelta(days=14),
        )
        ClinicalAllocation.objects.create(
            posting=self.posting, student=self.student, status='CONFIRMED',
        )

    def test_random_tutor_cannot_record_attendance(self):
        c = APIClient(); c.force_authenticate(user=self.random_tutor)
        resp = c.post('/api/v1/clinical/attendance/', data={
            'posting': self.posting.id,
            'student': self.student.id,
            'date': str(date.today()),
            'status': 'PRESENT',
        }, format='json')
        self.assertEqual(resp.status_code, 403)

    def test_supervisor_can_record_attendance(self):
        c = APIClient(); c.force_authenticate(user=self.supervisor)
        resp = c.post('/api/v1/clinical/attendance/', data={
            'posting': self.posting.id,
            'student': self.student.id,
            'date': str(date.today()),
            'status': 'PRESENT',
        }, format='json')
        self.assertEqual(resp.status_code, 201, resp.content)


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class SystemResetGuardrailTests(TestCase):
    """F24: require confirm_token; refuse in production."""

    def setUp(self):
        self.admin = _staff('uid_reset_admin', 'Admin')
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def _token(self):
        payload = (
            f'{self.admin.username}|{date.today().isoformat()}|'
            f'{getattr(settings, "SECRET_KEY", "")}'
        ).encode('utf-8')
        return hashlib.sha256(payload).hexdigest()

    def test_missing_token_allowed_in_non_prod(self):
        # UI-authenticated admin in dev/staging must be able to reset
        # without having to compute a SECRET-derived token on the client.
        resp = self.client.post('/api/v1/system/reset/', data={
            'action': 'clear_registrations',
        }, format='json')
        self.assertEqual(resp.status_code, 200, resp.content)

    def test_wrong_token_rejected(self):
        # A bad token always fails loud, regardless of environment, so a
        # typo in a script never silently drops through.
        resp = self.client.post('/api/v1/system/reset/', data={
            'action': 'clear_registrations',
            'confirm_token': 'deadbeef',
        }, format='json')
        self.assertEqual(resp.status_code, 400)

    def test_correct_token_allowed(self):
        resp = self.client.post('/api/v1/system/reset/', data={
            'action': 'clear_registrations',
            'confirm_token': self._token(),
        }, format='json')
        self.assertEqual(resp.status_code, 200, resp.content)

    @override_settings(ENVIRONMENT='production', ALLOW_PROD_RESET=False)
    def test_production_refused_without_override(self):
        resp = self.client.post('/api/v1/system/reset/', data={
            'action': 'clear_registrations',
            'confirm_token': self._token(),
        }, format='json')
        self.assertEqual(resp.status_code, 403)

    @override_settings(ENVIRONMENT='production', ALLOW_PROD_RESET=True)
    def test_production_requires_token(self):
        # Even with ALLOW_PROD_RESET, the token is still mandatory in prod.
        resp = self.client.post('/api/v1/system/reset/', data={
            'action': 'clear_registrations',
        }, format='json')
        self.assertEqual(resp.status_code, 400)

    def test_full_reset_wipes_testing_data_and_preserves_catalog_and_config(self):
        student_u, student = _student('uid_full_reset_stu', 'RESET01')
        student.level = 300
        student.current_programme_year = 3
        student.status = 'Alumni'
        student.academic_standing = 'PROBATION'
        student.gpa = 2.5
        student.cgpa = 2.2
        student.credits_earned = 48
        student.failed_courses_count = 2
        student.attendance_days_missed = 5
        student.is_deferred = True
        student.repeat_count = 1
        student.save()

        session = AcademicSession.objects.create(start_year=2030, label='2030/2031')
        semester = Semester.objects.create(
            academic_session=session,
            sequence=1,
            semester_number=1,
            label='FIRST SEMESTER',
        )
        AcademicConfig.objects.create(academic_year='2030/2031', semester='1', is_open=True)
        SystemFeatureFlag.objects.create(key='reset-preserve-flag', enabled=True)

        course = Course.objects.create(code='RST101', title='Reset Safety', credits=3)
        fee_item = FeeItem.objects.create(
            name='Tuition',
            amount=Decimal('100.00'),
            semester_id='2030_2031_1',
        )
        offering = CourseOffering.objects.create(
            course=course,
            semester='1',
            year=2030,
            level=300,
        )
        registration = CourseRegistration.objects.create(student=student, offering=offering)
        attendance = AttendanceRecord.objects.create(
            student=student,
            offering=offering,
            date=date.today(),
            status='PRESENT',
            recorded_by=self.admin,
        )
        AttendanceCorrection.objects.create(
            original_attendance=attendance,
            requested_by=self.admin,
            reason='test reset',
            new_status='ABSENT',
        )
        ClassSchedule.objects.create(
            course=course,
            course_code=course.code,
            course_title=course.title,
            day_of_week='Monday',
            start_time=time(9, 0),
            end_time=time(11, 0),
            venue='Room 1',
        )
        ExamSlot.objects.create(
            course_code=course.code,
            course_title=course.title,
            date=date.today(),
            start_time=time(9, 0),
            end_time=time(11, 0),
            venue='Hall A',
            semester_id='2030_2031_1',
        )
        AcademicResult.objects.create(
            student=student,
            course_code=course.code,
            semester_id='2030_2031_1',
            mount_id=str(offering.id),
            status='PUBLISHED',
            exam_score=45,
            exam_entered=True,
        )
        GpaSnapshot.objects.update_or_create(
            student=student,
            semester_id='2030_2031_1',
            defaults={
                'academic_year': '2030/2031',
                'semester': '1',
                'semester_gpa': 2.2,
                'cgpa': 2.2,
                'credits_attempted': 3,
            },
        )
        TutorAssessment.objects.create(
            student=student,
            course_id=str(offering.id),
            tutor_id='uid_reset_admin',
            semester='1',
            year=2030,
            responses={'q1': 4},
        )
        AssessmentConfig.objects.create(semester='2030_2031_1', is_active=True, questions=[])
        AssessmentComponent.objects.create(
            mount_id=str(offering.id),
            component_id='exam',
            label='Exam',
            weight=60,
            max_score=100,
            is_exam_only=True,
        )
        bill = StudentBill.objects.create(
            student=student,
            semester_id='2030_2031_1',
            total_amount=Decimal('100.00'),
            paid_amount=Decimal('0.00'),
            outstanding_amount=Decimal('100.00'),
            status='UNPAID',
        )
        StudentBillItem.objects.create(
            bill=bill,
            student=student,
            semester_id='2030_2031_1',
            fee_item=fee_item,
            fee_name='Tuition',
            amount=Decimal('100.00'),
        )
        PaymentRecord.objects.create(
            student=student,
            student_bill=bill,
            amount=Decimal('25.00'),
            reference='RESET-PAY-1',
            description='test reset',
            channel='CASH',
            semester_id='2030_2031_1',
        )
        Hold.objects.create(
            student=student,
            type='FINANCE',
            reason='test reset',
            blocked_actions=['REGISTRATION'],
        )
        clearance = ClearanceRecord.objects.create(student=student, student_name='Reset Student')
        ClearanceItem.objects.create(clearance=clearance, office='FINANCE', status='PENDING')
        GraduationRecord.objects.create(
            student=student,
            student_name='Reset Student',
            cgpa=2.2,
            award='Pass',
            program_name='BSc',
            graduation_year=2031,
            graduation_semester='2',
            graduated_by='uid_reset_admin',
        )
        ServiceRequest.objects.create(student=student, type='INTERNATIONAL_TRANSCRIPT')
        StudentProgrammeYearHistory.objects.create(
            student=student,
            academic_session=session,
            programme_year=3,
        )
        AuditLog.objects.create(user_id='tester', action='RESET_FIXTURE')

        resp = self.client.post('/api/v1/system/reset/', data={'action': 'full_reset'}, format='json')
        self.assertEqual(resp.status_code, 200, resp.content)
        deleted = resp.json()['deleted']

        self.assertGreaterEqual(deleted['academic_sessions'], 1)
        self.assertGreaterEqual(deleted['course_offerings'], 1)
        self.assertGreaterEqual(deleted['attendance_records'], 1)
        self.assertGreaterEqual(deleted['payments'], 1)
        self.assertGreaterEqual(deleted['service_requests'], 1)
        self.assertGreaterEqual(deleted['programme_year_history'], 1)
        self.assertGreaterEqual(deleted['audit_logs'], 1)
        self.assertEqual(deleted['students_reset'], 1)

        wiped_models = [
            AcademicSession, Semester, AcademicConfig, CourseOffering,
            CourseRegistration, AttendanceRecord, AttendanceCorrection,
            ClassSchedule, ExamSlot, AcademicResult, GpaSnapshot,
            TutorAssessment, AssessmentConfig, AssessmentComponent,
            StudentBill, StudentBillItem, PaymentRecord, Hold,
            ClearanceRecord, ClearanceItem, GraduationRecord, ServiceRequest,
            StudentProgrammeYearHistory, AuditLog,
        ]
        for model in wiped_models:
            self.assertEqual(model.objects.count(), 0, model.__name__)

        self.assertTrue(User.objects.filter(username='uid_full_reset_stu').exists())
        self.assertTrue(Course.objects.filter(pk=course.pk).exists())
        self.assertTrue(FeeItem.objects.filter(pk=fee_item.pk).exists())
        self.assertTrue(SystemFeatureFlag.objects.filter(key='reset-preserve-flag').exists())

        student.refresh_from_db()
        self.assertEqual(student.level, 100)
        self.assertEqual(student.current_programme_year, 1)
        self.assertEqual(student.status, 'Active')
        self.assertEqual(student.academic_standing, 'GOOD_STANDING')
        self.assertEqual(student.gpa, 0)
        self.assertEqual(student.cgpa, 0)
        self.assertEqual(student.credits_earned, 0)
        self.assertFalse(student.is_deferred)


class AuditMiddlewareRedactionTests(TestCase):
    """F25: sensitive keys redacted; auth paths suppress body."""

    def test_sensitive_keys_redacted(self):
        from api.middleware.audit_middleware import _sanitize_body
        raw = json.dumps({
            'username': 'alice',
            'password': 'hunter2',
            'api_key': 'SECRET',
            'nested': {'token': 'abc', 'ok': 1},
        }).encode('utf-8')
        out = _sanitize_body(raw)
        parsed = json.loads(out)
        self.assertEqual(parsed['password'], '[REDACTED]')
        self.assertEqual(parsed['api_key'], '[REDACTED]')
        self.assertEqual(parsed['nested']['token'], '[REDACTED]')
        self.assertEqual(parsed['nested']['ok'], 1)
        self.assertEqual(parsed['username'], 'alice')

    def test_payload_truncation(self):
        from api.middleware.audit_middleware import _sanitize_body, MAX_BODY_CHARS
        raw = json.dumps({'blob': 'x' * (MAX_BODY_CHARS + 500)}).encode('utf-8')
        out = _sanitize_body(raw)
        self.assertTrue(out.endswith('...[truncated]'))
        self.assertLessEqual(len(out), MAX_BODY_CHARS + len('...[truncated]'))


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class GpaSnapshotAuditTests(TestCase):
    """F26: GPA bounds + AuditLog entry."""

    def setUp(self):
        self.admin = _staff('uid_gpa_admin', 'Admin')
        _, self.student = _student('uid_gpa_stu', 'GPA_STU')
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def test_out_of_range_gpa_rejected(self):
        resp = self.client.post('/api/v1/gpa-snapshots/save-snapshot/', data={
            'student': self.student.pk,
            'semester_id': '2025_2026_1',
            'academic_year': '2025',
            'semester': '1',
            'semester_gpa': 4.5,
            'cgpa': 3.2,
            'credits_attempted': 15,
        }, format='json')
        self.assertEqual(resp.status_code, 400)

    def test_successful_save_writes_auditlog(self):
        resp = self.client.post('/api/v1/gpa-snapshots/save-snapshot/', data={
            'student': self.student.pk,
            'semester_id': '2025_2026_1',
            'academic_year': '2025',
            'semester': '1',
            'semester_gpa': 3.1,
            'cgpa': 3.0,
            'credits_attempted': 15,
        }, format='json')
        self.assertIn(resp.status_code, (200, 201), resp.content)
        self.assertTrue(
            AuditLog.objects.filter(
                action='GPA_SNAPSHOT_SAVED',
                entity_id=str(self.student.pk),
            ).exists()
        )


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class HodNoDepartmentScopingTests(TestCase):
    """HOD with no StaffProfile department must see zero results (fail-closed)."""

    def setUp(self):
        self.hod_no_profile = User.objects.create_user(
            username='hod_no_prof', password='x', is_staff=True,
        )
        self.hod_no_profile.groups.add(_group('HOD'))

        self.hod_blank_dept = User.objects.create_user(
            username='hod_blank', password='x', is_staff=True,
        )
        self.hod_blank_dept.groups.add(_group('HOD'))
        StaffProfile.objects.create(
            user=self.hod_blank_dept, firebase_uid='hod_blank',
            role='HOD', department='',
        )

        student_u, student = _student('uid_hod_scope_s', 'HODSCOPE1')
        Course.objects.create(code='NUR_HOD', title='Nursing', credits=3, department='Nursing')
        AcademicResult.objects.create(
            student=student, course_code='NUR_HOD',
            semester_id='2025_2026_1', status='SUBMITTED',
        )

        self.client = APIClient()

    def test_hod_no_profile_sees_empty_results(self):
        self.client.force_authenticate(user=self.hod_no_profile)
        resp = self.client.get('/api/v1/results/')
        data = resp.json()
        rows = data.get('results', data) if isinstance(data, dict) else data
        self.assertEqual(len(rows), 0,
                         'HOD with no StaffProfile must see zero results.')

    def test_hod_blank_department_sees_empty_results(self):
        self.client.force_authenticate(user=self.hod_blank_dept)
        resp = self.client.get('/api/v1/results/')
        data = resp.json()
        rows = data.get('results', data) if isinstance(data, dict) else data
        self.assertEqual(len(rows), 0,
                         'HOD with blank department must see zero results.')

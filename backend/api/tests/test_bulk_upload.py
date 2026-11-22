"""
Tests for the bulk-upload upsert endpoint.
Verifies that:
1. Results are created when they don't exist
2. Results are updated (not duplicated) on re-upload
3. Students are resolved by student_id (index string)
4. is_ca_published is correctly set
"""
import json
from unittest.mock import patch
from django.db.models.query import QuerySet
from django.db import IntegrityError, transaction
from django.test import TestCase, override_settings
from django.contrib.auth.models import User, Group, Permission
from django.contrib.contenttypes.models import ContentType
from rest_framework.test import APIClient
from api.models import StudentProfile, AcademicResult, Course, CourseOffering, CourseRegistration, Department, Programme, StaffProfile, UserPermissionDeny
from api.views.permissions import user_has_uniflow_permission


class TestWP1ExamAuthorization(TestCase):
    """Frozen WP1 acceptance cases; races simulate interleaving, not PG locking."""

    def setUp(self):
        self.tutor = self.user('wp1_tutor', 'Tutor')
        self.admin = self.user('wp1_admin', 'Admin')
        self.hod = self.user('wp1_hod', 'HOD')
        self.registrar = self.user('wp1_registrar', 'Registrar')
        StaffProfile.objects.create(user=self.hod, firebase_uid='wp1_hod', role='HOD', department='Nursing')
        dept = Department.objects.create(name='Nursing', code='WP1')
        programme = Programme.objects.create(name='WP1 Diploma', award_type='DIPLOMA', department=dept)
        self.student = StudentProfile.objects.create(
            user=self.user('wp1_student'), firebase_uid='wp1_student', student_id='WP1',
            level=100, status='Active', department='Nursing', program=str(programme.id),
        )
        course = Course.objects.create(code='WP101', title='WP1', department='Nursing')
        self.mount = CourseOffering.objects.create(course=course, semester='1', year=2025, level=100, tutor=self.tutor)
        CourseRegistration.objects.create(student=self.student, offering=self.mount)
        self.client = APIClient()
        self.assertFalse(user_has_uniflow_permission(self.tutor, 'results.enter_exam'))
        self.assertFalse(user_has_uniflow_permission(self.registrar, 'results.enter_exam'))

    def user(self, name, role=None):
        user = User.objects.create_user(username=name, is_staff=bool(role))
        if role:
            user.groups.add(Group.objects.get(name=role))
        return user

    def permission(self, name):
        return Permission.objects.get(content_type__app_label='api', content_type__model='uniflow_permission', codename=name)

    def record(self, **fields):
        return dict(student_id='WP1', course_code='WP101', semester_id='2025_2026_1',
                    mount_id=str(self.mount.pk), registration_type='REGULAR', **fields)

    def row(self, **fields):
        defaults = dict(student=self.student, course_code='WP101', semester_id='2025_2026_1',
                        mount_id=str(self.mount.pk), registration_type='REGULAR', status='DRAFT',
                        quiz_score=10, midsem_score=20, quiz_max=100, midsem_max=100,
                        exam_score=70, exam_entered=True)
        defaults.update(fields)
        return AcademicResult.objects.create(**defaults)

    def post(self, user, records, **fields):
        self.client.force_authenticate(user)
        return self.client.post('/api/v1/results/bulk-upload/', {'records': records, **fields}, format='json')

    def snapshot(self):
        return list(AcademicResult.objects.order_by('pk').values())

    def rejected(self, user, records):
        before = self.snapshot()
        response = self.post(user, records)
        self.assertEqual(response.status_code, 403, response.data)
        self.assertEqual(response.data['detail'], 'Missing required permission: results.enter_exam')
        self.assertEqual(self.snapshot(), before)

    def accepted(self, response, row=None, *, bound=True):
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data, {'created': 0 if row else 1, 'updated': 1 if row else 0, 'errors': []})
        self.assertEqual(AcademicResult.objects.count(), 1)
        persisted = AcademicResult.objects.get()
        self.assertEqual(
            (persisted.student_id, persisted.course_code, persisted.semester_id,
             persisted.mount_id, persisted.registration_type, persisted.attempt_number),
            (self.student.pk, 'WP101', '2025_2026_1', str(self.mount.pk) if bound else '',
             'RESIT' if self.mount.semester_type == 'RESIT' else 'REGULAR', 1),
        )
        if row:
            self.assertEqual(persisted.pk, row.pk)

    def test_ff_01_grid_draft(self):
        self.grid('DRAFT')

    def test_ff_02_grid_submitted(self):
        self.grid('SUBMITTED')

    def grid(self, status):
        row = self.row(exam_score=None, exam_entered=False)
        self.accepted(self.post(self.tutor, [self.record(quiz_score=25, midsem_score=30,
                      quiz_max=100, midsem_max=100, exam_max=100, status=status)]), row)
        row.refresh_from_db()
        self.assertEqual((row.quiz_score, row.midsem_score, row.status), (25, 30, status))
        self.assertIsNone(row.exam_score)
        self.assertFalse(row.exam_entered)

    def test_ff_03_unchanged_echo(self):
        row = self.row()
        self.accepted(self.post(self.tutor, [self.record(quiz_score=30, exam_score='70')]), row)
        row.refresh_from_db()
        self.assertEqual((row.exam_score, row.quiz_score), (70, 30))

    def test_ff_04_preserve_gate(self):
        row = self.row(exam_entered=False)
        self.accepted(self.post(self.tutor, [self.record(quiz_score=30)]), row)
        row.refresh_from_db()
        self.assertEqual(row.exam_score, 70)
        self.assertFalse(row.exam_entered)

    def test_sg_05_clears_and_zero(self):
        row = self.row()
        for value in (None, '', 0):
            with self.subTest(value=value):
                self.rejected(self.tutor, [self.record(exam_score=value)])
        AcademicResult.objects.filter(pk=row.pk).update(exam_score=0)
        self.rejected(self.tutor, [self.record(exam_score=None)])

    def test_sg_06_new_exam(self):
        self.rejected(self.tutor, [self.record(exam_score=70)])

    def single(self):
        self.mount.semester_type = 'RESIT'
        self.mount.save()

    def test_ff_07_registrar_alias(self):
        self.single()
        self.rejected(self.registrar, [self.record(score=70)])

    def test_sg_07_admin_alias(self):
        self.single()
        self.accepted(self.post(self.admin, [self.record(score=70)]))
        row = AcademicResult.objects.get()
        self.assertEqual((row.exam_score, row.score, row.exam_entered), (70, 50, True))

    def test_ff_08_single_status_only(self):
        self.single()
        row = self.row(registration_type='RESIT')
        self.accepted(self.post(self.admin, [self.record(status='DRAFT')]), row)
        row.refresh_from_db()
        self.assertEqual((row.exam_score, row.score, row.exam_entered), (70, 50, True))

    def test_ff_09_single_clear(self):
        self.single()
        row = self.row(registration_type='RESIT')
        self.accepted(self.post(self.admin, [self.record(exam_score=None)]), row)
        row.refresh_from_db()
        self.assertEqual((row.exam_score, row.score, row.exam_entered, row.grade, row.grade_letter, row.grade_point),
                         (None, None, False, '', '', 0))

    def test_sg_10_hod_denial(self):
        self.row()
        UserPermissionDeny.objects.create(user=self.hod, permission=self.permission('results.enter_exam'))
        self.rejected(self.hod, [self.record(exam_score=80)])

    def test_sg_10_hod_grant(self):
        row = self.row()
        self.hod.user_permissions.add(self.permission('results.enter_exam'))
        self.accepted(self.post(self.hod, [self.record(exam_score=80)]), row)
        row.refresh_from_db()
        self.assertEqual((row.exam_score, row.exam_entered), (80, True))

    def assigned(self, value, bound=True):
        self.mount.tutor = self.hod
        self.mount.save()
        row = self.row(mount_id=str(self.mount.pk) if bound else '')
        rec = self.record(exam_score=value)
        if not bound:
            rec.pop('mount_id')
        before = self.snapshot()
        response = self.post(self.hod, [rec], entry_context='ASSIGNED_TUTOR')
        return row, before, response

    def assert_assigned_rejection(self, response, before):
        self.assertEqual(response.status_code, 200)
        self.assertEqual((response.data['created'], response.data['updated']), (0, 0))
        self.assertEqual(len(response.data['errors']), 1)
        self.assertIn('end-of-semester exam scores are not accepted in Assigned Tutor Mode.', response.data['errors'][0])
        self.assertEqual(self.snapshot(), before)

    def test_ff_11_assigned_echo(self):
        row, _, response = self.assigned(70)
        self.accepted(response, row)

    def test_ff_11_assigned_clear(self):
        _, before, response = self.assigned(None)
        self.assert_assigned_rejection(response, before)

    def test_sg_12_batch_rollback(self):
        self.row()
        self.rejected(self.tutor, [self.record(quiz_score=33), self.record(exam_score=80)])

    def test_ff_12_alias_before_denominator(self):
        self.single()
        self.row(registration_type='RESIT', status='SUBMITTED')
        self.registrar.user_permissions.add(self.permission('results.enter_ca'))
        self.rejected(self.registrar, [self.record(score=80, quiz_max=50)])

    def race(self, late):
        row = self.row(exam_score=None, exam_entered=False)
        other_user = self.user('wp1_other')
        other = StudentProfile.objects.create(user=other_user, firebase_uid='wp1_other', student_id='WP2',
                    level=100, status='Active', department='Nursing', program=self.student.program)
        CourseRegistration.objects.create(student=other, offering=self.mount)
        rec = self.record(quiz_score=22)
        rec['student_id'] = 'WP2'
        original_first = QuerySet.first
        original_group = __import__('api.views.results', fromlist=['_in_group'])._in_group
        pending = False
        inserted = False

        def insert():
            nonlocal inserted
            inserted = True
            AcademicResult.objects.create(student=other, mount_id=str(self.mount.pk), course_code='WP101',
                    semester_id='2025_2026_1', quiz_score=91, status='DRAFT')

        def first(qs):
            nonlocal pending
            value = original_first(qs)
            if qs.model is AcademicResult and qs.query.select_for_update and value is None and not inserted:
                if late:
                    pending = True
                else:
                    insert()
            return value

        def group(user, *roles):
            if pending and not inserted and roles == ('Admin', 'HOD', 'Registrar'):
                insert()
            return original_group(user, *roles)

        before = self.snapshot()
        with patch.object(QuerySet, 'first', first), patch('api.views.results._in_group', group):
            response = self.post(self.tutor, [self.record(quiz_score=33), rec])
        self.assertTrue(inserted)
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(response.data['detail'], 'This result was changed by someone else while saving. Reload and try again.')
        self.assertEqual(self.snapshot(), before)
        row.refresh_from_db()
        self.assertEqual(row.quiz_score, 10)

    def test_ff_13_create_conflict(self):
        self.race(False)

    def test_ff_13b_create_before_status_guard(self):
        self.race(True)

    def test_sg_14_regular_clear(self):
        row = self.row(grade_letter='C', grade_point=2)
        self.accepted(self.post(self.admin, [self.record(exam_score=None)]), row)
        row.refresh_from_db()
        self.assertEqual((row.exam_score, row.score, row.exam_entered, row.grade, row.grade_letter, row.grade_point),
                         (None, None, False, '', '', 0))

    def test_sg_15_unbound_assigned_echo(self):
        _, before, response = self.assigned(70, bound=False)
        self.assert_assigned_rejection(response, before)

    def test_sg_15_unbound_tutor_exam(self):
        rec = self.record(exam_score=70)
        rec.pop('mount_id')
        self.rejected(self.tutor, [rec])

    def test_sg_16_unbound_precheck(self):
        self.row()
        self.rejected(self.tutor, [{'student_id': 'unknown', 'exam_score': 70}, self.record(quiz_score=33)])

    def test_sg_17_regular_csv(self):
        rec = self.record(quiz_score=20, midsem_score=30, score=30, status='DRAFT')
        rec.pop('mount_id')
        self.accepted(self.post(self.tutor, [rec]), bound=False)
        row = AcademicResult.objects.get()
        self.assertEqual((row.quiz_score, row.midsem_score, row.mount_id, row.exam_score), (20, 30, '', None))

    def test_ff_17_unbound_single_alias(self):
        self.single()
        self.registrar.user_permissions.add(self.permission('results.enter_ca'))
        rec = self.record(score=70)
        rec.pop('mount_id')
        self.rejected(self.registrar, [rec])


@override_settings(
    DATABASES={
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': ':memory:',
        }
    },
)
class TestBulkUpload(TestCase):

    def setUp(self):
        # Create tutor user
        self.tutor_user = User.objects.create_user(
            username='tutor1', password='testpass', email='tutor@test.com',
            is_staff=True,
        )
        tutor_group, _ = Group.objects.get_or_create(name='Tutor')
        self.tutor_user.groups.add(tutor_group)
        self.admin_user = User.objects.create_user(
            username='admin1', password='testpass', email='admin@test.com',
            is_staff=True,
        )
        admin_group, _ = Group.objects.get_or_create(name='Admin')
        self.admin_user.groups.add(admin_group)

        # Create student
        self.student_user = User.objects.create_user(
            username='student1', password='testpass',
            first_name='John', last_name='Doe'
        )
        dept = Department.objects.create(name='Nursing', code='NUR-BULK')
        programme = Programme.objects.create(name='Diploma Bulk', award_type='DIPLOMA', department=dept)
        self.student_profile = StudentProfile.objects.create(
            user=self.student_user,
            firebase_uid='student1',
            student_id='NTC001',
            level=100,
            status='Active',
            department='Nursing',
            program=str(programme.id),
        )

        course = Course.objects.create(code='NUR101', title='Nursing 101')
        self.offering = CourseOffering.objects.create(
            course=course, semester='1', year=2025, level=100,
            tutor=self.tutor_user,
        )
        CourseRegistration.objects.create(student=self.student_profile, offering=self.offering)

        self.client = APIClient()
        self.client.force_authenticate(user=self.tutor_user)

    def _deny_permission(self, codename):
        content_type = ContentType.objects.get(app_label='api', model='uniflow_permission')
        permission = Permission.objects.get(content_type=content_type, codename=codename)
        UserPermissionDeny.objects.create(user=self.tutor_user, permission=permission)

    def test_bulk_upload_requires_ca_permission_for_ca_fields(self):
        self._deny_permission('results.enter_ca')
        response = self.client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC001',
                    'course_code': 'NUR101',
                    'semester_id': '2025_2026_1',
                    'quiz_score': 25,
                    'status': 'DRAFT',
                }]
            }),
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 403)
        self.assertIn('results.enter_ca', response.json()['detail'])

    def test_bulk_upload_requires_exam_permission_for_exam_fields(self):
        self._deny_permission('results.enter_exam')
        response = self.client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC001',
                    'course_code': 'NUR101',
                    'semester_id': '2025_2026_1',
                    'exam_score': 70,
                    'status': 'DRAFT',
                }]
            }),
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 403)
        self.assertIn('results.enter_exam', response.json()['detail'])

    def test_bulk_upload_requires_submit_permission_for_submitted_status(self):
        self._deny_permission('results.submit')
        response = self.client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC001',
                    'course_code': 'NUR101',
                    'semester_id': '2025_2026_1',
                    'status': 'SUBMITTED',
                }]
            }),
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 403)
        self.assertIn('results.submit', response.json()['detail'])

    def test_create_new_result_via_bulk_upload(self):
        """First upload should create a new result."""
        response = self.client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC001',
                    'course_code': 'NUR101',
                    'semester_id': '2025_2026_1',
                    'quiz_score': 25,
                    'midsem_score': 40,
                    'score': 40,
                    'grade': 'E',
                    'status': 'SUBMITTED',
                    'is_ca_published': True,
                }]
            }),
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['created'], 1)
        self.assertEqual(data['updated'], 0)

        # Verify result exists
        result = AcademicResult.objects.get(
            student=self.student_profile, course_code='NUR101'
        )
        self.assertEqual(result.quiz_score, 25)
        self.assertEqual(result.midsem_score, 40)
        self.assertEqual(result.status, 'SUBMITTED')
        self.assertTrue(result.is_ca_published)

    def test_upsert_updates_existing_result(self):
        """Second upload for same student+course should update, not duplicate."""
        # First upload
        self.client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC001',
                    'course_code': 'NUR101',
                    'semester_id': '2025_2026_1',
                    'quiz_score': 20,
                    'midsem_score': 30,
                    'score': 30,
                    'grade': 'E',
                    'status': 'DRAFT',
                    'is_ca_published': False,
                }]
            }),
            content_type='application/json',
        )

        # Second upload (update scores + status)
        response = self.client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC001',
                    'course_code': 'NUR101',
                    'semester_id': '2025_2026_1',
                    'quiz_score': 30,
                    'midsem_score': 45,
                    'score': 45,
                    'grade': 'D',
                    'status': 'SUBMITTED',
                    'is_ca_published': True,
                }]
            }),
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['created'], 0)
        self.assertEqual(data['updated'], 1)

        # Verify no duplicates
        count = AcademicResult.objects.filter(
            student=self.student_profile, course_code='NUR101'
        ).count()
        self.assertEqual(count, 1)

        # Verify updated values
        result = AcademicResult.objects.get(
            student=self.student_profile, course_code='NUR101'
        )
        self.assertEqual(result.quiz_score, 30)
        self.assertEqual(result.midsem_score, 45)
        self.assertEqual(result.status, 'SUBMITTED')
        self.assertTrue(result.is_ca_published)

    def test_database_rejects_duplicate_result_identity(self):
        AcademicResult.objects.create(
            student=self.student_profile,
            course_code='NUR101',
            semester_id='2025_2026_1',
            mount_id=str(self.offering.id),
            registration_type='REGULAR',
            status='DRAFT',
        )
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                AcademicResult.objects.create(
                    student=self.student_profile,
                    course_code='NUR101',
                    semester_id='2025_2026_1',
                    mount_id=str(self.offering.id),
                    registration_type='REGULAR',
                    status='DRAFT',
                )

    def test_student_can_see_submitted_quiz_midsem(self):
        """After tutor submits, student should see results with quiz/midsem scores."""
        # Tutor uploads
        self.client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC001',
                    'course_code': 'NUR101',
                    'semester_id': '2025_2026_1',
                    'quiz_score': 7.5,
                    'midsem_score': 12.5,
                    'score': 20,
                    'grade': 'E',
                    'status': 'SUBMITTED',
                    'is_ca_published': True,
                }]
            }),
            content_type='application/json',
        )

        # Switch to student
        student_client = APIClient()
        student_client.force_authenticate(user=self.student_user)

        response = student_client.get('/api/v1/results/')
        self.assertEqual(response.status_code, 200)

        results = response.json().get('results', response.json())
        if isinstance(results, dict):
            results = results.get('results', [])

        self.assertTrue(len(results) > 0, 'Student should see at least one result')
        result = results[0]
        self.assertEqual(result['quiz_score'], 7.5)
        self.assertEqual(result['midsem_score'], 12.5)
        self.assertTrue(result['is_ca_published'])

    def test_explicit_null_exam_clears_final_score(self):
        AcademicResult.objects.create(
            student=self.student_profile,
            course_code='NUR101',
            semester_id='2025_2026_1',
            quiz_score=10,
            midsem_score=20,
            exam_score=50,
            score=60,
            grade='C',
            status='DRAFT',
        )

        admin_client = APIClient()
        admin_client.force_authenticate(user=self.admin_user)
        response = admin_client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC001',
                    'course_code': 'NUR101',
                    'semester_id': '2025_2026_1',
                    'quiz_score': 12,
                    'midsem_score': 21,
                    'exam_score': None,
                    'score': None,
                    'grade': '',
                    'status': 'DRAFT',
                    'is_ca_published': False,
                }]
            }),
            content_type='application/json',
        )

        self.assertEqual(response.status_code, 200)
        result = AcademicResult.objects.get(
            student=self.student_profile,
            course_code='NUR101',
        )
        self.assertEqual(result.quiz_score, 12)
        self.assertEqual(result.midsem_score, 21)
        self.assertIsNone(result.exam_score)
        self.assertIsNone(result.score)
        self.assertEqual(result.grade, '')
        self.assertFalse(result.exam_entered)

    def test_exam_score_marks_exam_entered(self):
        """Saving an exam score should set the final-result gate flag."""
        admin_client = APIClient()
        admin_client.force_authenticate(user=self.admin_user)

        response = admin_client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC001',
                    'course_code': 'NUR101',
                    'semester_id': '2025_2026_1',
                    'quiz_score': 12,
                    'midsem_score': 21,
                    'exam_score': 70,
                    'quiz_max': 15,
                    'midsem_max': 25,
                    'exam_max': 100,
                    'status': 'SUBMITTED',
                    'is_ca_published': True,
                }]
            }),
            content_type='application/json',
        )

        self.assertEqual(response.status_code, 200)
        result = AcademicResult.objects.get(
            student=self.student_profile,
            course_code='NUR101',
        )
        self.assertEqual(result.exam_score, 70)
        self.assertTrue(result.exam_entered)
        self.assertIsNotNone(result.score)
        self.assertNotEqual(result.grade, '')


@override_settings(
    DATABASES={
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': ':memory:',
        }
    },
)
class TestBulkUploadStatusAllowList(TestCase):
    """bulk_upload must not be usable to bypass the approval workflow.

    PUBLISHED / BOARD_APPROVED / ARCHIVED are terminal and reachable only via
    their dedicated endpoints (which trigger GPA recompute + notifications).
    Intermediate states are restricted by role.
    """

    def setUp(self):
        self.student_user = User.objects.create_user(
            username='student_allow', password='testpass',
            first_name='Jane', last_name='Doe',
        )
        self.student_profile = StudentProfile.objects.create(
            user=self.student_user, firebase_uid='student_allow',
            student_id='NTC777', level=100, status='Active',
            department='Nursing',
        )
        dept = Department.objects.create(name='Nursing', code='NUR-ALLOW')
        programme = Programme.objects.create(name='Diploma Allow', award_type='DIPLOMA', department=dept)
        self.student_profile.program = str(programme.id)
        self.student_profile.save(update_fields=['program'])

        self.tutor = User.objects.create_user(username='t_allow', password='x', is_staff=True)
        self.tutor.groups.add(Group.objects.get_or_create(name='Tutor')[0])

        self.hod = User.objects.create_user(username='h_allow', password='x', is_staff=True)
        self.hod.groups.add(Group.objects.get_or_create(name='HOD')[0])

        self.admin = User.objects.create_user(username='a_allow', password='x', is_staff=True)
        self.admin.groups.add(Group.objects.get_or_create(name='Admin')[0])

        course = Course.objects.create(code='NUR_ALLOW', title='Allow Test', department='Nursing')
        self.offering = CourseOffering.objects.create(
            course=course, semester='1', year=2025, level=100,
            tutor=self.tutor,
        )
        CourseRegistration.objects.create(student=self.student_profile, offering=self.offering)
        StaffProfile.objects.create(user=self.hod, firebase_uid='h_allow', role='HOD', department='Nursing')

    def _post_as(self, user, requested_status):
        client = APIClient()
        client.force_authenticate(user=user)
        return client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'NTC777',
                    'course_code': 'NUR_ALLOW',
                    'semester_id': '2025_2026_1',
                    'quiz_score': 10, 'midsem_score': 20,
                    'status': requested_status,
                }]
            }),
            content_type='application/json',
        )

    def _assert_rejected(self, response, requested_status):
        self.assertEqual(response.status_code, 200)
        data = response.json()
        # Row rejected -> 0 created/updated and an error reported
        self.assertEqual(data['created'], 0)
        self.assertEqual(data['updated'], 0)
        self.assertEqual(len(data['errors']), 1)
        self.assertIn(repr(requested_status), data['errors'][0])
        # DB must not have been written
        self.assertFalse(
            AcademicResult.objects.filter(
                student=self.student_profile, course_code='NUR_ALLOW'
            ).exists()
        )

    def _assert_accepted(self, response, expected_status):
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['created'] + data['updated'], 1)
        self.assertEqual(data['errors'], [])
        row = AcademicResult.objects.get(
            student=self.student_profile, course_code='NUR_ALLOW'
        )
        self.assertEqual(row.status, expected_status)

    def test_tutor_cannot_set_published(self):
        self._assert_rejected(self._post_as(self.tutor, 'PUBLISHED'), 'PUBLISHED')

    def test_tutor_cannot_set_dept_approved(self):
        self._assert_rejected(self._post_as(self.tutor, 'DEPT_APPROVED'), 'DEPT_APPROVED')

    def test_tutor_can_set_submitted(self):
        self._assert_accepted(self._post_as(self.tutor, 'SUBMITTED'), 'SUBMITTED')

    def test_hod_cannot_set_published(self):
        """HOD bypass guard — must route through publish endpoint for GPA+email."""
        self._assert_rejected(self._post_as(self.hod, 'PUBLISHED'), 'PUBLISHED')

    def test_hod_can_set_dept_approved(self):
        self._assert_accepted(self._post_as(self.hod, 'DEPT_APPROVED'), 'DEPT_APPROVED')

    def test_admin_cannot_set_published(self):
        """Even Admin must route through publish endpoint — the grading sheet
        upload must never trigger a PUBLISHED flip because that skips
        ResultService (GPA recompute + student-notification email)."""
        self._assert_rejected(self._post_as(self.admin, 'PUBLISHED'), 'PUBLISHED')

    def test_admin_cannot_set_board_approved(self):
        self._assert_rejected(self._post_as(self.admin, 'BOARD_APPROVED'), 'BOARD_APPROVED')

    def test_admin_can_set_principal_approved(self):
        self._assert_accepted(self._post_as(self.admin, 'PRINCIPAL_APPROVED'), 'PRINCIPAL_APPROVED')

"""
PR 3 — Trail registration generation.

Covers ``AutomationService.generate_trail_registrations`` and
``POST /api/v1/automation/generate-trails/``:

* PUBLISHED results with grade E/F produce one ResitMount per distinct course
  in the target semester and one ResitRegistration per failing student,
* non-failing and non-published results are ignored,
* rerun is idempotent — duplicate registrations are skipped,
* dry-run returns counts without writing.
"""
from __future__ import annotations

from datetime import date

from django.contrib.auth.models import Group, User
from django.test import TestCase
from rest_framework.test import APIClient

from api.models.academics import AcademicSession, Course, Semester
from api.models.notifications import AppNotification
from api.models.results import AcademicResult, ResitMount, ResitRegistration
from api.models.students import StudentProfile
from api.models.system import AuditLog
from api.services.automation_service import AutomationService

from .test_services import _make_student


SOURCE_SEM = '2024_2025_1'
TARGET_SEM = '2024_2025_1_RESIT'


def _make_course(code: str, title: str = 'Course Title') -> Course:
    return Course.objects.get_or_create(
        code=code, defaults={'title': title, 'credits': 3, 'department': 'NUR'},
    )[0]


def _publish_failed(student, course_code, grade='F') -> AcademicResult:
    # Bypass save()'s auto-grade computation by writing the grade afterwards.
    r = AcademicResult.objects.create(
        student=student, course_code=course_code,
        semester_id=SOURCE_SEM,
        quiz_score=10, midsem_score=10, exam_score=10,
        quiz_max=100, midsem_max=100, exam_max=100,
        status='PUBLISHED',
    )
    AcademicResult.objects.filter(pk=r.pk).update(grade=grade, status='PUBLISHED')
    return r


def _publish_pass(student, course_code, grade='B') -> AcademicResult:
    r = AcademicResult.objects.create(
        student=student, course_code=course_code,
        semester_id=SOURCE_SEM,
        quiz_score=80, midsem_score=80, exam_score=80,
        quiz_max=100, midsem_max=100, exam_max=100,
        status='PUBLISHED',
    )
    AcademicResult.objects.filter(pk=r.pk).update(grade=grade)
    return r


class GenerateTrailRegistrationsServiceTests(TestCase):
    def setUp(self):
        StudentProfile.objects.all().delete()
        User.objects.exclude(is_superuser=True).delete()
        AcademicResult.objects.all().delete()
        ResitMount.objects.all().delete()
        ResitRegistration.objects.all().delete()
        AppNotification.objects.all().delete()

        _make_course('NUR101', 'Anatomy')
        _make_course('NUR102', 'Physio')

        self.s1 = _make_student('TR001', email='tr001@ntcbolga.edu')
        self.s2 = _make_student('TR002', email='tr002@ntcbolga.edu')

        _publish_failed(self.s1, 'NUR101', 'F')
        _publish_failed(self.s2, 'NUR101', 'E')
        _publish_pass(self.s1, 'NUR102', 'B')

    def test_dry_run_counts_without_writing(self):
        result = AutomationService().generate_trail_registrations(
            source_semester_id=SOURCE_SEM,
            target_semester_id=TARGET_SEM,
            dry_run=True,
        )
        self.assertTrue(result['dry_run'])
        self.assertEqual(result['failed_result_count'], 2)
        self.assertEqual(result['distinct_courses'], 1)
        self.assertEqual(result['mounts_to_create'], 1)
        self.assertFalse(ResitMount.objects.exists())
        self.assertFalse(ResitRegistration.objects.exists())

    def test_commit_creates_mount_and_registrations(self):
        result = AutomationService().generate_trail_registrations(
            source_semester_id=SOURCE_SEM,
            target_semester_id=TARGET_SEM,
        )
        self.assertEqual(result['created_mounts'], ['NUR101'])
        self.assertCountEqual(result['created_registrations'], ['TR001', 'TR002'])
        # One mount, two registrations.
        self.assertEqual(
            ResitMount.objects.filter(semester_id=TARGET_SEM).count(), 1
        )
        self.assertEqual(
            ResitRegistration.objects.filter(
                resit_mount__semester_id=TARGET_SEM,
            ).count(), 2,
        )
        # Audit row.
        self.assertEqual(
            AuditLog.objects.filter(action='AUTO_TRAIL_GENERATION').count(), 1
        )

    def test_wp2_legacy_duplicate_attempt_reporting_unchanged(self):
        """SAFEGUARD: 7/12 — retain raw attempt counts and duplicate skip reporting."""
        _publish_failed(self.s1, 'NUR101', 'F')
        service = AutomationService()
        preview = service.generate_trail_registrations(
            source_semester_id=SOURCE_SEM, target_semester_id=TARGET_SEM, dry_run=True,
        )
        self.assertEqual(preview['failed_result_count'], 3)
        self.assertEqual(preview['registrations_to_create'], 3)
        result = service.generate_trail_registrations(
            source_semester_id=SOURCE_SEM, target_semester_id=TARGET_SEM,
        )
        self.assertEqual(result['failed_result_count'], 3)
        self.assertCountEqual(result['created_registrations'], ['TR001', 'TR002'])
        self.assertEqual(result['skipped_registrations'], ['TR001'])
        self.assertEqual(result['notifications_created'], 2)
        self.assertEqual(set(ResitRegistration.objects.values_list(
            'student_id', 'resit_mount__course_code',
        )), {(self.s1.id, 'NUR101'), (self.s2.id, 'NUR101')})

    def test_commit_creates_one_notification_per_student(self):
        _publish_failed(self.s1, 'NUR102', 'F')

        result = AutomationService().generate_trail_registrations(
            source_semester_id=SOURCE_SEM,
            target_semester_id=TARGET_SEM,
        )

        self.assertEqual(result['notifications_created'], 2)
        notifications = AppNotification.objects.filter(
            title='Resit registration available',
            link_to='/courses',
            type='SYSTEM',
        )
        self.assertEqual(notifications.count(), 2)

        by_user = {n.user_id: n for n in notifications}
        self.assertIn(self.s1.user.username, by_user)
        self.assertIn(self.s2.user.username, by_user)
        self.assertEqual(
            by_user[self.s1.user.username].message,
            'Your resit registration is available for NUR101, NUR102.',
        )
        self.assertEqual(
            by_user[self.s2.user.username].message,
            'Your resit registration is available for NUR101.',
        )

    def test_rerun_is_idempotent(self):
        AutomationService().generate_trail_registrations(
            source_semester_id=SOURCE_SEM, target_semester_id=TARGET_SEM,
        )
        result = AutomationService().generate_trail_registrations(
            source_semester_id=SOURCE_SEM, target_semester_id=TARGET_SEM,
        )
        self.assertEqual(result['created_mounts'], [])
        self.assertEqual(result['created_registrations'], [])
        self.assertEqual(result['notifications_created'], 0)
        self.assertCountEqual(result['skipped_registrations'], ['TR001', 'TR002'])
        self.assertEqual(
            AppNotification.objects.filter(title='Resit registration available').count(),
            2,
        )
        preview = AutomationService().generate_trail_registrations(
            source_semester_id=SOURCE_SEM,
            target_semester_id=TARGET_SEM,
            dry_run=True,
        )
        self.assertEqual(preview['failed_result_count'], 2)
        self.assertEqual(preview['mounts_to_create'], 0)
        self.assertEqual(preview['registrations_to_create'], 0)
        self.assertEqual(
            ResitMount.objects.filter(semester_id=TARGET_SEM).count(), 1
        )
        self.assertEqual(
            ResitRegistration.objects.filter(
                resit_mount__semester_id=TARGET_SEM,
            ).count(), 2,
        )

    def test_rerun_notifies_only_new_registration(self):
        AutomationService().generate_trail_registrations(
            source_semester_id=SOURCE_SEM,
            target_semester_id=TARGET_SEM,
        )
        _publish_failed(self.s1, 'NUR102', 'F')

        result = AutomationService().generate_trail_registrations(
            source_semester_id=SOURCE_SEM,
            target_semester_id=TARGET_SEM,
        )

        self.assertEqual(result['notifications_created'], 1)
        self.assertEqual(
            AppNotification.objects.filter(title='Resit registration available').count(),
            3,
        )
        latest = AppNotification.objects.filter(
            user_id=self.s1.user.username,
            title='Resit registration available',
        ).order_by('-created_at', '-pk').first()
        self.assertIsNotNone(latest)
        self.assertEqual(
            latest.message,
            'Your resit registration is available for NUR102.',
        )

    def test_passing_results_are_ignored(self):
        AutomationService().generate_trail_registrations(
            source_semester_id=SOURCE_SEM, target_semester_id=TARGET_SEM,
        )
        # NUR102 (passed) must not produce a resit mount.
        self.assertFalse(
            ResitMount.objects.filter(course_code='NUR102').exists()
        )

    def test_database_semester_ids_resolve_to_result_tokens(self):
        session = AcademicSession.objects.create(
            start_year=2030, label='2030/2031',
        )
        regular = Semester.objects.create(
            academic_session=session,
            label='FIRST SEMESTER',
            semester_number=1,
            semester_type='REGULAR',
            sequence=1,
        )
        resit = Semester.objects.create(
            academic_session=session,
            label='FIRST SEMESTER RESIT',
            semester_number=1,
            semester_type='RESIT',
            parent_semester=regular,
            sequence=3,
        )
        result = AcademicResult.objects.create(
            student=self.s1,
            course_code='NUR102',
            semester_id='2030_2031_1',
            quiz_score=10,
            midsem_score=10,
            exam_score=10,
            quiz_max=100,
            midsem_max=100,
            exam_max=100,
            status='PUBLISHED',
        )
        AcademicResult.objects.filter(pk=result.pk).update(grade='E')

        preview = AutomationService().generate_trail_registrations(
            source_semester_id=str(regular.id),
            target_semester_id=str(resit.id),
            dry_run=True,
        )
        self.assertEqual(preview['source_semester_id'], '2030_2031_1')
        self.assertEqual(preview['target_semester_id'], '2030_2031_1_RESIT')
        self.assertEqual(preview['failed_result_count'], 1)

        committed = AutomationService().generate_trail_registrations(
            source_semester_id=str(regular.id),
            target_semester_id=str(resit.id),
        )
        self.assertEqual(committed['created_mounts'], ['NUR102'])
        self.assertEqual(
            ResitMount.objects.get(course_code='NUR102').semester_id,
            '2030_2031_1_RESIT',
        )

    def test_database_semester_ids_reject_mismatched_resit_parent(self):
        session = AcademicSession.objects.create(
            start_year=2031, label='2031/2032',
        )
        regular_1 = Semester.objects.create(
            academic_session=session,
            label='FIRST SEMESTER',
            semester_number=1,
            semester_type='REGULAR',
            sequence=1,
        )
        regular_2 = Semester.objects.create(
            academic_session=session,
            label='SECOND SEMESTER',
            semester_number=2,
            semester_type='REGULAR',
            sequence=2,
        )
        resit = Semester.objects.create(
            academic_session=session,
            label='SECOND SEMESTER RESIT',
            semester_number=2,
            semester_type='RESIT',
            parent_semester=regular_2,
            sequence=3,
        )

        with self.assertRaisesMessage(
            ValueError,
            'Target resit semester does not belong to the selected source semester.',
        ):
            AutomationService().generate_trail_registrations(
                source_semester_id=str(regular_1.id),
                target_semester_id=str(resit.id),
                dry_run=True,
            )


class GenerateTrailsEndpointTests(TestCase):
    def setUp(self):
        StudentProfile.objects.all().delete()
        User.objects.exclude(is_superuser=True).delete()
        AcademicResult.objects.all().delete()
        ResitMount.objects.all().delete()
        ResitRegistration.objects.all().delete()
        AppNotification.objects.all().delete()
        _make_course('NUR201', 'Pharma')
        s = _make_student('EP020', email='ep020@ntcbolga.edu')
        _publish_failed(s, 'NUR201', 'F')

        admin_group, _ = Group.objects.get_or_create(name='Admin')
        admin = User.objects.create_user(username='admin_trail', password='x')
        admin.groups.add(admin_group)
        self.client = APIClient()
        self.client.force_authenticate(user=admin)

    def test_endpoint_creates_trails(self):
        resp = self.client.post(
            '/api/v1/automation/generate-trails/',
            {
                'source_semester_id': SOURCE_SEM,
                'target_semester_id': TARGET_SEM,
                'dry_run': False,
                'target_date': date.today().isoformat(),
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        body = resp.json()
        self.assertEqual(body['created_mounts'], ['NUR201'])

    def test_endpoint_validates_required_fields(self):
        resp = self.client.post(
            '/api/v1/automation/generate-trails/',
            {'source_semester_id': SOURCE_SEM}, format='json',
        )
        self.assertEqual(resp.status_code, 400)

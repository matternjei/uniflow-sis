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

from api.models.academics import Course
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

    def test_rerun_is_idempotent(self):
        AutomationService().generate_trail_registrations(
            source_semester_id=SOURCE_SEM, target_semester_id=TARGET_SEM,
        )
        result = AutomationService().generate_trail_registrations(
            source_semester_id=SOURCE_SEM, target_semester_id=TARGET_SEM,
        )
        self.assertEqual(result['created_mounts'], [])
        self.assertEqual(result['created_registrations'], [])
        self.assertCountEqual(result['skipped_registrations'], ['TR001', 'TR002'])
        self.assertEqual(
            ResitMount.objects.filter(semester_id=TARGET_SEM).count(), 1
        )
        self.assertEqual(
            ResitRegistration.objects.filter(
                resit_mount__semester_id=TARGET_SEM,
            ).count(), 2,
        )

    def test_passing_results_are_ignored(self):
        AutomationService().generate_trail_registrations(
            source_semester_id=SOURCE_SEM, target_semester_id=TARGET_SEM,
        )
        # NUR102 (passed) must not produce a resit mount.
        self.assertFalse(
            ResitMount.objects.filter(course_code='NUR102').exists()
        )


class GenerateTrailsEndpointTests(TestCase):
    def setUp(self):
        StudentProfile.objects.all().delete()
        User.objects.exclude(is_superuser=True).delete()
        AcademicResult.objects.all().delete()
        ResitMount.objects.all().delete()
        ResitRegistration.objects.all().delete()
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

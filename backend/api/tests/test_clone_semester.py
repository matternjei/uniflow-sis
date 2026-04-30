"""
PR 6 — Generic semester clone (offerings + fees + config).

Covers ``MountingService.clone_semester_setup`` and
``POST /api/v1/mounting/clone-semester/``:

* offerings, fees, and config are copied to the target semester,
* idempotent — rerun creates zero new rows,
* existing target rows are NOT clobbered,
* opt-in flags ``include_offerings/_fees/_config`` work independently,
* one AuditLog row per commit.
"""
from __future__ import annotations

from decimal import Decimal

from django.contrib.auth.models import Group, User
from django.test import TestCase
from rest_framework.test import APIClient

from api.models.academics import (
    AcademicConfig,
    AcademicSession,
    Course,
    CourseOffering,
    Department,
    Programme,
    Semester,
)
from api.models.finance import FeeItem
from api.models.system import AuditLog
from api.services.mounting_service import MountingService


class CloneSemesterSetupTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.dept = Department.objects.create(name='Dept', code='DPT')
        cls.programme = Programme.objects.create(name='Diploma', department=cls.dept, duration_years=3)
        cls.session_src = AcademicSession.objects.create(start_year=2023, label='2023/2024')
        cls.session_tgt = AcademicSession.objects.create(start_year=2024, label='2024/2025')
        cls.src = Semester.objects.create(
            academic_session=cls.session_src, sequence=1, semester_number=1,
            label='S1', semester_type='REGULAR',
        )
        cls.tgt = Semester.objects.create(
            academic_session=cls.session_tgt, sequence=1, semester_number=1,
            label='S1', semester_type='REGULAR',
        )

        cls.course1 = Course.objects.create(code='NUR301', title='Adv Nursing', credits=3, department='NUR')
        cls.course2 = Course.objects.create(code='NUR302', title='Pharma 2', credits=3, department='NUR')
        CourseOffering.objects.create(
            course=cls.course1, semester='1', year=2023, level=300,
            type='CORE', grading_type='STANDARD',
        )
        CourseOffering.objects.create(
            course=cls.course2, semester='1', year=2023, level=300,
            type='CORE', grading_type='STANDARD',
        )

        FeeItem.objects.create(
            name='Tuition', amount=Decimal('1500.00'), semester_id='2023_2024_1',
        )
        FeeItem.objects.create(
            name='Library', amount=Decimal('100.00'), semester_id='2023_2024_1',
        )

        AcademicConfig.objects.create(
            academic_year='2023/2024', semester='1', is_open=True, fee_gate_open=True,
            absence_debarment_threshold=15,
        )

    def test_dry_run_lists_plan_without_writing(self):
        result = MountingService().clone_semester_setup(
            self.src.id, self.tgt.id, dry_run=True,
        )
        self.assertCountEqual(result['offerings']['to_create'], ['NUR301', 'NUR302'])
        self.assertCountEqual(result['fees']['to_create'], ['Tuition', 'Library'])
        self.assertTrue(result['config']['to_create'])
        self.assertFalse(
            CourseOffering.objects.filter(semester='1', year=2024, level=300).exists()
        )

    def test_commit_clones_all_three(self):
        result = MountingService().clone_semester_setup(self.src.id, self.tgt.id)
        self.assertCountEqual(result['created_offerings'], ['NUR301', 'NUR302'])
        self.assertCountEqual(result['created_fees'], ['Tuition', 'Library'])
        self.assertTrue(result['created_config'])
        self.assertEqual(
            CourseOffering.objects.filter(semester='1', year=2024, level=300).count(), 2
        )
        self.assertEqual(
            FeeItem.objects.filter(semester_id='2024_2025_1').count(), 2
        )
        self.assertTrue(
            AcademicConfig.objects.filter(academic_year='2024/2025', semester='1').exists()
        )
        self.assertEqual(
            AuditLog.objects.filter(action='AUTO_CLONE_SEMESTER_SETUP').count(), 1
        )

    def test_rerun_is_idempotent(self):
        MountingService().clone_semester_setup(self.src.id, self.tgt.id)
        result = MountingService().clone_semester_setup(self.src.id, self.tgt.id)
        self.assertEqual(result['created_offerings'], [])
        self.assertEqual(result['created_fees'], [])
        self.assertFalse(result['created_config'])

    def test_existing_target_fee_not_clobbered(self):
        FeeItem.objects.create(
            name='Tuition', amount=Decimal('9999.00'), semester_id='2024_2025_1',
        )
        MountingService().clone_semester_setup(
            self.src.id, self.tgt.id, include_offerings=False, include_config=False,
        )
        # The pre-existing 9999 fee must survive untouched.
        kept = FeeItem.objects.get(name='Tuition', semester_id='2024_2025_1')
        self.assertEqual(kept.amount, Decimal('9999.00'))

    def test_include_flags_are_independent(self):
        result = MountingService().clone_semester_setup(
            self.src.id, self.tgt.id,
            include_offerings=True, include_fees=False, include_config=False,
        )
        self.assertEqual(len(result['created_offerings']), 2)
        self.assertEqual(result['created_fees'], [])
        self.assertFalse(result['created_config'])
        self.assertFalse(FeeItem.objects.filter(semester_id='2024_2025_1').exists())


class CloneSemesterEndpointTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.dept = Department.objects.create(name='Dept', code='DEP')
        cls.session_src = AcademicSession.objects.create(start_year=2023, label='2023/2024')
        cls.session_tgt = AcademicSession.objects.create(start_year=2024, label='2024/2025')
        cls.src = Semester.objects.create(
            academic_session=cls.session_src, sequence=1, semester_number=1,
            label='S1', semester_type='REGULAR',
        )
        cls.tgt = Semester.objects.create(
            academic_session=cls.session_tgt, sequence=1, semester_number=1,
            label='S1', semester_type='REGULAR',
        )
        Course.objects.create(code='ENDPT01', title='X', credits=3, department='X')

    def setUp(self):
        admin_group, _ = Group.objects.get_or_create(name='Admin')
        admin = User.objects.create_user(username='admin_clone', password='x')
        admin.groups.add(admin_group)
        self.client = APIClient()
        self.client.force_authenticate(user=admin)

    def test_endpoint_dry_run(self):
        resp = self.client.post(
            '/api/v1/mounting/clone-semester/',
            {
                'source_semester_id': self.src.id,
                'target_semester_id': self.tgt.id,
                'dry_run': True,
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertTrue(resp.json()['dry_run'])

    def test_endpoint_validates_required_fields(self):
        resp = self.client.post(
            '/api/v1/mounting/clone-semester/',
            {'source_semester_id': self.src.id}, format='json',
        )
        self.assertEqual(resp.status_code, 400)

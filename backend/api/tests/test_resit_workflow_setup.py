from __future__ import annotations

from django.contrib.auth.models import Group, User
from django.test import TestCase
from rest_framework.test import APIClient

from api.models.academics import AcademicSession, Course, CourseOffering, Semester
from api.models.results import AcademicResult, ResitMount, ResitRegistration
from api.models.students import StudentProfile
from api.services.resit_workflow_service import ResitWorkflowService


class ResitWorkflowSetupTests(TestCase):
    def setUp(self):
        self.session = AcademicSession.objects.create(start_year=2028, label="2028/2029")
        self.regular = Semester.objects.create(
            academic_session=self.session,
            label="SECOND SEMESTER (REGULAR)",
            semester_number=2,
            semester_type="REGULAR",
            sequence=2,
        )
        self.resit = Semester.objects.create(
            academic_session=self.session,
            label="SECOND SEMESTER (RESIT)",
            semester_number=2,
            semester_type="RESIT",
            parent_semester=self.regular,
            sequence=4,
        )
        self.course = Course.objects.create(
            code="NUR402",
            title="Advanced Nursing",
            credits=3,
            department="NUR",
        )
        CourseOffering.objects.create(
            course=self.course,
            semester="2",
            year=2028,
            level=400,
            semester_type="REGULAR",
            is_registration_open=True,
        )
        user = User.objects.create_user(
            username="wf_student",
            first_name="Workflow",
            last_name="Student",
        )
        self.student = StudentProfile.objects.create(
            user=user,
            student_id="WF1001",
            firebase_uid="wf_student",
            department="NUR",
        )
        AcademicResult.objects.create(
            student=self.student,
            course_code="NUR402",
            semester_id="2028_2029_2",
            exam_score=42,
            score=42,
            status="PUBLISHED",
        )

    def test_dry_run_summarizes_without_writing(self):
        result = ResitWorkflowService().setup_resit(
            regular_semester_id=self.regular.id,
            dry_run=True,
        )

        self.assertTrue(result["dry_run"])
        self.assertEqual(result["offerings_to_clone_count"], 1)
        self.assertEqual(result["students_with_failures"], 1)
        self.assertEqual(result["registrations_to_create"], 1)
        self.assertEqual(result["students"][0]["student_id"], "WF1001")
        self.assertFalse(CourseOffering.objects.filter(semester_type="RESIT").exists())
        self.assertFalse(ResitRegistration.objects.exists())

    def test_confirm_clones_offering_and_generates_resit_registration(self):
        result = ResitWorkflowService().setup_resit(
            regular_semester_id=self.regular.id,
            dry_run=False,
        )

        self.assertFalse(result["dry_run"])
        self.assertEqual(result["offerings_cloned"], ["NUR402"])
        self.assertEqual(result["mounts_created"], ["NUR402"])
        self.assertEqual(result["registrations_created"], ["WF1001"])
        self.assertTrue(CourseOffering.objects.filter(semester_type="RESIT").exists())
        self.assertEqual(ResitMount.objects.filter(semester_id="2028_2029_2_RESIT").count(), 1)
        self.assertEqual(ResitRegistration.objects.count(), 1)

    def test_confirm_is_idempotent(self):
        ResitWorkflowService().setup_resit(
            regular_semester_id=self.regular.id,
            dry_run=False,
        )
        result = ResitWorkflowService().setup_resit(
            regular_semester_id=self.regular.id,
            dry_run=False,
        )

        self.assertEqual(result["offerings_cloned"], [])
        self.assertEqual(result["mounts_created"], [])
        self.assertEqual(result["registrations_created"], [])
        self.assertEqual(CourseOffering.objects.filter(semester_type="RESIT").count(), 1)
        self.assertEqual(ResitRegistration.objects.count(), 1)

    def test_missing_resit_semester_is_validation_error(self):
        self.resit.delete()

        with self.assertRaisesMessage(ValueError, "matching resit semester"):
            ResitWorkflowService().setup_resit(
                regular_semester_id=self.regular.id,
                dry_run=True,
            )

    def test_existing_resit_offering_is_reported_as_skipped(self):
        CourseOffering.objects.create(
            course=self.course,
            semester="2",
            year=2028,
            level=400,
            semester_type="RESIT",
        )

        result = ResitWorkflowService().setup_resit(
            regular_semester_id=self.regular.id,
            dry_run=True,
        )

        self.assertEqual(result["offerings_to_clone_count"], 0)
        self.assertEqual(result["offerings_already_exist_count"], 1)


class ResitWorkflowSetupEndpointTests(TestCase):
    def setUp(self):
        self.session = AcademicSession.objects.create(start_year=2029, label="2029/2030")
        self.regular = Semester.objects.create(
            academic_session=self.session,
            label="FIRST SEMESTER (REGULAR)",
            semester_number=1,
            semester_type="REGULAR",
            sequence=1,
        )
        Semester.objects.create(
            academic_session=self.session,
            label="FIRST SEMESTER (RESIT)",
            semester_number=1,
            semester_type="RESIT",
            parent_semester=self.regular,
            sequence=3,
        )
        admin_group, _ = Group.objects.get_or_create(name="Admin")
        admin = User.objects.create_user(username="resit_workflow_admin")
        admin.groups.add(admin_group)
        self.client = APIClient()
        self.client.force_authenticate(user=admin)

    def test_endpoint_dry_run(self):
        response = self.client.post(
            "/api/v1/resit-workflow/setup/",
            {"regular_semester_id": self.regular.id, "dry_run": True},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        self.assertTrue(response.json()["dry_run"])

    def test_endpoint_validates_required_field(self):
        response = self.client.post(
            "/api/v1/resit-workflow/setup/",
            {"dry_run": True},
            format="json",
        )

        self.assertEqual(response.status_code, 400)

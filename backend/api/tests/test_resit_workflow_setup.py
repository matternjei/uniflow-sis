from __future__ import annotations

from datetime import date

from django.contrib.auth.models import Group, Permission, User
from django.contrib.contenttypes.models import ContentType
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework.exceptions import PermissionDenied
from rest_framework.test import APIClient

from api.models.academics import (
    AcademicConfig, AcademicSession, Course, CourseOffering, CourseRegistration,
    Department, Programme, ProgrammeCourse, Semester,
)
from api.models.results import AcademicResult, ResitMount, ResitRegistration
from api.models.students import StudentProfile
from api.models.notifications import AppNotification
from api.models.system import AuditLog, StaffProfile, UserPermissionDeny
from api.services.resit_workflow_service import ResitWorkflowService
from api.views.permissions import _in_group, user_has_uniflow_permission


class WP2AcceptanceTests(TestCase):
    """Frozen PLAN-WP2 acceptance labels; all calls use the real API/services."""

    def setUp(self):
        session = AcademicSession.objects.create(start_year=2040, label="2040/2041")
        self.regular = Semester.objects.create(academic_session=session, label="Regular",
            semester_number=1, semester_type="REGULAR", sequence=1)
        self.resit = Semester.objects.create(academic_session=session, label="Resit",
            semester_number=1, semester_type="RESIT", sequence=3, parent_semester=self.regular)
        self.source, self.target = "2040_2041_1", "2040_2041_1_RESIT"
        self.hod = User.objects.create_user(username="wp2_hod")
        self.hod.groups.add(Group.objects.get_or_create(name="HOD")[0])
        self.staff = StaffProfile.objects.create(user=self.hod, firebase_uid="wp2_hod",
            role="HOD", department="A")
        ct, _ = ContentType.objects.get_or_create(app_label="api", model="uniflow_permission")
        self.permission, _ = Permission.objects.get_or_create(content_type=ct,
            codename="academics.manage_mounting", defaults={"name": "Manage mounting"})
        self.hod.user_permissions.add(self.permission)
        self.admin = User.objects.create_user(username="wp2_admin")
        self.admin.groups.add(Group.objects.get_or_create(name="Admin")[0])
        self.courses, self.offerings, self.students, self.results = {}, {}, {}, {}
        for dept in ("A", "B"):
            course = Course.objects.create(code=f"WP2{dept}", title=f"Course {dept}",
                credits=3, department=dept)
            offering = CourseOffering.objects.create(course=course, semester="1", year=2040,
                level=200, programme_id=dept, tutor=self.admin, grading_type="STANDARD")
            user = User.objects.create_user(username=f"wp2_student_{dept}")
            student = StudentProfile.objects.create(user=user, firebase_uid=user.username,
                student_id=f"WP2{dept}", department=dept)
            result = AcademicResult.objects.create(student=student, course_code=course.code,
                semester_id=self.source, mount_id=str(offering.id), status="PUBLISHED",
                historical_total_score_only=True, score=35)
            self.courses[dept], self.offerings[dept] = course, offering
            self.students[dept], self.results[dept] = student, result
        self.client = APIClient()
        self.client.force_authenticate(self.hod)

    def call(self, operation="unified", dry_run=False, source=None, target=None):
        if operation == "unified":
            path, data = "/api/v1/resit-workflow/setup/", {
                "regular_semester_id": self.regular.id, "dry_run": dry_run}
        elif operation == "clone":
            path, data = "/api/v1/mounting/clone-resit/", {
                "regular_semester_id": self.regular.id, "resit_semester_id": self.resit.id}
        else:
            path, data = "/api/v1/automation/generate-trails/", {
                "source_semester_id": source or str(self.regular.id),
                "target_semester_id": target or str(self.resit.id), "dry_run": dry_run}
        http_before = AuditLog.objects.filter(entity_name="http").count()
        response = self.client.post(path, data, format="json")
        self.assertEqual(AuditLog.objects.filter(entity_name="http").count(), http_before + 1)
        http_audit = AuditLog.objects.filter(entity_name="http").latest("id")
        self.assertEqual((http_audit.action, http_audit.entity_id, http_audit.new_value),
            ("POST", path, {"http_status": response.status_code}))
        return response

    def domain_audits(self):
        return AuditLog.objects.exclude(entity_name="http")

    def snapshot(self):
        rows = {model.__name__: list(model.objects.order_by("pk").values()) for model in
            (CourseOffering, ResitMount, ResitRegistration, AppNotification)}
        rows["AuditLog"] = list(self.domain_audits().order_by("pk").values())
        return rows

    def assert_scope(self, departments, *, offerings=True, trails=True):
        if offerings:
            self.assertEqual(set(CourseOffering.objects.filter(semester_type="RESIT")
                .values_list("course_id", "level", "programme_id")),
                {(self.courses[d].id, 200, d) for d in departments})
        if trails:
            self.assertEqual(set(ResitMount.objects.values_list("course_code", "semester_id")),
                {(self.courses[d].code, self.target) for d in departments})
            self.assertEqual(set(ResitRegistration.objects.values_list(
                "student_id", "resit_mount__course_code", "original_result_id")),
                {(self.students[d].id, self.courses[d].code, self.results[d].id) for d in departments})
            self.assertEqual(set(AppNotification.objects.values_list("user_id", "message")),
                {(self.students[d].user.username,
                    f"Your resit registration is available for {self.courses[d].code}.") for d in departments})

    def test_01_hod_unified_commit(self):
        """FAILING-FIRST: 1 — unified commit scopes every collection."""
        response = self.call()
        self.assertEqual(response.status_code, 200, response.content)
        self.assert_scope({"A"})
        self.assertEqual(set(self.domain_audits().values_list("action", "entity_id")), {
            ("AUTO_TRAIL_GENERATION", self.target), ("UNIFIED_RESIT_SETUP", str(self.resit.id))})
        audit = AuditLog.objects.get(action="UNIFIED_RESIT_SETUP")
        self.assertEqual(audit.new_value["offerings_cloned"], ["WP2A"])
        self.assertEqual(audit.new_value["registrations_created"], ["WP2A"])

    def test_02_preview_sequential_blank_and_duplicate_attempt(self):
        """FAILING-FIRST: 2 — blank reservation and attempt dedup predict commit."""
        CourseOffering.objects.create(course=self.courses["A"], semester="1", year=2040,
            level=200, programme_id="A2")
        blank = CourseOffering.objects.create(course=self.courses["A"], semester="1",
            year=2040, level=200, semester_type="RESIT", programme_id="")
        AcademicResult.objects.create(student=self.students["A"], course_code="WP2A",
            semester_id=self.source, mount_id=str(self.offerings["A"].id),
            historical_total_score_only=True, score=30, status="PUBLISHED")
        preview = self.call(dry_run=True).json()
        self.assertEqual(preview["offerings_to_clone_count"], 1)
        self.assertEqual(preview["offerings_already_exist_count"], 1)
        self.assertEqual(preview["registrations_to_create"], 1)

        from api.services.resit_scope import failed_results_for_resit, plan_resit_clone, regular_resit_sources

        sources, _ = regular_resit_sources(self.regular, "A", failed_results_for_resit(self.source, "A"))
        reuse = next(decision for decision in plan_resit_clone(sources, {"semester": "1", "year": 2040})
                     if decision.action == "REUSE_BLANK")
        self.assertEqual((reuse.target.pk, reuse.offering.pk), (blank.pk, self.offerings["A"].pk))

        committed = self.call().json()
        self.assertEqual(preview["offerings_to_clone_count"], len(committed["offerings_cloned"]))
        self.assertEqual(preview["offerings_already_exist_count"], len(committed["offerings_skipped"]))
        self.assertEqual(preview["registrations_to_create"], len(committed["registrations_created"]))
        blank.refresh_from_db()
        self.assertEqual(blank.programme_id, "A")
        self.assertEqual(preview["offerings_to_clone"][0]["programme_id"], "A2")
        self.assertEqual(preview["offerings_already_exist"][0]["programme_id"], "A")
        self.assertEqual(set(CourseOffering.objects.filter(course=self.courses["A"],
            semester_type="RESIT").values_list("programme_id", flat=True)), {"A", "A2"})
        self.assertEqual(list(ResitRegistration.objects.values_list("student_id", flat=True)),
            [self.students["A"].id])

    def test_02b_preview_duplicate_attempt(self):
        """FAILING-FIRST: 2b — multiple failed attempts predict one student+mount registration."""
        AcademicResult.objects.create(student=self.students["A"], course_code="WP2A",
            semester_id=self.source, mount_id=str(self.offerings["A"].id),
            historical_total_score_only=True, score=30, status="PUBLISHED")
        preview = self.call(dry_run=True).json()
        self.assertEqual(preview["registrations_to_create"], 1)
        committed = self.call().json()
        self.assertEqual(committed["registrations_created"], ["WP2A"])
        self.assertEqual(list(ResitRegistration.objects.values_list(
            "student_id", "resit_mount__course_code")), [(self.students["A"].id, "WP2A")])
        self.assertEqual(list(AppNotification.objects.values_list("user_id", flat=True)),
            [self.students["A"].user.username])

    def test_03_hod_legacy_clone(self):
        """FAILING-FIRST: 3 — legacy clone scopes course departments."""
        response = self.call("clone")
        self.assertEqual(response.status_code, 200, response.content)
        self.assert_scope({"A"}, trails=False)
        self.assertFalse(self.domain_audits().exists())

    def test_04_hod_legacy_trails(self):
        """FAILING-FIRST: 4 — legacy trails scopes students and notifications."""
        response = self.call("trails")
        self.assertEqual(response.status_code, 200, response.content)
        self.assert_scope({"A"}, offerings=False)
        self.assertEqual(list(self.domain_audits().values_list("action", "entity_id")),
            [("AUTO_TRAIL_GENERATION", self.target)])
        self.assertEqual(self.domain_audits().get().new_value["created_registrations"], ["WP2A"])

    def blank_department(self, operation):
        self.staff.department = "  "
        self.staff.save()
        before = self.snapshot()
        response = self.call(operation)
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("HOD account has no department assigned.", str(response.json()))
        self.assertEqual(self.snapshot(), before)

    def test_05_unified_blank_department(self):
        """SAFEGUARD: 5 — unified blank department rejected without writes."""
        self.blank_department("unified")

    def test_05_legacy_clone_blank_department(self):
        """FAILING-FIRST: 5 — legacy clone blank department rejected."""
        self.blank_department("clone")

    def test_05_legacy_trails_blank_department(self):
        """FAILING-FIRST: 5 — legacy trails blank department rejected."""
        self.blank_department("trails")

    def test_06_denied_mounting_permission(self):
        """FAILING-FIRST: 6 — explicit mounting deny applies to legacy trails."""
        UserPermissionDeny.objects.create(user=self.hod, permission=self.permission)
        before = self.snapshot()
        response = self.call("trails")
        self.assertEqual(response.status_code, 403, response.content)
        self.assertEqual(self.snapshot(), before)

    def test_07_admin_precedence_all_operations(self):
        """SAFEGUARD: 7 — unified Admin and Admin+HOD blank department remain unrestricted."""
        for mixed in (False, True):
            if mixed:
                StaffProfile.objects.create(user=self.admin, firebase_uid="wp2_admin",
                    role="HOD", department="")
                self.admin.groups.add(Group.objects.get(name="Admin"))
                self.assertTrue(_in_group(self.admin, "HOD"))
            self.assertTrue(_in_group(self.admin, "Admin"))
            self.assertTrue(user_has_uniflow_permission(self.admin, "academics.manage_mounting"))
            self.client.force_authenticate(self.admin)
            response = self.call()
            self.assertEqual(response.status_code, 200, response.content)
            self.assert_scope({"A", "B"})
            for d in ("A", "B"):
                clone = CourseOffering.objects.get(course=self.courses[d], semester_type="RESIT")
                self.assertEqual((clone.level, clone.programme_id, clone.tutor_id, clone.grading_type),
                    (200, d, self.admin.id, "STANDARD"))
            ResitRegistration.objects.all().delete()
            ResitMount.objects.all().delete()
            AppNotification.objects.all().delete()
            CourseOffering.objects.filter(semester_type="RESIT").delete()
            AuditLog.objects.all().delete()

    def test_07_admin_legacy_operations(self):
        """SAFEGUARD: 7 — legacy Admin clone and trails include both departments."""
        for mixed in (False, True):
            if mixed:
                StaffProfile.objects.create(user=self.admin, firebase_uid="wp2_admin", role="HOD")
                self.admin.groups.add(Group.objects.get(name="Admin"))
                self.assertTrue(_in_group(self.admin, "HOD"))
            self.assertTrue(_in_group(self.admin, "Admin"))
            self.client.force_authenticate(self.admin)
            self.assertEqual(self.call("clone").status_code, 200)
            self.assertEqual(self.call("trails").status_code, 200)
            self.assert_scope({"A", "B"})

    def test_08_dry_runs_write_nothing(self):
        """SAFEGUARD: 8 — both supported dry runs write no workflow or audit rows."""
        before = self.snapshot()
        for operation in ("unified", "trails"):
            self.assertEqual(self.call(operation, dry_run=True).status_code, 200)
            self.assertEqual(self.snapshot(), before)

    def test_07_projected_blank_clone_target(self):
        """SAFEGUARD: 7 — a newly created blank target can be reused by a later programme.

        This direct planner check cannot run before the new module exists.
        The API assertions also exercise commit with its actual source order.
        """
        from api.services.resit_scope import plan_resit_clone

        source = self.offerings["A"]
        source.programme_id = ""
        source.save(update_fields=["programme_id"])
        second = CourseOffering.objects.create(course=self.courses["A"], semester="1",
            year=2040, level=200, programme_id="A2", tutor=self.admin)
        plan = plan_resit_clone([source, second], {"semester": "1", "year": 2040})
        self.assertEqual([decision.action for decision in plan], ["CREATE", "REUSE_BLANK"])
        self.assertFalse(CourseOffering.objects.filter(semester_type="RESIT").exists())

        self.client.force_authenticate(self.admin)
        response = self.call("clone")
        self.assertEqual(response.status_code, 200, response.content)
        expected = {"A2"}
        self.assertEqual(set(CourseOffering.objects.filter(course=self.courses["A"],
            semester_type="RESIT").values_list("programme_id", flat=True)), expected)
        self.assertEqual(response.json()["created"].count("WP2A"), len(expected))
        self.assertEqual(response.json()["skipped"].count("WP2A"), 2 - len(expected))

    def test_09_rerun_and_existing_b_unchanged(self):
        """SAFEGUARD: 9 — reruns are idempotent and existing B rows untouched."""
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.call().status_code, 200)
        self.client.force_authenticate(self.hod)
        before = self.snapshot()
        for _ in range(2):
            response = self.call()
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["registrations_created"], [])
        after = self.snapshot()
        for key in before.keys() - {"AuditLog"}:
            self.assertEqual(after[key], before[key])

    def add_service_result(self, offering, *, registered=False):
        student = self.students["A"]
        if registered:
            CourseRegistration.objects.create(student=student, offering=offering)
        return AcademicResult.objects.create(
            student=student, course_code=offering.course.code, semester_id=self.source,
            mount_id=str(offering.pk), status="PUBLISHED", historical_total_score_only=True, score=35,
        )

    def service_course(self, *, registered=False):
        self.results["A"].delete()
        return self.add_service_result(self.offerings["B"], registered=registered)

    def external_offerings(self):
        return CourseOffering.objects.filter(semester_type="RESIT").exclude(course=self.courses["A"])

    def assert_service_registration(self, result):
        reg = ResitRegistration.objects.get(student=self.students["A"])
        self.assertEqual(
            (reg.resit_mount.course_code, reg.resit_mount.semester_id, reg.original_result_id),
            (result.course_code, self.target, result.pk),
        )
        self.assertEqual(ResitRegistration.objects.count(), 1)
        self.assertEqual(
            list(AppNotification.objects.values_list("user_id", flat=True)),
            [self.students["A"].user.username],
        )

    def assert_exact_external_clone(self, source):
        self.assertEqual(
            list(self.external_offerings().values_list("course_id", "programme_id", "level", "year", "semester")),
            [(source.course_id, source.programme_id, source.level, source.year, source.semester)],
        )

    def test_10a_service_course(self):
        """FAILING-FIRST: clone the verified service source and register only A's student."""
        result = self.service_course(registered=True)
        preview = self.call(dry_run=True)
        self.assertEqual(preview.status_code, 200, preview.content)
        self.assertEqual(preview.json().get("unverified_service_sources"), 0)
        self.assertEqual(
            [entry["programme_id"] for entry in preview.json()["offerings_to_clone"]
             if entry["course_code"] == result.course_code],
            ["B"],
        )
        response = self.call()
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json().get("unverified_service_sources"), 0)
        self.assert_exact_external_clone(self.offerings["B"])
        self.assert_service_registration(result)

    def test_10a_legacy_clone_then_trails(self):
        """FAILING-FIRST: legacy clone provisions the service offering before separate trails."""
        result = self.service_course(registered=True)
        response = self.call("clone")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json().get("unverified_service_sources"), 0)
        self.assert_exact_external_clone(self.offerings["B"])
        self.assertFalse(ResitMount.objects.exists())
        self.assertFalse(ResitRegistration.objects.exists())
        self.assertFalse(AppNotification.objects.exists())

        response = self.call("trails")
        self.assertEqual(response.status_code, 200, response.content)
        self.assert_service_registration(result)

    def test_10a_legacy_trails_alone_still_does_not_clone(self):
        result = self.service_course(registered=True)
        response = self.call("trails")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertFalse(CourseOffering.objects.filter(semester_type="RESIT").exists())
        self.assert_service_registration(result)

    def test_10b_service_course_mount_bound_roster(self):
        """SAFEGUARD: 10b — Admin clone exposes registration on correct result-entry roster."""
        self.service_course()
        self.call()
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.call("clone").status_code, 200)
        clone = CourseOffering.objects.get(course=self.courses["B"], semester_type="RESIT")
        response = self.client.get("/api/v1/registrations/", {"offering": clone.id, "for_results_entry": "true"})
        self.assertEqual(response.status_code, 200, response.content)
        reg = ResitRegistration.objects.get(student=self.students["A"])
        self.assertIn({"student": self.students["A"].id, "resit_registration": reg.id,
            "offering": clone.id}, [{k: row[k] for k in ("student", "resit_registration", "offering")}
            for row in response.json()])
        wrong = CourseOffering.objects.get(course=self.courses["A"], semester_type="RESIT")
        self.assertEqual(self.client.get("/api/v1/registrations/", {
            "offering": wrong.id, "for_results_entry": "true"}).json(), [])

    def test_10c_only_verified_programme_and_level_are_cloned(self):
        """FAILING-FIRST: even other B offerings with a B student failure are out of scope."""
        CourseOffering.objects.create(
            course=self.courses["B"], semester="1", year=2040, level=200, programme_id="C",
        )
        another_level = CourseOffering.objects.create(
            course=self.courses["B"], semester="1", year=2040, level=300, programme_id="B",
        )
        CourseRegistration.objects.create(student=self.students["B"], offering=another_level)
        AcademicResult.objects.create(
            student=self.students["B"], course_code="WP2B", semester_id=self.source,
            mount_id=str(another_level.pk), status="PUBLISHED", historical_total_score_only=True, score=35,
        )
        result = self.service_course(registered=True)
        response = self.call()
        self.assertEqual(response.status_code, 200, response.content)
        self.assert_exact_external_clone(self.offerings["B"])
        self.assert_service_registration(result)

    def test_10d_invalid_mounts_are_counted_without_cloning(self):
        another_period = CourseOffering.objects.create(
            course=self.courses["B"], semester="2", year=2040, level=200, programme_id="B",
        )
        resit_source = CourseOffering.objects.create(
            course=self.courses["B"], semester="1", year=2040, level=200,
            programme_id="B", semester_type="RESIT",
        )
        CourseRegistration.objects.create(student=self.students["A"], offering=another_period)
        CourseRegistration.objects.create(student=self.students["A"], offering=resit_source)
        result = self.service_course(registered=True)
        for token in ("", "firestore-id", f"0{self.offerings['B'].pk}", str(another_period.pk),
                      str(resit_source.pk), "9" * 100):
            with self.subTest(token=token):
                AcademicResult.objects.filter(pk=result.pk).update(mount_id=token)
                preview = self.call(dry_run=True)
                self.assertEqual(preview.status_code, 200, preview.content)
                self.assertEqual(preview.json().get("unverified_service_sources"), 1)
                self.assertNotIn("WP2B", [row["course_code"] for row in preview.json()["offerings_to_clone"]])
        response = self.call()
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json().get("unverified_service_sources"), 1)
        self.assertEqual(list(self.external_offerings().values_list("pk", flat=True)), [resit_source.pk])
        self.assert_service_registration(result)

    def test_10e_wrong_course_with_registration_is_unverified(self):
        result = self.service_course()
        other_course = Course.objects.create(code="WP2C", title="Different course", department="B")
        other_offering = CourseOffering.objects.create(
            course=other_course, semester="1", year=2040, level=200, programme_id="B",
        )
        CourseRegistration.objects.create(student=self.students["A"], offering=other_offering)
        AcademicResult.objects.filter(pk=result.pk).update(mount_id=str(other_offering.pk))
        response = self.call()
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json().get("unverified_service_sources"), 1)
        self.assertFalse(self.external_offerings().exists())
        self.assert_service_registration(result)

    def test_10f_service_source_requires_exact_student_offering_registration(self):
        """The source satisfies (a)-(c). Only the exact registration controls eligibility."""
        wrong_programme = CourseOffering.objects.create(
            course=self.courses["B"], semester="1", year=2040, level=200, programme_id="C",
        )
        CourseRegistration.objects.create(student=self.students["A"], offering=self.offerings["B"])
        CourseRegistration.objects.create(student=self.students["B"], offering=wrong_programme)
        result = self.add_service_result(wrong_programme)

        preview = self.call(dry_run=True)
        self.assertEqual(preview.status_code, 200, preview.content)
        self.assertEqual(preview.json().get("unverified_service_sources"), 1)
        self.assertNotIn("WP2B", [row["course_code"] for row in preview.json()["offerings_to_clone"]])
        legacy = self.call("clone")
        self.assertEqual(legacy.status_code, 200, legacy.content)
        self.assertFalse(self.external_offerings().exists())
        self.assertEqual(legacy.json().get("unverified_service_sources"), 1)
        committed = self.call()
        self.assertEqual(committed.status_code, 200, committed.content)
        self.assertFalse(self.external_offerings().exists())
        self.assertEqual(committed.json().get("unverified_service_sources"), 1)
        trail = ResitRegistration.objects.get(resit_mount__course_code="WP2B")
        self.assertEqual(trail.original_result_id, result.pk)

        # Change only (d) and verify the previously excluded offering now qualifies.
        CourseRegistration.objects.create(student=self.students["A"], offering=wrong_programme)
        verified = self.call()
        self.assertEqual(verified.status_code, 200, verified.content)
        self.assertEqual(verified.json().get("unverified_service_sources"), 0)
        self.assert_exact_external_clone(wrong_programme)

    def test_10g_mixed_service_source_reporting(self):
        self.add_service_result(self.offerings["B"], registered=True)
        for code, department in (("WP2SPACE", "A "), ("WP2BLANK", ""), ("WP2EXT", "B")):
            Course.objects.create(code=code, title=code, department=department)
        for code in ("WP2SPACE", "WP2BLANK", "WP2EXT", "WP2MISSING"):
            AcademicResult.objects.create(
                student=self.students["A"], course_code=code, semester_id=self.source,
                status="PUBLISHED", historical_total_score_only=True, score=35,
            )
        AcademicResult.objects.filter(pk=self.results["A"].pk).update(mount_id="")
        for operation, dry_run in (("unified", True), ("clone", False), ("unified", False)):
            with self.subTest(operation=operation, dry_run=dry_run):
                response = self.call(operation, dry_run=dry_run)
                self.assertEqual(response.status_code, 200, response.content)
                self.assertEqual(response.json().get("unverified_service_sources"), 4)
        self.assert_exact_external_clone(self.offerings["B"])
        self.assertTrue(CourseOffering.objects.filter(course=self.courses["A"], semester_type="RESIT").exists())

    def test_10h_roster_keeps_the_retained_attempt(self):
        original = self.service_course(registered=True)
        alternate_source = CourseOffering.objects.create(
            course=self.courses["B"], semester="1", year=2040, level=200, programme_id="C",
        )
        alternate = self.add_service_result(alternate_source, registered=True)
        response = self.call()
        self.assertEqual(response.status_code, 200, response.content)
        reg = ResitRegistration.objects.get(student=self.students["A"])
        self.assertIn(reg.original_result_id, {original.pk, alternate.pk})
        other = alternate if reg.original_result_id == original.pk else original

        def assert_roster(expected_result):
            source = CourseOffering.objects.get(pk=expected_result.mount_id)
            for offering in self.external_offerings():
                response = self.client.get("/api/v1/registrations/", {
                    "offering": offering.pk, "for_results_entry": "true",
                })
                self.assertEqual(response.status_code, 200, response.content)
                self.assertEqual(
                    [row["resit_registration"] for row in response.json()],
                    [reg.pk] if offering.programme_id == source.programme_id else [],
                )

        assert_roster(reg.original_result)
        reg.original_result = other
        reg.save(update_fields=["original_result"])
        before = self.snapshot()
        response = self.call()
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["registrations_created"], [])
        reg.refresh_from_db()
        self.assertEqual(reg.original_result_id, other.pk)
        self.assertEqual(self.snapshot()["AppNotification"], before["AppNotification"])
        assert_roster(other)

    def test_a4_historical_import_service_sources(self):
        self.results["A"].delete()
        dept = Department.objects.create(name="Programme A", code="WP2A")
        programme = Programme.objects.create(name="WP2 Diploma", award_type="DIPLOMA", department=dept)
        ProgrammeCourse.objects.create(
            programme=programme, course=self.courses["B"], level_id=200, semester_number=1,
        )
        admin_client = APIClient()
        admin_client.force_authenticate(self.admin)
        header = (
            "Student ID,Student Name,Email,Programme Code,Level,Current Programme Year,"
            "Academic Year,Semester,Course Code,Course Title,Credit Hours,Total Score,"
            "Registration Type (REGULAR/RESIT/TRAIL),Attempt Number"
        )

        def import_failure(mode, attempt):
            row = f"WP2A,Student A,,{programme.pk},200,2,2040/2041,1,WP2B,Course B,3,35,REGULAR,{attempt}"
            csv_file = SimpleUploadedFile("historical.csv", f"{header}\n{row}".encode(), content_type="text/csv")
            response = admin_client.post(
                "/api/v1/results/historical-import/", {"mode": mode, "file": csv_file}, format="multipart",
            )
            self.assertEqual(response.status_code, 200, response.content)
            self.assertEqual(response.json()["created"], 1)
            return AcademicResult.objects.get(student=self.students["A"], course_code="WP2B", attempt_number=attempt)

        verified = import_failure("CURRENT_STUDENT", 1)
        unverified = import_failure("ALUMNI_WITH_SCORES", 2)
        source = CourseOffering.objects.get(pk=verified.mount_id)
        self.assertEqual(source.programme_id, str(programme.pk))
        self.assertTrue(CourseRegistration.objects.filter(student=self.students["A"], offering=source).exists())
        self.assertEqual(unverified.mount_id, "")
        response = self.call()
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json().get("unverified_service_sources"), 1)
        self.assert_exact_external_clone(source)

    def test_a5_non_hod_non_admin_scope_is_denied(self):
        from api.services.resit_scope import resolve_hod_scope

        with self.assertRaises(PermissionDenied):
            resolve_hod_scope(self.students["A"].user)

    def test_a6_blank_and_unmatched_student_departments(self):
        extra_students = []
        for department, code in (("", "BLANK"), ("Unknown", "UNMATCHED")):
            user = User.objects.create_user(username=f"wp2_{code}")
            student = StudentProfile.objects.create(
                user=user, firebase_uid=user.username, student_id=code, department=department,
            )
            extra_students.append(student)
            AcademicResult.objects.create(
                student=student, course_code="WP2A", semester_id=self.source,
                mount_id=str(self.offerings["A"].pk), status="PUBLISHED", historical_total_score_only=True, score=35,
            )

        for department in ("A", "B"):
            self.staff.department = department
            self.staff.save(update_fields=["department"])
            response = self.call(dry_run=True)
            self.assertEqual(response.status_code, 200, response.content)
            self.assertEqual(
                [student["student_pk"] for student in response.json()["students"]],
                [self.students[department].pk],
            )
        self.staff.department = "A"
        self.staff.save(update_fields=["department"])
        response = self.call()
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(
            list(ResitRegistration.objects.values_list("student_id", flat=True)),
            [self.students["A"].pk],
        )
        self.client.force_authenticate(self.admin)
        response = self.call()
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json().get("unverified_service_sources"), 0)
        self.assertEqual(
            set(ResitRegistration.objects.values_list("student_id", flat=True)),
            {student.pk for student in [*extra_students, *self.students.values()]},
        )

    def test_trail_plan_existing_mount_without_registrations_and_notification_recipients(self):
        from api.services.resit_scope import failed_results_for_resit, plan_trail_registrations

        service_result = self.add_service_result(self.offerings["B"], registered=True)
        existing = ResitMount.objects.create(course_code="WP2A", semester_id=self.target, date=date.today())
        plan = plan_trail_registrations(failed_results_for_resit(self.source, "A"), self.target)
        preview = self.call(dry_run=True)
        self.assertEqual(preview.status_code, 200, preview.content)
        self.assertEqual(preview.json()["registrations_to_create"], 2)
        self.assertTrue(plan.mounts["WP2A"]["mount_existing"])
        self.assertFalse(plan.mounts["WP2B"]["mount_existing"])
        planned_recipients = {
            row["notification_user_id"] for row in plan.unique_registrations() if not row["registration_existing"]
        }

        response = self.call()
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["mounts_created"], ["WP2B"])
        self.assertEqual(len(response.json()["registrations_created"]), preview.json()["registrations_to_create"])
        self.assertEqual(
            set(ResitRegistration.objects.values_list("resit_mount__course_code", "original_result_id")),
            {("WP2A", self.results["A"].pk), ("WP2B", service_result.pk)},
        )
        self.assertEqual(ResitRegistration.objects.get(original_result=self.results["A"]).resit_mount_id, existing.pk)
        self.assertEqual(
            list(AppNotification.objects.values_list("user_id", flat=True)),
            [self.students["A"].user.username],
        )
        self.assertEqual(set(AppNotification.objects.values_list("user_id", flat=True)), planned_recipients)
        self.assertEqual(response.json()["notifications_created"], len(planned_recipients))

    def test_11_department_trim_case_and_distinct_name(self):
        """SAFEGUARD: 11 — trim and iexact only; distinct department does not match."""
        for department, expected in ((" a ", 1), ("Another A", 0)):
            self.staff.department = department
            self.staff.save()
            response = self.call(dry_run=True)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["offerings_to_clone_count"], expected)
            self.assertEqual(response.json()["registrations_to_create"], expected)

    def duplicate_mounts(self):
        mounts = [ResitMount.objects.create(course_code="WP2A", semester_id=self.target,
            date=date.today(), venue="TBD") for _ in range(2)]
        selected = {m.course_code: m for m in ResitMount.objects.filter(
            semester_id=self.target, is_active=True)}["WP2A"]
        other = next(m for m in mounts if m.id != selected.id)
        ResitRegistration.objects.create(student=self.students["A"], resit_mount=other,
            original_result=self.results["A"])
        return mounts

    def test_12_legacy_duplicate_mounts(self):
        """SAFEGUARD: 12 — legacy trails preserves every duplicate active mount."""
        self.client.force_authenticate(self.admin)
        mounts = self.duplicate_mounts()
        self.assertEqual(self.call("trails").status_code, 200)
        self.assertEqual(set(ResitMount.objects.filter(course_code="WP2A")
            .values_list("id", flat=True)), {m.id for m in mounts})
        self.assertEqual(set(ResitRegistration.objects.filter(student=self.students["A"])
            .values_list("resit_mount_id", flat=True)), {m.id for m in mounts})

    def test_12_unified_duplicate_mount_preview_parity(self):
        """FAILING-FIRST: 12 — preview uses selected mount identity, not student+course."""
        self.client.force_authenticate(self.admin)
        mounts = self.duplicate_mounts()
        preview = self.call(dry_run=True).json()
        committed = self.call().json()
        self.assertEqual(preview["registrations_to_create"], len(committed["registrations_created"]))
        self.assertEqual(set(ResitRegistration.objects.filter(student=self.students["A"])
            .values_list("resit_mount_id", flat=True)), {m.id for m in mounts})
        self.assertEqual(set(ResitMount.objects.filter(course_code="WP2A")
            .values_list("id", flat=True)), {m.id for m in mounts})

    def token_only(self, user, expected):
        self.client.force_authenticate(user)
        AcademicResult.objects.update(semester_id="2042_2043_1")
        response = self.call("trails", source="2042_2043_1", target="2042_2043_1_RESIT")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(set(ResitRegistration.objects.values_list("student_id", flat=True)),
            {self.students[d].id for d in expected})
        self.assertEqual(set(ResitMount.objects.values_list("course_code", "semester_id")),
            {(self.courses[d].code, "2042_2043_1_RESIT") for d in expected})

    def test_13a_admin_token_only(self):
        """SAFEGUARD: 13a — token-only semester inputs still work for Admin."""
        self.token_only(self.admin, {"A", "B"})

    def test_13b_hod_token_only(self):
        """FAILING-FIRST: 13b — HOD token-only trails exclude B students."""
        self.token_only(self.hod, {"A"})


class RegistrationIdentityTests(TestCase):
    def setUp(self):
        self.hod = User.objects.create_user(username="registration_hod")
        StaffProfile.objects.create(user=self.hod, firebase_uid=self.hod.username, role="HOD", department="A")
        self.admin = User.objects.create_user(username="registration_admin")
        self.admin.groups.add(Group.objects.get_or_create(name="Admin")[0])
        self.registrar = User.objects.create_user(username="registration_registrar")
        self.registrar.groups.add(Group.objects.get_or_create(name="Registrar")[0])
        self.client = APIClient()
        self.students = {}
        self.offerings = {}
        for name in ("A", "B"):
            user = User.objects.create_user(username=f"registration_student_{name}")
            department = Department.objects.create(name=name, code=name)
            programme = Programme.objects.create(name=f"Diploma {name}", award_type="DIPLOMA", department=department)
            self.students[name] = StudentProfile.objects.create(
                user=user, firebase_uid=user.username, student_id=f"REG{name}",
                level=100, department=name, program=str(programme.pk),
            )
            course = Course.objects.create(code=f"REG{name}", title=f"Course {name}", department=name)
            ProgrammeCourse.objects.create(programme=programme, course=course, level_id=100, semester_number=1)
            self.offerings[name] = CourseOffering.objects.create(
                course=course, year=2040, semester="1", level=100,
                programme_id=str(programme.pk), is_registration_open=True,
            )
        AcademicConfig.objects.create(academic_year="2040/2041", semester="1", is_open=True, fee_gate_open=True)
        self.registration = CourseRegistration.objects.create(student=self.students["A"], offering=self.offerings["A"])
        self.url = f"/api/v1/registrations/{self.registration.pk}/"
        self.identity = {"student": self.students["A"].pk, "offering": self.offerings["A"].pk}

    def assert_registration(self, registration_type="REGULAR"):
        self.registration.refresh_from_db()
        self.assertEqual(
            (self.registration.student_id, self.registration.offering_id, self.registration.registration_type),
            (self.identity["student"], self.identity["offering"], registration_type),
        )

    def test_a8_put_accepts_same_identity_and_preserves_missing_field_validation(self):
        self.client.force_authenticate(self.admin)
        response = self.client.put(self.url, {**self.identity, "registration_type": "REGULAR"}, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        self.assert_registration()
        for field in ("student", "offering"):
            with self.subTest(field=field):
                data = {**self.identity, "registration_type": "TRAIL"}
                del data[field]
                response = self.client.put(self.url, data, format="json")
                self.assertEqual(response.status_code, 400, response.content)
                self.assertIn(field, response.json())
                self.assert_registration()

    def test_a8_put_and_patch_reject_changed_identity_before_save(self):
        for user in (self.hod, self.admin):
            self.client.force_authenticate(user)
            for method in (self.client.put, self.client.patch):
                for field, new_id in (("student", self.students["B"].pk), ("offering", self.offerings["B"].pk)):
                    with self.subTest(role=user.username, method=method.__name__, field=field):
                        data = {**self.identity, field: new_id, "registration_type": "TRAIL"}
                        response = method(self.url, data, format="json")
                        self.assertEqual(response.status_code, 400, response.content)
                        self.assertIn(field, response.json())
                        self.assert_registration()

    def test_a8_patch_accepts_same_identity_and_registration_type_only(self):
        self.client.force_authenticate(self.hod)
        for data, registration_type in (({"registration_type": "TRAIL"}, "TRAIL"),
                                        ({**self.identity, "registration_type": "REGULAR"}, "REGULAR")):
            response = self.client.patch(self.url, data, format="json")
            self.assertEqual(response.status_code, 200, response.content)
            self.assert_registration(registration_type)

    def test_a8_hod_only_registration_scope_and_registrar_authority_unchanged(self):
        student_id = self.students["B"].pk
        offering_id = self.offerings["B"].pk
        for user, allowed in ((self.hod, False), (self.registrar, True)):
            self.client.force_authenticate(user)
            for path, data, success in (
                ("/api/v1/registrations/", {"student": student_id, "offering": offering_id}, 201),
                ("/api/v1/registrations/finalize/", {"student": student_id, "offerings": [offering_id]}, 200),
            ):
                with self.subTest(role=user.username, path=path):
                    response = self.client.post(path, data, format="json")
                    self.assertEqual(response.status_code, success if allowed else 403, response.content)
                    self.assertEqual(
                        CourseRegistration.objects.filter(student_id=student_id, offering_id=offering_id).exists(),
                        allowed,
                    )
                    self.assert_registration()
                    if allowed:
                        CourseRegistration.objects.get(student_id=student_id, offering_id=offering_id).delete()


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

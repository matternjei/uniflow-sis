from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth.models import Group, User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db.models import QuerySet
from django.test import TestCase
from rest_framework.test import APIClient

from api.models.academics import AcademicConfig, Course, CourseOffering, CourseRegistration
from api.models.results import AcademicResult, GpaSnapshot
from api.models.students import StudentProfile
from api.services.gpa_service import GPAService


class ResitCumulativeGpaTests(TestCase):
    first = "2025_2026_1"
    first_resit = "2025_2026_1_RESIT"
    second = "2025_2026_2"
    second_resit = "2025_2026_2_RESIT"
    third = "2025_2026_3"

    def setUp(self):
        user = User.objects.create_user(username="wp4a_student")
        self.student = StudentProfile.objects.create(
            user=user, student_id="WP4A", firebase_uid=user.username, department="Nursing",
        )
        admin = User.objects.create_user(username="wp4a_admin")
        admin.groups.add(Group.objects.get_or_create(name="Admin")[0])
        self.client = APIClient()
        self.client.force_authenticate(admin)

    def offering(self, code, semester, *, registered=True, resit=False, credits=3):
        course, _ = Course.objects.get_or_create(
            code=code, defaults={"title": code, "credits": credits, "department": "Nursing"},
        )
        offering, _ = CourseOffering.objects.get_or_create(
            course=course, year=2025, semester=str(semester), level=100,
            semester_type="RESIT" if resit else "REGULAR",
        )
        if registered:
            CourseRegistration.objects.get_or_create(student=self.student, offering=offering)
        return offering

    def result(self, offering, period, points, *, registration_type="REGULAR", active=True,
               status="PUBLISHED", historical_credits=None, score=80):
        # Seed exactly the attempt state needed by each scenario. Publication
        # scenarios start unapproved for GPA and exercise the actual endpoint.
        result = AcademicResult.objects.create(
            student=self.student, course_code=offering.course.code, semester_id=period,
            mount_id=str(offering.pk), registration_type=registration_type,
            status="DRAFT", score=score, historical_total_score_only=True,
            historical_credit_hours=historical_credits, is_active_for_gpa=active,
            exam_entered=True, quiz_max=100, midsem_max=100, exam_max=100,
        )
        AcademicResult.objects.filter(pk=result.pk).update(
            status=status, grade_point=Decimal(str(points)), is_active_for_gpa=active,
        )
        result.refresh_from_db()
        return result

    def probe(self, *, resit_status="PUBLISHED", old_active=False):
        early = self.offering("A", 1)
        self.result(early, self.first, 0, active=old_active, score=30)
        self.result(self.offering("B", 1), self.first, 3)
        resit = self.result(
            self.offering("A", 1, registered=False, resit=True),
            self.first_resit, 1, registration_type="RESIT", status=resit_status, score=50,
        )
        self.result(self.offering("D", 2), self.second, 4)
        return resit

    def snapshot(self, period, gpa, cgpa, credits):
        return GpaSnapshot.objects.create(
            student=self.student, semester_id=period,
            semester_gpa=gpa, cgpa=cgpa, credits_attempted=credits,
        )

    def recompute(self, period):
        GPAService().update_student_gpa(self.student, period)

    def assert_snapshot(self, period, gpa, cgpa, credits):
        row = GpaSnapshot.objects.get(student=self.student, semester_id=period)
        self.assertEqual((row.semester_gpa, row.cgpa, row.credits_attempted), (gpa, cgpa, credits))

    def assert_profile(self, gpa, cgpa, credits):
        self.student.refresh_from_db()
        self.assertEqual((self.student.gpa, self.student.cgpa, self.student.credits_earned), (gpa, cgpa, credits))

    def test_01_later_regular_cgpa_includes_active_earlier_resit(self):
        self.probe()
        self.recompute(self.second)
        self.assert_snapshot(self.second, 4, 2.67, 9)
        self.assert_profile(4, 2.67, 9)

    def test_02_later_resit_includes_the_earlier_resit(self):
        self.probe()
        self.result(
            self.offering("E", 2, registered=False, resit=True), self.second_resit, 1,
            registration_type="RESIT",
        )
        self.recompute(self.second_resit)
        self.assert_snapshot(self.second_resit, 1, 2.25, 12)
        self.assert_profile(1, 2.25, 12)

    def test_03_real_late_publication_refreshes_later_snapshot(self):
        resit = self.probe(resit_status="PRINCIPAL_APPROVED", old_active=True)
        self.recompute(self.second)
        self.assert_snapshot(self.second, 4, 2.33, 9)
        response = self.client.post("/api/v1/results/publish/", {"ids": [resit.pk]}, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data["published"], 1, response.data)
        resit.refresh_from_db()
        self.assertEqual((resit.status, resit.is_active_for_gpa, resit.grade_point), ("PUBLISHED", True, 1))
        self.assertFalse(AcademicResult.objects.get(student=self.student, course_code="A", semester_id=self.first).is_active_for_gpa)
        self.assert_snapshot(self.second, 4, 2.67, 9)
        self.assert_profile(4, 2.67, 9)

    def test_04_registered_legacy_resit_respects_completion(self):
        legacy = "2025_2026_RESIT"
        offering = self.offering("LEGACY", "RESIT", resit=True)
        self.result(offering, legacy, 1, registration_type="RESIT")
        self.result(self.offering("LATER", 2), self.second, 4)
        self.recompute(self.second)
        self.assert_snapshot(self.second, 4, 2.5, 6)

        self.offering("PENDING", "RESIT", resit=True)
        self.recompute(self.second)
        self.assert_snapshot(self.second, 4, 4, 3)

    def test_04b_malformed_and_unregistered_legacy_periods_are_not_added(self):
        for number, period in enumerate(("RESIT", "2025_bad_1_RESIT", "2025_2026_RESIT", "2025_2026_01_RESIT")):
            self.result(
                self.offering(f"MALFORMED{number}", 1, registered=False, resit=True),
                period, 1, registration_type="RESIT",
            )
        self.result(self.offering("BASE", 1), self.first, 3)
        self.result(self.offering("LATER", 2), self.second, 4)
        self.recompute(self.second)
        self.assert_snapshot(self.second, 4, 3.5, 6)
        self.recompute("RESIT")
        self.assert_snapshot("RESIT", 1, 1, 3)

    def test_05_transcript_and_profile_match_probe_at_own_precision(self):
        self.probe()
        self.recompute(self.second)
        response = self.client.get(f"/api/v1/students/{self.student.student_id}/transcript/")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(Decimal(str(response.data["final_cgpa"])), Decimal("2.6667"))
        self.assert_profile(4, 2.67, 9)

    def test_07_canonical_resit_with_unfinished_base_is_excluded(self):
        self.probe()
        self.offering("MISSING", 1)
        self.recompute(self.second)
        self.assert_snapshot(self.second, 4, 4, 3)

    def test_08_regular_period_excludes_its_own_later_resit(self):
        self.probe()
        self.recompute(self.first)
        self.assert_snapshot(self.first, 3, 3, 3)
        self.recompute(self.first_resit)
        self.assert_snapshot(self.first_resit, 1, 2, 6)

    def test_09_no_resit_keeps_period_gpa_separate_from_cgpa(self):
        self.result(self.offering("EARLY", 1), self.first, 1)
        self.result(self.offering("LATER", 2), self.second, 4)
        self.recompute(self.second)
        self.assert_snapshot(self.second, 4, 2.5, 6)
        self.assert_profile(4, 2.5, 6)

    def test_10_eligibility_and_idempotence(self):
        self.result(self.offering("CURRENT", 2), self.second, 4)
        for suffix, status, active in (("DRAFT", "DRAFT", True), ("INACTIVE", "PUBLISHED", False)):
            self.result(
                self.offering(suffix, 2, registered=False), self.second, 1, active=active, status=status,
            )
        self.recompute(self.second)
        first_snapshot = GpaSnapshot.objects.get(student=self.student, semester_id=self.second).pk
        self.recompute(self.second)
        self.assertEqual(GpaSnapshot.objects.get(student=self.student, semester_id=self.second).pk, first_snapshot)
        self.assert_snapshot(self.second, 4, 4, 3)

    def test_11_historical_credit_hours_override_catalogue(self):
        self.result(self.offering("HIST", 2, credits=3), self.second, 1, historical_credits=Decimal("6"))
        self.result(self.offering("NORMAL", 2, credits=3), self.second, 4)
        self.recompute(self.second)
        self.assert_snapshot(self.second, 2, 2, 9)

    def correct(self, offering):
        return self.client.post("/api/v1/results/correct/", {
            "student_id": self.student.student_id, "offering_id": offering.pk,
            "quiz_score": 40, "midsem_score": 50, "exam_score": 60,
        }, format="json")

    def test_12_correction_refreshes_later_snapshot_even_when_requested_period_skips(self):
        offering = self.offering("CORRECT", 1)
        result = self.result(offering, self.first, 2)
        self.result(self.offering("LATER", 2), self.second, 4)
        self.recompute(self.first)
        self.recompute(self.second)
        self.assert_snapshot(self.second, 4, 3, 6)
        response = self.correct(offering)
        self.assertEqual(response.status_code, 200, response.content)
        result.refresh_from_db()
        self.assertEqual(result.status, "SUBMITTED")
        self.assertFalse(GpaSnapshot.objects.filter(student=self.student, semester_id=self.first).exists())
        self.assert_snapshot(self.second, 4, 4, 3)
        self.assert_profile(4, 4, 3)

    def test_13_realigns_away_from_inactive_result_backed_snapshot(self):
        first = self.offering("EARLY", 1)
        self.result(first, self.first, 3)
        self.result(self.offering("INACTIVE", 2), self.second, 2, active=False)
        self.snapshot(self.second, 2, 2.5, 6)
        self.recompute(self.first)
        self.assert_profile(3, 3, 3)
        self.assert_snapshot(self.second, 2, 2.5, 6)

    def test_14_later_refresh_failure_rolls_back_requested_snapshot_and_profile(self):
        self.probe()
        self.snapshot(self.second, 4, 3.5, 6)
        self.student.cgpa = 3.5
        self.student.credits_earned = 6
        self.student.save(update_fields=["cgpa", "credits_earned"])
        # This uses the new single-period helper, which does not exist on old code.
        service = GPAService()
        compute = service._compute_period

        def compute_then_fail(student, period, inputs):
            value = compute(student, period, inputs)
            if period == self.second:
                raise RuntimeError("refresh failed after writing later snapshot")
            return value

        with patch.object(service, "_compute_period", side_effect=compute_then_fail):
            with self.assertRaisesRegex(RuntimeError, "refresh failed"):
                service.update_student_gpa(self.student, self.first_resit)
        self.assertFalse(GpaSnapshot.objects.filter(student=self.student, semester_id=self.first_resit).exists())
        self.assert_snapshot(self.second, 4, 3.5, 6)
        self.assert_profile(0, 3.5, 6)

    def test_15a_without_eligible_snapshots_preserves_profile_and_logs(self):
        self.student.cgpa = 3.25
        self.student.save(update_fields=["cgpa"])
        with self.assertLogs("api.services.base", level="WARNING") as logs:
            self.recompute(self.first)
        self.assertTrue(any("skipping GPA update" in entry for entry in logs.output), logs.output)
        self.assert_profile(0, 3.25, 0)

    def test_15b_invalid_requested_snapshot_does_not_overwrite_profile(self):
        self.student.cgpa = 3.25
        self.student.save(update_fields=["cgpa"])
        self.result(self.offering("INACTIVE", 1), self.first, 1, active=False)
        self.offering("MISSING", 1)
        self.snapshot(self.first, 1, 1, 3)
        self.recompute(self.first)
        self.assert_profile(0, 3.25, 0)
        self.assert_snapshot(self.first, 1, 1, 3)

    def test_16_semester_three_resit_is_included(self):
        self.result(self.offering("THREE", 3), self.third, 3)
        self.result(self.offering("RECOVERED", 3), self.third, 0, active=False)
        self.result(
            self.offering("RECOVERED", 3, registered=False, resit=True), f"{self.third}_RESIT",
            1, registration_type="RESIT",
        )
        fourth = "2025_2026_4"
        self.result(self.offering("FOUR", 4), fourth, 4)
        self.recompute(fourth)
        self.assert_snapshot(fourth, 4, 2.67, 9)

    def staff_save(self, period, credits):
        response = self.client.post("/api/v1/gpa-snapshots/save-snapshot/", {
            "student": self.student.pk, "semester_id": period, "academic_year": "2025/2026",
            "semester": period.rsplit("_", 1)[-1], "semester_gpa": 3.5, "cgpa": 3.75,
            "credits_attempted": credits,
        }, format="json")
        self.assertEqual(response.status_code, 201, response.content)

    def test_17_newer_staff_snapshot_stays_authoritative_after_older_recompute(self):
        self.staff_save(self.second, 12)
        self.result(self.offering("EARLY", 1), self.first, 1)
        self.recompute(self.first)
        self.assert_snapshot(self.second, 3.5, 3.75, 12)
        self.assert_profile(3.5, 3.75, 12)

    def test_18_unregistered_result_only_period_stays_eligible(self):
        self.result(self.offering("UNREGISTERED", 1, registered=False), self.first, 3)
        self.recompute(self.first)
        self.assert_snapshot(self.first, 3, 3, 3)
        self.assert_profile(3, 3, 3)

    def test_19_correction_locks_student_before_snapshot_delete_and_keeps_reset(self):
        offering = self.offering("ONLY", 1)
        result = self.result(offering, self.first, 4)
        self.recompute(self.first)
        events = []
        select_for_update = QuerySet.select_for_update
        delete = QuerySet.delete
        recompute = GPAService.update_student_gpa

        def record_lock(queryset, *args, **kwargs):
            if queryset.model in (StudentProfile, AcademicResult):
                events.append(queryset.model)
            return select_for_update(queryset, *args, **kwargs)

        def record_delete(queryset):
            if queryset.model is GpaSnapshot:
                events.append("delete snapshot")
            return delete(queryset)

        def record_recompute(service, *args):
            events.append("GPAService")
            return recompute(service, *args)

        with (
            patch.object(QuerySet, "select_for_update", record_lock),
            patch.object(QuerySet, "delete", record_delete),
            patch.object(GPAService, "update_student_gpa", record_recompute),
        ):
            response = self.correct(offering)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(events[:4], [StudentProfile, AcademicResult, "delete snapshot", "GPAService"])
        result.refresh_from_db()
        self.assertEqual((result.status, result.is_active_for_gpa, result.is_ca_published, result.is_viewed),
                         ("SUBMITTED", False, False, False))
        self.assertFalse(GpaSnapshot.objects.filter(student=self.student).exists())
        self.assert_profile(0, 0, 0)

    def test_20_incomplete_later_call_cannot_restore_stale_snapshot(self):
        self.result(self.offering("EARLY", 1), self.first, 3)
        self.recompute(self.first)
        later = self.result(self.offering("LATER", 2), self.second, 4)
        self.recompute(self.second)
        AcademicResult.objects.filter(pk=later.pk).update(is_active_for_gpa=False)
        self.recompute(self.second)
        self.assert_profile(3, 3, 3)
        self.offering("MISSING", 3)
        self.recompute(self.third)
        self.assert_profile(3, 3, 3)
        self.assert_snapshot(self.second, 4, 3.5, 6)

    def test_21_recomputing_staff_snapshot_only_period_keeps_its_totals(self):
        self.result(self.offering("EARLY", 1), self.first, 3)
        self.recompute(self.first)
        self.staff_save(self.second, 12)
        self.recompute(self.second)
        self.assert_snapshot(self.second, 3.5, 3.75, 12)
        self.assert_profile(3.5, 3.75, 12)

    def assert_student_locked_before_result_write(self, operation):
        events = []
        lock = QuerySet.select_for_update
        update = QuerySet.update
        insert = QuerySet._insert

        def record_lock(queryset, *args, **kwargs):
            if queryset.model in (StudentProfile, AcademicResult):
                events.append(queryset.model)
            return lock(queryset, *args, **kwargs)

        def record_update(queryset, **kwargs):
            if queryset.model is AcademicResult:
                events.append("result write")
            return update(queryset, **kwargs)

        def record_insert(queryset, *args, **kwargs):
            if queryset.model is AcademicResult:
                events.append("result write")
            return insert(queryset, *args, **kwargs)

        with (
            patch.object(QuerySet, "select_for_update", record_lock),
            patch.object(QuerySet, "update", record_update),
            patch.object(QuerySet, "_insert", record_insert),
        ):
            outcome = operation()
        self.assertIn("result write", events)
        self.assertEqual(events[0], StudentProfile, events)
        return outcome

    def test_publication_locks_student_before_result_lock_and_writes(self):
        offering = self.offering("PUBLISH", 1)
        result = self.result(offering, self.first, 4, status="PRINCIPAL_APPROVED", score=90)
        response = self.assert_student_locked_before_result_write(
            lambda: self.client.post("/api/v1/results/publish/", {"ids": [result.pk]}, format="json")
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data["published"], 1)

    def test_direct_published_save_locks_student_before_result_insert(self):
        offering = self.offering("DIRECT", 1)
        result = self.assert_student_locked_before_result_write(
            lambda: AcademicResult.objects.create(
                student=self.student, course_code=offering.course.code, semester_id=self.first,
                mount_id=str(offering.pk), status="PUBLISHED", score=90, historical_total_score_only=True,
            )
        )
        result.refresh_from_db()
        self.assertEqual((result.status, result.is_active_for_gpa, result.grade_point), ("PUBLISHED", True, 4))

    def test_direct_published_save_preserves_one_shot_update_fields(self):
        offering = self.offering("FIELDS", 1)
        result = self.result(offering, self.first, 4, status="PRINCIPAL_APPROVED", score=90)
        result.status = "PUBLISHED"
        result.is_ca_published = True
        result.save(update_fields=(name for name in ("is_ca_published", "status")))
        result.refresh_from_db()
        self.assertEqual((result.status, result.is_ca_published), ("PUBLISHED", True))
        self.assert_snapshot(self.first, 4, 4, 3)

    def test_auto_publication_locks_student_before_principal_approval_update(self):
        AcademicConfig.objects.create(academic_year="2025/2026", semester="1", auto_publish_on_final_approval=True)
        offering = self.offering("AUTOPUB", 1)
        result = self.result(offering, self.first, 4, status="DEPT_APPROVED", score=90)
        response = self.assert_student_locked_before_result_write(
            lambda: self.client.post("/api/v1/results/principal-approve/", {"ids": [result.pk]}, format="json")
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data["auto_published_ids"], [result.pk])

    def test_historical_import_locks_student_before_result_insert(self):
        csv = SimpleUploadedFile("historical.csv", (
            "Student ID,Student Name,Programme Code,Level,Current Programme Year,Academic Year,Semester,"
            "Course Code,Course Title,Credit Hours,Total Score\n"
            "WP4A,WP4A,Retired Diploma,400,4,2024/2025,1,HIST,Historical Course,3,90\n"
        ).encode(), content_type="text/csv")
        response = self.assert_student_locked_before_result_write(
            lambda: self.client.post(
                "/api/v1/results/historical-import/", {"mode": "ALUMNI_WITH_SCORES", "file": csv},
                format="multipart",
            )
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data["created"], 1)

    def test_historical_import_recomputes_each_period_in_ascending_order(self):
        second_user = User.objects.create_user(username="wp4a_reverse")
        reverse_student = StudentProfile.objects.create(
            user=second_user, student_id="WP4AREVERSE", firebase_uid=second_user.username,
        )
        header = (
            "Student ID,Student Name,Programme Code,Level,Current Programme Year,Academic Year,Semester,"
            "Course Code,Course Title,Credit Hours,Total Score"
        )
        recompute = GPAService._compute_period

        def import_periods(student, periods):
            rows = [
                f"{student.student_id},WP4A,Retired Diploma,400,4,2025/2026,{period},HIST{period},"
                f"Historical Course {period},3,{score}"
                for period, score in periods
            ]
            csv = SimpleUploadedFile("historical.csv", "\n".join([header, *rows]).encode(), content_type="text/csv")
            with patch.object(GPAService, "_compute_period", autospec=True, side_effect=recompute) as calls:
                response = self.client.post(
                    "/api/v1/results/historical-import/", {"mode": "ALUMNI_WITH_SCORES", "file": csv},
                    format="multipart",
                )
                self.assertEqual(response.status_code, 200, response.content)
                self.assertEqual(response.data["created"], 2)
                self.assertEqual(
                    [(call.args[1].pk, call.args[2]) for call in calls.call_args_list],
                    [(student.pk, self.first), (student.pk, self.second)],
                )
            student.refresh_from_db()
            snapshots = list(GpaSnapshot.objects.filter(student=student).order_by("semester_id").values_list(
                "semester_id", "semester_gpa", "cgpa", "credits_attempted",
            ))
            return snapshots, (student.gpa, student.cgpa, student.credits_earned)

        periods = [(1, 70), (2, 90)]
        for period, _ in periods:
            offering = self.offering(f"HIST{period}", period)
            CourseRegistration.objects.create(student=reverse_student, offering=offering)
        forward = import_periods(self.student, periods)
        backward = import_periods(reverse_student, reversed(periods))
        self.assertEqual(backward, forward)
        self.assertEqual(forward, ([
            (self.first, 3.0, 3.0, 3),
            (self.second, 4.0, 3.5, 6),
        ], (4.0, 3.5, 6)))

    def test_score_only_save_of_stale_published_instance_does_not_track_attempt(self):
        offering = self.offering("STALE", 1)
        prior = self.result(offering, self.first, 3)
        draft = self.result(
            self.offering("STALE", 2, registered=False, resit=True), self.second_resit, 1,
            registration_type="RESIT", status="DRAFT",
        )
        draft.status = "PUBLISHED"
        draft.score = 49
        draft.save(update_fields=["score"])

        prior.refresh_from_db()
        draft.refresh_from_db()
        self.assertTrue(prior.is_active_for_gpa)
        self.assertEqual((draft.status, draft.score), ("DRAFT", 49))
        self.assertFalse(GpaSnapshot.objects.filter(student=self.student).exists())

from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth.models import Group, User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from api.models import (
    AcademicResult, Course, CourseOffering, CourseRegistration, Department, GpaSnapshot,
    Programme, ProgrammeCourse, StudentProfile,
)
from api.services.gpa_service import GPAService


class HistoricalImportGpaTests(TestCase):
    earlier = "2022_2023_1"
    later = "2023_2024_1"
    header = (
        "Student ID,Student Name,Programme Code,Level,Current Programme Year,"
        "Academic Year,Semester,Course Code,Course Title,Credit Hours,Total Score,Registration Type,Attempt Number"
    )

    def setUp(self):
        admin = User.objects.create_user(username="wp4_admin")
        group, _ = Group.objects.get_or_create(name="Admin")
        admin.groups.add(group)
        self.client = APIClient()
        self.client.force_authenticate(admin)

    def row(self, course, score, *, year=2022, kind="REGULAR", attempt="", student="WP4", credits=3):
        return (
            f"{student},Past Student,Legacy,400,4,{year}/{year + 1},1,"
            f"{course},Course {course},{credits},{score},{kind},{attempt}"
        )

    def import_scores(self, *rows, expected=None, mode="ALUMNI_WITH_SCORES"):
        csv = SimpleUploadedFile(
            "history.csv", "\n".join([self.header, *rows]).encode(), content_type="text/csv",
        )
        response = self.client.post(
            "/api/v1/results/historical-import/", {"mode": mode, "file": csv}, format="multipart",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data["created"], len(rows) if expected is None else expected, response.data)
        return response

    def profile(self, student="WP4"):
        return StudentProfile.objects.get(student_id=student)

    def active_attempt(self, student="WP4", course="A"):
        return AcademicResult.objects.get(
            student=self.profile(student), course_code=course, status="PUBLISHED", is_active_for_gpa=True,
        )

    def snapshot(self, period, student="WP4"):
        row = GpaSnapshot.objects.get(student=self.profile(student), semester_id=period)
        return row.semester_gpa, row.cgpa, row.credits_attempted

    def register(self, student, course_code, year):
        course, _ = Course.objects.get_or_create(
            code=course_code, defaults={"title": course_code, "credits": 3},
        )
        offering, _ = CourseOffering.objects.get_or_create(course=course, year=year, semester="1")
        CourseRegistration.objects.create(student=student, offering=offering)

    def live_result(self, student, course, period, score, gp, *, kind="REGULAR"):
        result = AcademicResult.objects.create(
            student=student, course_code=course, semester_id=period, registration_type=kind, score=score,
            exam_score=score, status="DRAFT",
        )
        AcademicResult.objects.filter(pk=result.pk).update(
            status="PUBLISHED", grade_point=gp, is_active_for_gpa=True,
        )
        return result

    def publish(self, result):
        response = self.client.post("/api/v1/results/publish/", {"ids": [result.pk]}, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data["published"], 1, response.data)

    def test_01_csv_order_cannot_activate_older_failure(self):
        self.import_scores(self.row("A", 82, year=2023), self.row("A", 45))
        self.assertEqual(self.active_attempt().semester_id, self.later)

    def test_02_older_import_preserves_deliberately_republished_live_attempt(self):
        student = StudentProfile.objects.create(
            user=User.objects.create_user(username="WP4"), student_id="WP4", firebase_uid="WP4",
        )
        self.register(student, "A", 2022)
        self.register(student, "A", 2023)
        older = AcademicResult.objects.create(
            student=student, course_code="A", semester_id=self.earlier, exam_score=70,
            status="PRINCIPAL_APPROVED",
        )
        newer = AcademicResult.objects.create(
            student=student, course_code="A", semester_id=self.later, exam_score=90,
            status="PRINCIPAL_APPROVED",
        )
        self.publish(older)
        self.publish(newer)
        self.assertEqual(self.active_attempt().pk, newer.pk)
        # Start at the approval state of the correction workflow and republish through the real endpoint.
        AcademicResult.objects.filter(pk=older.pk).update(status="PRINCIPAL_APPROVED", is_active_for_gpa=False)
        self.publish(older)
        self.assertEqual(self.active_attempt().pk, older.pk)
        snapshots = GpaSnapshot.objects.filter(student=student).order_by("semester_id").values_list(
            "semester_id", "semester_gpa", "cgpa", "credits_attempted",
        )
        before = list(snapshots)
        profile = self.profile()
        totals = (profile.gpa, profile.cgpa, profile.credits_earned)

        self.import_scores(self.row("A", 45, year=2021))
        self.assertEqual(self.active_attempt().pk, older.pk)
        imported = AcademicResult.objects.get(student=student, semester_id="2021_2022_1")
        self.assertTrue(imported.historical_total_score_only)
        self.assertFalse(imported.is_active_for_gpa)
        self.assertEqual(list(snapshots.all()), before)
        profile.refresh_from_db()
        self.assertEqual((profile.gpa, profile.cgpa, profile.credits_earned), totals)

    def test_inactive_live_attempt_still_protects_existing_active_flags(self):
        self.import_scores(self.row("A", 82))
        imported = self.active_attempt()
        # A previous import may already have displaced a live result in stored data.
        live = self.live_result(imported.student, "A", self.later, 70, 3)
        AcademicResult.objects.filter(pk=live.pk).update(is_active_for_gpa=False)

        self.import_scores(self.row("A", 50, year=2024))

        self.assertEqual(self.active_attempt().pk, imported.pk)
        live.refresh_from_db()
        self.assertFalse(live.is_active_for_gpa)

    def test_03_and_09_later_failure_wins_with_explicit_attempts(self):
        self.import_scores(self.row("A", 82, attempt=1), self.row("A", 45, year=2023, attempt=2))
        self.assertEqual((self.active_attempt().semester_id, self.active_attempt().attempt_number), (self.later, 2))

    def test_04_alumni_cgpa_includes_both_unregistered_periods(self):
        self.import_scores(self.row("A", 82), self.row("B", 50, year=2023))
        self.assertFalse(CourseRegistration.objects.filter(student=self.profile()).exists())
        self.assertEqual(self.snapshot(self.later), (1.0, 2.5, 6))
        student = self.profile()
        self.assertEqual((student.cgpa, student.credits_earned), (2.5, 6))
        transcript = self.client.get("/api/v1/students/WP4/transcript/")
        self.assertEqual(transcript.status_code, 200, transcript.content)
        self.assertEqual(transcript.data["final_cgpa"], "2.5000")

    def test_05_earlier_import_refreshes_later_snapshot(self):
        self.import_scores(self.row("B", 50, year=2023))
        self.assertEqual(self.snapshot(self.later), (1.0, 1.0, 3))
        self.import_scores(self.row("A", 82))
        self.assertEqual(self.snapshot(self.later), (1.0, 2.5, 6))
        self.assertEqual(self.profile().cgpa, 2.5)

    def test_06_same_period_type_order_in_both_csv_directions(self):
        for pair in (("REGULAR", "RESIT"), ("TRAIL", "RESIT"), ("REGULAR", "TRAIL")):
            for direction, kinds in enumerate((pair, pair[::-1])):
                with self.subTest(kinds=kinds):
                    student = f"{pair[0]}-{pair[1]}-{direction}"
                    self.import_scores(*(self.row("A", 60, kind=kind, student=student) for kind in kinds))
                    active = self.active_attempt(student)
                    self.assertEqual((active.registration_type, active.attempt_number), (pair[1], 1))

    def test_07_refreshes_earlier_period_after_displacing_one_of_its_rows(self):
        self.import_scores(self.row("A", 50), self.row("B", 70))
        self.assertEqual(self.snapshot(self.earlier), (2.0, 2.0, 6))
        self.import_scores(self.row("A", 82, year=2023))
        self.assertEqual(self.active_attempt().semester_id, self.later)
        self.assertEqual(self.active_attempt(course="B").semester_id, self.earlier)
        self.assertEqual(self.snapshot(self.earlier), (3.0, 3.0, 3))
        self.assertEqual(self.snapshot(self.later), (4.0, 3.5, 6))
        student = self.profile()
        self.assertEqual((student.gpa, student.cgpa, student.credits_earned), (4.0, 3.5, 6))

    def test_07b_zero_active_period_keeps_historical_snapshot(self):
        self.import_scores(self.row("A", 50))
        before = self.snapshot(self.earlier)
        self.import_scores(self.row("A", 82, year=2023))
        self.assertEqual(self.snapshot(self.earlier), before)
        student = self.profile()
        self.assertEqual((student.gpa, student.cgpa, student.credits_earned), (4.0, 4.0, 3))

    def test_07c_live_canonical_resit_includes_earlier_history(self):
        student = StudentProfile.objects.create(
            user=User.objects.create_user(username="WP4"), student_id="WP4", firebase_uid="WP4",
        )
        self.register(student, "A", 2023)
        self.register(student, "B", 2023)
        self.live_result(student, "B", self.later, 70, 3)
        self.live_result(student, "A", self.later + "_RESIT", 50, 1, kind="RESIT")
        GPAService().update_student_gpa(student, self.later + "_RESIT")
        self.assertEqual(self.snapshot(self.later + "_RESIT"), (1.0, 2.0, 6))
        self.import_scores(self.row("C", 82))
        self.assertEqual(self.snapshot(self.later + "_RESIT"), (1.0, 2.67, 9))
        self.assertEqual(self.profile().cgpa, 2.67)

    def test_08_incomplete_registered_period_stays_excluded(self):
        department = Department.objects.create(name="Legacy", code="LEG")
        programme = Programme.objects.create(name="Legacy", duration_years=4, department=department)
        for code in ("A", "B"):
            course = Course.objects.create(code=code, title=code, credits=3)
            ProgrammeCourse.objects.create(
                programme=programme, course=course, level_id=400, semester_number=1,
            )
        self.import_scores(self.row("A", 82), mode="CURRENT_STUDENT")
        student = self.profile()
        self.register(student, "MISSING", 2022)
        self.import_scores(self.row("B", 50, year=2023), mode="CURRENT_STUDENT")
        self.assertEqual(self.snapshot(self.later), (1.0, 1.0, 3))
        self.assertEqual(self.profile().cgpa, 1)

    def test_09b_higher_attempt_number_wins_within_the_same_period(self):
        self.import_scores(self.row("A", 82, attempt=2), self.row("A", 45, attempt=1))
        rows = AcademicResult.objects.filter(student=self.profile(), course_code="A")
        rows.update(created_at=rows.first().created_at)
        # A new earlier row triggers reconciliation with the tied timestamps.
        self.import_scores(self.row("A", 45, year=2021))
        self.assertEqual(self.active_attempt().attempt_number, 2)

    def test_10_losing_imported_pass_still_clears_carried_flag(self):
        self.import_scores(self.row("A", 45, year=2023))
        winner = self.active_attempt()
        AcademicResult.objects.filter(pk=winner.pk).update(is_carried_forward=True)
        self.import_scores(self.row("A", 82))
        winner.refresh_from_db()
        self.assertTrue(winner.is_active_for_gpa)
        self.assertFalse(winner.is_carried_forward)

    def test_11_historical_resit_keeps_uncapped_grade(self):
        self.import_scores(self.row("A", 82, kind="RESIT"))
        result = self.active_attempt()
        self.assertEqual((result.score, result.grade_letter, result.grade_point), (82, "A", Decimal("4.00")))

    def test_12_transcript_and_profile_quantize_raw_average_separately(self):
        self.import_scores(self.row("A", 82, credits=29.2), self.row("B", 50, year=2023, credits=23.1))
        self.assertEqual(self.profile().cgpa, 2.67)
        transcript = self.client.get("/api/v1/students/WP4/transcript/")
        self.assertEqual(transcript.status_code, 200, transcript.content)
        self.assertEqual(transcript.data["final_cgpa"], "2.6750")

    def test_13_duplicate_only_does_not_override_a_later_publication(self):
        row = self.row("A", 82, year=2023)
        self.import_scores(row)
        live = AcademicResult.objects.create(
            student=self.profile(), course_code="A", semester_id=self.earlier, status="PUBLISHED",
            score=70, exam_score=70,
        )
        before = list(GpaSnapshot.objects.filter(student=self.profile()).order_by("pk").values())
        response = self.import_scores(row, expected=0)
        self.assertEqual(response.data["skipped"], 1)
        self.assertEqual(self.active_attempt().pk, live.pk)
        self.assertEqual(list(GpaSnapshot.objects.filter(student=self.profile()).order_by("pk").values()), before)

    def test_14_service_only_and_rejected_rows_leave_existing_gpa_unchanged(self):
        self.import_scores(self.row("A", 82))
        before = self.snapshot(self.earlier)
        csv = SimpleUploadedFile(
            "service.csv", b"Student ID,Student Name,Programme Code\nSERVICE,Service Only,Legacy",
            content_type="text/csv",
        )
        response = self.client.post(
            "/api/v1/results/historical-import/", {"mode": "ALUMNI_SERVICE_ONLY", "file": csv},
            format="multipart",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertFalse(AcademicResult.objects.filter(student=self.profile("SERVICE")).exists())
        self.import_scores(self.row("B", "NaN"), self.row("C", 82, student="OTHER"), expected=1)
        self.assertEqual(self.snapshot(self.earlier), before)
        self.assertFalse(AcademicResult.objects.filter(student=self.profile(), course_code="B").exists())

    def test_15_history_only_course_becomes_protected_after_live_publication(self):
        self.import_scores(self.row("A", 82, year=2023))
        first = self.active_attempt()
        self.assertTrue(first.historical_total_score_only)
        course = Course.objects.create(code="A", title="A", credits=3)
        live = AcademicResult.objects.create(
            student=self.profile(), course_code=course.code, semester_id=self.earlier, status="PRINCIPAL_APPROVED",
            score=70, exam_score=70,
        )
        self.publish(live)
        self.assertEqual(self.active_attempt().pk, live.pk)
        self.assertEqual(self.snapshot(self.earlier), (3.0, 3.0, 3))
        self.import_scores(self.row("A", 83, year=2024, kind="TRAIL"))
        self.assertEqual(self.active_attempt().pk, live.pk)
        imported = AcademicResult.objects.get(student=live.student, semester_id="2024_2025_1")
        self.assertTrue(imported.historical_total_score_only)
        self.assertFalse(imported.is_active_for_gpa)
        self.assertEqual((imported.status, imported.grade_letter), ("PUBLISHED", "A"))
        first.refresh_from_db()
        self.assertFalse(first.is_active_for_gpa)
        self.assertEqual(self.snapshot(self.earlier), (3.0, 3.0, 3))
        self.assertEqual(self.profile().cgpa, 3.0)

    def test_16_query_bound_for_50_rows_and_5_students(self):
        rows = [
            self.row(f"C{course}", 82, student=f"S{student}", year=2022 + course % 3)
            for student in range(5) for course in range(10)
        ]
        with CaptureQueriesContext(connection) as queries:
            self.import_scores(*rows)
        print(f"WP4 50-row endpoint query count: {len(queries)}")
        self.assertLessEqual(len(queries), 640)

    def test_cross_period_trail_refreshes_completed_registered_period(self):
        for had_snapshot in (True, False):
            with self.subTest(had_snapshot=had_snapshot):
                sid = f"CROSS{int(had_snapshot)}"
                self.import_scores(self.row("B", 70, student=sid))
                student = self.profile(sid)
                self.register(student, "A", 2022)
                self.register(student, "B", 2022)
                rows = GpaSnapshot.objects.filter(student=student, semester_id=self.earlier)
                if had_snapshot:
                    rows.update(cgpa=0.5, semester_gpa=0.5, credits_attempted=99)
                else:
                    rows.delete()
                self.import_scores(self.row("A", 82, year=2023, kind="TRAIL", student=sid))
                self.assertEqual(self.snapshot(self.earlier, sid), (3.0, 3.0, 3))
                self.assertEqual(self.snapshot(self.later, sid), (4.0, 3.5, 6))

    def test_later_result_without_snapshot_is_recomputed(self):
        self.import_scores(self.row("B", 50, year=2023))
        GpaSnapshot.objects.filter(student=self.profile(), semester_id=self.later).delete()
        self.import_scores(self.row("A", 82))
        self.assertEqual(self.snapshot(self.later), (1.0, 2.5, 6))

    def test_losing_trail_skips_newly_incomplete_registered_period(self):
        self.import_scores(self.row("B", 70))
        student = self.profile()
        self.register(student, "A", 2022)
        self.register(student, "B", 2022)
        self.import_scores(self.row("A", 82, year=2023, kind="TRAIL"))
        before = self.snapshot(self.earlier)
        self.assertEqual(before, (3.0, 3.0, 3))
        self.assertEqual(self.snapshot(self.later), (4.0, 3.5, 6))
        service = GPAService()
        self.assertTrue(service.completion_service.semester_completion(student, self.earlier).is_complete)

        outcomes = {}
        compute = GPAService._compute_period

        def record_outcome(service, student, period, inputs):
            outcomes[period] = compute(service, student, period, inputs)
            return outcomes[period]

        with patch.object(GPAService, "_compute_period", autospec=True, side_effect=record_outcome):
            self.import_scores(self.row("A", 50, year=2024))

        self.assertEqual(outcomes.get(self.earlier), "skipped")
        self.assertFalse(service.completion_service.semester_completion(student, self.earlier).is_complete)
        self.assertEqual(self.snapshot(self.earlier), before)
        self.assertEqual(self.snapshot(self.later), (4.0, 3.5, 6))
        latest = self.snapshot("2024_2025_1")
        self.assertEqual(latest, (1.0, 1.0, 3))
        student.refresh_from_db()
        self.assertEqual((student.gpa, student.cgpa, student.credits_earned), latest)

    def test_single_period_recompute_keeps_its_existing_snapshot_scope(self):
        self.import_scores(self.row("A", 82), self.row("B", 50, year=2023))
        student = self.profile()
        later = GpaSnapshot.objects.filter(student=student, semester_id=self.later)
        later.delete()
        GPAService().update_student_gpa(student, self.earlier)
        self.assertFalse(later.exists())
        self.assertEqual(self.snapshot(self.earlier), (4.0, 4.0, 3))

    def test_batch_aligns_once_and_preserves_newer_snapshot_only(self):
        self.import_scores(self.row("B", 50, year=2023))
        student = self.profile()
        GpaSnapshot.objects.create(
            student=student, semester_id="2024_2025_1", academic_year="2024_2025", semester="1",
            semester_gpa=3, cgpa=3.25, credits_attempted=15,
        )
        align = GPAService._align_profile_to_latest_completed_snapshot
        with patch.object(GPAService, "_align_profile_to_latest_completed_snapshot", autospec=True,
                          side_effect=align) as align_calls:
            self.import_scores(self.row("A", 82), self.row("C", 70, year=2023))
        align_calls.assert_called_once()
        student.refresh_from_db()
        self.assertEqual((student.gpa, student.cgpa, student.credits_earned), (3, 3.25, 15))

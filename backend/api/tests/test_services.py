"""
Phase 2 — Service layer tests.

Covers GradeService, GPAService, ResultService, MountingService,
PromotionService, RegistrationService.

`captureOnCommitCallbacks(execute=True)` is used wherever a service queues a
Celery task via ``transaction.on_commit`` so the queued side effect actually
runs inside the test transaction (TestCase normally rolls back without
firing on_commit). With ``CELERY_TASK_ALWAYS_EAGER=True`` (settings.py),
this puts the email straight into ``django.core.mail.outbox``.
"""
from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

from django.contrib.auth.models import User
from django.core import mail
from django.test import TestCase
from django.test.testcases import TestCase as _TC
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from api.models.academics import (
    AcademicConfig,
    AcademicSession,
    Course,
    CourseOffering,
    CourseRegistration,
    Department,
    Programme,
    ProgrammeCourse,
    RegistrationClearance,
    Semester,
)
from api.models.finance import FeeItem, StudentBill
from api.models.results import AcademicResult, GpaSnapshot
from api.models.students import (
    StudentProfile,
    StudentProgrammeYearHistory,
)
from api.models.system import AttendanceRecord, SystemFeatureFlag
from api.serializers import CourseOfferingSerializer
from api.services import (
    AcademicCompletionService,
    GPAService,
    GradeService,
    MountingService,
    PromotionService,
    RegistrationService,
    ResultService,
)


# ─── Shared fixture helpers ─────────────────────────────────────────────────

def _make_session(start_year: int) -> AcademicSession:
    return AcademicSession.objects.create(
        start_year=start_year,
        label=f"{start_year}/{start_year + 1}",
    )


def _make_semester(
    session: AcademicSession,
    sequence: int,
    semester_type: str = "REGULAR",
    parent: Semester | None = None,
) -> Semester:
    return Semester.objects.create(
        academic_session=session,
        sequence=sequence,
        semester_type=semester_type,
        semester_number=sequence,
        label=f"{session.label} S{sequence}",
        parent_semester=parent,
    )


def _make_dept(code: str = "GEN") -> Department:
    return Department.objects.create(name=f"Dept {code}", code=code)


def _make_programme(dept: Department, name: str = "Diploma in Nursing", duration: int = 3) -> Programme:
    return Programme.objects.create(
        name=name,
        award_type="DIPLOMA",
        duration_years=duration,
        department=dept,
    )


def _make_course(code: str, title: str = "Test Course", credits: int = 3) -> Course:
    return Course.objects.create(code=code, title=title, credits=credits)


def _make_programme_course(prog: Programme, course: Course, level: int = 100, sem: int = 1) -> ProgrammeCourse:
    return ProgrammeCourse.objects.create(
        programme=prog,
        course=course,
        level_id=level,
        semester_number=sem,
    )


def _make_offering(
    course: Course,
    year: int,
    semester: str = "1",
    level: int = 100,
    grading_type: str = "STANDARD",
    is_open: bool = True,
    semester_type: str = "REGULAR",
    programme_id: str = "",
) -> CourseOffering:
    return CourseOffering.objects.create(
        course=course,
        year=year,
        semester=semester,
        level=level,
        grading_type=grading_type,
        is_registration_open=is_open,
        semester_type=semester_type,
        programme_id=programme_id,
    )


def _make_student(
    student_id: str,
    admission_year: int = 2024,
    programme_year: int = 1,
    program: str = "",
    standing: str = "GOOD_STANDING",
    status: str = "Active",
    email: str = "",
) -> StudentProfile:
    user = User.objects.create_user(
        username=f"u_{student_id}",
        password="x",
        email=email or f"{student_id}@ntcbolga.edu",
        first_name="Test",
        last_name=student_id,
    )
    return StudentProfile.objects.create(
        user=user,
        student_id=student_id,
        firebase_uid=f"u_{student_id}",
        admission_year=admission_year,
        current_programme_year=programme_year,
        cgpa=3.0,
        program=program,
        academic_standing=standing,
        status=status,
    )


def _make_result(
    student: StudentProfile,
    course_code: str,
    semester_id: str,
    quiz: float = 80,
    midsem: float = 80,
    exam: float = 80,
    status: str = "DEPT_APPROVED",
    grade_point: Decimal = Decimal("3.00"),
    grade_letter: str = "B",
    mount_id: str = "",
    registration_type: str = "REGULAR",
) -> AcademicResult:
    """
    Create an AcademicResult. The model.save() override auto-derives `score`
    and `grade` from quiz/midsem/exam scores. We manually assign grade_letter
    + grade_point afterwards (post_save signal would otherwise set them only
    when status flips to PUBLISHED).
    """
    r = AcademicResult.objects.create(
        student=student,
        course_code=course_code,
        semester_id=semester_id,
        quiz_score=quiz,
        midsem_score=midsem,
        exam_score=exam,
        quiz_max=100,
        midsem_max=100,
        exam_max=100,
        status=status,
        mount_id=mount_id,
        registration_type=registration_type,
    )
    AcademicResult.objects.filter(pk=r.pk).update(
        grade_letter=grade_letter,
        grade_point=grade_point,
        is_active_for_gpa=True,
    )
    return AcademicResult.objects.get(pk=r.pk)


# ─── GradeService ───────────────────────────────────────────────────────────

class GradeServiceTests(TestCase):
    def test_compute_grade_weighted_lookup(self):
        """80/80/80 → weighted 80 → 'A' (4.00) via STANDARD GradeScale."""
        student = _make_student("S001")
        r = _make_result(student, "TST101", "2024_2025_1", quiz=80, midsem=80, exam=80)
        letter, point = GradeService().compute_grade(r)
        self.assertEqual(letter, "A")
        self.assertEqual(point, Decimal("4.00"))

    def test_compute_grade_below_pass(self):
        """40/40/40 → weighted 40 → 'E' (0.00)."""
        student = _make_student("S002")
        r = _make_result(student, "TST102", "2024_2025_1", quiz=40, midsem=40, exam=40)
        letter, point = GradeService().compute_grade(r)
        self.assertEqual(letter, "E")
        self.assertEqual(point, Decimal("0.00"))

    def test_compute_grade_unknown_grading_type_raises(self):
        student = _make_student("S003")
        r = _make_result(student, "TST103", "2024_2025_1")
        # Force an unknown grading type via attribute (no GradeScale rows match)
        r.grading_type = "NO_SUCH_SCALE"
        with self.assertRaises(ValueError):
            GradeService().compute_grade(r)


# ─── GPAService ─────────────────────────────────────────────────────────────

class GPAServiceTests(TestCase):
    def test_update_student_gpa_writes_snapshot_and_student_fields(self):
        student = _make_student("S010")
        _make_course("ANA101", credits=3)
        _make_course("PHY101", credits=2)
        _make_result(
            student, "ANA101", "2024_2025_1",
            status="PUBLISHED", grade_point=Decimal("4.00"), grade_letter="A",
        )
        _make_result(
            student, "PHY101", "2024_2025_1",
            status="PUBLISHED", grade_point=Decimal("3.00"), grade_letter="B",
        )

        GPAService().update_student_gpa(student, "2024_2025_1")
        student.refresh_from_db()

        # GPA = (4*3 + 3*2) / 5 = 18/5 = 3.60
        self.assertAlmostEqual(student.gpa, 3.60, places=2)
        self.assertAlmostEqual(student.cgpa, 3.60, places=2)
        self.assertEqual(student.credits_earned, 5)

        snap = GpaSnapshot.objects.get(student=student, semester_id="2024_2025_1")
        self.assertAlmostEqual(snap.semester_gpa, 3.60, places=2)
        self.assertAlmostEqual(snap.cgpa, 3.60, places=2)
        self.assertEqual(snap.credits_attempted, 5)
        self.assertEqual(snap.academic_year, "2024_2025")
        self.assertEqual(snap.semester, "1")

    def test_update_student_gpa_skips_when_no_published_results(self):
        student = _make_student("S011")
        # Should be a no-op (logs warning, returns).
        GPAService().update_student_gpa(student, "2024_2025_1")
        self.assertFalse(
            GpaSnapshot.objects.filter(student=student).exists()
        )

    def test_profile_alignment_uses_semester_id_order_for_resit_snapshots(self):
        student = _make_student("S012")
        GpaSnapshot.objects.create(
            student=student,
            semester_id="2029_2030_1_RESIT",
            academic_year="2029_2030_1",
            semester="RESIT",
            semester_gpa=1.0,
            cgpa=2.0,
            credits_attempted=6,
        )
        GpaSnapshot.objects.create(
            student=student,
            semester_id="2029_2030_2",
            academic_year="2029_2030",
            semester="2",
            semester_gpa=2.5,
            cgpa=2.63,
            credits_attempted=12,
        )

        GPAService()._align_profile_to_latest_completed_snapshot(student)
        student.refresh_from_db()

        self.assertAlmostEqual(student.gpa, 2.5, places=2)
        self.assertAlmostEqual(student.cgpa, 2.63, places=2)
        self.assertEqual(student.credits_earned, 12)


class AcademicCompletionGateTests(TestCase):
    def setUp(self):
        StudentProfile.objects.all().delete()
        User.objects.exclude(is_superuser=True).delete()
        self.session = _make_session(2024)
        self.semester = _make_semester(self.session, 1)
        self.student = _make_student("CG001", programme_year=1)
        self.c1 = _make_course("CG101", credits=3)
        self.c2 = _make_course("CG102", credits=2)
        self.o1 = _make_offering(self.c1, year=2024, semester="1", level=100)
        self.o2 = _make_offering(self.c2, year=2024, semester="1", level=100)
        CourseRegistration.objects.create(student=self.student, offering=self.o1)
        CourseRegistration.objects.create(student=self.student, offering=self.o2)

    def test_completion_reports_counts_and_missing_courses(self):
        _make_result(
            self.student, "CG101", "2024_2025_1",
            status="PUBLISHED", grade_point=Decimal("4.00"), grade_letter="A",
            mount_id=str(self.o1.id),
        )

        completion = AcademicCompletionService().semester_completion(
            self.student, "2024_2025_1"
        )

        self.assertFalse(completion.is_complete)
        self.assertEqual(completion.registered_count, 2)
        self.assertEqual(completion.published_count, 1)
        self.assertEqual(completion.missing_course_codes, ["CG102"])
        self.assertEqual(completion.session_label, "2024/2025")

    def test_trail_attempt_satisfies_original_registered_course_completion(self):
        _make_result(
            self.student, "CG101", "2024_2025_1",
            status="PUBLISHED", grade_point=Decimal("4.00"), grade_letter="A",
            mount_id=str(self.o1.id),
        )
        failed = _make_result(
            self.student, "CG102", "2024_2025_1",
            status="PUBLISHED", grade_point=Decimal("0.00"), grade_letter="E",
            mount_id=str(self.o2.id),
        )
        trail = _make_result(
            self.student, "CG102", "2024_2025_1_RESIT",
            status="PUBLISHED", grade_point=Decimal("1.00"), grade_letter="D",
            registration_type="TRAIL",
            mount_id="resit-cg102",
        )
        failed.refresh_from_db()
        trail.refresh_from_db()

        completion = AcademicCompletionService().semester_completion(
            self.student, "2024_2025_1"
        )

        self.assertFalse(failed.is_active_for_gpa)
        self.assertTrue(trail.is_active_for_gpa)
        self.assertTrue(completion.is_complete)
        self.assertEqual(completion.missing_course_codes, [])

    def test_incomplete_semester_does_not_create_snapshot_or_update_profile(self):
        self.student.gpa = 3.5
        self.student.cgpa = 3.5
        self.student.credits_earned = 3
        self.student.save(update_fields=["gpa", "cgpa", "credits_earned"])
        _make_result(
            self.student, "CG101", "2024_2025_1",
            status="PUBLISHED", grade_point=Decimal("4.00"), grade_letter="A",
            mount_id=str(self.o1.id),
        )

        GPAService().update_student_gpa(self.student, "2024_2025_1")
        self.student.refresh_from_db()

        self.assertFalse(GpaSnapshot.objects.filter(student=self.student).exists())
        self.assertAlmostEqual(self.student.gpa, 3.5, places=2)
        self.assertAlmostEqual(self.student.cgpa, 3.5, places=2)
        self.assertEqual(self.student.credits_earned, 3)

    def test_snapshot_created_after_final_publish(self):
        r1 = _make_result(
            self.student, "CG101", "2024_2025_1",
            status="DEPT_APPROVED", grade_point=Decimal("4.00"), grade_letter="A",
            mount_id=str(self.o1.id),
        )
        r2 = _make_result(
            self.student, "CG102", "2024_2025_1",
            quiz=70, midsem=70, exam=70,
            status="DEPT_APPROVED", grade_point=Decimal("3.00"), grade_letter="B",
            mount_id=str(self.o2.id),
        )

        ResultService().publish_result(r1.id)
        self.assertFalse(GpaSnapshot.objects.filter(student=self.student).exists())

        ResultService().publish_result(r2.id)
        snap = GpaSnapshot.objects.get(student=self.student, semester_id="2024_2025_1")
        self.assertAlmostEqual(snap.semester_gpa, 3.60, places=2)
        self.student.refresh_from_db()
        self.assertAlmostEqual(self.student.gpa, 3.60, places=2)
        self.assertEqual(self.student.credits_earned, 5)

    def test_partial_later_semester_keeps_profile_on_latest_completed_snapshot(self):
        r1 = _make_result(
            self.student, "CG101", "2024_2025_1",
            status="DEPT_APPROVED", grade_point=Decimal("4.00"), grade_letter="A",
            mount_id=str(self.o1.id),
        )
        r2 = _make_result(
            self.student, "CG102", "2024_2025_1",
            quiz=70, midsem=70, exam=70,
            status="DEPT_APPROVED", grade_point=Decimal("3.00"), grade_letter="B",
            mount_id=str(self.o2.id),
        )
        ResultService().publish_result(r1.id)
        ResultService().publish_result(r2.id)

        c3 = _make_course("CG201", credits=3)
        c4 = _make_course("CG202", credits=3)
        o3 = _make_offering(c3, year=2024, semester="2", level=100)
        o4 = _make_offering(c4, year=2024, semester="2", level=100)
        CourseRegistration.objects.create(student=self.student, offering=o3)
        CourseRegistration.objects.create(student=self.student, offering=o4)
        r3 = _make_result(
            self.student, "CG201", "2024_2025_2",
            status="DEPT_APPROVED", grade_point=Decimal("0.00"), grade_letter="E",
            mount_id=str(o3.id),
        )

        ResultService().publish_result(r3.id)
        self.student.refresh_from_db()

        self.assertFalse(
            GpaSnapshot.objects.filter(student=self.student, semester_id="2024_2025_2").exists()
        )
        self.assertAlmostEqual(self.student.gpa, 3.60, places=2)
        self.assertAlmostEqual(self.student.cgpa, 3.60, places=2)
        self.assertEqual(self.student.credits_earned, 5)


# ─── ResultService.publish_result ───────────────────────────────────────────

class ResultServicePublishTests(TestCase):
    def setUp(self):
        self.student = _make_student("S100", email="s100@ntcbolga.edu")
        _make_course("BIO101", credits=3)
        # Existing DEPT_APPROVED result, ready to publish.
        self.result = _make_result(
            self.student, "BIO101", "2024_2025_1",
            status="DEPT_APPROVED", grade_point=Decimal("4.00"), grade_letter="A",
        )

    def test_publish_result_sets_status_updates_gpa_queues_email(self):
        # captureOnCommitCallbacks(execute=True) drains the on_commit queue
        # so the queued email task actually fires.
        with self.captureOnCommitCallbacks(execute=True):
            published = ResultService().publish_result(self.result.id)

        self.assertEqual(published.status, "PUBLISHED")
        self.result.refresh_from_db()
        self.assertEqual(self.result.status, "PUBLISHED")
        self.assertTrue(self.result.is_ca_published)

        # GPA snapshot written (3 credits * 4.0 grade-point = 4.0 GPA)
        snap = GpaSnapshot.objects.get(
            student=self.student, semester_id="2024_2025_1"
        )
        self.assertAlmostEqual(snap.semester_gpa, 4.00, places=2)
        self.assertAlmostEqual(snap.cgpa, 4.00, places=2)

        self.student.refresh_from_db()
        self.assertAlmostEqual(self.student.gpa, 4.00, places=2)

        # Email queued and (eager) sent
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("s100@ntcbolga.edu", mail.outbox[0].to)
        self.assertIn("BIO101", mail.outbox[0].body)

    def test_publish_result_idempotent(self):
        with self.captureOnCommitCallbacks(execute=True):
            ResultService().publish_result(self.result.id)
        # Second publish should short-circuit without queuing another email.
        with self.captureOnCommitCallbacks(execute=True):
            r2 = ResultService().publish_result(self.result.id)

        self.assertEqual(r2.status, "PUBLISHED")
        # Only the first publish dispatched an email.
        self.assertEqual(len(mail.outbox), 1)


# ─── MountingService ────────────────────────────────────────────────────────

class MountingServiceTests(TestCase):
    def setUp(self):
        self.dept = _make_dept("NUR")
        self.prog = _make_programme(self.dept, name="Diploma Nursing", duration=3)
        self.session = _make_session(2024)
        self.regular = _make_semester(self.session, 1, semester_type="REGULAR")
        self.second_semester = _make_semester(self.session, 2, semester_type="REGULAR")
        self.resit = _make_semester(self.session, 3, semester_type="RESIT", parent=self.regular)
        self.c1 = _make_course("NUR111", credits=3)
        self.c2 = _make_course("NUR112", credits=2)
        self.c3 = _make_course("NUR121", credits=3)
        _make_programme_course(self.prog, self.c1, level=100, sem=1)
        _make_programme_course(self.prog, self.c2, level=100, sem=1)
        _make_programme_course(self.prog, self.c3, level=100, sem=2)

    def test_preview_bulk_mount_returns_correct_dict_no_writes(self):
        out = MountingService().preview_bulk_mount(self.prog.id, self.regular.id, 100)
        self.assertEqual(out["total_to_mount"], 2)
        self.assertEqual(out["already_mounted"], [])
        self.assertEqual(out["level"], 100)
        codes = sorted(e["course_code"] for e in out["to_mount"])
        self.assertEqual(codes, ["NUR111", "NUR112"])
        # No writes.
        self.assertFalse(CourseOffering.objects.exists())

    def test_bulk_mount_creates_offerings_and_is_idempotent(self):
        out1 = MountingService().bulk_mount(self.prog.id, self.regular.id, 100)
        self.assertCountEqual(out1["created"], ["NUR111", "NUR112"])
        self.assertEqual(out1["skipped"], [])
        self.assertEqual(CourseOffering.objects.count(), 2)
        self.assertEqual(
            set(CourseOffering.objects.values_list("programme_id", flat=True)),
            {str(self.prog.id)},
        )

        out2 = MountingService().bulk_mount(self.prog.id, self.regular.id, 100)
        self.assertEqual(out2["created"], [])
        self.assertCountEqual(out2["skipped"], ["NUR111", "NUR112"])
        self.assertEqual(CourseOffering.objects.count(), 2)

    def test_bulk_mount_scopes_courses_to_selected_semester_number(self):
        sem1 = MountingService().bulk_mount(self.prog.id, self.regular.id, 100)
        self.assertCountEqual(sem1["created"], ["NUR111", "NUR112"])
        self.assertFalse(CourseOffering.objects.filter(course=self.c3, semester="1").exists())

        sem2 = MountingService().bulk_mount(self.prog.id, self.second_semester.id, 100)
        self.assertEqual(sem2["created"], ["NUR121"])
        self.assertEqual(
            list(CourseOffering.objects.filter(semester="2").values_list("course__code", flat=True)),
            ["NUR121"],
        )

    def test_bulk_mount_backfills_blank_programme_id_on_existing_offering(self):
        CourseOffering.objects.create(
            course=self.c1,
            year=2024,
            semester="1",
            level=100,
            programme_id="",
        )

        out = MountingService().bulk_mount(self.prog.id, self.regular.id, 100)

        self.assertCountEqual(out["created"], ["NUR112"])
        self.assertCountEqual(out["skipped"], ["NUR111"])
        self.assertEqual(
            CourseOffering.objects.get(course=self.c1).programme_id,
            str(self.prog.id),
        )

    def test_course_offering_serializer_reports_legacy_registered_programme(self):
        offering = _make_offering(self.c1, 2024, programme_id="")
        student = _make_student(
            "S-MOUNT-1",
            program="Diploma Nursing",
            email="mount@student.test",
        )
        second_student = _make_student(
            "S-MOUNT-2",
            program="Diploma Nursing",
            email="mount2@student.test",
        )
        CourseRegistration.objects.create(student=student, offering=offering)
        CourseRegistration.objects.create(student=second_student, offering=offering)

        data = CourseOfferingSerializer(offering).data

        self.assertEqual(data["programme_name"], "Diploma Nursing")

    def test_clone_resit_offerings_creates_then_idempotent(self):
        MountingService().bulk_mount(self.prog.id, self.regular.id, 100)
        out = MountingService().clone_resit_offerings(self.regular.id, self.resit.id)
        self.assertCountEqual(out["created"], ["NUR111", "NUR112"])
        self.assertEqual(
            CourseOffering.objects.filter(semester_type="RESIT").count(), 2
        )
        self.assertEqual(
            set(CourseOffering.objects.filter(semester_type="RESIT").values_list("programme_id", flat=True)),
            {str(self.prog.id)},
        )

        # Idempotent re-run.
        out2 = MountingService().clone_resit_offerings(self.regular.id, self.resit.id)
        self.assertEqual(out2["created"], [])
        self.assertCountEqual(out2["skipped"], ["NUR111", "NUR112"])

    def test_clone_resit_offerings_preserves_programme_for_shared_courses(self):
        bsc = _make_programme(self.dept, name="BSc Nursing", duration=4)
        _make_programme_course(bsc, self.c1, level=100, sem=1)
        MountingService().bulk_mount(self.prog.id, self.regular.id, 100)
        MountingService().bulk_mount(bsc.id, self.regular.id, 100)

        out = MountingService().clone_resit_offerings(self.regular.id, self.resit.id)

        self.assertCountEqual(out["created"], ["NUR111", "NUR111", "NUR112"])
        self.assertCountEqual(
            CourseOffering.objects.filter(
                semester_type="RESIT",
                course=self.c1,
            ).values_list("programme_id", flat=True),
            [str(self.prog.id), str(bsc.id)],
        )

    def test_clone_resit_backfills_unregistered_blank_resit_offering(self):
        MountingService().bulk_mount(self.prog.id, self.regular.id, 100)
        _make_offering(
            self.c1,
            self.session.start_year,
            semester=str(self.resit.semester_number),
            semester_type="RESIT",
            programme_id="",
        )

        out = MountingService().clone_resit_offerings(self.regular.id, self.resit.id)

        self.assertCountEqual(out["created"], ["NUR112"])
        self.assertCountEqual(out["skipped"], ["NUR111"])
        self.assertEqual(
            CourseOffering.objects.get(semester_type="RESIT", course=self.c1).programme_id,
            str(self.prog.id),
        )

    def test_clone_resit_rejects_unrelated_resit_semester(self):
        other_session = _make_session(2025)
        unrelated_resit = _make_semester(other_session, 3, semester_type="RESIT")
        with self.assertRaises(ValueError):
            MountingService().clone_resit_offerings(self.regular.id, unrelated_resit.id)


# ─── PromotionService ───────────────────────────────────────────────────────

class PromotionServiceTests(TestCase):
    def setUp(self):
        # Migration 0008 seeds two demo students (S1001/S1002) with status=Active;
        # they would otherwise be picked up by the eligibility query and pollute
        # assertions. Drop them so each test sees only the fixtures it created.
        StudentProfile.objects.all().delete()
        User.objects.exclude(is_superuser=True).delete()

        self.session = _make_session(2024)
        _make_semester(self.session, 1)
        _make_semester(self.session, 2)
        self.s1 = _make_student("P001", programme_year=1, email="p001@ntcbolga.edu")
        self.s2 = _make_student("P002", programme_year=2, email="p002@ntcbolga.edu")
        self.s_grad = _make_student("P003", programme_year=3, email="p003@ntcbolga.edu")
        self.s_blocked = _make_student(
            "P004", programme_year=1, standing="SUSPENDED",
        )
        self.attendance_course = _make_course("ATT100", credits=1)
        self.attendance_offering = _make_offering(
            self.attendance_course, year=2024, semester="1", level=100
        )
        self._record_attendance(self.s1)
        self._record_attendance(self.s2)

    def _record_attendance(self, student: StudentProfile, status: str = "PRESENT"):
        return AttendanceRecord.objects.create(
            student=student,
            offering=self.attendance_offering,
            date=date(2024, 1, 10),
            status=status,
        )

    def test_promote_students_increments_year_and_records_history(self):
        with self.captureOnCommitCallbacks(execute=True):
            out = PromotionService().promote_students(self.session.id)

        self.assertCountEqual(out["promoted"], ["P001", "P002"])
        self.assertEqual(out["skipped"], [])

        self.s1.refresh_from_db()
        self.s2.refresh_from_db()
        self.assertEqual(self.s1.current_programme_year, 2)
        self.assertEqual(self.s1.level, 200)
        self.assertEqual(self.s2.current_programme_year, 3)
        self.assertEqual(self.s2.level, 300)

        # History rows written.
        self.assertTrue(StudentProgrammeYearHistory.objects.filter(
            student=self.s1, academic_session=self.session, programme_year=1
        ).exists())
        self.assertTrue(StudentProgrammeYearHistory.objects.filter(
            student=self.s2, academic_session=self.session, programme_year=2
        ).exists())

        # Year-3 student already at programme cap (default 3) — excluded.
        self.s_grad.refresh_from_db()
        self.assertEqual(self.s_grad.current_programme_year, 3)

        # Blocked-standing student excluded.
        self.s_blocked.refresh_from_db()
        self.assertEqual(self.s_blocked.current_programme_year, 1)

        # Two promotion emails queued.
        self.assertEqual(len(mail.outbox), 2)

    def test_promote_students_idempotent(self):
        with self.captureOnCommitCallbacks(execute=True):
            PromotionService().promote_students(self.session.id)
        with self.captureOnCommitCallbacks(execute=True):
            out2 = PromotionService().promote_students(self.session.id)

        # Second run: nothing is promoted.
        # - P001 is still under the year cap but already has a history row →
        #   skipped (idempotent guard fires).
        # - P002 was promoted 2→3 in run 1; year cap reached → not in the
        #   eligible candidate list at all this run.
        self.assertEqual(out2["promoted"], [])
        self.assertEqual(out2["skipped"], ["P001"])
        self.s1.refresh_from_db()
        self.s2.refresh_from_db()
        self.assertEqual(self.s1.current_programme_year, 2)
        self.assertEqual(self.s2.current_programme_year, 3)
        # And no extra emails went out on the second run.
        self.assertEqual(len(mail.outbox), 2)

    def test_promotion_blocks_students_with_missing_published_results(self):
        course = _make_course("PROM101", credits=3)
        missing = _make_course("PROM102", credits=3)
        offering = _make_offering(course, year=2024, semester="1", level=100)
        missing_offering = _make_offering(missing, year=2024, semester="1", level=100)
        CourseRegistration.objects.create(student=self.s1, offering=offering)
        CourseRegistration.objects.create(student=self.s1, offering=missing_offering)
        _make_result(
            self.s1, "PROM101", "2024_2025_1",
            status="PUBLISHED", grade_point=Decimal("4.00"), grade_letter="A",
            mount_id=str(offering.id),
        )

        preview = PromotionService().preview_promotion(self.session.id)
        skipped = {row["student_id"]: row for row in preview["skipped"]}
        self.assertEqual(skipped["P001"]["reason"], "incomplete_results")
        self.assertEqual(
            skipped["P001"]["completion"]["missing_course_codes"], ["PROM102"]
        )

        with self.captureOnCommitCallbacks(execute=True):
            out = PromotionService().promote_students(self.session.id)
        self.assertIn("P001", out["skipped"])
        self.s1.refresh_from_db()
        self.assertEqual(self.s1.current_programme_year, 1)

    def test_promotion_blocks_incomplete_current_programme_level(self):
        dept = _make_dept("BSC")
        programme = _make_programme(dept, "BSc Test Programme", duration=4)
        completed_course = _make_course("LVL101", credits=3)
        unresolved_course = _make_course("LVL102", credits=3)
        unregistered_course = _make_course("LVL103", credits=3)
        for course in (completed_course, unresolved_course, unregistered_course):
            _make_programme_course(programme, course, level=100, sem=1)

        self.s1.program = programme.name
        self.s1.save(update_fields=["program"])
        completed_offering = _make_offering(completed_course, year=2024, semester="1", level=100)
        unresolved_offering = _make_offering(unresolved_course, year=2024, semester="1", level=100)
        CourseRegistration.objects.create(student=self.s1, offering=completed_offering)
        CourseRegistration.objects.create(student=self.s1, offering=unresolved_offering)
        _make_result(
            self.s1, "LVL101", "2024_2025_1",
            status="PUBLISHED", grade_point=Decimal("4.00"), grade_letter="A",
            mount_id=str(completed_offering.id),
        )

        preview = PromotionService().preview_promotion(self.session.id)
        skipped = {row["student_id"]: row for row in preview["skipped"]}
        self.assertEqual(skipped["P001"]["reason"], "incomplete_level")
        self.assertEqual(
            skipped["P001"]["level_completion"]["missing_registration_courses"],
            ["LVL103"],
        )
        self.assertEqual(
            skipped["P001"]["level_completion"]["unresolved_result_courses"],
            ["LVL102"],
        )

        status = PromotionService().card_status(self.s1, self.session)
        self.assertFalse(status["actions"]["can_promote"])
        self.assertIn("Required level 100 courses not registered: LVL103.", status["reason"])

    def test_promotion_waits_for_resit_window_with_active_failed_results(self):
        course = _make_course("FAIL101", credits=3)
        offering = _make_offering(course, year=2024, semester="1", level=100)
        CourseRegistration.objects.create(student=self.s1, offering=offering)
        _make_result(
            self.s1, "FAIL101", "2024_2025_1",
            quiz=40, midsem=40, exam=40,
            status="PUBLISHED", grade_point=Decimal("0.00"), grade_letter="E",
            mount_id=str(offering.id),
        )

        preview = PromotionService().preview_promotion(self.session.id)
        skipped = {row["student_id"]: row for row in preview["skipped"]}
        self.assertEqual(skipped["P001"]["reason"], "resit_window_open")
        self.assertEqual(skipped["P001"]["failed_course_codes"], ["FAIL101"])

        with self.captureOnCommitCallbacks(execute=True):
            out = PromotionService().promote_students(self.session.id)
        self.assertIn("P001", out["skipped"])
        self.s1.refresh_from_db()
        self.assertEqual(self.s1.current_programme_year, 1)

    def test_card_status_resit_window_is_per_student(self):
        failed_course = _make_course("FAILCARD", credits=3)
        failed_offering = _make_offering(failed_course, year=2024, semester="1", level=200)
        CourseRegistration.objects.create(student=self.s2, offering=failed_offering)
        _make_result(
            self.s2, "FAILCARD", "2024_2025_1",
            quiz=40, midsem=40, exam=40,
            status="PUBLISHED", grade_point=Decimal("0.00"), grade_letter="E",
            mount_id=str(failed_offering.id),
        )

        statuses = {
            row["student_id"]: row
            for row in PromotionService().card_statuses(
                self.session.id,
                StudentProfile.objects.filter(student_id__in=["P001", "P002"]).order_by("student_id"),
                can_demote_year=True,
            )
        }
        self.assertTrue(statuses["P001"]["actions"]["can_promote"])
        self.assertEqual(statuses["P001"]["primary_action"], "PROMOTE")
        self.assertFalse(statuses["P002"]["actions"]["can_promote"])
        self.assertEqual(statuses["P002"]["checks"][0]["code"], "resit_window_open")

    def test_card_status_reports_demotion_blockers(self):
        statuses = {
            row["student_id"]: row
            for row in PromotionService().card_statuses(
                self.session.id,
                StudentProfile.objects.filter(student_id__in=["P001", "P002"]).order_by("student_id"),
                can_demote_year=True,
            )
        }
        self.assertFalse(statuses["P001"]["actions"]["can_demote_year"])
        self.assertIn("Cannot demote below year 1", statuses["P001"]["actions"]["demote_year_reason"])
        self.assertTrue(statuses["P002"]["actions"]["can_demote_year"])

    def test_promotion_carries_forward_one_or_two_fails_after_resit_window(self):
        self.session.resit_window_closed = True
        self.session.save(update_fields=["resit_window_closed"])
        course = _make_course("CARRY101", credits=3)
        offering = _make_offering(course, year=2024, semester="1", level=100)
        CourseRegistration.objects.create(student=self.s1, offering=offering)
        failed = _make_result(
            self.s1, "CARRY101", "2024_2025_1",
            quiz=40, midsem=40, exam=40,
            status="PUBLISHED", grade_point=Decimal("0.00"), grade_letter="E",
            mount_id=str(offering.id),
        )
        self.s1.cgpa = 2.5
        self.s1.save(update_fields=["cgpa"])

        preview = PromotionService().preview_promotion(self.session.id)
        promotable = {row["student_id"]: row for row in preview["students"]}
        self.assertEqual(
            promotable["P001"]["outcome"], "PROMOTE_WITH_CARRY_FORWARD"
        )
        self.assertEqual(
            promotable["P001"]["carry_forward_course_codes"], ["CARRY101"]
        )

        with self.captureOnCommitCallbacks(execute=True):
            out = PromotionService().promote_students(self.session.id)
        self.assertIn("P001", out["promoted"])
        self.s1.refresh_from_db()
        failed.refresh_from_db()
        self.assertEqual(self.s1.current_programme_year, 2)
        self.assertTrue(failed.is_carried_forward)

    def test_stale_failed_courses_count_is_ignored_for_promotion(self):
        self.s1.failed_courses_count = 4
        self.s1.save(update_fields=["failed_courses_count"])
        course = _make_course("PASS101", credits=3)
        offering = _make_offering(course, year=2024, semester="1", level=100)
        CourseRegistration.objects.create(student=self.s1, offering=offering)
        _make_result(
            self.s1, "PASS101", "2024_2025_1",
            status="PUBLISHED", grade_point=Decimal("4.00"), grade_letter="A",
            mount_id=str(offering.id),
        )

        with self.captureOnCommitCallbacks(execute=True):
            out = PromotionService().promote_students(self.session.id)
        self.assertIn("P001", out["promoted"])
        self.s1.refresh_from_db()
        self.assertEqual(self.s1.current_programme_year, 2)

    def test_three_live_fails_after_resit_window_assigns_repeat_once(self):
        self.session.resit_window_closed = True
        self.session.save(update_fields=["resit_window_closed"])
        for idx in range(3):
            course = _make_course(f"REP10{idx}", credits=3)
            offering = _make_offering(course, year=2024, semester="1", level=100)
            CourseRegistration.objects.create(student=self.s1, offering=offering)
            _make_result(
                self.s1, course.code, "2024_2025_1",
                quiz=40, midsem=40, exam=40,
                status="PUBLISHED", grade_point=Decimal("0.00"), grade_letter="E",
                mount_id=str(offering.id),
            )
        self.s1.cgpa = 2.5
        self.s1.save(update_fields=["cgpa"])

        out = PromotionService().promote_students(self.session.id)
        self.assertIn("P001", out["skipped"])
        self.s1.refresh_from_db()
        self.assertEqual(self.s1.academic_standing, "REPEAT")
        self.assertEqual(self.s1.repeat_count, 1)

        out = PromotionService().promote_students(self.session.id)
        self.assertIn("P001", out["skipped"])
        self.s1.refresh_from_db()
        self.assertEqual(self.s1.repeat_count, 1)

    def test_attendance_bar_writes_standing_without_repeat_increment(self):
        self.s1.attendance_days_missed = 21
        self.s1.save(update_fields=["attendance_days_missed"])

        out = PromotionService().promote_students(self.session.id)
        self.assertIn("P001", out["skipped"])
        self.s1.refresh_from_db()
        self.assertEqual(self.s1.academic_standing, "BARRED_EXAM")
        self.assertEqual(self.s1.repeat_count, 0)

    def test_missing_attendance_blocks_promotion_without_barring_student(self):
        AttendanceRecord.objects.filter(student=self.s1).delete()

        preview = PromotionService().preview_promotion(self.session.id)
        skipped = {row["student_id"]: row for row in preview["skipped"]}
        self.assertEqual(skipped["P001"]["reason"], "attendance_not_recorded")

        out = PromotionService().promote_students(self.session.id)
        self.assertIn("P001", out["skipped"])
        self.s1.refresh_from_db()
        self.assertEqual(self.s1.current_programme_year, 1)
        self.assertEqual(self.s1.academic_standing, "GOOD_STANDING")

    def test_attendance_bypass_allows_promotion_without_attendance_records(self):
        AttendanceRecord.objects.filter(student=self.s1).delete()
        self.session.bypass_attendance_check = True
        self.session.save(update_fields=["bypass_attendance_check"])

        with self.captureOnCommitCallbacks(execute=True):
            out = PromotionService().promote_students(self.session.id)

        self.assertIn("P001", out["promoted"])
        self.s1.refresh_from_db()
        self.assertEqual(self.s1.current_programme_year, 2)

    def test_promotion_succeeds_after_final_publish_and_stays_idempotent(self):
        course = _make_course("PROM201", credits=3)
        offering = _make_offering(course, year=2024, semester="1", level=100)
        CourseRegistration.objects.create(student=self.s1, offering=offering)
        _make_result(
            self.s1, "PROM201", "2024_2025_1",
            status="PUBLISHED", grade_point=Decimal("4.00"), grade_letter="A",
            mount_id=str(offering.id),
        )

        with self.captureOnCommitCallbacks(execute=True):
            out = PromotionService().promote_students(self.session.id)
        self.assertIn("P001", out["promoted"])
        self.s1.refresh_from_db()
        self.assertEqual(self.s1.current_programme_year, 2)

        with self.captureOnCommitCallbacks(execute=True):
            second = PromotionService().promote_students(self.session.id)
        self.assertNotIn("P001", second["promoted"])
        self.assertIn("P001", second["skipped"])
        self.s1.refresh_from_db()
        self.assertEqual(self.s1.current_programme_year, 2)

    def test_promotion_respects_four_year_programme_stored_by_name(self):
        dept = _make_dept("BSC")
        programme = _make_programme(
            dept, name="BSc Registered General Nursing", duration=4
        )
        programme.award_type = "BSC"
        programme.save(update_fields=["award_type"])
        student = _make_student(
            "P400",
            programme_year=3,
            program=programme.name,
            email="p400@ntcbolga.edu",
        )
        self._record_attendance(student)

        with self.captureOnCommitCallbacks(execute=True):
            out = PromotionService().promote_students(self.session.id)

        self.assertIn("P400", out["promoted"])
        student.refresh_from_db()
        self.assertEqual(student.current_programme_year, 4)
        self.assertEqual(student.level, 400)

    def test_three_year_programme_stored_by_name_does_not_promote_to_fourth_year(self):
        dept = _make_dept("DIP")
        programme = _make_programme(
            dept, name="Diploma Community Nursing", duration=3
        )
        student = _make_student(
            "P300",
            programme_year=3,
            program=programme.name,
            email="p300@ntcbolga.edu",
        )

        with self.captureOnCommitCallbacks(execute=True):
            out = PromotionService().promote_students(self.session.id)

        self.assertNotIn("P300", out["promoted"])
        student.refresh_from_db()
        self.assertEqual(student.current_programme_year, 3)
        self.assertEqual(student.level, 100)


# ─── RegistrationService ────────────────────────────────────────────────────

class RegistrationServiceTests(TestCase):
    SEM = "2024_2025_1"

    def setUp(self):
        self.student = _make_student("R001")
        self.course = _make_course("REG101", credits=3)
        self.offering = _make_offering(self.course, year=2024, semester="1", level=100, is_open=True)

    def _config(self, is_open=True, fee_gate_open=True, **fields):
        return AcademicConfig.objects.create(
            academic_year="2024/2025",
            semester="1",
            is_open=is_open,
            fee_gate_open=fee_gate_open,
            **fields,
        )

    def _bill(self, status="PAID"):
        return StudentBill.objects.create(
            student=self.student,
            semester_id=self.SEM,
            total_amount=Decimal("1000"),
            paid_amount=Decimal("1000") if status == "PAID" else Decimal("0"),
            outstanding_amount=Decimal("0") if status == "PAID" else Decimal("1000"),
            status=status,
        )

    def _fee_item(self):
        # Presence of an active FeeItem is what arms the fee gate.
        return FeeItem.objects.create(
            name="Tuition", amount=Decimal("1000"),
            semester_id=self.SEM, is_active=True,
        )

    def test_no_academic_config_blocks(self):
        with self.assertRaises(Exception):
            RegistrationService().validate_registration_eligibility(self.student, self.SEM)

    def test_config_closed_blocks(self):
        self._config(is_open=False)
        with self.assertRaises(Exception):
            RegistrationService().validate_registration_eligibility(self.student, self.SEM)

    def test_fee_gate_closed_blocks(self):
        self._config(is_open=True, fee_gate_open=False)
        self._fee_item()
        with self.assertRaises(Exception):
            RegistrationService().validate_registration_eligibility(self.student, self.SEM)

    def test_no_bill_blocks_when_fee_item_exists(self):
        self._config(is_open=True, fee_gate_open=True)
        self._fee_item()
        with self.assertRaises(Exception):
            RegistrationService().validate_registration_eligibility(self.student, self.SEM)

    def test_no_fee_item_allows_registration_without_bill(self):
        """Presence-of-policy: no FeeItem → finance gates skipped entirely."""
        self._config(is_open=True, fee_gate_open=True)
        # No FeeItem, no StudentBill — must NOT raise.
        RegistrationService().validate_registration_eligibility(self.student, self.SEM)

    def test_no_fee_item_blocks_when_gate_not_explicitly_open(self):
        self._config(is_open=True, fee_gate_open=False)
        with self.assertRaises(Exception):
            RegistrationService().validate_registration_eligibility(self.student, self.SEM)

    def test_partial_bill_blocks(self):
        self._config(is_open=True, fee_gate_open=True)
        self._fee_item()
        self._bill(status="PARTIAL")
        with self.assertRaises(Exception):
            RegistrationService().validate_registration_eligibility(self.student, self.SEM)

    def test_paid_bill_passes(self):
        self._config(is_open=True, fee_gate_open=True)
        self._fee_item()
        self._bill(status="PAID")
        # Should NOT raise.
        RegistrationService().validate_registration_eligibility(self.student, self.SEM)

    def test_kill_switch_skips_fee_checks(self):
        """When SystemFeatureFlag('fee_gate_enabled')=False, finance gates are skipped."""
        self._config(is_open=True, fee_gate_open=False)
        self._fee_item()
        SystemFeatureFlag.objects.create(key="fee_gate_enabled", enabled=False)
        # Even with FeeItem + fee_gate_open=False + no bill, this must pass.
        RegistrationService().validate_registration_eligibility(self.student, self.SEM)

    def test_finalize_registration_idempotent(self):
        self._config(is_open=True, fee_gate_open=True)
        self._fee_item()
        self._bill(status="PAID")
        from rest_framework.test import APIClient
        from django.contrib.auth.models import Group
        admin = User.objects.create_user(username='registration-idempotence-admin')
        admin.groups.add(Group.objects.get_or_create(name='Admin')[0])
        client = APIClient()
        client.force_authenticate(admin)
        from unittest.mock import patch
        with patch('api.services.registration_completeness_service.RegistrationCompletenessService.missing_for_selection', return_value={'missing_courses': []}):
            for _ in range(2):
                response = client.post('/api/v1/registrations/finalize/', {'student': self.student.pk, 'offerings': [self.offering.pk]}, format='json')
                self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(CourseRegistration.objects.filter(student=self.student).count(), 1)

    def _clearance(self, config, status="CLEARED", reason=""):
        return RegistrationClearance.objects.create(
            student=self.student, academic_config=config, registration_type="REGULAR",
            status=status, reason=reason,
        )

    def test_register_courses_rejects_denied_clearance_in_normal_mode(self):
        self._clearance(self._config(), status="DENIED", reason="Department hold")
        with self.assertRaisesMessage(ValidationError, "Registration denied: Department hold"):
            RegistrationService().check_registration_gates(self.student, self.SEM, 'REGULAR', [self.offering])
        self.assertEqual(CourseRegistration.objects.filter(student=self.student).count(), 0)

    def test_register_courses_requires_clearance_in_late_mode(self):
        self._config(late_registration_mode=True)
        with self.assertRaisesMessage(ValidationError, "Late registration requires clearance"):
            RegistrationService().check_registration_gates(self.student, self.SEM, 'REGULAR', [self.offering])
        self.assertEqual(CourseRegistration.objects.filter(student=self.student).count(), 0)

    def test_register_courses_requires_clearance_after_scheduled_close(self):
        self._config(registration_close_at=timezone.now() - timedelta(minutes=1))
        with self.assertRaisesMessage(ValidationError, "Late registration requires clearance"):
            RegistrationService().check_registration_gates(self.student, self.SEM, 'REGULAR', [self.offering])
        self.assertEqual(CourseRegistration.objects.filter(student=self.student).count(), 0)

    def test_register_courses_allows_first_cleared_registration(self):
        self._clearance(self._config(late_registration_mode=True))
        clearance = RegistrationService().check_registration_gates(self.student, self.SEM, 'REGULAR', [self.offering])
        self.assertEqual(clearance, {'late_mode': True, 'cleared': True})
        self.assertEqual(CourseRegistration.objects.filter(student=self.student).count(), 0)

    def test_register_courses_locks_repeat_late_registration(self):
        self._clearance(self._config(late_registration_mode=True))
        CourseRegistration.objects.create(student=self.student, offering=self.offering)
        second_course = _make_course("REG102", credits=3)
        second_offering = _make_offering(second_course, year=2024, semester="1", level=100, is_open=True)

        with self.assertRaisesMessage(ValidationError, "Registration locked"):
            RegistrationService().check_registration_gates(self.student, self.SEM, 'REGULAR', [second_offering])
        self.assertEqual(CourseRegistration.objects.filter(student=self.student).count(), 1)
        self.assertFalse(CourseRegistration.objects.filter(student=self.student, offering=second_offering).exists())

    def test_register_courses_clearance_does_not_bypass_billing(self):
        self._clearance(self._config(late_registration_mode=True))
        self._fee_item()
        self._bill(status="PARTIAL")
        with self.assertRaisesMessage(ValidationError, "Your bill status is 'PARTIAL'"):
            RegistrationService().check_registration_gates(self.student, self.SEM, 'REGULAR', [self.offering])
        self.assertEqual(CourseRegistration.objects.filter(student=self.student).count(), 0)

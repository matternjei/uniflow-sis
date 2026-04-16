"""Tests for Phase 7 backfill management commands."""
from decimal import Decimal
from io import StringIO
from unittest.mock import patch

import pytest
from django.contrib.auth.models import User
from django.core.management import call_command
from django.db import transaction

from api.models import (
    AcademicResult,
    AcademicSession,
    Course,
    CourseOffering,
    GradeScale,
    Semester,
    StudentProfile,
    StudentProgrammeYearHistory,
)


# ---------- shared helpers ----------

def _make_session(start_year: int) -> AcademicSession:
    return AcademicSession.objects.create(
        start_year=start_year,
        label=f"{start_year}/{start_year + 1}",
    )


def _make_semester(session: AcademicSession, sequence: int, semester_type: str = "REGULAR") -> Semester:
    return Semester.objects.create(
        academic_session=session,
        sequence=sequence,
        semester_type=semester_type,
        semester_number=sequence,
        label=f"{session.label} S{sequence}",
    )


def _make_course(code: str, title: str = "Test Course", credits: int = 3) -> Course:
    return Course.objects.create(code=code, title=title, credits=credits)


def _make_offering(course: Course, year: int, semester: str = "1", grading_type: str = "STANDARD") -> CourseOffering:
    return CourseOffering.objects.create(
        course=course, year=year, semester=semester, grading_type=grading_type,
    )


def _make_student(student_id: str, admission_year: int | None = 2022, programme_year: int = 1) -> StudentProfile:
    user = User.objects.create_user(username=f"u_{student_id}", password="x")
    return StudentProfile.objects.create(
        user=user,
        student_id=student_id,
        firebase_uid=f"u_{student_id}",
        admission_year=admission_year,
        current_programme_year=programme_year,
    )


def _make_result(
    student: StudentProfile,
    course_code: str,
    score: float,
    semester_id: str,
    mount_id: int,
    *,
    status: str = "PUBLISHED",
    attempt_number: int = 1,
    is_active_for_gpa: bool = True,
    grade_letter: str = "",
    grade_point: Decimal = Decimal("0"),
) -> AcademicResult:
    """Bypass the post-save signal by using bulk_create, then re-fetch."""
    obj = AcademicResult(
        student=student,
        course_code=course_code,
        score=score,
        exam_score=score,
        status=status,
        semester_id=semester_id,
        mount_id=str(mount_id),
        attempt_number=attempt_number,
        is_active_for_gpa=is_active_for_gpa,
        grade_letter=grade_letter,
        grade_point=grade_point,
    )
    AcademicResult.objects.bulk_create([obj])
    return AcademicResult.objects.get(student=student, course_code=course_code, semester_id=semester_id)


# ---------- backfill_transcript_data tests ----------

@pytest.mark.django_db
def test_backfill_transcript_single_regular_attempt():
    session = _make_session(2022)
    _make_semester(session, sequence=1)
    course = _make_course("NUR101", credits=3)
    offering = _make_offering(course, year=2022, semester="1")
    student = _make_student("S001")
    _make_result(student, "NUR101", score=72.0, semester_id="2022_2023_1", mount_id=offering.id)

    out = StringIO()
    call_command("backfill_transcript_data", stdout=out)

    r = AcademicResult.objects.get(student=student, course_code="NUR101")
    assert r.attempt_number == 1
    assert r.is_active_for_gpa is True
    assert r.grade_letter == "B"
    assert r.grade_point == Decimal("3.00")
    assert "1 result" in out.getvalue()


@pytest.mark.django_db
def test_backfill_transcript_resit_attempt_marks_only_latest_active():
    session_22 = _make_session(2022)
    session_23 = _make_session(2023)
    _make_semester(session_22, sequence=1, semester_type="REGULAR")
    _make_semester(session_23, sequence=1, semester_type="RESIT")
    course = _make_course("NUR201", credits=4)
    off_22 = _make_offering(course, year=2022, semester="1")
    off_23 = _make_offering(course, year=2023, semester="1")
    student = _make_student("S010")

    _make_result(student, "NUR201", score=40.0, semester_id="2022_2023_1", mount_id=off_22.id)
    _make_result(student, "NUR201", score=65.0, semester_id="2023_2024_1", mount_id=off_23.id)

    call_command("backfill_transcript_data", stdout=StringIO())

    rows = list(
        AcademicResult.objects.filter(student=student, course_code="NUR201").order_by("semester_id")
    )
    assert len(rows) == 2
    first, second = rows
    assert first.attempt_number == 1
    assert first.is_active_for_gpa is False
    assert first.grade_letter == "E"
    assert second.attempt_number == 2
    assert second.is_active_for_gpa is True
    assert second.grade_letter == "C+"
    assert second.grade_point == Decimal("2.50")


@pytest.mark.django_db
def test_backfill_transcript_is_idempotent():
    session = _make_session(2022)
    _make_semester(session, sequence=1)
    course = _make_course("NUR101", credits=3)
    offering = _make_offering(course, year=2022, semester="1")
    student = _make_student("S100")
    _make_result(student, "NUR101", score=85.0, semester_id="2022_2023_1", mount_id=offering.id)

    call_command("backfill_transcript_data", stdout=StringIO())
    snapshot1 = list(
        AcademicResult.objects.filter(student=student)
        .values("pk", "attempt_number", "is_active_for_gpa", "grade_letter", "grade_point")
    )

    call_command("backfill_transcript_data", stdout=StringIO())
    snapshot2 = list(
        AcademicResult.objects.filter(student=student)
        .values("pk", "attempt_number", "is_active_for_gpa", "grade_letter", "grade_point")
    )

    assert snapshot1 == snapshot2


@pytest.mark.django_db
def test_backfill_transcript_rolls_back_on_error():
    session = _make_session(2022)
    _make_semester(session, sequence=1)
    course = _make_course("NUR101", credits=3)
    offering = _make_offering(course, year=2022, semester="1")
    s1 = _make_student("S201")
    s2 = _make_student("S202")
    _make_result(s1, "NUR101", score=72.0, semester_id="2022_2023_1", mount_id=offering.id)
    _make_result(s2, "NUR101", score=85.0, semester_id="2022_2023_1", mount_id=offering.id)

    real_compute_grade = __import__(
        "api.management.commands.backfill_transcript_data", fromlist=["compute_grade"]
    ).compute_grade
    call_count = {"n": 0}

    def flaky(score, gtype):
        call_count["n"] += 1
        if call_count["n"] == 2:
            raise RuntimeError("Injected failure")
        return real_compute_grade(score, gtype)

    with patch(
        "api.management.commands.backfill_transcript_data.compute_grade",
        side_effect=flaky,
    ):
        with pytest.raises(RuntimeError, match="Injected failure"):
            call_command("backfill_transcript_data", stdout=StringIO())

    for s in (s1, s2):
        r = AcademicResult.objects.get(student=s)
        assert r.grade_letter == ""
        assert r.grade_point == Decimal("0")
        assert r.attempt_number == 1
        assert r.is_active_for_gpa is True  # rollback must not alter this field


@pytest.mark.django_db
def test_backfill_mixed_null_and_scored_attempts():
    """NULL-score published attempt must be sequenced alongside scored attempts.
    Only the latest attempt should remain is_active_for_gpa=True.  Before this fix,
    the NULL row kept its default (attempt_number=1, is_active_for_gpa=True) while
    the scored row was also marked active, causing CGPA double-counting."""
    session_22 = _make_session(2022)
    _make_semester(session_22, sequence=1)
    session_23 = _make_session(2023)
    _make_semester(session_23, sequence=1)
    course = _make_course("NUR301", credits=3)
    off_22 = _make_offering(course, year=2022, semester="1")
    off_23 = _make_offering(course, year=2023, semester="1")
    student = _make_student("S300")

    # First attempt: score is NULL (e.g. migrated from Firestore before score was entered)
    null_row = _make_result(
        student, "NUR301", score=None,  # type: ignore[arg-type]
        semester_id="2022_2023_1", mount_id=off_22.id,
    )
    # Second attempt: scored, chronologically later semester
    scored_row = _make_result(
        student, "NUR301", score=72.0,
        semester_id="2023_2024_1", mount_id=off_23.id,
    )

    call_command("backfill_transcript_data", stdout=StringIO())

    null_row.refresh_from_db()
    scored_row.refresh_from_db()

    # NULL row is first in sequence — must NOT be active for GPA
    assert null_row.attempt_number == 1
    assert null_row.is_active_for_gpa is False
    assert null_row.grade_letter == ""
    assert null_row.grade_point == Decimal("0")

    # Scored row is latest — must be active with correct grade
    assert scored_row.attempt_number == 2
    assert scored_row.is_active_for_gpa is True
    assert scored_row.grade_letter == "B"
    assert scored_row.grade_point == Decimal("3.00")


@pytest.mark.django_db
def test_backfill_null_score_after_scored_attempt_does_not_corrupt_gpa():
    """Regression: a later NULL-score PUBLISHED row must NOT become is_active_for_gpa=True.
    Before the fix, the chronologically last row was always marked active regardless of
    whether it had a score, which zeroed out an earlier valid pass in GPA calculations."""
    session_22 = _make_session(2022)
    _make_semester(session_22, sequence=1)
    session_23 = _make_session(2023)
    _make_semester(session_23, sequence=1)
    course = _make_course("NUR401", credits=3)
    off_22 = _make_offering(course, year=2022, semester="1")
    off_23 = _make_offering(course, year=2023, semester="1")
    student = _make_student("S401")

    # First attempt: scored pass
    scored_row = _make_result(
        student, "NUR401", score=75.0,
        semester_id="2022_2023_1", mount_id=off_22.id,
    )
    # Second attempt: NULL score (e.g. result sheet submitted without a score)
    null_row = _make_result(
        student, "NUR401", score=None,  # type: ignore[arg-type]
        semester_id="2023_2024_1", mount_id=off_23.id,
    )

    call_command("backfill_transcript_data", stdout=StringIO())

    scored_row.refresh_from_db()
    null_row.refresh_from_db()

    # Scored row is first — must remain the active GPA record
    assert scored_row.attempt_number == 1
    assert scored_row.is_active_for_gpa is True
    assert scored_row.grade_letter == "B+"
    assert scored_row.grade_point == Decimal("3.50")

    # NULL row is last but must NOT be active — it must not zero out the scored pass
    assert null_row.attempt_number == 2
    assert null_row.is_active_for_gpa is False
    assert null_row.grade_letter == ""
    assert null_row.grade_point == Decimal("0")


@pytest.mark.django_db
def test_backfill_legacy_firestore_mount_id_grading():
    """Results migrated from Firestore have mount_id set to the raw Firestore
    document ID (e.g. '2022_2023_1_NUR302'), not the Django PK.  The grading_map
    must be indexed by CourseOffering.legacy_firestore_id as well as .id so that
    non-STANDARD offerings are applied correctly instead of silently falling back
    to STANDARD."""
    session = _make_session(2022)
    _make_semester(session, sequence=1)
    course = _make_course("NUR302", credits=3)
    # This offering is identified in Firestore by its legacy string ID
    CourseOffering.objects.create(
        course=course,
        year=2022,
        semester="1",
        grading_type="VACATION_PRACTICAL",
        legacy_firestore_id="2022_2023_1_NUR302",
    )
    student = _make_student("S301")

    # mount_id carries the raw Firestore string, not str(offering.pk)
    _make_result(
        student, "NUR302", score=67.0,
        semester_id="2022_2023_1",
        mount_id="2022_2023_1_NUR302",  # type: ignore[arg-type]
    )

    call_command("backfill_transcript_data", stdout=StringIO())

    r = AcademicResult.objects.get(student=student, course_code="NUR302")
    # VACATION_PRACTICAL scale: 65–69.99 → C (2.00)
    # STANDARD scale:           65–69.99 → C+ (2.50)
    # A wrong fallback to STANDARD would produce grade_point=2.50.
    assert r.grade_letter == "C"
    assert r.grade_point == Decimal("2.00")
    assert r.attempt_number == 1
    assert r.is_active_for_gpa is True


# ---------- backfill_programme_year_history tests ----------

@pytest.mark.django_db
def test_backfill_programme_year_naive_promotion():
    """2A — student with admission_year=2022 and current_programme_year=3
    gets history rows for sessions 2022, 2023, 2024 with years 1, 2, 3."""
    session_22 = _make_session(2022)
    session_23 = _make_session(2023)
    session_24 = _make_session(2024)
    student = _make_student("P001", admission_year=2022, programme_year=3)

    call_command("backfill_programme_year_history", stdout=StringIO())

    history = list(
        StudentProgrammeYearHistory.objects
        .filter(student=student)
        .order_by("academic_session__start_year")
    )
    assert len(history) == 3
    assert history[0].academic_session == session_22
    assert history[0].programme_year == 1
    assert history[1].academic_session == session_23
    assert history[1].programme_year == 2
    assert history[2].academic_session == session_24
    assert history[2].programme_year == 3


@pytest.mark.django_db
def test_backfill_programme_year_null_admission_year_skipped():
    """2B — student with admission_year=None is skipped (no history rows created)."""
    _make_session(2022)
    student = _make_student("P002", admission_year=None, programme_year=1)

    out = StringIO()
    call_command("backfill_programme_year_history", stdout=out)

    assert StudentProgrammeYearHistory.objects.filter(student=student).count() == 0
    assert "skipped" in out.getvalue().lower()


@pytest.mark.django_db
def test_backfill_programme_year_is_idempotent():
    """2C — running the command twice produces identical history rows."""
    _make_session(2022)
    _make_session(2023)
    student = _make_student("P003", admission_year=2022, programme_year=2)

    call_command("backfill_programme_year_history", stdout=StringIO())

    snapshot1 = list(
        StudentProgrammeYearHistory.objects
        .filter(student=student)
        .values("academic_session_id", "programme_year")
        .order_by("academic_session__start_year")
    )

    call_command("backfill_programme_year_history", stdout=StringIO())

    snapshot2 = list(
        StudentProgrammeYearHistory.objects
        .filter(student=student)
        .values("academic_session_id", "programme_year")
        .order_by("academic_session__start_year")
    )

    assert snapshot1 == snapshot2
    assert len(snapshot1) == 2

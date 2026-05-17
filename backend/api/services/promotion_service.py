"""
PromotionService — end-of-year student year bump + history snapshot.

Eligibility rules:
  * Status must be ``Active`` (STATUS_CHOICES on StudentProfile).
  * Academic standing must not be in BLOCKED_STANDINGS (extended beyond the
    plan to cover WITHDRAWN/DEFERRED/GRADUATED — those students also must
    not be bumped).
  * Current year < programme duration. A 3-year diploma caps at year 3;
    a 4-year BSc caps at year 4. Programme durations come from
    ``Programme.duration_years`` (falls back to 3 if unresolvable).
  * Promotion is idempotent per Rule 8: running it twice does not double-
    bump, and ``StudentProgrammeYearHistory`` uses ``get_or_create``.
  * Email notifications are queued inside ``transaction.on_commit`` so the
    worker never reads uncommitted state and SMTP errors never roll back
    the promotion writes (Rule 3).
"""
from __future__ import annotations

from django.db import transaction
from django.db.models import Q

from api.models.academics import AcademicSession, CourseRegistration, Programme
from api.models.results import AcademicResult
from api.models.students import StudentProfile, StudentProgrammeYearHistory
from api.models.system import AttendanceRecord

from .automation_service import audit_system
from .academic_completion_service import AcademicCompletionService
from .base import BaseService
from .email_service import send_promotion_email_task

LEVEL_MAP = {1: 100, 2: 200, 3: 300, 4: 400}
BLOCKED_STANDINGS = [
    "BARRED_EXAM",
    "SUSPENDED",
    "WITHDRAWN",
    "DEFERRED",
    "GRADUATED",
]
FAILING_GRADES = ["E", "F"]


class PromotionService(BaseService):
    service_name = "PromotionService"

    def __init__(self):
        self.completion_service = AcademicCompletionService()

    def preview_promotion(self, academic_session_id: int) -> dict:
        session = AcademicSession.objects.get(id=academic_session_id)
        plan = self._promotion_plan(session)
        promotable = [row for row in plan if row["action"] == "promote"]
        return {
            "academic_session": session.label,
            "eligible_count": len(promotable),
            "skip_count": sum(1 for row in plan if row["action"] == "skip"),
            "students": [
                {
                    "student_id": row["student"].student_id,
                    "name": (
                        row["student"].user.get_full_name()
                        if row["student"].user_id
                        else row["student"].student_id
                    ),
                    "current_year": row["student"].current_programme_year,
                    "new_year": row["new_year"],
                    "new_level": row["new_level"],
                    "outcome": row.get("outcome", "PROMOTE"),
                    "carry_forward_course_codes": row.get("carry_forward_course_codes", []),
                }
                for row in promotable
            ],
            "skipped": [self._public_skip(row) for row in plan if row["action"] == "skip"],
        }

    def promote_students(self, academic_session_id: int) -> dict:
        session = AcademicSession.objects.get(id=academic_session_id)
        plan = self._promotion_plan(session)
        # Idempotence (Rule 8): a student already promoted in this session must
        # not be bumped again. The history table is the source of truth.
        promoted, skipped = [], []
        email_tasks: list[tuple[str, str, int]] = []

        with transaction.atomic():
            for row in plan:
                student = row["student"]
                if row["action"] == "standing":
                    self._apply_standing(student, row)
                    skipped.append(student.student_id)
                    continue
                if row["action"] != "promote":
                    skipped.append(student.student_id)
                    continue

                new_year = row["new_year"]
                new_level = row["new_level"]

                _, created = StudentProgrammeYearHistory.objects.get_or_create(
                    student=student,
                    academic_session=session,
                    defaults={"programme_year": new_year},
                )
                if not created:
                    skipped.append(student.student_id)
                    continue

                student.current_programme_year = new_year
                student.level = new_level
                update_fields = ["current_programme_year", "level"]
                if student.academic_standing == "REPEAT":
                    student.academic_standing = "GOOD_STANDING"
                    update_fields.append("academic_standing")
                student.save(update_fields=update_fields)
                self._mark_carried_forward(row)

                promoted.append(student.student_id)
                email = getattr(student.user, "email", "") if student.user_id else ""
                if email:
                    email_tasks.append(
                        (email, student.user.get_full_name() or student.student_id, new_level)
                    )

            for email, name, level in email_tasks:
                transaction.on_commit(
                    lambda e=email, n=name, l=level: self._queue_promotion_email(
                        e, n, l
                    )
                )

        self.log_info(
            f"Promotion for {session.label}: "
            f"{len(promoted)} promoted, {len(skipped)} skipped."
        )
        return {"promoted": promoted, "skipped": skipped}

    def preview_student_promotion(
        self, student: StudentProfile, academic_session_id: int
    ) -> dict:
        session = AcademicSession.objects.get(id=academic_session_id)
        return self._public_plan_row(self._student_plan_row(student, session))

    def promote_student(
        self, student: StudentProfile, academic_session_id: int
    ) -> dict:
        """Promote one student using the same rules as the batch service."""
        session = AcademicSession.objects.get(id=academic_session_id)
        email_task: tuple[str, str, int] | None = None

        with transaction.atomic():
            locked = (
                StudentProfile.objects
                .select_for_update()
                .select_related("user")
                .get(pk=student.pk)
            )
            row = self._student_plan_row(locked, session)
            if row["action"] == "standing":
                self._apply_standing(locked, row)
                row["student"] = locked
                return self._public_plan_row(row)
            if row["action"] != "promote":
                return self._public_plan_row(row)

            new_year = row["new_year"]
            new_level = row["new_level"]
            _, created = StudentProgrammeYearHistory.objects.get_or_create(
                student=locked,
                academic_session=session,
                defaults={"programme_year": new_year},
            )
            if not created:
                return self._public_plan_row({
                    "student": locked,
                    "action": "skip",
                    "reason": "already_promoted",
                })

            locked.current_programme_year = new_year
            locked.level = new_level
            update_fields = ["current_programme_year", "level"]
            if locked.academic_standing == "REPEAT":
                locked.academic_standing = "GOOD_STANDING"
                update_fields.append("academic_standing")
            locked.save(update_fields=update_fields)
            self._mark_carried_forward(row)

            email = getattr(locked.user, "email", "") if locked.user_id else ""
            if email:
                email_task = (
                    email,
                    locked.user.get_full_name() or locked.student_id,
                    new_level,
                )
            row["student"] = locked

        if email_task:
            email, name, level = email_task
            transaction.on_commit(
                lambda e=email, n=name, l=level: self._queue_promotion_email(e, n, l)
            )
        return self._public_plan_row(row)

    def bulk_promote_filtered(
        self,
        academic_session_id: int,
        from_level: int,
        to_level: int,
        department: str = "",
    ) -> dict:
        """Compatibility wrapper for /students/bulk-promote/ using canonical rules."""
        session = AcademicSession.objects.get(id=academic_session_id)
        qs = StudentProfile.objects.filter(level=from_level).select_related("user")
        if department:
            qs = qs.filter(department__iexact=department)

        promoted: list[str] = []
        skipped: list[dict] = []
        for student in qs.order_by("student_id"):
            row = self._student_plan_row(student, session)
            if row["action"] == "promote" and row.get("new_level") != to_level:
                row = {
                    "student": student,
                    "action": "skip",
                    "reason": "target_level_mismatch",
                    "current_level": student.level,
                    "requested_to_level": to_level,
                    "canonical_new_level": row.get("new_level"),
                }
            if row["action"] != "promote":
                skipped.append(self._public_skip(row))
                continue

            result = self.promote_student(student, academic_session_id)
            if result["action"] == "promote":
                promoted.append(student.student_id)
            else:
                skipped.append({
                    key: value
                    for key, value in result.items()
                    if key not in {"action", "current_year", "new_year", "new_level"}
                })
        return {
            "promoted": len(promoted),
            "promoted_students": promoted,
            "skipped": skipped,
        }

    def eligibility_result(self, row: dict) -> dict:
        eligible = row.get("action") == "promote"
        reason = row.get("reason", "")
        detail = self._reason_detail(row)
        checks = [
            {
                "label": "Canonical promotion rules",
                "passed": eligible,
                "detail": "Eligible for promotion." if eligible else detail,
            }
        ]
        return {
            "eligible": eligible,
            "reasons": [] if eligible else [detail],
            "checks": checks,
            "action": row.get("action"),
            "reason": reason,
            "recommended_standing": row.get("recommended_standing", ""),
        }

    def bulk_promote_all_eligible(
        self, academic_session_id: int, dry_run: bool = False
    ) -> dict:
        """Audit-logged bulk-promotion wrapper used by the AutomationSettings UI.

        Wraps the existing ``preview_promotion`` / ``promote_students`` so the
        admin gets a single endpoint that supports a dry-run and surfaces a
        per-student reason for each skip (``already_promoted`` vs ``level_cap``).
        Existing endpoints stay unchanged — this is purely additive.
        """
        session = AcademicSession.objects.get(id=academic_session_id)
        plan = [self._public_plan_row(row) for row in self._promotion_plan(session)]

        summary: dict = {
            "academic_session": session.label,
            "eligible_count": len(plan),
            "promote_count": sum(1 for p in plan if p["action"] == "promote"),
            "skip_count": sum(1 for p in plan if p["action"] == "skip"),
            "plan": plan,
            "dry_run": dry_run,
        }

        if dry_run:
            return summary

        result = self.promote_students(academic_session_id)
        summary["promoted"] = result["promoted"]
        summary["skipped"] = result["skipped"]

        audit_system(
            action="BULK_PROMOTION",
            task_name="bulk_promote_all_eligible",
            entity_name="academic_session",
            entity_id=str(session.id),
            details=(
                f"Promoted {len(result['promoted'])} student(s), "
                f"skipped {len(result['skipped'])} for {session.label}"
            ),
            new_value={
                "promoted": result["promoted"],
                "skipped": result["skipped"],
            },
        )
        return summary

    # ── helpers ─────────────────────────────────────────────────────────────

    def _get_eligible_students(self) -> list[StudentProfile]:
        duration_cache = self._programme_duration_cache()
        candidates = (
            StudentProfile.objects.filter(status="Active")
            .exclude(academic_standing__in=BLOCKED_STANDINGS)
            .select_related("user")
        )
        return [
            s
            for s in candidates
            if s.current_programme_year < self._duration_for(s, duration_cache)
        ]

    def _queue_promotion_email(self, email: str, name: str, level: int) -> None:
        try:
            send_promotion_email_task.delay(email, name, level)
        except Exception as exc:
            self.log_warning(
                f"Promotion email for {email} could not be queued: {exc}"
            )

    def _programme_duration_cache(self) -> dict[str, int]:
        cache: dict[str, int] = {}
        for programme in Programme.objects.only(
            "id", "name", "legacy_firestore_id", "duration_years"
        ):
            keys = [
                str(programme.id),
                (programme.legacy_firestore_id or "").strip(),
                (programme.name or "").strip().casefold(),
            ]
            for key in keys:
                if key:
                    cache[key] = programme.duration_years
        return cache

    def _duration_for(
        self, student: StudentProfile, duration_cache: dict[str, int]
    ) -> int:
        """
        Resolve the student's programme duration from the Firestore-era
        ``StudentProfile.program`` string. Seeded and imported data may store a
        Programme primary key, legacy id, or display name, so support all three.
        Default to 3 years (diploma) only when the value is unresolvable.
        """
        programme_str = (getattr(student, "program", "") or "").strip()
        for key in (programme_str, programme_str.casefold()):
            if key in duration_cache:
                return duration_cache[key]
        return 3

    def _promotion_plan(self, session: AcademicSession) -> list[dict]:
        duration_cache = self._programme_duration_cache()
        plan: list[dict] = []
        for student in self._get_eligible_students():
            plan.append(self._student_plan_row(student, session, duration_cache))
        return plan

    def _student_plan_row(
        self,
        student: StudentProfile,
        session: AcademicSession,
        duration_cache: dict[str, int] | None = None,
    ) -> dict:
        duration_cache = duration_cache or self._programme_duration_cache()
        if student.status != "Active":
            return {
                "student": student,
                "action": "skip",
                "reason": "inactive_status",
                "status": student.status,
            }
        if student.academic_standing in BLOCKED_STANDINGS:
            return {
                "student": student,
                "action": "skip",
                "reason": "blocked_standing",
                "recommended_standing": student.academic_standing,
            }

        if not self._attendance_recorded_for_session(student, session):
            return {
                "student": student,
                "action": "skip",
                "reason": "attendance_not_recorded",
            }

        attendance_blocker = self._attendance_blocker(student)
        if attendance_blocker:
            standing, reason = attendance_blocker
            return {
                "student": student,
                "action": "standing",
                "reason": reason,
                "recommended_standing": standing,
            }

        if student.current_programme_year >= self._duration_for(student, duration_cache):
            return {
                "student": student,
                "action": "skip",
                "reason": "level_cap",
            }

        new_year = student.current_programme_year + 1
        new_level = LEVEL_MAP.get(new_year)
        if new_level is None:
            return {
                "student": student,
                "action": "skip",
                "reason": "level_cap",
            }

        if StudentProgrammeYearHistory.objects.filter(
            student=student, academic_session=session
        ).exists():
            return {
                "student": student,
                "action": "skip",
                "reason": "already_promoted",
            }

        completion = self.completion_service.session_completion(student, session)
        if completion["missing_course_codes"]:
            return {
                "student": student,
                "action": "skip",
                "reason": "incomplete_results",
                "completion": completion,
            }

        had_main_failures = self._had_regular_failed_results(student, session)
        if had_main_failures and not session.resit_window_closed:
            return {
                "student": student,
                "action": "skip",
                "reason": "resit_window_open",
                "failed_course_codes": self._failed_course_codes(student, session, active_only=False),
            }

        live_failed_results = self._live_failed_results(student, session)
        live_failed_count = live_failed_results.count()
        outcome, reason = self._promotion_outcome(student, live_failed_count)
        if outcome in ("WITHDRAWN", "REPEAT"):
            return {
                "student": student,
                "action": "standing",
                "reason": reason,
                "recommended_standing": outcome,
                "live_failed_count": live_failed_count,
                "failed_course_codes": list(
                    live_failed_results.values_list("course_code", flat=True)
                ),
            }

        row = {
            "student": student,
            "action": "promote",
            "outcome": outcome,
            "current_level": student.level,
            "current_year": student.current_programme_year,
            "new_year": new_year,
            "new_level": new_level,
        }
        if outcome == "PROMOTE_WITH_CARRY_FORWARD":
            row["carry_forward_result_ids"] = list(
                live_failed_results.values_list("id", flat=True)
            )
            row["carry_forward_course_codes"] = list(
                live_failed_results.values_list("course_code", flat=True)
            )
        return row

    def _attendance_blocker(self, student: StudentProfile) -> tuple[str, str] | None:
        if int(student.attendance_days_missed or 0) >= 21:
            return "BARRED_EXAM", "attendance_barred"
        return None

    def _attendance_recorded_for_session(
        self, student: StudentProfile, session: AcademicSession
    ) -> bool:
        if session.bypass_attendance_check:
            return True
        semester_numbers = [
            str(number)
            for number in session.semesters.values_list("semester_number", flat=True)
            if number
        ]
        return AttendanceRecord.objects.filter(
            student=student,
            offering__year=session.start_year,
            offering__semester__in=semester_numbers,
            offering__semester_type__in=["REGULAR", "RESIT"],
        ).exists()

    def _promotion_outcome(
        self, student: StudentProfile, live_failed_count: int
    ) -> tuple[str, str]:
        cgpa = float(student.cgpa or 0)
        if cgpa <= 1.0:
            return "WITHDRAWN", "withdrawal_rule"
        if live_failed_count >= 4:
            return "WITHDRAWN", "withdrawal_rule"
        if int(student.repeat_count or 0) >= 1 and (
            cgpa < 1.5 or live_failed_count == 3
        ):
            return "WITHDRAWN", "second_repeat_withdrawal"
        if cgpa < 1.5:
            return "REPEAT", "repeat_rule"
        if live_failed_count == 3:
            return "REPEAT", "repeat_rule"
        if live_failed_count == 0:
            return "PROMOTE", ""
        return "PROMOTE_WITH_CARRY_FORWARD", "carry_forward"

    def _public_plan_row(self, row: dict) -> dict:
        out = {
            key: value
            for key, value in row.items()
            if key not in {"student"}
        }
        out["student_id"] = row["student"].student_id
        return out

    def _reason_detail(self, row: dict) -> str:
        reason = row.get("reason")
        details = {
            "inactive_status": f"Student status is {row.get('status')}; only Active students can be promoted.",
            "blocked_standing": f"Academic standing is {row.get('recommended_standing')}; promotion is blocked.",
            "deferred_status": "Student is deferred and must rejoin before promotion.",
            "attendance_not_recorded": "Attendance not yet recorded for this student. A tutor must submit attendance before promotion can be evaluated.",
            "attendance_barred": "Student missed 21 or more attendance days and is barred from exams.",
            "withdrawal_rule": "Student meets withdrawal criteria based on CGPA or failed courses.",
            "second_repeat_withdrawal": "Student meets second-repeat withdrawal criteria.",
            "repeat_rule": "Student meets repeat criteria based on CGPA or failed courses.",
            "level_cap": "Student is already at the programme duration cap.",
            "already_promoted": "Student was already promoted for this academic session.",
            "incomplete_results": "Student has registered courses without active published results.",
            "failed_results": "Student has failed published results in this academic session.",
            "resit_window_open": "Student has failed main-exam results; promotion waits until the session resit window is closed.",
            "carry_forward": "Student is eligible for promotion with referred courses carried forward.",
            "target_level_mismatch": "Requested target level does not match the canonical next level.",
        }
        return details.get(reason, "Student is not eligible for promotion.")

    def _session_result_tokens(self, session: AcademicSession) -> list[str]:
        semester_numbers = list(
            session.semesters.values_list("semester_number", flat=True)
        )
        if not semester_numbers:
            semester_numbers = [1, 2]
        tokens: list[str] = []
        for semester_number in sorted({int(s) for s in semester_numbers if s}):
            base = f"{session.start_year}_{session.start_year + 1}_{semester_number}"
            tokens.append(base)
            tokens.append(f"{base}_RESIT")
        return tokens

    def _failed_filter(self) -> Q:
        return (
            Q(score__lt=50)
            | Q(grade__in=FAILING_GRADES)
            | Q(grade_letter__in=FAILING_GRADES)
        )

    def _live_failed_results(self, student: StudentProfile, session: AcademicSession):
        return (
            AcademicResult.objects.filter(
                student=student,
                status="PUBLISHED",
                is_active_for_gpa=True,
                semester_id__in=self._session_result_tokens(session),
            )
            .filter(self._failed_filter())
            .order_by("course_code", "id")
        )

    def _had_regular_failed_results(
        self, student: StudentProfile, session: AcademicSession
    ) -> bool:
        regular_tokens = [
            token for token in self._session_result_tokens(session)
            if not token.endswith("_RESIT")
        ]
        return (
            AcademicResult.objects.filter(
                student=student,
                status="PUBLISHED",
                semester_id__in=regular_tokens,
            )
            .exclude(registration_type__in=["TRAIL", "RESIT"])
            .filter(self._failed_filter())
            .exists()
        )

    def _failed_course_codes(
        self, student: StudentProfile, session: AcademicSession, *, active_only: bool = True
    ) -> list[str]:
        qs = AcademicResult.objects.filter(
            student=student,
            status="PUBLISHED",
            semester_id__in=self._session_result_tokens(session),
        )
        if active_only:
            qs = qs.filter(is_active_for_gpa=True)
        return sorted(
            qs.filter(self._failed_filter())
            .values_list("course_code", flat=True)
            .distinct()
        )

    def _mark_carried_forward(self, row: dict) -> None:
        result_ids = row.get("carry_forward_result_ids") or []
        if not result_ids:
            return
        AcademicResult.objects.filter(pk__in=result_ids).update(is_carried_forward=True)

    def _apply_standing(self, student: StudentProfile, row: dict) -> None:
        standing = row.get("recommended_standing")
        if standing not in {"BARRED_EXAM", "REPEAT", "WITHDRAWN"}:
            return
        update_fields = ["academic_standing"]
        if standing == "REPEAT" and student.academic_standing != "REPEAT":
            student.repeat_count = int(student.repeat_count or 0) + 1
            update_fields.append("repeat_count")
        student.academic_standing = standing
        student.save(update_fields=update_fields)

    def _public_skip(self, row: dict) -> dict:
        data = self._public_plan_row(row)
        return {
            key: value
            for key, value in data.items()
            if key not in {"action", "current_year", "new_year", "new_level"}
        }

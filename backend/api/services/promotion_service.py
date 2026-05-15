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

from .automation_service import audit_system
from .academic_completion_service import AcademicCompletionService
from .base import BaseService
from .email_service import send_promotion_email_task

LEVEL_MAP = {1: 100, 2: 200, 3: 300, 4: 400}
BLOCKED_STANDINGS = [
    "BARRED_EXAM",
    "REPEAT",
    "SUSPENDED",
    "WITHDRAWN",
    "DEFERRED",
    "GRADUATED",
]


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
                student.save(update_fields=["current_programme_year", "level"])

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
            locked.save(update_fields=["current_programme_year", "level"])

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

        early_blocker = self._early_academic_blocker(student)
        if early_blocker:
            standing, reason = early_blocker
            return {
                "student": student,
                "action": "skip",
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
        failed_course_codes = self._failed_course_codes(student, session)
        if failed_course_codes:
            return {
                "student": student,
                "action": "skip",
                "reason": "failed_results",
                "failed_course_codes": failed_course_codes,
            }

        derived = self._derived_academic_blocker(student)
        if derived:
            standing, reason = derived
            return {
                "student": student,
                "action": "skip",
                "reason": reason,
                "recommended_standing": standing,
            }

        return {
            "student": student,
            "action": "promote",
            "current_level": student.level,
            "current_year": student.current_programme_year,
            "new_year": new_year,
            "new_level": new_level,
        }

    def _early_academic_blocker(self, student: StudentProfile) -> tuple[str, str] | None:
        if student.is_deferred:
            return "DEFERRED", "deferred_status"
        if int(student.attendance_days_missed or 0) >= 21:
            return "BARRED_EXAM", "attendance_barred"
        return None

    def _derived_academic_blocker(self, student: StudentProfile) -> tuple[str, str] | None:
        failed_count = int(student.failed_courses_count or 0)
        cgpa = float(student.cgpa or 0)
        if cgpa <= 1.0 or failed_count > 3:
            return "WITHDRAWN", "withdrawal_rule"
        if int(student.repeat_count or 0) >= 1 and (cgpa < 1.5 or failed_count == 3):
            return "WITHDRAWN", "second_repeat_withdrawal"
        if cgpa < 1.5 or failed_count == 3:
            return "REPEAT", "repeat_rule"
        return None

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
            "attendance_barred": "Student missed 21 or more attendance days and is barred from exams.",
            "withdrawal_rule": "Student meets withdrawal criteria based on CGPA or failed courses.",
            "second_repeat_withdrawal": "Student meets second-repeat withdrawal criteria.",
            "repeat_rule": "Student meets repeat criteria based on CGPA or failed courses.",
            "level_cap": "Student is already at the programme duration cap.",
            "already_promoted": "Student was already promoted for this academic session.",
            "incomplete_results": "Student has registered courses without active published results.",
            "failed_results": "Student has failed published results in this academic session.",
            "target_level_mismatch": "Requested target level does not match the canonical next level.",
        }
        return details.get(reason, "Student is not eligible for promotion.")

    def _failed_course_codes(
        self, student: StudentProfile, session: AcademicSession
    ) -> list[str]:
        registered_codes = set(
            CourseRegistration.objects.filter(
                student=student,
                offering__year=session.start_year,
            ).values_list("offering__course__code", flat=True)
        )
        if not registered_codes:
            return []
        return sorted(
            AcademicResult.objects.filter(
                student=student,
                course_code__in=registered_codes,
                status="PUBLISHED",
                is_active_for_gpa=True,
            )
            .filter(Q(grade_letter="E") | Q(score__lt=50))
            .values_list("course_code", flat=True)
            .distinct()
        )

    def _public_skip(self, row: dict) -> dict:
        data = self._public_plan_row(row)
        return {
            key: value
            for key, value in data.items()
            if key not in {"action", "current_year", "new_year", "new_level"}
        }

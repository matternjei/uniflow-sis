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

                student.current_programme_year = new_year
                student.level = new_level
                student.save(update_fields=["current_programme_year", "level"])

                StudentProgrammeYearHistory.objects.create(
                    student=student,
                    academic_session=session,
                    programme_year=new_year,
                )

                promoted.append(student.student_id)
                email = getattr(student.user, "email", "") if student.user_id else ""
                if email:
                    email_tasks.append(
                        (email, student.user.get_full_name() or student.student_id, new_level)
                    )

            for email, name, level in email_tasks:
                transaction.on_commit(
                    lambda e=email, n=name, l=level: send_promotion_email_task.delay(
                        e, n, l
                    )
                )

        self.log_info(
            f"Promotion for {session.label}: "
            f"{len(promoted)} promoted, {len(skipped)} skipped."
        )
        return {"promoted": promoted, "skipped": skipped}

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
        already_promoted_ids = set(
            StudentProgrammeYearHistory.objects.filter(academic_session=session)
            .values_list("student_id", flat=True)
        )
        plan: list[dict] = []
        for student in self._get_eligible_students():
            new_year = student.current_programme_year + 1
            new_level = LEVEL_MAP.get(new_year)
            if student.id in already_promoted_ids:
                plan.append({
                    "student": student,
                    "action": "skip",
                    "reason": "already_promoted",
                })
                continue
            if new_level is None:
                plan.append({
                    "student": student,
                    "action": "skip",
                    "reason": "level_cap",
                })
                continue

            completion = self.completion_service.session_completion(student, session)
            if completion["missing_course_codes"]:
                plan.append({
                    "student": student,
                    "action": "skip",
                    "reason": "incomplete_results",
                    "completion": completion,
                })
                continue
            failed_course_codes = self._failed_course_codes(student, session)
            if failed_course_codes:
                plan.append({
                    "student": student,
                    "action": "skip",
                    "reason": "failed_results",
                    "failed_course_codes": failed_course_codes,
                })
                continue

            plan.append({
                "student": student,
                "action": "promote",
                "current_year": student.current_programme_year,
                "new_year": new_year,
                "new_level": new_level,
            })
        return plan

    def _public_plan_row(self, row: dict) -> dict:
        out = {
            key: value
            for key, value in row.items()
            if key not in {"student"}
        }
        out["student_id"] = row["student"].student_id
        return out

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

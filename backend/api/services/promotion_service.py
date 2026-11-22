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

from api.models.academics import AcademicSession, CourseRegistration, Programme, ProgrammeCourse
from api.models.governance import ClearanceRecord, GraduationRecord, Hold
from api.models.results import AcademicResult
from api.models.students import StudentProfile, StudentProgrammeYearHistory
from api.models.system import AttendanceRecord

from .automation_service import audit_system
from .academic_completion_service import AcademicCompletionService
from .base import BaseService
from .email_service import send_promotion_email_task
from .result_service import ResultService
from .promotion_rules import (
    get_resolved_promotion_rules,
    get_resolved_promotion_rules_with_sources,
    resolve_programme_for_student,
)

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

    def preview_promotion(self, academic_session_id: int, students=None) -> dict:
        session = AcademicSession.objects.get(id=academic_session_id)
        plan = self._promotion_plan(session, students=students)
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

    def promote_students(self, academic_session_id: int, students=None) -> dict:
        session = AcademicSession.objects.get(id=academic_session_id)
        plan = self._promotion_plan(session, students=students)
        # Idempotence (Rule 8): a student already promoted in this session must
        # not be bumped again. The history table is the source of truth.
        promoted, skipped = [], []
        email_tasks: list[tuple[str, str, int]] = []

        with transaction.atomic():
            locked = {student.pk: student for student in ResultService.lock_students(
                pks=[row['student'].pk for row in plan if row['action'] in ('promote', 'standing')])}
            duration_cache = self._programme_duration_cache()
            for row in plan:
                student = row["student"]
                if row['action'] in ('promote', 'standing'):
                    if student.pk not in locked:
                        skipped.append(student.student_id)
                        continue
                    student = locked[student.pk]
                    row = self._student_plan_row(student, session, duration_cache)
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
                    defaults={"programme_year": student.current_programme_year},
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

    def card_statuses(
        self,
        academic_session_id: int,
        students,
        *,
        can_promote_execute: bool = True,
        can_graduate_execute: bool = True,
        can_demote_year: bool = False,
    ) -> list[dict]:
        session = AcademicSession.objects.get(id=academic_session_id)
        duration_cache = self._programme_duration_cache()
        return [
            self.card_status(
                student,
                session,
                duration_cache,
                can_promote_execute=can_promote_execute,
                can_graduate_execute=can_graduate_execute,
                can_demote_year=can_demote_year,
            )
            for student in students
        ]

    def card_status(
        self,
        student: StudentProfile,
        session: AcademicSession,
        duration_cache: dict[str, int] | None = None,
        *,
        can_promote_execute: bool = True,
        can_graduate_execute: bool = True,
        can_demote_year: bool = False,
    ) -> dict:
        duration_cache = duration_cache or self._programme_duration_cache()
        programme = resolve_programme_for_student(student)
        programme_duration = self._duration_for(student, duration_cache)
        rule_bundle = get_resolved_promotion_rules_with_sources(programme, session)
        rule_sources = rule_bundle["sources"]
        final_year = student.current_programme_year >= programme_duration
        plan_row = self._student_plan_row(student, session, duration_cache)
        promotion_result = self.eligibility_result(plan_row)
        graduation_result = self.graduation_eligibility_result(
            student, session, programme_duration, rule_bundle
        )
        demotion_result = self.demotion_eligibility_result(student, can_demote_year=can_demote_year)

        promotion_eligible = bool(promotion_result["eligible"] and not final_year)
        graduation_eligible = bool(graduation_result["eligible"])
        can_promote = promotion_eligible and can_promote_execute
        can_graduate = graduation_eligible and can_graduate_execute
        can_set_repeat = student.status != "Alumni" and student.academic_standing != "GRADUATED"

        if graduation_eligible:
            primary_action = "GRADUATE"
            status_label = "Ready for Graduation"
            reason = "All graduation checks passed."
            checks = graduation_result["checks"]
            blockers: list[str] = []
        elif final_year:
            primary_action = "BLOCKED"
            status_label = "Graduation Unavailable"
            checks = graduation_result["checks"]
            blockers = [check["detail"] for check in checks if not check["passed"] and check.get("detail")]
            reason = blockers[0] if blockers else "Graduation requirements are not complete."
        elif promotion_eligible:
            primary_action = plan_row.get("outcome") or "PROMOTE"
            status_label = (
                "Promotion with Carry-Forward"
                if primary_action == "PROMOTE_WITH_CARRY_FORWARD"
                else "Ready for Promotion"
            )
            reason = self._reason_detail(plan_row) if plan_row.get("reason") else "All promotion checks passed."
            checks = promotion_result["checks"]
            blockers = []
        else:
            primary_action = (
                plan_row.get("recommended_standing")
                if plan_row.get("action") == "standing"
                else "BLOCKED"
            )
            status_label = self._status_label(primary_action)
            checks = promotion_result["checks"]
            blockers = [check["detail"] for check in checks if not check["passed"] and check.get("detail")]
            reason = blockers[0] if blockers else self._reason_detail(plan_row)

        return {
            "student_id": student.student_id,
            "student_pk": student.pk,
            "name": student.user.get_full_name() or student.student_id,
            "department": student.department,
            "program": student.program,
            "status": student.status,
            "academic_standing": student.academic_standing,
            "current_year": student.current_programme_year,
            "current_level": student.level,
            "programme_duration_years": programme_duration,
            "programme_name": programme.name if programme else student.program,
            "academic_session_id": session.id,
            "academic_session_label": session.label,
            "primary_action": primary_action,
            "status_label": status_label,
            "reason": reason,
            "blockers": blockers,
            "checks": checks,
            "actions": {
                "can_promote": can_promote,
                "can_graduate": can_graduate,
                "can_set_repeat": can_set_repeat,
                "can_demote_year": demotion_result["eligible"],
                "promote_label": f"Promote to Level {LEVEL_MAP.get(student.current_programme_year + 1, '')}".strip(),
                "graduate_label": "Graduate Student",
                "set_repeat_label": "Set Repeat",
                "demote_year_label": (
                    f"Demote to Year {student.current_programme_year - 1}"
                    if student.current_programme_year > 1
                    else "Demote Year"
                ),
                "promote_reason": (
                    ""
                    if can_promote
                    else "Only Admin can execute individual promotion."
                    if promotion_eligible and not can_promote_execute
                    else promotion_result["reasons"][0]
                    if promotion_result["reasons"]
                    else ""
                ),
                "graduate_reason": (
                    ""
                    if can_graduate
                    else "You do not have permission to graduate this student."
                    if graduation_eligible and not can_graduate_execute
                    else graduation_result["reasons"][0]
                    if graduation_result["reasons"]
                    else ""
                ),
                "demote_year_reason": "" if demotion_result["eligible"] else demotion_result["reasons"][0],
            },
            "carry_forward_course_codes": plan_row.get("carry_forward_course_codes", []),
            "failed_course_codes": plan_row.get("failed_course_codes", []),
            "rule_sources": rule_sources,
        }

    def promote_student(
        self, student: StudentProfile, academic_session_id: int, *,
        duration_cache: dict[str, int] | None = None,
    ) -> dict:
        """Promote one student using the same rules as the batch service."""
        session = AcademicSession.objects.get(id=academic_session_id)
        email_task: tuple[str, str, int] | None = None

        with transaction.atomic():
            locked = (
                StudentProfile.objects
                .select_for_update(of=('self',))
                .select_related("user")
                .get(pk=student.pk)
            )
            row = self._student_plan_row(locked, session, duration_cache)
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
                defaults={"programme_year": locked.current_programme_year},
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

    @transaction.atomic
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
        candidates = list(qs.order_by('student_id'))
        locked = {student.pk: student for student in ResultService.lock_students(pks=[s.pk for s in candidates])}
        duration_cache = self._programme_duration_cache()
        for candidate in candidates:
            if candidate.pk not in locked:
                continue
            student = locked[candidate.pk]
            row = self._student_plan_row(student, session, duration_cache)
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

            result = self.promote_student(student, academic_session_id, duration_cache=duration_cache)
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
        checks = self._promotion_checks(row, eligible, detail)
        return {
            "eligible": eligible,
            "reasons": [] if eligible else [detail],
            "checks": checks,
            "action": row.get("action"),
            "reason": reason,
            "recommended_standing": row.get("recommended_standing", ""),
        }

    def graduation_eligibility_result(
        self,
        student: StudentProfile,
        session: AcademicSession,
        programme_duration: int | None = None,
        rule_bundle: dict | None = None,
    ) -> dict:
        programme = resolve_programme_for_student(student)
        programme_duration = programme_duration or self._duration_for(student, self._programme_duration_cache())
        rule_bundle = rule_bundle or get_resolved_promotion_rules_with_sources(programme, session)
        rules = rule_bundle["values"]
        sources = rule_bundle["sources"]
        min_cgpa = float(rules["cgpa_graduation"])
        unresolved_courses = self._graduation_course_gaps(student)
        carry_forward_courses = self._carried_forward_course_labels(student)
        missing_registration_courses = self._missing_programme_registration_codes(student, programme)
        has_holds = Hold.objects.filter(student=student, is_active=True).exists()
        clearance = ClearanceRecord.objects.filter(student=student).first()
        already_graduated = (
            student.status == "Alumni"
            or student.academic_standing == "GRADUATED"
            or GraduationRecord.objects.filter(student=student).exists()
        )
        programme_complete = student.current_programme_year >= programme_duration
        cgpa = float(student.cgpa or 0)
        cgpa_source = self._source_label(sources.get("cgpa_graduation"))
        checks = [
            self._check(
                "Student record",
                not already_graduated,
                "Student is already graduated." if already_graduated else "Student is not already graduated.",
                "already_graduated",
            ),
            self._check(
                "Programme duration",
                programme_complete,
                (
                    f"Completed {student.current_programme_year}/{programme_duration} programme year(s)."
                    if programme_complete
                    else f"Student has completed {student.current_programme_year}/{programme_duration} programme year(s)."
                ),
                "programme_duration",
            ),
            self._check(
                "Course registration",
                not missing_registration_courses,
                (
                    "Required courses are registered."
                    if not missing_registration_courses
                    else f"Required courses not registered: {', '.join(missing_registration_courses)}."
                ),
                "missing_registration",
                {"course_codes": missing_registration_courses},
            ),
            self._check(
                "Published results",
                not unresolved_courses,
                (
                    "All registered courses have active published passing results."
                    if not unresolved_courses
                    else f"Registered courses without active published passing results: {', '.join(unresolved_courses)}."
                ),
                "unresolved_results",
                {"course_codes": unresolved_courses},
            ),
            self._check(
                "Carry-forward courses",
                not carry_forward_courses,
                (
                    "No uncleared carry-forward courses."
                    if not carry_forward_courses
                    else f"Uncleared carry-forward courses: {', '.join(carry_forward_courses)}."
                ),
                "carry_forward",
                {"course_codes": carry_forward_courses},
            ),
            self._check(
                "Graduation CGPA",
                cgpa >= min_cgpa,
                (
                    f"Student CGPA ({self._format_decimal(cgpa)}) meets the graduation minimum "
                    f"({self._format_decimal(min_cgpa)}, {cgpa_source})."
                    if cgpa >= min_cgpa
                    else f"Student CGPA ({self._format_decimal(cgpa)}) is below the graduation minimum "
                    f"({self._format_decimal(min_cgpa)}, {cgpa_source})."
                ),
                "cgpa_graduation",
                {"value": cgpa, "threshold": min_cgpa, "source": sources.get("cgpa_graduation")},
            ),
            self._check(
                "Clearance",
                bool(clearance and clearance.is_fully_cleared),
                (
                    "Student is fully cleared."
                    if clearance and clearance.is_fully_cleared
                    else "Student clearance is not complete."
                ),
                "clearance",
            ),
            self._check(
                "Holds",
                not has_holds,
                "No active holds." if not has_holds else "Student has active holds.",
                "holds",
            ),
        ]
        eligible = all(check["passed"] for check in checks)
        return {
            "eligible": eligible,
            "reasons": [check["detail"] for check in checks if not check["passed"]],
            "checks": checks,
            "unresolved_courses": unresolved_courses,
            "carry_forward_courses": carry_forward_courses,
            "missing_registration_courses": missing_registration_courses,
        }

    def demotion_eligibility_result(self, student: StudentProfile, *, can_demote_year: bool) -> dict:
        checks = [
            self._check(
                "Permission",
                can_demote_year,
                "User can demote programme year." if can_demote_year else "Only Admin can demote programme year.",
                "permission",
            ),
            self._check(
                "Student record",
                student.status != "Alumni" and student.academic_standing != "GRADUATED",
                "Student can be considered for demotion." if student.status != "Alumni" and student.academic_standing != "GRADUATED" else "Graduated alumni cannot be demoted.",
                "alumni",
            ),
            self._check(
                "Programme year",
                student.current_programme_year > 1,
                (
                    f"Student can be demoted to year {student.current_programme_year - 1}."
                    if student.current_programme_year > 1
                    else "Cannot demote below year 1."
                ),
                "year_floor",
            ),
        ]
        eligible = all(check["passed"] for check in checks)
        return {
            "eligible": eligible,
            "reasons": [check["detail"] for check in checks if not check["passed"]],
            "checks": checks,
        }

    def bulk_promote_all_eligible(
        self, academic_session_id: int, dry_run: bool = False, students=None
    ) -> dict:
        """Audit-logged bulk-promotion wrapper used by the AutomationSettings UI.

        Wraps the existing ``preview_promotion`` / ``promote_students`` so the
        admin gets a single endpoint that supports a dry-run and surfaces a
        per-student reason for each skip (``already_promoted`` vs ``level_cap``).
        Existing endpoints stay unchanged — this is purely additive.
        """
        session = AcademicSession.objects.get(id=academic_session_id)
        plan = [
            self._public_plan_row(row)
            for row in self._promotion_plan(session, students=students)
        ]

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

        result = self.promote_students(academic_session_id, students=students)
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

    def _get_eligible_students(self, students=None) -> list[StudentProfile]:
        duration_cache = self._programme_duration_cache()
        base_qs = students if students is not None else StudentProfile.objects.all()
        candidates = (
            base_qs.filter(status="Active")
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

    def _promotion_plan(self, session: AcademicSession, students=None) -> list[dict]:
        duration_cache = self._programme_duration_cache()
        plan: list[dict] = []
        for student in self._get_eligible_students(students=students):
            plan.append(self._student_plan_row(student, session, duration_cache))
        return plan

    def _student_plan_row(
        self,
        student: StudentProfile,
        session: AcademicSession,
        duration_cache: dict[str, int] | None = None,
    ) -> dict:
        if duration_cache is None:
            duration_cache = self._programme_duration_cache()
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

        programme = resolve_programme_for_student(student)
        rules = get_resolved_promotion_rules(programme, session)

        attendance_blocker = self._attendance_blocker(student, rules)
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

        level_completion = self._programme_level_completion(student, programme)
        if level_completion and (
            level_completion["missing_registration_courses"]
            or level_completion["unresolved_result_courses"]
        ):
            return {
                "student": student,
                "action": "skip",
                "reason": "incomplete_level",
                "level_completion": level_completion,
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
        outcome, reason = self._promotion_outcome(student, live_failed_count, rules)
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

    def _attendance_blocker(self, student: StudentProfile, rules: dict) -> tuple[str, str] | None:
        if int(student.attendance_days_missed or 0) >= int(rules["attendance_days_limit"]):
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
        self, student: StudentProfile, live_failed_count: int, rules: dict
    ) -> tuple[str, str]:
        cgpa = float(student.cgpa or 0)
        cgpa_withdrawal = float(rules["cgpa_withdrawal"])
        cgpa_repeat = float(rules["cgpa_repeat"])
        cgpa_promotion = float(rules["cgpa_promotion"])
        failed_courses_repeat = int(rules["failed_courses_repeat"])
        failed_courses_withdrawal = int(rules["failed_courses_withdrawal"])
        carry_forward_limit = int(rules["carry_forward_limit"])

        if cgpa <= cgpa_withdrawal:
            return "WITHDRAWN", "withdrawal_rule"
        if live_failed_count > failed_courses_withdrawal:
            return "WITHDRAWN", "withdrawal_rule"
        if int(student.repeat_count or 0) >= 1 and (
            cgpa < cgpa_repeat or live_failed_count == failed_courses_repeat
        ):
            return "WITHDRAWN", "second_repeat_withdrawal"
        if cgpa < cgpa_repeat:
            return "REPEAT", "repeat_rule"
        if live_failed_count == failed_courses_repeat:
            return "REPEAT", "repeat_rule"
        if live_failed_count == 0:
            return "PROMOTE", ""
        if cgpa < cgpa_promotion:
            return "REPEAT", "repeat_rule"
        if live_failed_count > carry_forward_limit:
            return "REPEAT", "repeat_rule"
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
            "attendance_barred": "Student missed the configured attendance limit and is barred from exams.",
            "withdrawal_rule": "Student meets withdrawal criteria based on CGPA or failed courses.",
            "second_repeat_withdrawal": "Student meets second-repeat withdrawal criteria.",
            "repeat_rule": "Student meets repeat criteria based on CGPA or failed courses.",
            "level_cap": "Student is already at the programme duration cap.",
            "already_promoted": "Student was already promoted for this academic session.",
            "incomplete_level": "Student has not completed all required courses for the current programme level.",
            "incomplete_results": "Student has registered courses without active published results.",
            "failed_results": "Student has failed published results in this academic session.",
            "resit_window_open": "Student has failed main-exam results; promotion waits until the session resit window is closed.",
            "carry_forward": "Student is eligible for promotion with referred courses carried forward.",
            "target_level_mismatch": "Requested target level does not match the canonical next level.",
        }
        return details.get(reason, "Student is not eligible for promotion.")

    def _promotion_checks(self, row: dict, eligible: bool, detail: str) -> list[dict]:
        checks = []
        reason = row.get("reason")
        if reason == "incomplete_results" and row.get("completion"):
            missing = row["completion"].get("missing_course_codes", [])
            checks.append(self._check(
                "Published results",
                False,
                f"Registered courses without active published results: {', '.join(missing)}.",
                "incomplete_results",
                row.get("completion"),
            ))
        elif reason == "incomplete_level" and row.get("level_completion"):
            level_completion = row["level_completion"]
            missing = level_completion.get("missing_registration_courses", [])
            unresolved = level_completion.get("unresolved_result_courses", [])
            if missing:
                checks.append(self._check(
                    "Current level registration",
                    False,
                    f"Required level {level_completion['level']} courses not registered: {', '.join(missing)}.",
                    "missing_level_registration",
                    level_completion,
                ))
            if unresolved:
                checks.append(self._check(
                    "Current level results",
                    False,
                    f"Required level {level_completion['level']} courses without active published passing results: {', '.join(unresolved)}.",
                    "missing_level_results",
                    level_completion,
                ))
        elif reason == "resit_window_open":
            checks.append(self._check(
                "Resit window",
                False,
                detail,
                "resit_window_open",
                {"course_codes": row.get("failed_course_codes", [])},
            ))
        elif reason:
            checks.append(self._check("Promotion eligibility", eligible, detail, reason))
        else:
            checks.append(self._check("Promotion eligibility", True, "All promotion checks passed.", "eligible"))

        if row.get("action") == "promote" and row.get("outcome") == "PROMOTE_WITH_CARRY_FORWARD":
            checks.append(self._check(
                "Carry-forward courses",
                True,
                f"Promotion is available with referred courses carried forward: {', '.join(row.get('carry_forward_course_codes', []))}.",
                "carry_forward",
                {"course_codes": row.get("carry_forward_course_codes", [])},
            ))
        return checks

    def _check(self, label: str, passed: bool, detail: str, code: str, meta: dict | None = None) -> dict:
        out = {"label": label, "passed": bool(passed), "detail": detail, "code": code}
        if meta is not None:
            out["meta"] = meta
        return out

    def _status_label(self, action: str) -> str:
        return {
            "REPEAT": "Repeat Required",
            "WITHDRAWN": "Withdrawal Required",
            "BARRED_EXAM": "Barred from Exams",
            "DEFERRED": "Deferred",
            "BLOCKED": "Action Unavailable",
        }.get(action, "Action Unavailable")

    def _format_decimal(self, value) -> str:
        text = f"{float(value):.2f}".rstrip("0").rstrip(".")
        return text if "." in text else f"{text}.0"

    def _source_label(self, source: dict | None) -> str:
        if not source:
            return "inherited rule"
        scope = source.get("scope")
        if scope == "SESSION":
            return "session override"
        if scope == "PROGRAMME":
            return "programme override"
        if scope == "SYSTEM":
            return "system default"
        if scope == "PROGRAMME_FIELD":
            return "programme graduation minimum"
        return "built-in default"

    def _is_passing_result(self, result: AcademicResult | None) -> bool:
        if result is None or result.score is None:
            return False
        if float(result.score) < 50:
            return False
        return result.grade not in FAILING_GRADES and result.grade_letter not in FAILING_GRADES

    def _course_label(self, course) -> str:
        if not course:
            return "Unknown course"
        title = getattr(course, "title", "")
        code = getattr(course, "code", "")
        return f"{code} - {title}" if title else code

    def _programme_level_completion(self, student: StudentProfile, programme: Programme | None) -> dict | None:
        if programme is None:
            return None
        level = LEVEL_MAP.get(student.current_programme_year)
        if level is None:
            return None

        required_codes = sorted({
            code
            for code in (
                ProgrammeCourse.objects
                .filter(programme=programme, level_id=level, is_compulsory=True)
                .values_list("course__code", flat=True)
            )
            if code
        })
        if not required_codes:
            return None

        required_by_key = {code.strip().casefold(): code for code in required_codes}
        registered_keys = set(
            CourseRegistration.objects
            .filter(student=student, offering__course__code__in=required_codes)
            .values_list("offering__course__code", flat=True)
        )
        registered_keys = {
            (code or "").strip().casefold()
            for code in registered_keys
            if code
        }

        passed_keys = set()
        for result in (
            AcademicResult.objects
            .filter(student=student, course_code__in=required_codes, status="PUBLISHED", is_active_for_gpa=True)
            .order_by("course_code", "-published_at", "-updated_at", "-id")
        ):
            code = (result.course_code or "").strip().casefold()
            if code and code not in passed_keys and self._is_passing_result(result):
                passed_keys.add(code)

        missing_registration = [
            required_by_key[key]
            for key in sorted(set(required_by_key) - registered_keys, key=lambda value: required_by_key[value])
        ]
        unresolved_results = [
            required_by_key[key]
            for key in sorted(registered_keys & set(required_by_key) - passed_keys, key=lambda value: required_by_key[value])
        ]
        return {
            "level": level,
            "required_course_codes": required_codes,
            "missing_registration_courses": missing_registration,
            "unresolved_result_courses": unresolved_results,
            "is_complete": not missing_registration and not unresolved_results,
        }

    def _graduation_course_gaps(self, student: StudentProfile) -> list[str]:
        registrations = (
            CourseRegistration.objects
            .filter(student=student)
            .select_related("offering__course")
            .order_by("offering__year", "offering__semester", "offering__course__code")
        )
        results_by_code = {}
        for result in (
            AcademicResult.objects
            .filter(student=student, status="PUBLISHED", is_active_for_gpa=True)
            .order_by("course_code", "-published_at", "-updated_at", "-id")
        ):
            code = (result.course_code or "").strip().casefold()
            if code and code not in results_by_code:
                results_by_code[code] = result

        unresolved = []
        seen = set()
        for registration in registrations:
            course = getattr(registration.offering, "course", None)
            code = (getattr(course, "code", "") or "").strip()
            key = code.casefold()
            if not key or key in seen:
                continue
            seen.add(key)
            result = results_by_code.get(key)
            if not self._is_passing_result(result):
                unresolved.append(code)
        return unresolved

    def _carried_forward_course_labels(self, student: StudentProfile) -> list[str]:
        labels = []
        for result in AcademicResult.objects.filter(student=student, is_carried_forward=True).order_by("course_code"):
            labels.append(result.course_code)
        return labels

    def _missing_programme_registration_codes(self, student: StudentProfile, programme: Programme | None) -> list[str]:
        if programme is None:
            return []
        required_codes = set(
            ProgrammeCourse.objects
            .filter(
                programme=programme,
                is_compulsory=True,
                level_id__lte=int(student.current_programme_year or 1) * 100,
            )
            .values_list("course__code", flat=True)
        )
        if not required_codes:
            return []
        registered_codes = set(
            CourseRegistration.objects
            .filter(student=student, offering__course__code__in=required_codes)
            .values_list("offering__course__code", flat=True)
        )
        return sorted(required_codes - registered_codes)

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

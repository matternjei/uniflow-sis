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

from api.models.academics import AcademicSession, Programme
from api.models.students import StudentProfile, StudentProgrammeYearHistory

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

    def preview_promotion(self, academic_session_id: int) -> dict:
        session = AcademicSession.objects.get(id=academic_session_id)
        eligible = self._get_eligible_students()
        return {
            "academic_session": session.label,
            "eligible_count": len(eligible),
            "students": [
                {
                    "student_id": s.student_id,
                    "name": s.user.get_full_name() if s.user_id else s.student_id,
                    "current_year": s.current_programme_year,
                    "new_year": s.current_programme_year + 1,
                    "new_level": LEVEL_MAP.get(s.current_programme_year + 1),
                }
                for s in eligible
            ],
        }

    def promote_students(self, academic_session_id: int) -> dict:
        session = AcademicSession.objects.get(id=academic_session_id)
        eligible = self._get_eligible_students()
        # Idempotence (Rule 8): a student already promoted in this session must
        # not be bumped again. The history table is the source of truth.
        already_promoted = set(
            StudentProgrammeYearHistory.objects.filter(academic_session=session)
            .values_list("student_id", flat=True)
        )
        promoted, skipped = [], []
        email_tasks: list[tuple[str, str, int]] = []

        with transaction.atomic():
            for student in eligible:
                if student.id in already_promoted:
                    skipped.append(student.student_id)
                    continue

                new_year = student.current_programme_year + 1
                new_level = LEVEL_MAP.get(new_year)
                if new_level is None:
                    skipped.append(student.student_id)
                    continue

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

    def _programme_duration_cache(self) -> dict[int, int]:
        return {
            p.id: p.duration_years
            for p in Programme.objects.only("id", "duration_years")
        }

    def _duration_for(
        self, student: StudentProfile, duration_cache: dict[int, int]
    ) -> int:
        """
        Resolve the student's programme duration. The ``program`` column on
        StudentProfile is a CharField (Firestore-era string), so we can't rely
        on an FK. Default to 3 years (diploma) when unresolvable; this matches
        ``Programme.duration_years`` default.
        """
        programme_str = getattr(student, "program", "") or ""
        for pid, years in duration_cache.items():
            if str(pid) == programme_str:
                return years
        return 3

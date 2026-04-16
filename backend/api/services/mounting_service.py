"""
MountingService — bulk mount, preview, and RESIT-clone for CourseOfferings.

Notes on schema:
  * ``CourseOffering`` has no ``semester_ref`` FK. It keys uniquely on
    ``(course, semester, year, level)`` where ``semester`` is a CharField
    ("1"/"2") and ``year`` an IntegerField (academic-session start year).
    We derive that pair from the ``Semester`` instance the admin selects.
  * ``ProgrammeCourse.level`` does not exist. The actual field is ``level_id``.
  * All writes are idempotent via ``get_or_create`` per Rule 8.
  * Bulk mount requires an explicit level per Rule 7; caller must present
    ``preview_bulk_mount`` output to the admin before calling ``bulk_mount``.
"""
from __future__ import annotations

from django.db import transaction

from api.models.academics import (
    CourseOffering,
    Programme,
    ProgrammeCourse,
    Semester,
)

from .base import BaseService

VALID_LEVELS = [100, 200, 300, 400]


def _offering_keys(semester: Semester) -> dict:
    """Derive CourseOffering lookup keys from a Semester instance."""
    return {
        "semester": str(semester.semester_number),
        "year": semester.academic_session.start_year,
    }


class MountingService(BaseService):
    service_name = "MountingService"

    def preview_bulk_mount(
        self, programme_id: int, semester_id: int, level: int
    ) -> dict:
        self._validate_inputs(programme_id, semester_id, level)
        semester = Semester.objects.select_related("academic_session").get(id=semester_id)
        programme_courses = ProgrammeCourse.objects.filter(
            programme_id=programme_id, level_id=level
        ).select_related("course")

        keys = _offering_keys(semester)
        existing_codes = set(
            CourseOffering.objects.filter(level=level, **keys)
            .values_list("course__code", flat=True)
        )

        to_mount, already_mounted = [], []
        for pc in programme_courses:
            entry = {
                "course_code": pc.course.code,
                "course_name": pc.course.title,
                "credit_hours": pc.course.credits,
                "level": level,
            }
            (already_mounted if pc.course.code in existing_codes else to_mount).append(
                entry
            )

        return {
            "programme_id": programme_id,
            "semester_id": semester_id,
            "semester_label": semester.label,
            "level": level,
            "to_mount": to_mount,
            "already_mounted": already_mounted,
            "total_to_mount": len(to_mount),
        }

    def bulk_mount(
        self, programme_id: int, semester_id: int, level: int
    ) -> dict:
        self._validate_inputs(programme_id, semester_id, level)
        programme_courses = list(
            ProgrammeCourse.objects.filter(
                programme_id=programme_id, level_id=level
            ).select_related("course")
        )
        if not programme_courses:
            raise ValueError(
                f"No ProgrammeCourse records for programme_id={programme_id}, "
                f"level_id={level}. Seed ProgrammeCourse data before mounting."
            )

        semester = Semester.objects.select_related("academic_session").get(id=semester_id)
        keys = _offering_keys(semester)
        created, skipped = [], []

        with transaction.atomic():
            for pc in programme_courses:
                _, was_created = CourseOffering.objects.get_or_create(
                    course=pc.course,
                    level=level,
                    **keys,
                    defaults={
                        "tutor": None,
                        "is_registration_open": False,
                        "grading_type": "STANDARD",
                        "semester_type": semester.semester_type,
                    },
                )
                (created if was_created else skipped).append(pc.course.code)

        self.log_info(
            f"Bulk mount: {len(created)} created, {len(skipped)} skipped — "
            f"programme={programme_id} level={level} semester={semester_id}"
        )
        return {"created": created, "skipped": skipped}

    def clone_resit_offerings(
        self, regular_semester_id: int, resit_semester_id: int
    ) -> dict:
        try:
            regular_semester = Semester.objects.select_related("academic_session").get(
                id=regular_semester_id, semester_type="REGULAR"
            )
        except Semester.DoesNotExist:
            raise ValueError(
                f"Regular semester {regular_semester_id} does not exist or is not REGULAR."
            )
        try:
            resit_semester = Semester.objects.select_related("academic_session").get(
                id=resit_semester_id, semester_type="RESIT"
            )
        except Semester.DoesNotExist:
            raise ValueError(
                f"Resit semester {resit_semester_id} does not exist or is not RESIT."
            )

        if resit_semester.parent_semester_id != regular_semester.id:
            raise ValueError(
                f"Resit semester {resit_semester_id} does not point to "
                f"regular semester {regular_semester_id} as its parent."
            )

        regular_keys = _offering_keys(regular_semester)
        resit_keys = _offering_keys(resit_semester)

        regular_offerings = CourseOffering.objects.filter(**regular_keys).select_related(
            "course", "tutor"
        )
        created, skipped = [], []

        with transaction.atomic():
            for offering in regular_offerings:
                _, was_created = CourseOffering.objects.get_or_create(
                    course=offering.course,
                    level=offering.level,
                    **resit_keys,
                    defaults={
                        "tutor": offering.tutor,
                        "is_registration_open": False,
                        "grading_type": offering.grading_type,
                        "semester_type": "RESIT",
                    },
                )
                (created if was_created else skipped).append(offering.course.code)

        self.log_info(
            f"Resit clone: {len(created)} created, {len(skipped)} skipped — "
            f"{regular_semester_id} → {resit_semester_id}"
        )
        return {"created": created, "skipped": skipped}

    def _validate_inputs(
        self, programme_id: int, semester_id: int, level: int
    ) -> None:
        if level not in VALID_LEVELS:
            raise ValueError(f"Level must be one of {VALID_LEVELS}. Got: {level}")
        if not Programme.objects.filter(id=programme_id).exists():
            raise ValueError(f"Programme {programme_id} does not exist.")
        if not Semester.objects.filter(id=semester_id).exists():
            raise ValueError(f"Semester {semester_id} does not exist.")

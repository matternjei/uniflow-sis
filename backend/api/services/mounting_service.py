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
    AcademicConfig,
    CourseOffering,
    Programme,
    ProgrammeCourse,
    Semester,
)
from api.models.finance import FeeItem

from .automation_service import audit_system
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
            programme_id=programme_id,
            level_id=level,
            semester_number=semester.semester_number,
        ).select_related("course")

        keys = _offering_keys(semester)
        existing_codes = set(
            CourseOffering.objects.filter(
                level=level,
                programme_id=str(programme_id),
                semester_type=semester.semester_type,
                **keys,
            )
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
        semester = Semester.objects.select_related("academic_session").get(id=semester_id)
        programme_courses = list(
            ProgrammeCourse.objects.filter(
                programme_id=programme_id,
                level_id=level,
                semester_number=semester.semester_number,
            ).select_related("course")
        )
        if not programme_courses:
            raise ValueError(
                f"No ProgrammeCourse records for programme_id={programme_id}, "
                f"level_id={level}, semester_number={semester.semester_number}. "
                "Seed ProgrammeCourse data before mounting."
            )

        keys = _offering_keys(semester)
        created, skipped = [], []

        with transaction.atomic():
            for pc in programme_courses:
                blank_offering = CourseOffering.objects.filter(
                    course=pc.course,
                    level=level,
                    programme_id="",
                    semester_type=semester.semester_type,
                    **keys,
                ).first()
                if blank_offering is not None:
                    blank_offering.programme_id = str(programme_id)
                    blank_offering.save(update_fields=["programme_id"])
                    skipped.append(pc.course.code)
                    continue

                _, was_created = CourseOffering.objects.get_or_create(
                    course=pc.course,
                    level=level,
                    programme_id=str(programme_id),
                    semester_type=semester.semester_type,
                    **keys,
                    defaults={
                        "tutor": None,
                        "is_registration_open": False,
                        "grading_type": "STANDARD",
                    },
                )
                if was_created:
                    created.append(pc.course.code)
                    continue
                skipped.append(pc.course.code)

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

        regular_offerings = CourseOffering.objects.filter(
            semester_type="REGULAR", **regular_keys
        ).select_related("course", "tutor")
        created, skipped = [], []

        with transaction.atomic():
            for offering in regular_offerings:
                existing = CourseOffering.objects.filter(
                    course=offering.course,
                    level=offering.level,
                    programme_id=str(offering.programme_id or ""),
                    semester_type="RESIT",
                    **resit_keys,
                ).first()
                if existing is not None:
                    skipped.append(offering.course.code)
                    continue

                blank_offering = CourseOffering.objects.filter(
                    course=offering.course,
                    level=offering.level,
                    programme_id="",
                    semester_type="RESIT",
                    **resit_keys,
                ).first()
                if blank_offering is not None and not blank_offering.registrations.exists():
                    blank_offering.programme_id = str(offering.programme_id or "")
                    blank_offering.tutor = offering.tutor
                    blank_offering.grading_type = offering.grading_type
                    blank_offering.save(update_fields=["programme_id", "tutor", "grading_type"])
                    skipped.append(offering.course.code)
                    continue

                _, was_created = CourseOffering.objects.get_or_create(
                    course=offering.course,
                    level=offering.level,
                    programme_id=str(offering.programme_id or ""),
                    semester_type="RESIT",
                    **resit_keys,
                    defaults={
                        "tutor": offering.tutor,
                        "is_registration_open": False,
                        "grading_type": offering.grading_type,
                    },
                )
                (created if was_created else skipped).append(offering.course.code)

        self.log_info(
            f"Resit clone: {len(created)} created, {len(skipped)} skipped — "
            f"{regular_semester_id} → {resit_semester_id}"
        )
        return {"created": created, "skipped": skipped}

    def clone_semester_setup(
        self,
        source_semester_id: int,
        target_semester_id: int,
        *,
        include_offerings: bool = True,
        include_fees: bool = True,
        include_config: bool = True,
        dry_run: bool = False,
    ) -> dict:
        """Copy CourseOfferings, FeeItems, and AcademicConfig metadata between semesters.

        Unlike ``clone_resit_offerings`` this is REGULAR-to-REGULAR (or any
        type combination) and does not require a parent_semester link. Each
        section is opt-in via the ``include_*`` flags. Existing target rows
        are not clobbered (idempotent per Rule 8).
        """
        try:
            src = Semester.objects.select_related('academic_session').get(id=source_semester_id)
        except Semester.DoesNotExist:
            raise ValueError(f"Source semester {source_semester_id} does not exist.")
        try:
            tgt = Semester.objects.select_related('academic_session').get(id=target_semester_id)
        except Semester.DoesNotExist:
            raise ValueError(f"Target semester {target_semester_id} does not exist.")
        if src.id == tgt.id:
            raise ValueError("Source and target semester must differ.")

        src_keys = _offering_keys(src)
        tgt_keys = _offering_keys(tgt)
        src_sem_id_str = (
            f"{src.academic_session.start_year}_{src.academic_session.start_year + 1}_"
            f"{src.semester_number}"
        )
        tgt_sem_id_str = (
            f"{tgt.academic_session.start_year}_{tgt.academic_session.start_year + 1}_"
            f"{tgt.semester_number}"
        )
        src_year_str = src.academic_session.label
        tgt_year_str = tgt.academic_session.label

        offering_plan: dict = {'to_create': [], 'already_present': []}
        if include_offerings:
            existing_offering_keys = {
                (o.course_id, o.level)
                for o in CourseOffering.objects.filter(**tgt_keys)
            }
            for o in CourseOffering.objects.filter(**src_keys).select_related('course'):
                key = (o.course_id, o.level)
                bucket = 'already_present' if key in existing_offering_keys else 'to_create'
                offering_plan[bucket].append(o.course.code)

        fee_plan: dict = {'to_create': [], 'already_present': []}
        if include_fees:
            existing_fee_names = set(
                FeeItem.objects.filter(semester_id=tgt_sem_id_str).values_list('name', flat=True)
            )
            for f in FeeItem.objects.filter(semester_id=src_sem_id_str, is_active=True):
                bucket = 'already_present' if f.name in existing_fee_names else 'to_create'
                fee_plan[bucket].append(f.name)

        config_plan: dict = {'to_create': False, 'already_present': False}
        if include_config:
            src_cfg = AcademicConfig.objects.filter(
                academic_year=src_year_str, semester=str(src.semester_number),
            ).first()
            tgt_cfg = AcademicConfig.objects.filter(
                academic_year=tgt_year_str, semester=str(tgt.semester_number),
            ).first()
            if src_cfg is not None and tgt_cfg is None:
                config_plan['to_create'] = True
            elif tgt_cfg is not None:
                config_plan['already_present'] = True

        summary: dict = {
            'source_semester_id': src.id,
            'target_semester_id': tgt.id,
            'offerings': offering_plan,
            'fees': fee_plan,
            'config': config_plan,
            'dry_run': dry_run,
        }

        if dry_run:
            return summary

        created_offerings: list[str] = []
        created_fees: list[str] = []
        created_config = False
        with transaction.atomic():
            if include_offerings:
                for o in CourseOffering.objects.filter(**src_keys).select_related('course', 'tutor'):
                    _, was_created = CourseOffering.objects.get_or_create(
                        course=o.course, level=o.level, **tgt_keys,
                        defaults={
                            'tutor': o.tutor,
                            'is_registration_open': False,
                            'grading_type': o.grading_type,
                            'semester_type': tgt.semester_type,
                            'capacity': o.capacity,
                            'type': o.type,
                            'programme_id': o.programme_id,
                        },
                    )
                    if was_created:
                        created_offerings.append(o.course.code)
            if include_fees:
                existing_fee_names = set(
                    FeeItem.objects.filter(semester_id=tgt_sem_id_str).values_list('name', flat=True)
                )
                for f in FeeItem.objects.filter(semester_id=src_sem_id_str, is_active=True):
                    if f.name in existing_fee_names:
                        continue
                    FeeItem.objects.create(
                        name=f.name, amount=f.amount,
                        semester_id=tgt_sem_id_str,
                        description=f.description, is_active=True,
                    )
                    created_fees.append(f.name)
            if include_config and config_plan['to_create']:
                src_cfg = AcademicConfig.objects.get(
                    academic_year=src_year_str, semester=str(src.semester_number),
                )
                AcademicConfig.objects.create(
                    academic_year=tgt_year_str,
                    semester=str(tgt.semester_number),
                    is_open=False,
                    fee_gate_open=False,
                    absence_debarment_threshold=src_cfg.absence_debarment_threshold,
                )
                created_config = True

        summary['created_offerings'] = created_offerings
        summary['created_fees'] = created_fees
        summary['created_config'] = created_config
        audit_system(
            action='AUTO_CLONE_SEMESTER_SETUP',
            task_name='clone_semester_setup',
            entity_name='semester',
            entity_id=str(tgt.id),
            details=(
                f'Cloned {len(created_offerings)} offering(s), '
                f'{len(created_fees)} fee item(s), '
                f'config={created_config} from semester {src.id} → {tgt.id}.'
            ),
            new_value={
                'source_semester_id': src.id,
                'target_semester_id': tgt.id,
                'created_offerings': created_offerings,
                'created_fees': created_fees,
                'created_config': created_config,
            },
        )
        return summary

    def _validate_inputs(
        self, programme_id: int, semester_id: int, level: int
    ) -> None:
        if level not in VALID_LEVELS:
            raise ValueError(f"Level must be one of {VALID_LEVELS}. Got: {level}")
        if not Programme.objects.filter(id=programme_id).exists():
            raise ValueError(f"Programme {programme_id} does not exist.")
        if not Semester.objects.filter(id=semester_id).exists():
            raise ValueError(f"Semester {semester_id} does not exist.")

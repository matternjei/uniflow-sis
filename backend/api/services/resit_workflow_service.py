from __future__ import annotations

from typing import Any

from django.db import transaction

from api.models.academics import Semester
from api.models.results import AcademicResult

from .automation_service import AutomationService, _semester_result_token, audit_system
from .base import BaseService
from .mounting_service import MountingService
from .resit_scope import (
    _offering_keys, failed_results_for_resit, plan_resit_clone, plan_trail_registrations, regular_resit_sources,
)


class ResitWorkflowService(BaseService):
    service_name = "ResitWorkflowService"

    def setup_resit(
        self,
        *,
        regular_semester_id: int,
        dry_run: bool = True,
        scope_department: str | None = None,
    ) -> dict[str, Any]:
        regular_semester = self._get_regular_semester(regular_semester_id)
        resit_semester = self._get_matching_resit_semester(regular_semester)

        preview = self._build_preview(
            regular_semester=regular_semester,
            resit_semester=resit_semester,
            scope_department=scope_department,
        )
        if dry_run:
            return {**preview, "dry_run": True}

        with transaction.atomic():
            clone_result = MountingService().clone_resit_offerings(
                regular_semester.id,
                resit_semester.id,
                scope_department=scope_department,
            )
            trail_result = AutomationService().generate_trail_registrations(
                source_semester_id=str(regular_semester.id),
                target_semester_id=str(resit_semester.id),
                dry_run=False,
                scope_department=scope_department,
            )
            audit_system(
                action="UNIFIED_RESIT_SETUP",
                task_name="setup_resit_workflow",
                entity_name="semester",
                entity_id=str(resit_semester.id),
                details=(
                    f"Set up resit for {regular_semester.label}: "
                    f"{len(clone_result.get('created', []))} offering(s) cloned, "
                    f"{len(trail_result.get('created_registrations', []))} registration(s) created."
                ),
                new_value={
                    "regular_semester_id": regular_semester.id,
                    "resit_semester_id": resit_semester.id,
                    "offerings_cloned": clone_result.get("created", []),
                    "offerings_skipped": clone_result.get("skipped", []),
                    "registrations_created": trail_result.get("created_registrations", []),
                },
            )

        committed = self._build_preview(
            regular_semester=regular_semester,
            resit_semester=resit_semester,
            scope_department=scope_department,
        )
        return {
            **committed,
            "dry_run": False,
            "offerings_cloned": clone_result.get("created", []),
            "offerings_skipped": clone_result.get("skipped", []),
            "mounts_created": trail_result.get("created_mounts", []),
            "registrations_created": trail_result.get("created_registrations", []),
            "registrations_skipped": trail_result.get("skipped_registrations", []),
            "notifications_created": trail_result.get("notifications_created", 0),
            "unverified_service_sources": clone_result["unverified_service_sources"],
        }

    def _get_regular_semester(self, semester_id: int) -> Semester:
        try:
            return Semester.objects.select_related("academic_session").get(
                pk=semester_id,
                semester_type="REGULAR",
            )
        except Semester.DoesNotExist:
            raise ValueError("Selected semester does not exist or is not a regular semester.")

    def _get_matching_resit_semester(self, regular_semester: Semester) -> Semester:
        resit = (
            Semester.objects.select_related("academic_session")
            .filter(
                parent_semester=regular_semester,
                semester_number=regular_semester.semester_number,
                semester_type="RESIT",
            )
            .order_by("sequence", "id")
            .first()
        )
        if resit is None:
            raise ValueError(
                "Create the matching resit semester slot before setting up resit."
            )
        return resit

    def _build_preview(
        self,
        *,
        regular_semester: Semester,
        resit_semester: Semester,
        scope_department: str | None,
    ) -> dict[str, Any]:
        source_token = _semester_result_token(str(regular_semester.id))
        failed_results = failed_results_for_resit(source_token, scope_department)
        regular_offerings, unverified_count = regular_resit_sources(
            regular_semester, scope_department, failed_results
        )
        resit_keys = _offering_keys(resit_semester)

        offerings_to_clone: list[dict[str, Any]] = []
        offerings_already_exist: list[dict[str, Any]] = []
        for decision in plan_resit_clone(regular_offerings, resit_keys):
            offering = decision.offering
            entry = {
                "course_code": offering.course.code,
                "course_title": offering.course.title,
                "level": offering.level,
                "programme_id": str(offering.programme_id or ""),
            }
            (offerings_to_clone if decision.action == "CREATE" else offerings_already_exist).append(entry)

        # Preserve preview's display order after planning in commit's order.
        for entries in (offerings_to_clone, offerings_already_exist):
            entries.sort(key=lambda entry: (entry["level"], entry["course_code"]))

        target_token = _semester_result_token(str(resit_semester.id), resit=True)
        student_rows = self._student_failure_rows(list(failed_results), target_token)
        failed_course_codes = {
            row["course_code"]
            for student in student_rows
            for row in student["failed_courses"]
        }

        return {
            "regular_semester": self._semester_payload(regular_semester),
            "resit_semester": self._semester_payload(resit_semester),
            "offerings_to_clone": offerings_to_clone,
            "offerings_already_exist": offerings_already_exist,
            "offerings_to_clone_count": len(offerings_to_clone),
            "offerings_already_exist_count": len(offerings_already_exist),
            "unverified_service_sources": unverified_count,
            "students_with_failures": len(student_rows),
            "failed_course_count": len(failed_course_codes),
            "students": student_rows,
            "registrations_to_create": sum(
                1
                for student in student_rows
                for course in student["failed_courses"]
                if not course["registration_existing"]
            ),
            "registrations_already_exist": sum(
                1
                for student in student_rows
                for course in student["failed_courses"]
                if course["registration_existing"]
            ),
        }

    def _student_failure_rows(
        self,
        failed_results: list[AcademicResult],
        target_token: str,
    ) -> list[dict[str, Any]]:
        plan = plan_trail_registrations(failed_results, target_token)
        results_by_id = {result.id: result for result in failed_results}

        grouped: dict[int, dict[str, Any]] = {}
        for entry in plan.unique_registrations():
            result = results_by_id[entry["original_result_id"]]
            student = result.student
            row = grouped.setdefault(
                student.id,
                {
                    "student_pk": student.id,
                    "student_id": student.student_id,
                    "student_name": (
                        student.user.get_full_name()
                        if student.user_id and student.user
                        else ""
                    )
                    or (student.user.username if student.user_id and student.user else "")
                    or student.student_id,
                    "failed_courses": [],
                },
            )
            row["failed_courses"].append(
                {
                    "course_code": result.course_code,
                    "score": result.score,
                    "grade": result.grade or result.grade_letter,
                    "registration_existing": entry["registration_existing"],
                }
            )

        return sorted(grouped.values(), key=lambda row: row["student_id"])

    def _semester_payload(self, semester: Semester) -> dict[str, Any]:
        return {
            "id": semester.id,
            "label": semester.label,
            "academic_session": semester.academic_session.label,
            "semester_number": semester.semester_number,
            "semester_type": semester.semester_type,
        }

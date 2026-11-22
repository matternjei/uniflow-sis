"""Shared scope and read-only plans for the three resit setup operations."""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from django.db import connections
from django.db.models import Q
from rest_framework.exceptions import PermissionDenied, ValidationError

from api.models.academics import Course, CourseOffering, CourseRegistration, Semester
from api.models.results import AcademicResult, ResitMount, ResitRegistration


def resolve_hod_scope(user) -> str | None:
    if user.groups.filter(name="Admin").exists():
        return None
    if user.groups.filter(name="HOD").exists():
        staff = getattr(user, "staff_profile", None)
        department = (getattr(staff, "department", "") or "").strip()
        if not department:
            raise ValidationError("HOD account has no department assigned.")
        return department
    raise PermissionDenied("Only Admin and HOD accounts can run resit setup.")


def _offering_keys(semester: Semester) -> dict:
    """Derive CourseOffering lookup keys from a Semester instance."""
    return {
        "semester": str(semester.semester_number),
        "year": semester.academic_session.start_year,
    }


def failed_results_for_resit(source_token: str, department: str | None):
    results = (
        AcademicResult.objects.filter(semester_id=source_token, status="PUBLISHED")
        .filter(Q(score__lt=50) | Q(grade__in=["E", "F"]) | Q(grade_letter__in=["E", "F"]))
        .select_related("student__user")
    )
    if department is not None:
        results = results.filter(student__department__iexact=department)
    return results


def service_source_offering_ids(regular_semester: Semester, department: str, failed_qs):
    """Return verified service source IDs and the count of unverified failures."""
    owned_courses = Course.objects.filter(department__iexact=department)
    failures = list(
        failed_qs.exclude(course_code__in=owned_courses.values("code"))
        .values_list("student_id", "course_code", "mount_id")
    )
    if not failures:
        return set(), 0

    connection = connections[failed_qs.db]
    _, max_pk = connection.ops.integer_field_range(CourseOffering._meta.pk.get_internal_type())
    max_pk = max_pk if max_pk is not None else 2 ** 63 - 1
    candidates = {
        int(mount_id)
        for _, _, mount_id in failures
        if re.fullmatch(r"[1-9][0-9]*", mount_id) and int(mount_id) <= max_pk
    }
    source_courses = {
        str(pk): (pk, code)
        for pk, code in CourseOffering.objects.filter(
            pk__in=candidates, semester_type="REGULAR", **_offering_keys(regular_semester)
        ).values_list("pk", "course__code")
    }
    matched = []
    for student_id, course_code, mount_id in failures:
        source = source_courses.get(mount_id)
        if source is not None and source[1] == course_code:
            matched.append((student_id, source[0]))

    registered = set(
        CourseRegistration.objects.filter(
            student_id__in={student_id for student_id, _ in matched},
            offering_id__in={offering_id for _, offering_id in matched},
        ).values_list("student_id", "offering_id")
    )
    verified = [offering_id for student_id, offering_id in matched if (student_id, offering_id) in registered]
    return set(verified), len(failures) - len(verified)


def regular_resit_sources(regular_semester: Semester, department: str | None, failed_qs):
    offerings = (
        CourseOffering.objects.filter(semester_type="REGULAR", **_offering_keys(regular_semester))
        .select_related("course", "tutor")
        .order_by("-year", "semester", "course__code", "id")
    )
    unverified_count = 0
    if department is not None:
        service_ids, unverified_count = service_source_offering_ids(regular_semester, department, failed_qs)
        offerings = offerings.filter(Q(course__department__iexact=department) | Q(pk__in=service_ids))
    return offerings, unverified_count


@dataclass(frozen=True)
class ResitCloneDecision:
    action: str
    offering: CourseOffering
    target: CourseOffering | None = None


def plan_resit_clone(regular_offerings, resit_keys) -> list[ResitCloneDecision]:
    """Simulate the existing sequential loop without changing any target rows.

    Keep the source queryset's order: the first programme may claim an
    unregistered blank target, leaving later programmes to create their own.
    """
    projected: dict[tuple[int, int, str], CourseOffering | None] = {
        (target.course_id, target.level, str(target.programme_id or "")): target
        for target in CourseOffering.objects.filter(semester_type="RESIT", **resit_keys)
    }
    decisions: list[ResitCloneDecision] = []
    for offering in regular_offerings:
        key = (offering.course_id, offering.level, str(offering.programme_id or ""))
        if key in projected:
            decisions.append(ResitCloneDecision("EXISTS", offering, projected[key]))
            continue

        blank_key = (offering.course_id, offering.level, "")
        blank = projected.get(blank_key)
        if blank_key in projected and (blank is None or not blank.registrations.exists()):
            decisions.append(ResitCloneDecision("REUSE_BLANK", offering, blank))
            del projected[blank_key]
            projected[key] = blank
            continue

        decisions.append(ResitCloneDecision("CREATE", offering))
        # None denotes a target that will be created earlier in this plan.
        # If it is blank, a later programme can reuse it just like a stored row.
        projected[key] = None
    return decisions


@dataclass
class TrailPlan:
    existing_mounts: dict[str, ResitMount]
    existing_regs: set[tuple[int, int]]
    mounts: dict[str, dict[str, Any]]
    registrations: list[dict[str, Any]]

    def unique_registrations(self):
        """Preview one outcome per student and selected (or projected) mount."""
        seen = set()
        for entry in self.registrations:
            mount = self.existing_mounts.get(entry["course_code"])
            key = (entry["student_pk"], mount.id if mount else entry["course_code"])
            if key not in seen:
                seen.add(key)
                yield entry


def plan_trail_registrations(failed_results, target_token: str) -> TrailPlan:
    """Preserve legacy mount collapse, result iteration and raw attempt rows.

    Commit still consumes every row to preserve original_result_id selection
    and legacy duplicate-skip reporting. Unified preview uses the unique
    student+mount outcomes instead of counting each failed attempt.
    """
    existing_mounts = {
        mount.course_code: mount
        for mount in ResitMount.objects.filter(semester_id=target_token, is_active=True)
    }
    existing_regs = set(
        ResitRegistration.objects.filter(resit_mount__semester_id=target_token)
        .values_list("student_id", "resit_mount_id")
    )
    mounts, registrations = {}, []
    for result in failed_results:
        mount_existing = result.course_code in existing_mounts
        mounts.setdefault(result.course_code, {
            "course_code": result.course_code,
            "course_title": "",  # Pulled from the course catalog at commit time.
            "mount_existing": mount_existing,
        })
        registrations.append({
            "student_id": result.student.student_id,
            "student_pk": result.student_id,
            "notification_user_id": (
                result.student.user.username
                if result.student.user_id and result.student.user
                else result.student.student_id
            ),
            "course_code": result.course_code,
            "original_result_id": result.id,
            "registration_existing": (
                mount_existing
                and (result.student_id, existing_mounts[result.course_code].id) in existing_regs
            ),
        })
    return TrailPlan(existing_mounts, existing_regs, mounts, registrations)

from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable

from django.db.models import Q

from api.models.academics import Course, CourseOffering, CourseRegistration, Programme, ProgrammeCourse
from api.models.results import AcademicResult
from api.models.students import StudentProfile


def _start_year(academic_year: str) -> int:
    first = str(academic_year or "").replace("-", "/").split("/")[0]
    return int(first)


@dataclass(frozen=True)
class RequiredCourseRow:
    id: int
    code: str
    title: str
    credits: int


class RegistrationCompletenessService:
    """Required-course registration audit for a programme/year/semester."""

    def _programme_cache(self) -> dict[str, Programme]:
        cache: dict[str, Programme] = {}
        for programme in Programme.objects.select_related("department").all():
            for key in (
                str(programme.id),
                (programme.legacy_firestore_id or "").strip(),
                (programme.name or "").strip().casefold(),
            ):
                if key:
                    cache[key] = programme
        return cache

    def resolve_programme(self, student: StudentProfile, cache: dict[str, Programme] | None = None) -> Programme | None:
        cache = cache or self._programme_cache()
        raw = (student.program or "").strip()
        for key in (raw, raw.casefold()):
            if key and key in cache:
                return cache[key]
        return None

    def required_courses(self, programme: Programme, level: int, semester: str | int) -> list[RequiredCourseRow]:
        rows = (
            ProgrammeCourse.objects
            .filter(
                programme=programme,
                level_id=int(level),
                semester_number=int(semester),
                is_compulsory=True,
            )
            .select_related("course")
            .order_by("course__code")
        )
        return [
            RequiredCourseRow(
                id=row.course_id,
                code=row.course.code,
                title=row.course.title,
                credits=row.course.credits,
            )
            for row in rows
        ]

    def carried_forward_courses(self, student: StudentProfile) -> list[RequiredCourseRow]:
        course_codes = list(
            AcademicResult.objects.filter(
                student=student,
                status="PUBLISHED",
                is_active_for_gpa=True,
                is_carried_forward=True,
            )
            .values_list("course_code", flat=True)
            .distinct()
        )
        if not course_codes:
            return []
        courses = Course.objects.filter(code__in=course_codes).order_by("code")
        return [
            RequiredCourseRow(
                id=course.id,
                code=course.code,
                title=course.title,
                credits=course.credits,
            )
            for course in courses
        ]

    def _offering_queryset(
        self,
        programme: Programme,
        academic_year: str,
        semester: str | int,
        level: int,
    ):
        year = _start_year(academic_year)
        programme_keys = [str(programme.id), ""]
        if programme.legacy_firestore_id:
            programme_keys.append(programme.legacy_firestore_id)
        programme_keys.append(programme.name)
        return CourseOffering.objects.filter(
            year=year,
            semester=str(semester),
            level=int(level),
            semester_type="REGULAR",
            programme_id__in=programme_keys,
        ).select_related("course")

    def student_status(
        self,
        student: StudentProfile,
        academic_year: str,
        semester: str | int,
    ) -> dict:
        cache = self._programme_cache()
        programme = self.resolve_programme(student, cache)
        if programme is None:
            return {
                "student_id": student.student_id,
                "student_pk": student.pk,
                "student_name": student.user.get_full_name() or student.user.username,
                "programme_id": None,
                "programme_name": student.program,
                "department": student.department,
                "level": student.level,
                "complete": False,
                "registered_courses": [],
                "required_courses": [],
                "missing_courses": [],
                "setup_gaps": [{
                    "code": "PROGRAMME_UNRESOLVED",
                    "title": f"Could not resolve programme '{student.program}'.",
                }],
                "photo_url": student.avatar_url,
            }

        required = self.required_courses(programme, student.level, semester)
        carried = self.carried_forward_courses(student)
        seen_required = {row.id for row in required}
        required = required + [row for row in carried if row.id not in seen_required]
        required_ids = {row.id for row in required}
        offerings = list(self._offering_queryset(programme, academic_year, semester, student.level))
        carried_ids = {row.id for row in carried}
        if carried_ids:
            offerings.extend(
                CourseOffering.objects.filter(
                    year=_start_year(academic_year),
                    semester=str(semester),
                    semester_type="REGULAR",
                    course_id__in=carried_ids,
                ).select_related("course")
            )
        offering_course_ids = {offering.course_id for offering in offerings}
        registrations = list(
            CourseRegistration.objects
            .filter(student=student, offering__in=offerings, registration_type="REGULAR")
            .select_related("offering__course")
        )
        registered_course_ids = {reg.offering.course_id for reg in registrations}

        # A student can only register courses that are actually mounted for the
        # active session. Keep unmounted curriculum rows as setup gaps for admin
        # visibility, but do not make them part of the student-facing completion
        # gate.
        required_for_registration = [row for row in required if row.id in offering_course_ids]
        missing = [row for row in required_for_registration if row.id not in registered_course_ids]
        setup_gaps = [row for row in required if row.id not in offering_course_ids]

        return {
            "student_id": student.student_id,
            "student_pk": student.pk,
            "student_name": student.user.get_full_name() or student.user.username,
            "programme_id": programme.pk,
            "programme_name": programme.name,
            "department": programme.department.name if programme.department_id else student.department,
            "level": student.level,
            "complete": len(missing) == 0,
            "registered_courses": [
                {
                    "code": reg.offering.course.code,
                    "title": reg.offering.course.title,
                    "offering_id": reg.offering_id,
                    "registered_at": reg.registered_at.isoformat(),
                }
                for reg in sorted(registrations, key=lambda r: r.offering.course.code)
            ],
            "required_courses": [row.__dict__ for row in required],
            "missing_courses": [row.__dict__ for row in missing],
            "setup_gaps": [row.__dict__ for row in setup_gaps],
            "photo_url": student.avatar_url,
        }

    def cohort_audit(
        self,
        *,
        academic_year: str,
        semester: str | int,
        programme_id: str | int | None = None,
        level: int | str | None = None,
        department: str | None = None,
    ) -> dict:
        programme_cache = self._programme_cache()
        requested_programme = None
        if programme_id not in (None, ""):
            requested_programme = programme_cache.get(str(programme_id))
        department_filter = (department or "").strip()
        if requested_programme is None and department_filter:
            requested_programme = (
                programme_cache.get(department_filter)
                or programme_cache.get(department_filter.casefold())
            )

        students = StudentProfile.objects.select_related("user").filter(status="Active")
        if level not in (None, ""):
            students = students.filter(level=int(level))
        if department_filter and requested_programme is None:
            students = students.filter(
                Q(department__iexact=department_filter)
                | Q(program__icontains=department_filter)
            )

        complete: list[dict] = []
        incomplete: list[dict] = []

        for student in students.order_by("student_id"):
            programme = self.resolve_programme(student, programme_cache)
            if requested_programme is not None and programme != requested_programme:
                continue
            if department_filter and requested_programme is None and programme is not None:
                dept_name = (programme.department.name if programme.department_id else "").strip()
                if dept_name and dept_name.lower() != department_filter.lower():
                    continue
            row = self.student_status(student, academic_year, semester)
            (complete if row["complete"] else incomplete).append(row)

        return {
            "academic_year": academic_year,
            "semester": str(semester),
            "complete": complete,
            "incomplete": incomplete,
            "summary": {
                "complete": len(complete),
                "incomplete": len(incomplete),
                "total": len(complete) + len(incomplete),
            },
        }

    def missing_for_selection(
        self,
        *,
        student: StudentProfile,
        offering_ids: Iterable[int],
        academic_year: str,
        semester: str | int,
    ) -> dict:
        programme = self.resolve_programme(student)
        if programme is None:
            return {
                "missing_courses": [{"code": "PROGRAMME_UNRESOLVED", "title": student.program}],
                "setup_gaps": [],
            }
        required = self.required_courses(programme, student.level, semester)
        carried = self.carried_forward_courses(student)
        seen_required = {row.id for row in required}
        required = required + [row for row in carried if row.id not in seen_required]
        selected_offerings = CourseOffering.objects.filter(id__in=list(offering_ids)).select_related("course")
        selected_course_ids = {offering.course_id for offering in selected_offerings}
        available_course_ids = {
            offering.course_id
            for offering in self._offering_queryset(programme, academic_year, semester, student.level)
        }
        carried_ids = {row.id for row in carried}
        if carried_ids:
            available_course_ids.update(
                CourseOffering.objects.filter(
                    year=_start_year(academic_year),
                    semester=str(semester),
                    semester_type="REGULAR",
                    course_id__in=carried_ids,
                ).values_list("course_id", flat=True)
            )
        required_for_registration = [row for row in required if row.id in available_course_ids]
        return {
            "missing_courses": [
                row.__dict__
                for row in required_for_registration
                if row.id not in selected_course_ids
            ],
            "setup_gaps": [row.__dict__ for row in required if row.id not in available_course_ids],
        }

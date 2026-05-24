from __future__ import annotations

from collections import defaultdict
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

    def _programme_keys(self, programme: Programme) -> list[str]:
        keys = [str(programme.id), ""]
        if programme.legacy_firestore_id:
            keys.append(programme.legacy_firestore_id)
        keys.append(programme.name)
        return keys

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
        programme_keys = self._programme_keys(programme)
        return CourseOffering.objects.filter(
            year=year,
            semester=str(semester),
            level=int(level),
            semester_type="REGULAR",
            programme_id__in=programme_keys,
        ).select_related("course")

    def bulk_complete_student_ids(
        self,
        semester: str | int,
        offering: CourseOffering,
        student_ids: Iterable[int],
    ) -> set[int]:
        """
        Return the subset of student primary keys with complete regular
        registration for the offering's academic year and semester.
        """
        student_id_list = list(dict.fromkeys(int(student_id) for student_id in student_ids))
        if not student_id_list:
            return set()

        academic_year = f"{offering.year}/{offering.year + 1}"
        year = _start_year(academic_year)
        semester_value = str(semester)
        programme_cache = self._programme_cache()
        students = list(
            StudentProfile.objects
            .select_related("user")
            .filter(pk__in=student_id_list)
        )

        student_programmes: dict[int, Programme] = {}
        groups: dict[tuple[int, int], set[int]] = defaultdict(set)
        for student in students:
            programme = self.resolve_programme(student, programme_cache)
            if programme is None:
                continue
            student_programmes[student.pk] = programme
            groups[(programme.pk, int(student.level))].add(student.pk)

        if not groups:
            return set()

        programme_ids = {programme_id for programme_id, _level in groups}
        levels = {level for _programme_id, level in groups}
        programmes_by_id = {
            programme.pk: programme
            for programme in student_programmes.values()
        }

        required_by_group: dict[tuple[int, int], list[RequiredCourseRow]] = defaultdict(list)
        required_rows = (
            ProgrammeCourse.objects
            .filter(
                programme_id__in=programme_ids,
                level_id__in=levels,
                semester_number=int(semester),
                is_compulsory=True,
            )
            .select_related("course")
            .order_by("course__code")
        )
        for row in required_rows:
            required_by_group[(row.programme_id, int(row.level_id))].append(
                RequiredCourseRow(
                    id=row.course_id,
                    code=row.course.code,
                    title=row.course.title,
                    credits=row.course.credits,
                )
            )

        carried_codes_by_student: dict[int, set[str]] = defaultdict(set)
        carried_result_rows = (
            AcademicResult.objects
            .filter(
                student_id__in=student_id_list,
                status="PUBLISHED",
                is_active_for_gpa=True,
                is_carried_forward=True,
            )
            .values("student_id", "course_code")
            .distinct()
        )
        all_carried_codes: set[str] = set()
        for row in carried_result_rows:
            code = row["course_code"]
            if not code:
                continue
            carried_codes_by_student[row["student_id"]].add(code)
            all_carried_codes.add(code)

        carried_courses_by_code = {
            course.code: RequiredCourseRow(
                id=course.id,
                code=course.code,
                title=course.title,
                credits=course.credits,
            )
            for course in Course.objects.filter(code__in=all_carried_codes).order_by("code")
        }
        carried_by_student: dict[int, list[RequiredCourseRow]] = {
            student_id: [
                carried_courses_by_code[code]
                for code in sorted(codes)
                if code in carried_courses_by_code
            ]
            for student_id, codes in carried_codes_by_student.items()
        }

        programme_keys_by_id = {
            programme_id: set(self._programme_keys(programme))
            for programme_id, programme in programmes_by_id.items()
        }
        all_programme_keys = {
            key
            for keys in programme_keys_by_id.values()
            for key in keys
        }
        offerings_by_group: dict[tuple[int, int], list[CourseOffering]] = defaultdict(list)
        regular_offerings = (
            CourseOffering.objects
            .filter(
                year=year,
                semester=semester_value,
                level__in=levels,
                semester_type="REGULAR",
                programme_id__in=all_programme_keys,
            )
            .select_related("course")
        )
        for regular_offering in regular_offerings:
            for programme_id, keys in programme_keys_by_id.items():
                group_key = (programme_id, int(regular_offering.level))
                if group_key in groups and regular_offering.programme_id in keys:
                    offerings_by_group[group_key].append(regular_offering)

        carried_course_ids = {
            row.id
            for rows in carried_by_student.values()
            for row in rows
        }
        carried_offerings_by_course_id: dict[int, list[CourseOffering]] = defaultdict(list)
        if carried_course_ids:
            carried_offerings = (
                CourseOffering.objects
                .filter(
                    year=year,
                    semester=semester_value,
                    semester_type="REGULAR",
                    course_id__in=carried_course_ids,
                )
                .select_related("course")
            )
            for carried_offering in carried_offerings:
                carried_offerings_by_course_id[carried_offering.course_id].append(carried_offering)

        all_offering_ids = {
            row.id
            for rows in offerings_by_group.values()
            for row in rows
        }
        all_offering_ids.update(
            row.id
            for rows in carried_offerings_by_course_id.values()
            for row in rows
        )

        registered_course_ids_by_student: dict[int, set[int]] = defaultdict(set)
        if all_offering_ids:
            registration_rows = (
                CourseRegistration.objects
                .filter(
                    student_id__in=student_id_list,
                    offering_id__in=all_offering_ids,
                    registration_type="REGULAR",
                )
                .select_related("offering__course")
            )
            for registration in registration_rows:
                registered_course_ids_by_student[registration.student_id].add(registration.offering.course_id)

        complete_ids: set[int] = set()
        for student in students:
            programme = student_programmes.get(student.pk)
            if programme is None:
                continue
            group_key = (programme.pk, int(student.level))
            required = list(required_by_group.get(group_key, []))
            seen_required = {row.id for row in required}
            carried = carried_by_student.get(student.pk, [])
            required.extend(row for row in carried if row.id not in seen_required)

            offering_rows = list(offerings_by_group.get(group_key, []))
            for carried_row in carried:
                offering_rows.extend(carried_offerings_by_course_id.get(carried_row.id, []))

            offering_course_ids = {offering_row.course_id for offering_row in offering_rows}
            registered_course_ids = registered_course_ids_by_student.get(student.pk, set())
            required_for_registration = [row for row in required if row.id in offering_course_ids]
            missing = [row for row in required_for_registration if row.id not in registered_course_ids]
            if not missing:
                complete_ids.add(student.pk)

        return complete_ids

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

"""Academic completion checks shared by GPA and promotion workflows."""
from __future__ import annotations

from dataclasses import dataclass

from django.db.models import Q

from api.models.academics import AcademicSession, CourseRegistration
from api.models.results import AcademicResult
from api.models.students import StudentProfile

from .base import BaseService


@dataclass(frozen=True)
class SemesterCompletion:
    student_id: str
    semester_id: str
    session_label: str
    semester_label: str
    registered_count: int
    published_count: int
    missing_course_codes: list[str]

    @property
    def is_complete(self) -> bool:
        return not self.missing_course_codes

    def as_dict(self) -> dict:
        return {
            "student_id": self.student_id,
            "semester_id": self.semester_id,
            "session_label": self.session_label,
            "semester_label": self.semester_label,
            "registered_count": self.registered_count,
            "published_count": self.published_count,
            "missing_course_codes": self.missing_course_codes,
            "is_complete": self.is_complete,
        }


class AcademicCompletionService(BaseService):
    """Determines whether registered courses have active published results."""

    service_name = "AcademicCompletionService"

    def semester_completion(
        self, student: StudentProfile, semester_id: str
    ) -> SemesterCompletion:
        year, semester = self._parse_semester_id(semester_id)
        registrations = self._registrations_for_semester(student, year, semester)
        registered_codes = sorted({
            reg.offering.course.code
            for reg in registrations
            if reg.offering_id and reg.offering.course_id
        })
        published_codes = set(
            AcademicResult.objects.filter(
                student=student,
                course_code__in=registered_codes,
                status="PUBLISHED",
                is_active_for_gpa=True,
            )
            .filter(
                Q(semester_id=semester_id)
                | Q(registration_type__in=["TRAIL", "RESIT"])
            )
            .values_list("course_code", flat=True)
        )
        missing_codes = [code for code in registered_codes if code not in published_codes]
        return SemesterCompletion(
            student_id=student.student_id,
            semester_id=semester_id,
            session_label=self._session_label(year),
            semester_label=self._semester_label(year, semester),
            registered_count=len(registered_codes),
            published_count=len(registered_codes) - len(missing_codes),
            missing_course_codes=missing_codes,
        )

    def session_completion(
        self, student: StudentProfile, session: AcademicSession
    ) -> dict:
        semester_ids = self.registered_semester_ids_for_session(student, session)
        semesters = [self.semester_completion(student, sid) for sid in semester_ids]
        missing = sorted({
            code
            for completion in semesters
            for code in completion.missing_course_codes
        })
        return {
            "student_id": student.student_id,
            "academic_session": session.label,
            "registered_count": sum(c.registered_count for c in semesters),
            "published_count": sum(c.published_count for c in semesters),
            "missing_course_codes": missing,
            "is_complete": not missing,
            "semesters": [c.as_dict() for c in semesters],
        }

    def registered_semester_ids(
        self, student: StudentProfile, *, course_codes: set[str] | None = None,
    ) -> list[str]:
        registrations = CourseRegistration.objects.filter(student=student)
        if course_codes is not None:
            registrations = registrations.filter(offering__course__code__in=course_codes)
        pairs = (
            registrations
            .values_list("offering__year", "offering__semester")
            .distinct()
        )
        return sorted(
            [self._make_semester_id(year, semester) for year, semester in pairs],
            key=self.semester_sort_key,
        )

    def registered_semester_ids_for_session(
        self, student: StudentProfile, session: AcademicSession
    ) -> list[str]:
        semesters = list(
            session.semesters.values_list("semester_number", flat=True)
        )
        qs = CourseRegistration.objects.filter(
            student=student,
            offering__year=session.start_year,
        )
        if semesters:
            qs = qs.filter(offering__semester__in=[str(s) for s in semesters])
        pairs = qs.values_list("offering__year", "offering__semester").distinct()
        return sorted(
            [self._make_semester_id(year, semester) for year, semester in pairs],
            key=self.semester_sort_key,
        )

    def completed_semester_ids(self, student: StudentProfile) -> list[str]:
        return [
            sid
            for sid in self.registered_semester_ids(student)
            if self.semester_completion(student, sid).is_complete
        ]

    def semester_sort_key(self, semester_id: str) -> tuple[int, int, str]:
        year, semester = self._parse_semester_id(semester_id)
        try:
            sem_num = int(semester)
        except (TypeError, ValueError):
            sem_num = 0
        return year, sem_num, semester_id

    def _registrations_for_semester(
        self, student: StudentProfile, year: int, semester: str
    ) -> list[CourseRegistration]:
        return list(
            CourseRegistration.objects.filter(
                student=student,
                offering__year=year,
                offering__semester=semester,
            ).select_related("offering", "offering__course")
        )

    def _parse_semester_id(self, semester_id: str) -> tuple[int, str]:
        parts = (semester_id or "").split("_")
        if len(parts) >= 3:
            try:
                return int(parts[0]), parts[2]
            except ValueError:
                pass
        return 0, ""

    def _make_semester_id(self, year: int, semester: str) -> str:
        return f"{year}_{year + 1}_{semester}"

    def _session_label(self, year: int) -> str:
        if not year:
            return ""
        return f"{year}/{year + 1}"

    def _semester_label(self, year: int, semester: str) -> str:
        label = self._session_label(year)
        if not semester:
            return label
        return f"{label} Semester {semester}".strip()

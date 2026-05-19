from __future__ import annotations

import csv
from dataclasses import dataclass
from datetime import datetime, timezone as datetime_timezone
from io import StringIO

from django.core.paginator import Paginator
from django.db.models import Count, Q, QuerySet

from api.models import (
    AcademicResult,
    AcademicSession,
    GraduationRecord,
    ProgrammeCourse,
    StudentProfile,
    StudentProgrammeYearHistory,
)
from api.services.promotion_rules import resolve_programme_for_student
from api.services.promotion_service import FAILING_GRADES, PromotionService


LEVEL_MAP = {1: 100, 2: 200, 3: 300, 4: 400, 5: 500, 6: 600}


@dataclass(frozen=True)
class AnalyticsFilters:
    academic_session_id: int | None = None
    department: str | None = None
    programme: str | None = None
    level: int | None = None
    gender: str | None = None
    completion_year: int | None = None
    graduation_year: int | None = None
    search: str | None = None
    page: int = 1
    page_size: int = 50


def normalise_gender(value: str | None) -> str:
    cleaned = (value or "").strip().upper()
    if cleaned == "MALE":
        return "Male"
    if cleaned == "FEMALE":
        return "Female"
    return "Unknown"


class DashboardAnalyticsService:
    def __init__(self):
        self.promotion_service = PromotionService()

    def resolve_session(self, session_id: int | None) -> AcademicSession:
        if session_id:
            return AcademicSession.objects.get(pk=session_id)
        return AcademicSession.objects.order_by("-start_year").first()

    def scoped_students(self, user) -> QuerySet[StudentProfile]:
        qs = (
            StudentProfile.objects.select_related("user")
            .filter(status="Active")
            .exclude(academic_standing="GRADUATED")
            .order_by("student_id")
        )
        if user.groups.filter(name="HOD").exists() and not user.groups.filter(name="Admin").exists():
            department = getattr(getattr(user, "staff_profile", None), "department", "")
            return qs.filter(department__iexact=department) if department else qs.none()
        return qs

    def scoped_graduation_records(self, user) -> QuerySet[GraduationRecord]:
        qs = GraduationRecord.objects.select_related("student", "student__user").order_by("student__student_id")
        if user.groups.filter(name="HOD").exists() and not user.groups.filter(name="Admin").exists():
            department = getattr(getattr(user, "staff_profile", None), "department", "")
            return qs.filter(student__department__iexact=department) if department else qs.none()
        return qs

    def level_counts(self, students: QuerySet[StudentProfile], session: AcademicSession) -> dict:
        levels: dict[int, dict] = {}

        def add_row(level: int | None, gender: str | None, count: int = 1):
            if not level:
                return
            row = levels.setdefault(
                int(level),
                {"level": int(level), "total": 0, "gender": {"Male": 0, "Female": 0, "Unknown": 0}},
            )
            label = normalise_gender(gender)
            row["total"] += int(count)
            row["gender"][label] = row["gender"].get(label, 0) + int(count)

        history_map = {
            row["student_id"]: row["programme_year"]
            for row in StudentProgrammeYearHistory.objects.filter(academic_session=session, student__in=students)
            .values("student_id", "programme_year")
        }
        for student in students:
            programme_year = history_map.get(student.id)
            candidate_level = (
                LEVEL_MAP.get(programme_year, programme_year * 100)
                if programme_year
                else student.level
            )
            add_row(self._normalised_level(student, candidate_level), student.sex)

        rows = sorted(levels.values(), key=lambda item: item["level"])
        return {
            "academic_session_id": session.id,
            "academic_session_label": session.label,
            "total": sum(row["total"] for row in rows),
            "levels": rows,
        }

    def programme_counts(self, students: QuerySet[StudentProfile], session: AcademicSession) -> dict:
        grouped: dict[tuple[str, str], dict] = {}
        rows = students.values("department", "program", "sex").annotate(count=Count("id"))
        for row in rows:
            department = row["department"] or "Unassigned"
            programme = row["program"] or "Unassigned"
            key = (department, programme)
            item = grouped.setdefault(
                key,
                {
                    "department": department,
                    "programme": programme,
                    "total": 0,
                    "gender": {"Male": 0, "Female": 0, "Unknown": 0},
                },
            )
            label = normalise_gender(row["sex"])
            item["total"] += int(row["count"])
            item["gender"][label] = item["gender"].get(label, 0) + int(row["count"])
        programmes = sorted(grouped.values(), key=lambda item: (item["department"], item["programme"]))
        return {
            "academic_session_id": session.id,
            "academic_session_label": session.label,
            "total": sum(row["total"] for row in programmes),
            "programmes": programmes,
        }

    def graduation_eligible(self, students: QuerySet[StudentProfile], session: AcademicSession) -> dict:
        grouped: dict[tuple[str, str], dict] = {}
        for student in students.prefetch_related("registrations__offering__course", "results", "holds"):
            programme = resolve_programme_for_student(student)
            programme_duration = getattr(programme, "duration_years", None) or student.current_programme_year
            result = self.promotion_service.graduation_eligibility_result(student, session, programme_duration)
            if not result["eligible"]:
                continue
            department = student.department or "Unassigned"
            programme_name = student.program or getattr(programme, "name", "") or "Unassigned"
            key = (department, programme_name)
            item = grouped.setdefault(
                key,
                {
                    "department": department,
                    "programme": programme_name,
                    "total": 0,
                    "gender": {"Male": 0, "Female": 0, "Unknown": 0},
                },
            )
            label = normalise_gender(student.sex)
            item["total"] += 1
            item["gender"][label] = item["gender"].get(label, 0) + 1
        programmes = sorted(grouped.values(), key=lambda item: (item["department"], item["programme"]))
        return {
            "academic_session_id": session.id,
            "academic_session_label": session.label,
            "total": sum(row["total"] for row in programmes),
            "programmes": programmes,
        }

    def earlier_completion(self, records: QuerySet[GraduationRecord], session: AcademicSession) -> dict:
        years = self._graduation_years_for_session(session)
        grouped: dict[tuple[str, str], dict] = {}
        for record in records.filter(graduation_year__in=years):
            student = record.student
            completion_session = self._completion_session_for_student(student)
            if not completion_session or completion_session.start_year >= session.start_year:
                continue
            department = student.department or "Unassigned"
            programme_name = student.program or record.program_name or "Unassigned"
            key = (department, programme_name)
            item = grouped.setdefault(
                key,
                {
                    "department": department,
                    "programme": programme_name,
                    "total": 0,
                    "gender": {"Male": 0, "Female": 0, "Unknown": 0},
                    "completion_sessions": {},
                },
            )
            label = normalise_gender(student.sex)
            item["total"] += 1
            item["gender"][label] = item["gender"].get(label, 0) + 1
            item["completion_sessions"][completion_session.label] = item["completion_sessions"].get(completion_session.label, 0) + 1
        programmes = sorted(grouped.values(), key=lambda item: (item["department"], item["programme"]))
        return {
            "academic_session_id": session.id,
            "academic_session_label": session.label,
            "total": sum(row["total"] for row in programmes),
            "programmes": programmes,
        }

    def student_rows(self, students: QuerySet[StudentProfile], records: QuerySet[GraduationRecord], filters: AnalyticsFilters) -> dict:
        session = self.resolve_session(filters.academic_session_id)
        records_by_student_id = {record.student_id: record for record in records}
        completion_by_student_id: dict[int, AcademicSession | None] = {}
        rows = []

        filtered = students
        if filters.department:
            filtered = filtered.filter(department__iexact=filters.department)
        if filters.programme:
            filtered = filtered.filter(program__iexact=filters.programme)
        if filters.gender:
            filtered = filtered.filter(sex__iexact=filters.gender)
        if filters.search:
            term = filters.search
            filtered = filtered.filter(
                Q(student_id__icontains=term)
                | Q(user__first_name__icontains=term)
                | Q(user__last_name__icontains=term)
            )

        for student in filtered:
            level = self._level_for_student(student, session)
            if filters.level and level != filters.level:
                continue
            completion_session = self._completion_session_for_student(student)
            completion_by_student_id[student.id] = completion_session
            if filters.completion_year and (not completion_session or completion_session.start_year != filters.completion_year):
                continue
            record = records_by_student_id.get(student.id)
            if filters.graduation_year and (not record or record.graduation_year != filters.graduation_year):
                continue
            programme = resolve_programme_for_student(student)
            programme_duration = getattr(programme, "duration_years", None) or student.current_programme_year
            eligible = self.promotion_service.graduation_eligibility_result(student, session, programme_duration)["eligible"]
            rows.append(self._student_row(student, level, completion_session, record, eligible))

        paginator = Paginator(rows, max(1, min(filters.page_size, 100)))
        page_obj = paginator.get_page(max(1, filters.page))
        return {
            "academic_session_id": session.id,
            "academic_session_label": session.label,
            "count": paginator.count,
            "page": page_obj.number,
            "page_size": paginator.per_page,
            "num_pages": paginator.num_pages,
            "results": list(page_obj.object_list),
        }

    def export_student_rows(self, students: QuerySet[StudentProfile], records: QuerySet[GraduationRecord], filters: AnalyticsFilters) -> str:
        data = self.student_rows(students, records, AnalyticsFilters(**{**filters.__dict__, "page": 1, "page_size": 100000}))
        out = StringIO()
        writer = csv.DictWriter(
            out,
            fieldnames=[
                "student_id",
                "name",
                "department",
                "programme",
                "level",
                "gender",
                "completion_session",
                "graduation_year",
                "graduation_eligible",
            ],
        )
        writer.writeheader()
        for row in data["results"]:
            writer.writerow(row)
        return out.getvalue()

    def _student_row(self, student: StudentProfile, level: int, completion_session: AcademicSession | None, record: GraduationRecord | None, eligible: bool) -> dict:
        return {
            "student_id": student.student_id,
            "name": student.user.get_full_name() or student.student_id,
            "department": student.department or "Unassigned",
            "programme": student.program or "Unassigned",
            "level": level,
            "gender": normalise_gender(student.sex),
            "completion_session": completion_session.label if completion_session else "",
            "graduation_year": record.graduation_year if record else None,
            "graduation_eligible": bool(eligible),
        }

    def _level_for_student(self, student: StudentProfile, session: AcademicSession) -> int:
        history = StudentProgrammeYearHistory.objects.filter(student=student, academic_session=session).first()
        if history:
            return self._normalised_level(student, LEVEL_MAP.get(history.programme_year, history.programme_year * 100))
        return self._normalised_level(student, int(student.level or 0))

    def _normalised_level(self, student: StudentProfile, level: int | None) -> int:
        level = int(level or 0)
        programme = resolve_programme_for_student(student)
        duration = int(getattr(programme, "duration_years", 0) or 0)
        if duration > 0:
            return min(level, duration * 100)
        return level

    def _completion_session_for_student(self, student: StudentProfile) -> AcademicSession | None:
        programme = resolve_programme_for_student(student)
        required_codes = set()
        if programme:
            required_codes = set(
                ProgrammeCourse.objects.filter(programme=programme, is_compulsory=True)
                .values_list("course__code", flat=True)
            )
        results = AcademicResult.objects.filter(student=student, status="PUBLISHED", is_active_for_gpa=True)
        if required_codes:
            results = results.filter(course_code__in=required_codes)
        passing_results = []
        for result in results.exclude(grade__in=FAILING_GRADES).exclude(grade_letter__in=FAILING_GRADES):
            session_start = self._session_start_from_semester_id(result.semester_id)
            if session_start is None:
                session_start = self._session_start_from_published_at(result.published_at)
            if session_start is not None:
                passing_results.append((session_start, result.published_at or datetime.min.replace(tzinfo=datetime_timezone.utc), result.id))
        if not passing_results:
            return None
        start_year = max(passing_results)[0]
        return AcademicSession.objects.filter(start_year=start_year).first()

    def _session_start_from_semester_id(self, semester_id: str | None) -> int | None:
        if not semester_id:
            return None
        try:
            return int(str(semester_id).split("_", 1)[0])
        except (TypeError, ValueError):
            return None

    def _session_start_from_published_at(self, published_at) -> int | None:
        if not published_at:
            return None
        year = published_at.year
        return year if published_at.month >= 8 else year - 1

    def _graduation_years_for_session(self, session: AcademicSession) -> set[int]:
        return {int(session.start_year), int(session.start_year) + 1}

from django.contrib.auth.models import Group, User
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from api.models import (
    AcademicResult,
    AcademicSession,
    Course,
    Department,
    GraduationRecord,
    Programme,
    ProgrammeCourse,
    StaffProfile,
    StudentProfile,
    StudentProgrammeYearHistory,
)


def _user(username, group_name):
    user = User.objects.create_user(username=username, password="x", is_staff=True)
    group, _ = Group.objects.get_or_create(name=group_name)
    user.groups.add(group)
    return user


def _student(student_id, programme, *, sex="MALE", status="Active"):
    user = User.objects.create_user(username=f"{student_id.lower()}-uid", password="x", first_name=student_id)
    return StudentProfile.objects.create(
        user=user,
        firebase_uid=user.username,
        student_id=student_id,
        department=programme.department.name,
        program=str(programme.id),
        current_programme_year=programme.duration_years,
        level=programme.duration_years * 100,
        sex=sex,
        status=status,
        academic_standing="GOOD_STANDING",
        cgpa=2.5,
    )


class DashboardAnalyticsApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.session = AcademicSession.objects.create(start_year=2026, label="2026/2027")
        self.old_session = AcademicSession.objects.create(start_year=2025, label="2025/2026")
        self.nursing = Department.objects.create(name="Nursing", code="NUR")
        self.midwifery = Department.objects.create(name="Midwifery", code="MID")
        self.nursing_programme = Programme.objects.create(
            name="Diploma Nursing",
            award_type="DIPLOMA",
            duration_years=3,
            department=self.nursing,
        )
        self.midwifery_programme = Programme.objects.create(
            name="Diploma Midwifery",
            award_type="DIPLOMA",
            duration_years=3,
            department=self.midwifery,
        )
        self.admin = _user("analytics-admin", "Admin")
        self.hod = _user("analytics-hod", "HOD")
        StaffProfile.objects.create(
            user=self.hod,
            firebase_uid=self.hod.username,
            role="HOD",
            department="Nursing",
        )
        self.nursing_student = _student("NUR1001", self.nursing_programme, sex="FEMALE")
        self.midwifery_student = _student("MID1001", self.midwifery_programme, sex="")
        self.alumni = _student("NUR-ALUM", self.nursing_programme, status="Alumni")
        StudentProgrammeYearHistory.objects.create(
            student=self.nursing_student,
            academic_session=self.session,
            programme_year=2,
        )

    def test_admin_level_counts_include_all_active_non_alumni_students(self):
        self.client.force_authenticate(user=self.admin)
        response = self.client.get(f"/api/v1/dashboard/level-counts/?academic_session_id={self.session.id}")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["total"], 2)
        levels = {row["level"]: row for row in response.data["levels"]}
        self.assertEqual(levels[200]["gender"]["Female"], 1)
        self.assertEqual(levels[300]["gender"]["Unknown"], 1)

    def test_hod_level_counts_are_department_scoped(self):
        self.client.force_authenticate(user=self.hod)
        response = self.client.get(f"/api/v1/dashboard/level-counts/?academic_session_id={self.session.id}")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["total"], 1)
        self.assertEqual(response.data["levels"][0]["level"], 200)

    def test_level_counts_do_not_expose_levels_beyond_programme_duration(self):
        StudentProgrammeYearHistory.objects.create(
            student=self.midwifery_student,
            academic_session=self.session,
            programme_year=6,
        )

        self.client.force_authenticate(user=self.admin)
        response = self.client.get(f"/api/v1/dashboard/level-counts/?academic_session_id={self.session.id}")

        self.assertEqual(response.status_code, 200)
        levels = {row["level"] for row in response.data["levels"]}
        self.assertNotIn(600, levels)
        self.assertIn(300, levels)

    def test_earlier_completion_requires_graduation_record_for_selected_year(self):
        course = Course.objects.create(code="NUR301", title="Nursing Project", credits=3, department="Nursing")
        ProgrammeCourse.objects.create(
            programme=self.nursing_programme,
            course=course,
            level_id=300,
            semester_number=2,
            is_compulsory=True,
        )
        AcademicResult.objects.create(
            student=self.nursing_student,
            course_code=course.code,
            score=70,
            grade="A",
            grade_letter="A",
            status="PUBLISHED",
            is_active_for_gpa=True,
            semester_id="2025_2026_2",
            published_at=timezone.now(),
        )
        GraduationRecord.objects.create(
            student=self.nursing_student,
            student_name="NUR1001",
            cgpa=2.5,
            award="Pass",
            program_name="Diploma Nursing",
            graduation_year=2027,
            graduation_semester="2",
            graduated_by="admin",
        )
        no_record = _student("NUR1002", self.nursing_programme)
        AcademicResult.objects.create(
            student=no_record,
            course_code=course.code,
            score=70,
            grade="A",
            grade_letter="A",
            status="PUBLISHED",
            is_active_for_gpa=True,
            semester_id="2025_2026_2",
            published_at=timezone.now(),
        )

        self.client.force_authenticate(user=self.admin)
        response = self.client.get(f"/api/v1/dashboard/earlier-completion/?academic_session_id={self.session.id}")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["total"], 1)
        self.assertEqual(response.data["programmes"][0]["programme"], str(self.nursing_programme.id))

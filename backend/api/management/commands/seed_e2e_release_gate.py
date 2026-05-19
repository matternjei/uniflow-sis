"""Prepare deterministic local data for Playwright go-live checks."""

from datetime import timedelta

from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone


class Command(BaseCommand):
    help = "Seed non-production E2E release-gate data."

    def handle(self, *args, **options):
        from django.conf import settings
        from django.contrib.auth.models import User
        from api.models import (
            AcademicConfig,
            AcademicResult,
            AcademicSession,
            Course,
            CourseOffering,
            CourseRegistration,
            Programme,
            ResitMount,
            Semester,
            StudentProfile,
            TutorAssessment,
        )

        if getattr(settings, "ENVIRONMENT", "local").lower() == "production":
            raise CommandError("Refusing to seed E2E release-gate data in production.")

        call_command("seed_test_identifiers")

        with transaction.atomic():
            session, _ = AcademicSession.objects.update_or_create(
                start_year=2027,
                defaults={
                    "label": "2027/2028",
                    "bypass_attendance_check": True,
                },
            )
            Semester.objects.update_or_create(
                academic_session=session,
                sequence=1,
                defaults={
                    "semester_number": 1,
                    "semester_type": "REGULAR",
                    "label": "FIRST SEMESTER",
                },
            )
            AcademicConfig.objects.update_or_create(
                academic_year="2027/2028",
                semester="1",
                defaults={
                    "is_open": True,
                    "fee_gate_open": True,
                },
            )

            course = self._ensure_hap_course(
                Course,
                AcademicResult,
                ResitMount,
                TutorAssessment,
            )
            tutor = User.objects.get(email="s.smith@ntcbolga.edu")
            programme_id = self._programme_id_for_hap(Programme, CourseOffering)

            offering, _ = CourseOffering.objects.update_or_create(
                course=course,
                year=2027,
                semester="1",
                level=100,
                semester_type="REGULAR",
                programme_id=programme_id,
                defaults={
                    "tutor": tutor,
                    "type": "CORE",
                    "capacity": 60,
                    "is_registration_open": True,
                    "registration_deadline": timezone.now() + timedelta(days=30),
                    "grading_type": "STANDARD",
                },
            )

            students = StudentProfile.objects.filter(
                user__email__in=["alex@ntcbolga.edu", "maria@ntcbolga.edu"]
            )
            created = 0
            for student in students:
                _, was_created = CourseRegistration.objects.get_or_create(
                    student=student,
                    offering=offering,
                    defaults={"registration_type": "REGULAR"},
                )
                created += int(was_created)

        self.stdout.write(
            self.style.SUCCESS(
                "E2E release-gate seed ready: HAP 111 mounted for 2027/2028 "
                f"semester 1 as offering {offering.id}; registrations created={created}."
            )
        )

    def _ensure_hap_course(self, Course, AcademicResult, ResitMount, TutorAssessment):
        canonical = Course.objects.filter(code="HAP 111").first()
        legacy = Course.objects.filter(code="HAP111").first()

        if canonical is None and legacy is not None:
            legacy.code = "HAP 111"
            legacy.save(update_fields=["code"])
            canonical = legacy
        elif canonical is None:
            canonical = Course.objects.create(
                code="HAP 111",
                title="Human Anatomy and Physiology I",
                credits=3,
                department="Registered General Nursing",
            )

        AcademicResult.objects.filter(course_code="HAP111").update(course_code="HAP 111")
        ResitMount.objects.filter(course_code="HAP111").update(course_code="HAP 111")
        TutorAssessment.objects.filter(course_id="HAP111").update(course_id="HAP 111")
        return canonical

    def _programme_id_for_hap(self, Programme, CourseOffering) -> str:
        existing = (
            CourseOffering.objects.filter(course__code__in=["HAP 111", "HAP111"])
            .exclude(programme_id="")
            .values_list("programme_id", flat=True)
            .first()
        )
        if existing:
            return str(existing)
        programme = Programme.objects.order_by("id").first()
        return str(programme.id) if programme else ""

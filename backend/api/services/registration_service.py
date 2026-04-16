"""
RegistrationService — fail-closed eligibility gate for course registration.

This service owns the eligibility check (AcademicConfig + fee gate + bill).
The per-offering checks (registration open, deadline, on-behalf-of guard)
remain in ``CourseRegistrationViewSet.create`` because they depend on
serialiser-validated data and request-user context that belongs in the view.

Gate semantics (fail-closed by design — Rule 8 idempotence applies to writes,
not to eligibility):
  1. AcademicConfig row must exist for (academic_year, semester) and ``is_open``.
  2. ``AcademicConfig.fee_gate_open`` must be True. Default is False so until the
     bursary explicitly opens the gate, registration is blocked.
  3. ``StudentBill`` must exist and ``status == 'PAID'``.

The legacy ``SystemFeatureFlag('fee_gate_enabled')`` kill-switch is preserved:
if it is present and disabled, the fee-gate and bill checks are skipped.
This gives ops a "panic escape hatch" without touching the per-config flag.
"""
from __future__ import annotations

from django.db import transaction
from rest_framework.exceptions import ValidationError

from api.models.academics import AcademicConfig, CourseOffering, CourseRegistration
from api.models.finance import StudentBill
from api.models.students import StudentProfile
from api.models.system import SystemFeatureFlag

from .base import BaseService


def _parse_semester_id(semester_id: str) -> tuple[str, str]:
    """
    '2024_2025_1' → ('2024/2025', '1')
    """
    parts = (semester_id or "").split("_")
    if len(parts) != 3:
        raise ValueError(
            f"Invalid semester_id format: '{semester_id}'. Expected '2024_2025_1'."
        )
    return f"{parts[0]}/{parts[1]}", parts[2]


class RegistrationService(BaseService):
    service_name = "RegistrationService"

    def validate_registration_eligibility(
        self, student: StudentProfile, semester_id: str
    ) -> None:
        try:
            academic_year, semester_number = _parse_semester_id(semester_id)
        except ValueError as exc:
            raise ValidationError(str(exc))

        config = AcademicConfig.objects.filter(
            academic_year=academic_year, semester=semester_number
        ).first()

        if not config or not config.is_open:
            raise ValidationError(
                "Course registration is not currently open for this semester. "
                "Contact the academic office."
            )

        # Optional ops kill-switch — when explicitly disabled, skip finance checks.
        fee_flag = SystemFeatureFlag.objects.filter(key="fee_gate_enabled").first()
        fee_gate_active = not fee_flag or fee_flag.enabled

        if fee_gate_active:
            if not config.fee_gate_open:
                raise ValidationError(
                    "Registration is temporarily locked while fee structures are "
                    "being finalised. Contact the academic office."
                )

            bill = StudentBill.objects.filter(
                student=student, semester_id=semester_id
            ).first()

            if bill is None:
                raise ValidationError(
                    "No fee record has been generated for your account this "
                    "semester. Contact the finance office to have your bill issued."
                )

            if bill.status != "PAID":
                raise ValidationError(
                    f"Registration blocked. Your bill status is '{bill.status}'. "
                    "Please clear your outstanding balance before registering."
                )

        self.log_info(
            f"Registration eligibility confirmed: "
            f"{student.student_id} / {semester_id}"
        )

    def register_courses(
        self, student: StudentProfile, offering_ids: list[int], semester_id: str
    ) -> list:
        self.validate_registration_eligibility(student, semester_id)
        registrations = []

        with transaction.atomic():
            for offering_id in offering_ids:
                try:
                    offering = CourseOffering.objects.get(id=offering_id)
                except CourseOffering.DoesNotExist:
                    raise ValidationError(
                        f"Course offering {offering_id} does not exist."
                    )

                if not offering.is_registration_open:
                    raise ValidationError(
                        f"Registration for '{offering.course.title}' is not open."
                    )

                reg, created = CourseRegistration.objects.get_or_create(
                    student=student,
                    offering=offering,
                )
                if created:
                    registrations.append(reg)
                    self.log_info(
                        f"Registered {student.student_id} "
                        f"→ offering {offering_id} ({semester_id})"
                    )

        return registrations

"""
RegistrationService — eligibility gate for course registration.

This service owns the eligibility check (AcademicConfig + fee gate + bill).
The per-offering checks (registration open, deadline, on-behalf-of guard)
remain in ``CourseRegistrationViewSet.create`` because they depend on
serialiser-validated data and request-user context that belongs in the view.

Gate semantics — presence-of-policy design:
  1. AcademicConfig row must exist for (academic_year, semester) and ``is_open``.
  2. Fee-gate checks fire only when an active ``FeeItem`` exists for the
     semester. If finance has not configured a fee structure, registration is
     unrestricted (the school may be billing through an external system).
  3. When a ``FeeItem`` exists: ``AcademicConfig.fee_gate_open`` must be True
     AND ``StudentBill`` must exist with ``status == 'PAID'``.

Kill-switches (both preserved):
  - ``SystemFeatureFlag('fee_gate_enabled')`` — global ops escape hatch.
  - ``AcademicConfig.fee_gate_open`` — per-semester bursary acknowledgement.
"""
from __future__ import annotations

from django.db import transaction
from rest_framework.exceptions import ValidationError

from api.models.academics import AcademicConfig, CourseOffering, CourseRegistration
from api.models.finance import FeeItem, StudentBill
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
            # Presence-of-policy: the gate fires only when finance has actually
            # configured a fee structure for this semester. If no FeeItem exists,
            # the school is billing externally — registration is unrestricted.
            fee_item_configured = FeeItem.objects.filter(
                semester_id=semester_id, is_active=True
            ).exists()

            if not fee_item_configured:
                self.log_info(
                    f"Fee gate skipped — no FeeItem configured for {semester_id}"
                )
            else:
                if not config.fee_gate_open:
                    raise ValidationError(
                        "Registration is temporarily locked while fee structures "
                        "are being finalised. Contact the academic office."
                    )

                bill = StudentBill.objects.filter(
                    student=student, semester_id=semester_id
                ).first()

                if bill is None:
                    raise ValidationError(
                        "No fee record has been generated for your account this "
                        "semester. Contact the finance office to have your bill "
                        "issued."
                    )

                if bill.status != "PAID":
                    raise ValidationError(
                        f"Registration blocked. Your bill status is "
                        f"'{bill.status}'. Please clear your outstanding balance "
                        "before registering."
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

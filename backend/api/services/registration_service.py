"""
RegistrationService - eligibility gate for course registration.

This service owns the eligibility check for AcademicConfig, fee readiness, and
student bills. Per-offering checks remain in CourseRegistrationViewSet because
they depend on serializer-validated data and request-user context.

Gate semantics:
  1. AcademicConfig row must exist for (academic_year, semester) and be open.
  2. When the finance gate is enabled, AcademicConfig.fee_gate_open must be
     explicitly true. If no active FeeItem exists, that flag is the explicit
     external-billing/open-registration acknowledgement.
  3. When active FeeItems exist, StudentBill must exist with status == PAID.
"""
from __future__ import annotations

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from api.models.academics import AcademicConfig, CourseOffering, CourseRegistration, RegistrationClearance
from api.models.finance import FeeItem, StudentBill
from api.models.students import StudentProfile
from api.models.system import SystemFeatureFlag

from .base import BaseService


def _parse_semester_id(semester_id: str) -> tuple[str, str]:
    parts = (semester_id or "").split("_")
    if len(parts) == 4 and parts[3].upper() == "RESIT":
        parts = parts[:3]
    if len(parts) != 3:
        raise ValueError(
            f"Invalid semester_id format: '{semester_id}'. Expected '2024_2025_1' or '2024_2025_1_RESIT'."
        )
    return f"{parts[0]}/{parts[1]}", parts[2]


class RegistrationService(BaseService):
    service_name = "RegistrationService"

    def schedule_gate_closed(self, config: AcademicConfig) -> bool:
        return bool(config.registration_close_at and config.registration_close_at <= timezone.now())

    def clearance_enforcement_active(self, config: AcademicConfig) -> bool:
        return bool(config.late_registration_mode or self.schedule_gate_closed(config))

    def academic_config_for_semester_id(self, semester_id: str) -> AcademicConfig:
        try:
            academic_year, semester_number = _parse_semester_id(semester_id)
        except ValueError as exc:
            raise ValidationError(str(exc))

        config = AcademicConfig.objects.filter(
            academic_year=academic_year, semester=semester_number
        ).first()
        if not config:
            raise ValidationError(
                "Course registration is not currently open for this semester. "
                "Contact the academic office."
            )
        return config

    def validate_registration_eligibility(
        self, student: StudentProfile, semester_id: str
    ) -> None:
        config = self.academic_config_for_semester_id(semester_id)
        clearance_enforced = self.clearance_enforcement_active(config)

        if not config.is_open and not clearance_enforced:
            raise ValidationError(
                "Course registration is not currently open for this semester. "
                "Contact the academic office."
            )

        fee_flag = SystemFeatureFlag.objects.filter(key="fee_gate_enabled").first()
        fee_gate_active = not fee_flag or fee_flag.enabled

        if fee_gate_active:
            if not config.fee_gate_open and not clearance_enforced:
                raise ValidationError(
                    "Registration is temporarily locked while fee structures "
                    "are being finalised. Contact the academic office."
                )

            fee_item_configured = FeeItem.objects.filter(
                semester_id=semester_id, is_active=True
            ).exists()

            if not fee_item_configured:
                self.log_info(
                    f"Fee gate opened by AcademicConfig without FeeItem for {semester_id}"
                )
            else:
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

    def existing_registration_exists(
        self,
        student: StudentProfile,
        semester_id: str,
        registration_type: str = "REGULAR",
    ) -> bool:
        academic_year, semester_number = _parse_semester_id(semester_id)
        start_year = int(academic_year.split("/")[0])
        qs = CourseRegistration.objects.filter(
            student=student,
            registration_type=registration_type,
            offering__year=start_year,
            offering__semester=semester_number,
        )
        if registration_type == "REGULAR":
            qs = qs.filter(offering__semester_type="REGULAR")
        if qs.exists():
            return True
        if registration_type == "TRAIL":
            from api.models.results import ResitRegistration
            base_semester_id = f"{start_year}_{start_year + 1}_{semester_number}"
            return ResitRegistration.objects.filter(
                student=student,
                resit_mount__semester_id__in=[base_semester_id, f"{base_semester_id}_RESIT"],
            ).exists()
        return False

    def validate_registration_clearance(
        self,
        student: StudentProfile,
        semester_id: str,
        registration_type: str = "REGULAR",
    ) -> dict:
        registration_type = (registration_type or "REGULAR").upper()
        if registration_type not in {"REGULAR", "TRAIL"}:
            registration_type = "REGULAR"
        config = self.academic_config_for_semester_id(semester_id)

        clearance = RegistrationClearance.objects.filter(
            student=student,
            academic_config=config,
            registration_type=registration_type,
        ).first()

        if clearance and clearance.status == "DENIED":
            reason = f": {clearance.reason}" if clearance.reason else "."
            raise ValidationError(f"Registration denied{reason}")

        clearance_enforced = self.clearance_enforcement_active(config)
        if not clearance_enforced:
            return {
                "late_mode": False,
                "cleared": clearance is not None and clearance.status == "CLEARED",
            }

        if self.existing_registration_exists(student, semester_id, registration_type):
            raise ValidationError(
                "Registration locked. No modifications are allowed for this semester."
            )

        if clearance and clearance.status == "CLEARED":
            return {"late_mode": True, "cleared": True}

        raise ValidationError(
            "Late registration requires clearance. Contact your department."
        )

    def register_courses(
        self, student: StudentProfile, offering_ids: list[int], semester_id: str
    ) -> list:
        self.validate_registration_clearance(student, semester_id, "REGULAR")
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
                        f"to offering {offering_id} ({semester_id})"
                    )

        return registrations

"""
UniFlow SIS — Serializers package.
"""

from .students import StudentProfileSerializer, OnboardingChecklistSerializer, GuardianProfileSerializer  # noqa: F401
from .academics import AcademicSessionSerializer, SemesterSerializer, CourseSerializer, CourseOfferingSerializer, CourseRegistrationSerializer, RegistrationClearanceSerializer, DepartmentSerializer, ProgrammeSerializer, ProgrammeCourseSerializer, CoursePrerequisiteSerializer, AcademicConfigSerializer, PromotionRuleConfigSerializer  # noqa: F401
from .results import AcademicResultSerializer, ResitMountSerializer, ResitRegistrationSerializer, GpaSnapshotSerializer, AssessmentConfigSerializer, TutorAssessmentSerializer, AssessmentComponentSerializer  # noqa: F401
from .clinical import ClinicalPostingSerializer, ClinicalAttendanceSerializer, ClinicalFacilitySerializer, ClinicalAllocationSerializer, ClinicalSkillDefinitionSerializer, ClinicalSkillLogSerializer, OsceStationSerializer, OsceScoreSerializer  # noqa: F401
from .finance import FeeItemSerializer, StudentBillSerializer, PaymentRecordSerializer, StudentBillItemSerializer  # noqa: F401
from .governance import HoldSerializer, ClearanceRecordSerializer, ClearanceItemSerializer, GraduationRecordSerializer, NmcRecordSerializer, PrivacyConsentSerializer, DataExportRequestSerializer  # noqa: F401
from .notifications import ServiceRequestSerializer, AnnouncementSerializer, AppNotificationSerializer, SmsLogSerializer, CalendarEventSerializer  # noqa: F401
from .system import UserSerializer, AuditLogSerializer, ExamSlotSerializer, ClassScheduleSerializer, SystemFeatureFlagSerializer, InstitutionSettingsSerializer, RequestTypeConfigSerializer, AttendanceRecordSerializer, AttendanceCorrectionSerializer, UserAuthMapSerializer, StaffProfileSerializer, EarlyWarningConfigSerializer, EarlyWarningInterventionSerializer, HostelSerializer, RoomSerializer, RoomAllocationSerializer, JobRunLogSerializer  # noqa: F401

__all__ = [
    'BulkMountOfferingsSerializer',
    'BulkRegistrationSerializer',
    "StudentProfileSerializer",
    "OnboardingChecklistSerializer",
    "GuardianProfileSerializer",
    "AcademicSessionSerializer",
    "SemesterSerializer",
    "CourseSerializer",
    "CourseOfferingSerializer",
    "CourseRegistrationSerializer",
    "RegistrationClearanceSerializer",
    "DepartmentSerializer",
    "ProgrammeSerializer",
    "ProgrammeCourseSerializer",
    "CoursePrerequisiteSerializer",
    "AcademicConfigSerializer",
    "PromotionRuleConfigSerializer",
    "AcademicResultSerializer",
    "ResitMountSerializer",
    "ResitRegistrationSerializer",
    "GpaSnapshotSerializer",
    "AssessmentConfigSerializer",
    "TutorAssessmentSerializer",
    "AssessmentComponentSerializer",
    "ClinicalPostingSerializer",
    "ClinicalAttendanceSerializer",
    "ClinicalFacilitySerializer",
    "ClinicalAllocationSerializer",
    "ClinicalSkillDefinitionSerializer",
    "ClinicalSkillLogSerializer",
    "OsceStationSerializer",
    "OsceScoreSerializer",
    "FeeItemSerializer",
    "StudentBillSerializer",
    "PaymentRecordSerializer",
    "StudentBillItemSerializer",
    "HoldSerializer",
    "ClearanceRecordSerializer",
    "ClearanceItemSerializer",
    "GraduationRecordSerializer",
    "NmcRecordSerializer",
    "PrivacyConsentSerializer",
    "DataExportRequestSerializer",
    "ServiceRequestSerializer",
    "AnnouncementSerializer",
    "AppNotificationSerializer",
    "SmsLogSerializer",
    "CalendarEventSerializer",
    "UserSerializer",
    "AuditLogSerializer",
    "ExamSlotSerializer",
    "ClassScheduleSerializer",
    "SystemFeatureFlagSerializer",
    "InstitutionSettingsSerializer",
    "RequestTypeConfigSerializer",
    "AttendanceRecordSerializer",
    "AttendanceCorrectionSerializer",
    "UserAuthMapSerializer",
    "StaffProfileSerializer",
    "EarlyWarningConfigSerializer",
    "EarlyWarningInterventionSerializer",
    "HostelSerializer",
    "RoomSerializer",
    "RoomAllocationSerializer",
    "JobRunLogSerializer",
]

from .academics import BulkMountOfferingsSerializer, BulkRegistrationSerializer

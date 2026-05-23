"""
UniFlow SIS — Models package.

Re-exports all domain models for backward compatibility.
Existing code can still use: from api.models import StudentProfile
"""

from .students import StudentProfile, OnboardingChecklist, GuardianProfile, StudentProgrammeYearHistory  # noqa: F401
from .academics import Course, CourseOffering, CourseRegistration, RegistrationClearance, Department, Programme, ProgrammeCourse, CoursePrerequisite, AcademicConfig, AcademicSession, Semester, PromotionRuleConfig  # noqa: F401
from .results import AcademicResult, ResitMount, ResitRegistration, GpaSnapshot, AssessmentConfig, TutorAssessment, AssessmentComponent, GradeScale  # noqa: F401
from .clinical import ClinicalPosting, ClinicalAttendance, ClinicalFacility, ClinicalAllocation, ClinicalSkillDefinition, ClinicalSkillLog, OsceStation, OsceScore  # noqa: F401
from .finance import FeeItem, StudentBill, PaymentRecord, StudentBillItem  # noqa: F401
from .governance import Hold, ClearanceRecord, ClearanceItem, GraduationRecord, NmcRecord, PrivacyConsent, DataExportRequest  # noqa: F401
from .notifications import ServiceRequest, Announcement, AppNotification, SmsLog, CalendarEvent  # noqa: F401
from .system import AuditLog, ExamSlot, ClassSchedule, SystemFeatureFlag, InstitutionSettings, RequestTypeConfig, AttendanceRecord, AttendanceCorrection, UserAuthMap, UserPermissionDeny, StaffProfile, EarlyWarningConfig, EarlyWarningIntervention, Hostel, Room, RoomAllocation, JobRunLog  # noqa: F401

__all__ = [
    "StudentProfile",
    "OnboardingChecklist",
    "GuardianProfile",
    "Course",
    "CourseOffering",
    "CourseRegistration",
    "RegistrationClearance",
    "Department",
    "Programme",
    "ProgrammeCourse",
    "CoursePrerequisite",
    "AcademicConfig",
    "PromotionRuleConfig",
    "AcademicResult",
    "ResitMount",
    "ResitRegistration",
    "GpaSnapshot",
    "AssessmentConfig",
    "TutorAssessment",
    "AssessmentComponent",
    "ClinicalPosting",
    "ClinicalAttendance",
    "ClinicalFacility",
    "ClinicalAllocation",
    "ClinicalSkillDefinition",
    "ClinicalSkillLog",
    "OsceStation",
    "OsceScore",
    "FeeItem",
    "StudentBill",
    "PaymentRecord",
    "StudentBillItem",
    "Hold",
    "ClearanceRecord",
    "ClearanceItem",
    "GraduationRecord",
    "NmcRecord",
    "PrivacyConsent",
    "DataExportRequest",
    "ServiceRequest",
    "Announcement",
    "AppNotification",
    "SmsLog",
    "CalendarEvent",
    "AuditLog",
    "ExamSlot",
    "ClassSchedule",
    "SystemFeatureFlag",
    "InstitutionSettings",
    "RequestTypeConfig",
    "AttendanceRecord",
    "AttendanceCorrection",
    "UserAuthMap",
    "UserPermissionDeny",
    "StaffProfile",
    "EarlyWarningConfig",
    "EarlyWarningIntervention",
    "Hostel",
    "Room",
    "RoomAllocation",
    "JobRunLog",
    "AcademicSession",
    "Semester",
    "GradeScale",
    "StudentProgrammeYearHistory",
]

"""
UniFlow SIS — Views package.
"""

from .permissions import _in_group, _student_profile_for_user, IsAdminGroup, IsStaffRole, IsAdminOrHOD, IsAdminOrHODOrRegistrar, IsAdminOrReadOnly, IsOwnerOrStaff  # noqa: F401
from .students import StudentViewSet, OnboardingChecklistViewSet, GuardianViewSet  # noqa: F401
from .academics import SemesterViewSet, CourseViewSet, CourseOfferingViewSet, CourseRegistrationViewSet, DepartmentViewSet, ProgrammeViewSet, ProgrammeCourseViewSet, CoursePrerequisiteViewSet, AcademicConfigViewSet  # noqa: F401
from .results import AcademicResultViewSet, ResitMountViewSet, ResitRegistrationViewSet, GpaSnapshotViewSet, AssessmentConfigViewSet, TutorAssessmentViewSet, AssessmentComponentViewSet  # noqa: F401
from .clinical import ClinicalPostingViewSet, ClinicalAttendanceViewSet, ClinicalFacilityViewSet, ClinicalAllocationViewSet, ClinicalSkillDefinitionViewSet, ClinicalSkillLogViewSet, OsceStationViewSet, OsceScoreViewSet  # noqa: F401
from .finance import FeeItemViewSet, StudentBillViewSet, PaymentViewSet, StudentBillItemViewSet  # noqa: F401
from .governance import HoldViewSet, ClearanceRecordViewSet, ClearanceItemViewSet, GraduationRecordViewSet, NmcRecordViewSet, PrivacyConsentViewSet, DataExportRequestViewSet  # noqa: F401
from .notifications import ServiceRequestViewSet, AnnouncementViewSet, AppNotificationViewSet, SmsLogViewSet, CalendarEventViewSet  # noqa: F401
from .system import health_check, get_staff_profile, get_current_user, resolve_user_email, permission_tree, role_templates, user_permissions, admin_system_reset, AuditLogViewSet, ExamSlotViewSet, ClassScheduleViewSet, SystemFeatureFlagViewSet, RequestTypeConfigViewSet, AttendanceRecordViewSet, UserAuthMapViewSet, StaffProfileViewSet, EarlyWarningConfigViewSet, EarlyWarningInterventionViewSet, HostelViewSet, RoomViewSet, RoomAllocationViewSet, JobRunLogViewSet  # noqa: F401
from .orchestration import mounting_preview, mounting_bulk_mount, mounting_clone_resit, mounting_clone_semester, promotion_preview, promotion_promote, promotion_bulk_promote_all  # noqa: F401
from .automation import automation_apply_debarment, automation_generate_trails, automation_bulk_clearance, automation_recalc_gpa  # noqa: F401

__all__ = [
    "IsAdminGroup", "IsStaffRole", "IsAdminOrHOD", "IsAdminOrHODOrRegistrar", "IsOwnerOrStaff",
    "StudentViewSet",
    "OnboardingChecklistViewSet",
    "GuardianViewSet",
    "SemesterViewSet",
    "CourseViewSet",
    "CourseOfferingViewSet",
    "CourseRegistrationViewSet",
    "DepartmentViewSet",
    "ProgrammeViewSet",
    "ProgrammeCourseViewSet",
    "CoursePrerequisiteViewSet",
    "AcademicConfigViewSet",
    "AcademicResultViewSet",
    "ResitMountViewSet",
    "ResitRegistrationViewSet",
    "GpaSnapshotViewSet",
    "AssessmentConfigViewSet",
    "TutorAssessmentViewSet",
    "AssessmentComponentViewSet",
    "ClinicalPostingViewSet",
    "ClinicalAttendanceViewSet",
    "ClinicalFacilityViewSet",
    "ClinicalAllocationViewSet",
    "ClinicalSkillDefinitionViewSet",
    "ClinicalSkillLogViewSet",
    "OsceStationViewSet",
    "OsceScoreViewSet",
    "FeeItemViewSet",
    "StudentBillViewSet",
    "PaymentViewSet",
    "StudentBillItemViewSet",
    "HoldViewSet",
    "ClearanceRecordViewSet",
    "ClearanceItemViewSet",
    "GraduationRecordViewSet",
    "NmcRecordViewSet",
    "PrivacyConsentViewSet",
    "DataExportRequestViewSet",
    "ServiceRequestViewSet",
    "AnnouncementViewSet",
    "AppNotificationViewSet",
    "AuditLogViewSet",
    "ExamSlotViewSet",
    "ClassScheduleViewSet",
    "SystemFeatureFlagViewSet",
    "RequestTypeConfigViewSet",
    "AttendanceRecordViewSet",
    "UserAuthMapViewSet",
    "StaffProfileViewSet",
    "EarlyWarningConfigViewSet",
    "EarlyWarningInterventionViewSet",
    "HostelViewSet",
    "SmsLogViewSet",
    "CalendarEventViewSet",
    "RoomViewSet",
    "RoomAllocationViewSet",
    "JobRunLogViewSet",
    "health_check",
    "get_staff_profile",
    "get_current_user",
    "permission_tree",
    "role_templates",
    "user_permissions",
    "admin_system_reset",
    "mounting_preview",
    "mounting_bulk_mount",
    "mounting_clone_resit",
    "mounting_clone_semester",
    "promotion_preview",
    "promotion_promote",
    "promotion_bulk_promote_all",
    "automation_apply_debarment",
    "automation_generate_trails",
    "automation_bulk_clearance",
    "automation_recalc_gpa",
]

"""
UniFlow SIS — API URL configuration.

All resource endpoints are registered with DRF's DefaultRouter and mounted
under /api/v1/ (from uniflow/urls.py).

Registered routes:
  GET/POST    /api/v1/students/
  GET/PATCH   /api/v1/students/{id}/
  GET/POST    /api/v1/courses/
  GET/POST    /api/v1/course-offerings/
  GET/POST    /api/v1/registrations/
  GET/POST    /api/v1/fees/
  GET/POST    /api/v1/bills/
  GET/POST    /api/v1/payments/
  GET/POST    /api/v1/results/
  GET/POST    /api/v1/resits/
  POST        /api/v1/resits/{id}/register/
  GET         /api/v1/resit-registrations/
  GET/POST    /api/v1/clinical/postings/
  GET/POST    /api/v1/clinical/attendance/

Legacy (non-router):
  GET         /api/v1/health/
  GET         /api/v1/staff/{staff_id}/
"""

from django.urls import path, include
from rest_framework.routers import DefaultRouter

from . import views
from .views.results import StudentTranscriptView, OfficialStudentTranscriptView
from .views.system import system_integrity_purge, system_integrity_scan

router = DefaultRouter()
router.register(r'students',              views.StudentViewSet,             basename='student')
router.register(r'courses',               views.CourseViewSet,              basename='course')
router.register(r'course-offerings',      views.CourseOfferingViewSet,      basename='course-offering')
router.register(r'academic-sessions',     views.AcademicSessionViewSet,     basename='academic-session')
router.register(r'semesters',             views.SemesterViewSet,            basename='semester')
router.register(r'registrations',         views.CourseRegistrationViewSet,  basename='registration')
router.register(r'registration-clearances', views.RegistrationClearanceViewSet, basename='registration-clearance')
router.register(r'fees',                  views.FeeItemViewSet,             basename='fee')
router.register(r'bills',                 views.StudentBillViewSet,         basename='bill')
router.register(r'payments',              views.PaymentViewSet,             basename='payment')
router.register(r'results',               views.AcademicResultViewSet,      basename='result')
router.register(r'resits',                views.ResitMountViewSet,          basename='resit')
router.register(r'resit-registrations',   views.ResitRegistrationViewSet,   basename='resit-registration')
router.register(r'clinical/postings',     views.ClinicalPostingViewSet,     basename='clinical-posting')
router.register(r'clinical/attendance',   views.ClinicalAttendanceViewSet,  basename='clinical-attendance')

# Phase 2–7 routes
router.register(r'departments',           views.DepartmentViewSet,           basename='department')
router.register(r'programmes',            views.ProgrammeViewSet,            basename='programme')
router.register(r'programme-courses',     views.ProgrammeCourseViewSet,      basename='programme-course')
router.register(r'course-prerequisites',  views.CoursePrerequisiteViewSet,    basename='course-prerequisite')
router.register(r'clinical/facilities',   views.ClinicalFacilityViewSet,     basename='clinical-facility')
router.register(r'clinical/allocations',  views.ClinicalAllocationViewSet,   basename='clinical-allocation')
router.register(r'clinical/skills',       views.ClinicalSkillDefinitionViewSet, basename='clinical-skill')
router.register(r'clinical/skill-logs',   views.ClinicalSkillLogViewSet,     basename='clinical-skill-log')
router.register(r'osce/stations',         views.OsceStationViewSet,          basename='osce-station')
router.register(r'osce/scores',           views.OsceScoreViewSet,            basename='osce-score')
router.register(r'holds',                 views.HoldViewSet,                 basename='hold')
router.register(r'bill-items',            views.StudentBillItemViewSet,      basename='bill-item')
router.register(r'clearance-records',     views.ClearanceRecordViewSet,      basename='clearance-record')
router.register(r'clearance-items',       views.ClearanceItemViewSet,        basename='clearance-item')
router.register(r'graduation-records',    views.GraduationRecordViewSet,     basename='graduation-record')
router.register(r'nmc-records',           views.NmcRecordViewSet,            basename='nmc-record')
router.register(r'audit-logs',            views.AuditLogViewSet,             basename='audit-log')
router.register(r'gpa-snapshots',         views.GpaSnapshotViewSet,          basename='gpa-snapshot')
router.register(r'exam-slots',            views.ExamSlotViewSet,             basename='exam-slot')
router.register(r'class-schedules',       views.ClassScheduleViewSet,        basename='class-schedule')
router.register(r'service-requests',      views.ServiceRequestViewSet,       basename='service-request')
router.register(r'announcements',         views.AnnouncementViewSet,         basename='announcement')

# Phase 1A: Migration — new routes
router.register(r'notifications',         views.AppNotificationViewSet,      basename='notification')
router.register(r'assessment-config',     views.AssessmentConfigViewSet,     basename='assessment-config')
router.register(r'tutor-assessments',     views.TutorAssessmentViewSet,      basename='tutor-assessment')
router.register(r'academic-config',       views.AcademicConfigViewSet,       basename='academic-config')
router.register(r'promotion-rules',       views.PromotionRuleConfigViewSet,  basename='promotion-rule')
router.register(r'feature-flags',         views.SystemFeatureFlagViewSet,    basename='feature-flag')
router.register(r'institution-settings',  views.InstitutionSettingsViewSet,  basename='institution-settings')
router.register(r'request-types',         views.RequestTypeConfigViewSet,    basename='request-type')
router.register(r'assessment-components', views.AssessmentComponentViewSet,  basename='assessment-component')
router.register(r'attendance',            views.AttendanceRecordViewSet,     basename='attendance')
router.register(r'attendance-corrections', views.AttendanceCorrectionViewSet, basename='attendance-correction')
router.register(r'user-auth-map',         views.UserAuthMapViewSet,          basename='user-auth-map')
router.register(r'staff-profiles',        views.StaffProfileViewSet,         basename='staff-profile')

# Early Warning
router.register(r'early-warning/config',         views.EarlyWarningConfigViewSet,        basename='early-warning-config')
router.register(r'early-warning/interventions',   views.EarlyWarningInterventionViewSet,  basename='early-warning-intervention')

# Phase 4 — Onboarding, Guardian, Hostel, SMS, Calendar, Jobs
router.register(r'onboarding',          views.OnboardingChecklistViewSet,  basename='onboarding')
router.register(r'guardians',           views.GuardianViewSet,             basename='guardian')
router.register(r'hostels',             views.HostelViewSet,               basename='hostel')
router.register(r'rooms',               views.RoomViewSet,                 basename='room')
router.register(r'room-allocations',    views.RoomAllocationViewSet,       basename='room-allocation')
router.register(r'sms-logs',            views.SmsLogViewSet,               basename='sms-log')
router.register(r'calendar-events',     views.CalendarEventViewSet,        basename='calendar-event')
router.register(r'job-logs',            views.JobRunLogViewSet,            basename='job-log')

# Phase 5 — GDPR / Privacy
router.register(r'privacy/consents',       views.PrivacyConsentViewSet,       basename='privacy-consent')
router.register(r'privacy/export-requests', views.DataExportRequestViewSet,   basename='data-export-request')

urlpatterns = [
    # ── Legacy non-router endpoints (preserved) ────────────────────────────────
    path('health/', views.health_check, name='health_check'),
    path('health/diagnostics/', views.health_diagnostics, name='health_diagnostics'),
    path('staff/<str:staff_id>/', views.get_staff_profile, name='staff_profile'),
    # ── Current user profile ──────────────────────────────────────────────────
    path('me/', views.get_current_user, name='current-user'),
    # ── Pre-login identifier → email resolution (no auth required) ───────────
    path('auth/resolve-email/', views.resolve_user_email, name='resolve-user-email'),
    path('auth/local-login/', views.local_password_login, name='local-password-login'),
    # ── Admin system reset (iterative testing) ─────────────────────────────────
    path('system/reset/', views.admin_system_reset, name='system-reset'),
    path('system/integrity/scan/', system_integrity_scan, name='system-integrity-scan'),
    path('system/integrity/purge/', system_integrity_purge, name='system-integrity-purge'),
    # ── RBAC: Permissions & Roles ─────────────────────────────────────────────
    path('permissions/tree/', views.permission_tree, name='permission-tree'),
    path('roles/', views.role_templates, name='role-templates'),
    path('users/<str:user_id>/permissions/', views.user_permissions, name='user-permissions'),
    # ── Phase 2: Transcript ────────────────────────────────────────────────────
    path('students/<str:student_id>/transcript/', StudentTranscriptView.as_view(), name='student-transcript'),
    path('students/<str:student_id>/official-transcript/', OfficialStudentTranscriptView.as_view(), name='student-official-transcript'),
    path('students/<str:student_id>/demote/', views.results.StudentDemoteView.as_view(), name='student-demote'),
    # ── Phase 2: Mounting orchestration (ADMIN or HOD) ─────────────────────────
    path('mounting/preview/',     views.mounting_preview,     name='mounting-preview'),
    path('mounting/bulk-mount/',  views.mounting_bulk_mount,  name='mounting-bulk-mount'),
    path('mounting/clone-resit/',    views.mounting_clone_resit,    name='mounting-clone-resit'),
    path('mounting/clone-semester/', views.mounting_clone_semester, name='mounting-clone-semester'),
    path('resit-workflow/setup/', views.resit_workflow_setup, name='resit-workflow-setup'),
    # ── Phase 2: Promotion orchestration (ADMIN) ──────────────────────────────
    path('promotion/preview/',           views.promotion_preview,           name='promotion-preview'),
    path('promotion/promote/',           views.promotion_promote,           name='promotion-promote'),
    path('promotion/bulk-promote-all/',  views.promotion_bulk_promote_all,  name='promotion-bulk-promote-all'),
    path('promotion/card-status/',       views.promotion_card_status,       name='promotion-card-status'),
    path('dashboard/level-counts/',              views.dashboard_level_counts,              name='dashboard-level-counts'),
    path('dashboard/programme-counts/',          views.dashboard_programme_counts,          name='dashboard-programme-counts'),
    path('dashboard/graduation-eligible/',       views.dashboard_graduation_eligible,       name='dashboard-graduation-eligible'),
    path('dashboard/earlier-completion/',        views.dashboard_earlier_completion,        name='dashboard-earlier-completion'),
    path('dashboard/student-analytics/',         views.dashboard_student_analytics,         name='dashboard-student-analytics'),
    path('dashboard/student-analytics/export/',  views.dashboard_student_analytics_export,  name='dashboard-student-analytics-export'),
    # ── Automation orchestration (ADMIN/HOD; opt-in per row in AdminSettings) ──
    path('automation/apply-debarment/',  views.automation_apply_debarment,  name='automation-apply-debarment'),
    path('automation/generate-trails/',  views.automation_generate_trails,  name='automation-generate-trails'),
    path('automation/bulk-clearance/',   views.automation_bulk_clearance,   name='automation-bulk-clearance'),
    path('automation/recalc-gpa/',       views.automation_recalc_gpa,       name='automation-recalc-gpa'),
    # ── DRF router (all ViewSets) ──────────────────────────────────────────────
    path('', include(router.urls)),
]

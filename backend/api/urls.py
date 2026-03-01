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

router = DefaultRouter()
router.register(r'students',              views.StudentViewSet,             basename='student')
router.register(r'courses',               views.CourseViewSet,              basename='course')
router.register(r'course-offerings',      views.CourseOfferingViewSet,      basename='course-offering')
router.register(r'registrations',         views.CourseRegistrationViewSet,  basename='registration')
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

urlpatterns = [
    # ── Legacy non-router endpoints (preserved) ────────────────────────────────
    path('health/', views.health_check, name='health_check'),
    path('staff/<str:staff_id>/', views.get_staff_profile, name='staff_profile'),
    # ── DRF router (all ViewSets) ──────────────────────────────────────────────
    path('', include(router.urls)),
]

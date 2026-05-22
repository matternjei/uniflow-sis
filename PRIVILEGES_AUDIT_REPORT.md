# Admin Privileges Audit Report

Date: 2026-05-20  
Scope: Task A only - investigation and report. No enforcement changes were made.

## 1. Privileges Page Data Model

### Current save flow

The admin privileges UI lives at `pages/AdminPrivileges.tsx` and is reachable through `#/admin/privileges`. The frontend is route-guarded for `UserRole.ADMIN`, then loads four data sets:

- `GET /api/v1/permissions/tree/` through `getPermissionTree()`
- `GET /api/v1/roles/` through `getRoleTemplates()`
- `GET /api/v1/users/<user_id>/permissions/` through `getUserPermissions()`
- staff and student lists for the left-side user picker

When an admin saves, `AdminPrivileges.handleSave()` calls:

```text
POST /api/v1/users/<user_id>/permissions/
```

with camelCase frontend fields:

```json
{
  "baseRole": "HOD",
  "addPermissions": ["results.approve_dept"],
  "removePermissions": ["results.enter_ca"]
}
```

`services/api/_shared.ts` converts request keys to snake_case, so Django receives:

```json
{
  "base_role": "HOD",
  "add_permissions": ["results.approve_dept"],
  "remove_permissions": ["results.enter_ca"]
}
```

### Models receiving writes

Permission saves write to Django's built-in auth tables:

| Saved item | Django storage |
| --- | --- |
| Base role | `auth_user_groups` via `target_user.groups.set([group])` |
| Role template permissions | `auth_group_permissions` seeded by migrations |
| Individual grants/removals | `auth_user_user_permissions` via `target_user.user_permissions.add/remove()` |
| Permission definitions | `auth_permission` with content type `api.uniflow_permission` |
| Role cache for auth | `api_userauthmap.role`, updated only when `base_role` changes |
| Audit trail | `api_auditlog`, action `ROLE_PERMISSIONS_CHANGED` |

The privileges page does not write permissions into `UserAuthMap`. `UserAuthMap` stores Firebase UID, Django user mapping, and coarse role. It is synchronized when the base role changes so the authentication path can resolve the new role on later requests.

### Permission value format

Saved values are Django `Permission.codename` strings under a custom content type:

```text
app_label = api
model = uniflow_permission
```

Examples:

- `results.approve_dept`
- `results.publish`
- `fees.record_payment`
- `users.assign_roles`
- `system.settings`

These are curated codenames, not freeform labels. The source list is `PERMISSION_TREE` in `backend/api/migrations/0009_seed_permissions_and_roles.py`, with an additional Principal role migration in `0042_staffprofile_principal_role.py`.

### Role-template system

Role templates are Django `Group` records seeded by `ROLE_TEMPLATES` in `0009_seed_permissions_and_roles.py`.

Current seeded groups:

| Group | Template behavior |
| --- | --- |
| `Admin` | Receives all seeded custom permissions |
| `HOD` | Receives department, results, students, courses, registration, reports, requests, and limited finance/clinical permissions |
| `Tutor` | Receives teaching, CA entry, attendance, tutor assessment, and analytics permissions |
| `Student` | Receives own-profile/student workflow permissions |
| `Registrar` | Receives finance, registration, clearance, reports, and request-management permissions |
| `Principal` | Receives principal approval, student directory, reports, and read-oriented permissions |

`GET /api/v1/roles/` reads current `Group.permissions`; it does not read the migration constants directly. That means database changes to group permissions are reflected by the privileges page.

### `/me/` integration

`backend/api/views/system.py` injects permissions into `/me/` with `_inject_permissions()`. It returns the union of:

- group permissions from `auth_group_permissions`
- individual user permission overrides from `auth_user_user_permissions`

The frontend stores these on `user.permissions`, and `hooks/usePrivileges.ts` can check them. The audit found only `components/GuardedUI.tsx` consuming `usePrivileges()`, and no backend endpoint checks these codenames today.

### Key finding

The privileges page data is real Django permission data and is visible in `/me/`, but it is not the backend enforcement primitive. Backend enforcement currently uses role/group checks such as `IsAdminGroup`, `IsAdminOrHOD`, `IsStaffRole`, and custom ownership/scope checks.

## 2. Endpoint Enforcement Inventory

Legend:

- `role name`: checks Django group name or `is_staff`.
- `permission codename`: checks Django permission codenames such as `results.publish`.
- `custom model lookup`: checks ownership, department, assigned tutor, object status, or query scoping.
- `none`: no endpoint-specific protection beyond the project default authenticated-user requirement, or `AllowAny`.
- `Enforces privilege page data?`: whether access is controlled by codenames managed on the privileges page.

Project default DRF permission is `IsAuthenticated`, so "none" usually means "any authenticated user, with any later business checks noted separately."

| Endpoint | View class/function | Current check | Check type | Enforces privilege page data? |
| --- | --- | --- | --- | --- |
| `/api/v1/permissions/tree/` | `permission_tree` | `IsAuthenticated` decorator plus manual `_in_group(Admin)` | role name | No |
| `/api/v1/roles/` | `role_templates` | `IsAuthenticated` decorator plus manual `_in_group(Admin)` | role name | No |
| `/api/v1/users/<id>/permissions/` | `user_permissions` | `IsAuthenticated` decorator plus manual `_in_group(Admin)` | role name | No |
| `/api/v1/user-auth-map/` | `UserAuthMapViewSet` | `IsAdminGroup` | role name | No |
| `/api/v1/staff-profiles/` writes | `StaffProfileViewSet` | `IsAdminGroup`; `bulk-create` also `IsAdminGroup` | role name | No |
| `/api/v1/students/` create/update/delete | `StudentViewSet` | `IsAdminGroup`; partial self/profile update uses `IsAuthenticated` plus field restrictions | role name/custom model lookup | No |
| `/api/v1/students/<id>/promote/` | `StudentViewSet.promote` | `IsAdminGroup` | role name | No |
| `/api/v1/students/<id>/standing/` | `StudentViewSet.update_standing` | `IsAdminOrHOD` | role name | No |
| `/api/v1/students/bulk-create/` | `StudentViewSet.bulk_create` | `IsAdminGroup` | role name | No |
| `/api/v1/students/bulk-promote/` | `StudentViewSet.bulk_promote` | `IsAdminGroup` | role name | No |
| `/api/v1/students/<id>/demote/` | `StudentDemoteView` | `IsAuthenticated` + `IsAdminGroup` | role name | No |
| `/api/v1/courses/` writes | `CourseViewSet` | `IsAdminOrHOD` | role name | No |
| `/api/v1/course-offerings/` writes | `CourseOfferingViewSet` | `IsAdminOrHOD`; HOD department scope in write methods | role name/custom model lookup | No |
| `/api/v1/academic-sessions/` create | `AcademicSessionViewSet` | `IsAdminGroup` | role name | No |
| `/api/v1/academic-sessions/<id>/resit-window/` | `AcademicSessionViewSet.resit_window` | `IsAdminGroup` | role name | No |
| `/api/v1/academic-sessions/<id>/bypass-attendance-check/` | `AcademicSessionViewSet.bypass_attendance_check` | `IsAdminGroup` | role name | No |
| `/api/v1/semesters/` writes | `SemesterViewSet` | `IsAdminOrHOD` | role name | No |
| `/api/v1/departments/` writes | `DepartmentViewSet` | `IsAdminGroup` | role name | No |
| `/api/v1/programmes/` writes | `ProgrammeViewSet` | `IsAdminOrHOD`; HOD queryset scope | role name/custom model lookup | No |
| `/api/v1/programme-courses/` writes | `ProgrammeCourseViewSet` | `IsAdminOrHOD` | role name | No |
| `/api/v1/course-prerequisites/` writes | `CoursePrerequisiteViewSet` | `IsAdminOrHOD` | role name | No |
| `/api/v1/academic-config/` writes | `AcademicConfigViewSet` | `IsAdminGroup`; close-semester registration completeness gate | role name/custom model lookup | No |
| `/api/v1/promotion-rules/` all actions | `PromotionRuleConfigViewSet` | `IsAdminGroup` | role name | No |
| `/api/v1/mounting/preview/` | `mounting_preview` | `IsAuthenticated` + `IsAdminOrHOD` | role name | No |
| `/api/v1/mounting/bulk-mount/` | `mounting_bulk_mount` | `IsAuthenticated` + `IsAdminOrHOD` | role name | No |
| `/api/v1/mounting/clone-resit/` | `mounting_clone_resit` | `IsAuthenticated` + `IsAdminOrHOD` | role name | No |
| `/api/v1/mounting/clone-semester/` | `mounting_clone_semester` | `IsAuthenticated` + `IsAdminOrHOD` | role name | No |
| `/api/v1/promotion/preview/` | `promotion_preview` | `IsAuthenticated` + `IsAdminGroup` | role name | No |
| `/api/v1/promotion/promote/` | `promotion_promote` | `IsAuthenticated` + `IsAdminGroup` | role name | No |
| `/api/v1/promotion/bulk-promote-all/` | `promotion_bulk_promote_all` | `IsAuthenticated` + `IsAdminGroup` | role name | No |
| `/api/v1/promotion/card-status/` | `promotion_card_status` | `IsAuthenticated` + `IsAdminOrHOD` | role name | No |
| `/api/v1/registrations/` create/finalize/destroy | `CourseRegistrationViewSet` | `IsAuthenticated`; ownership, HOD department, fee gate, hold gate, status gates in method body | custom model lookup | No |
| `/api/v1/registrations/completeness/` | `CourseRegistrationViewSet.completeness` | `IsAdminOrHOD` | role name | No |
| `/api/v1/registrations/exam-register/` | `CourseRegistrationViewSet.exam_register` | `IsAdminOrHOD` | role name | No |
| `/api/v1/results/` create/update/partial_update | `AcademicResultViewSet` | `IsAdminOrHOD`, but methods return `405`; bulk workflow is separate | role name | No |
| `/api/v1/results/bulk-upload/` | `AcademicResultViewSet.bulk_upload` | `IsStaffRole`; HOD department and assigned-tutor context checks inside method | role name/custom model lookup | No |
| `/api/v1/results/correct/` | `AcademicResultViewSet.correct` | `IsAdminOrHOD`; HOD student department scope | role name/custom model lookup | No |
| `/api/v1/results/dept-approve/` | `AcademicResultViewSet.dept_approve` | `IsAdminOrHOD`; cross-department rejection helper | role name/custom model lookup | No |
| `/api/v1/results/dept-return/` | `AcademicResultViewSet.dept_return` | `IsAdminOrHOD`; cross-department rejection helper | role name/custom model lookup | No |
| `/api/v1/results/principal-approve/` | `AcademicResultViewSet.principal_approve` | `IsAdminOrPrincipal` | role name | No |
| `/api/v1/results/publish/` | `AcademicResultViewSet.publish` | `IsAdminGroup` | role name | No |
| `/api/v1/results/historical-import/` | `AcademicResultViewSet.historical_import` | `IsAdminGroup` | role name | No |
| `/api/v1/results/board-report/` | `AcademicResultViewSet.board_report` | `IsStaffRole` | role name | No |
| `/api/v1/results/published-summary/` | `AcademicResultViewSet.published_summary` | `IsStaffRole` | role name | No |
| `/api/v1/resits/` writes | `ResitMountViewSet` | `IsAdminOrHOD` | role name | No |
| `/api/v1/resits/<id>/register/` | `ResitMountViewSet.register_student` | `IsAuthenticated`; method performs student/eligibility checks | custom model lookup | No |
| `/api/v1/resit-registrations/` | `ResitRegistrationViewSet` | read-only `IsAuthenticated` | none | No |
| `/api/v1/gpa-snapshots/` writes | `GpaSnapshotViewSet` | `IsAdminOrHOD`; `save-snapshot` also `IsAdminOrHOD` | role name | No |
| `/api/v1/assessment-config/` writes | `AssessmentConfigViewSet` | `IsAdminOrHOD` | role name | No |
| `/api/v1/tutor-assessments/` create | `TutorAssessmentViewSet` | `IsAuthenticated`; student ownership/config/window/course checks in `perform_create` | custom model lookup | No |
| `/api/v1/tutor-assessments/` update/delete | `TutorAssessmentViewSet` | `IsAdminGroup` | role name | No |
| `/api/v1/assessment-components/` writes | `AssessmentComponentViewSet` | `IsAuthenticated`; write method permits Admin/HOD or assigned Tutor only | custom model lookup | No |
| `/api/v1/fees/` writes | `FeeItemViewSet` | `IsAdminOrHOD`; list/retrieve `IsAdminOrHODOrRegistrar` | role name | No |
| `/api/v1/fees/bulk-adjust/` | `FeeItemViewSet.bulk_adjust` | `IsAdminGroup` | role name | No |
| `/api/v1/bills/` writes | `StudentBillViewSet` | `IsAdminOrHODOrRegistrar`; HOD student department scope | role name/custom model lookup | No |
| `/api/v1/bills/bulk-generate/` | `StudentBillViewSet.bulk_generate` | `IsAdminGroup` | role name | No |
| `/api/v1/payments/` writes | `PaymentViewSet` | `IsAdminOrHODOrRegistrar`; HOD student/bill scope | role name/custom model lookup | No |
| `/api/v1/payments/collection-summary/` | `PaymentViewSet.collection_summary` | `IsAdminOrHODOrRegistrar`; HOD finance queryset scope | role name/custom model lookup | No |
| `/api/v1/bill-items/` writes | `StudentBillItemViewSet` | `IsAdminOrHODOrRegistrar`; HOD student/bill scope | role name/custom model lookup | No |
| `/api/v1/clinical/postings/` writes | `ClinicalPostingViewSet` | `IsAdminOrHOD` | role name | No |
| `/api/v1/clinical/attendance/` writes | `ClinicalAttendanceViewSet` | `IsStaffRole` | role name | No |
| `/api/v1/clinical/facilities/` writes | `ClinicalFacilityViewSet` | `IsAdminOrHOD` | role name | No |
| `/api/v1/clinical/allocations/` writes | `ClinicalAllocationViewSet` | `IsAdminOrHOD` | role name | No |
| `/api/v1/clinical/skills/` writes | `ClinicalSkillDefinitionViewSet` | `IsAdminOrHOD` | role name | No |
| `/api/v1/clinical/skill-logs/` writes | `ClinicalSkillLogViewSet` | `IsStaffRole` | role name | No |
| `/api/v1/osce/stations/` writes | `OsceStationViewSet` | `IsAdminOrHOD` | role name | No |
| `/api/v1/osce/scores/` writes | `OsceScoreViewSet` | `IsAdminOrHOD` | role name | No |
| `/api/v1/attendance/` writes | `AttendanceRecordViewSet` | `IsStaffRole`, but direct writes return `405`; aggregate endpoint is used | role name | No |
| `/api/v1/attendance/aggregate/` | `AttendanceRecordViewSet.aggregate` | `IsStaffRole`; assigned-offering check for Tutors | role name/custom model lookup | No |
| `/api/v1/attendance/summary/` | `AttendanceRecordViewSet.summary` | `IsStaffRole` | role name | No |
| `/api/v1/attendance/debarment-check/` | `AttendanceRecordViewSet.debarment_check` | `IsStaffRole`; assigned-offering check for Tutors | role name/custom model lookup | No |
| `/api/v1/attendance-corrections/` create/update/delete | `AttendanceCorrectionViewSet` | `IsStaffRole`; create checks assigned offering; approve/reject `IsAdminGroup` | role name/custom model lookup | No |
| `/api/v1/holds/` writes | `HoldViewSet` | `IsAdminOrHODOrRegistrar` | role name | No |
| `/api/v1/holds/<id>/lift/` | `HoldViewSet.lift` | `IsAdminOrHODOrRegistrar` | role name | No |
| `/api/v1/holds/check-actions/` | `HoldViewSet.check_actions` | `IsAuthenticated` | none | No |
| `/api/v1/clearance-records/` writes | `ClearanceRecordViewSet` | `IsAdminOrHODOrRegistrar`; `initiate` same | role name | No |
| `/api/v1/clearance-items/` writes | `ClearanceItemViewSet` | `IsAdminOrHODOrRegistrar` | role name | No |
| `/api/v1/graduation-records/` writes | `GraduationRecordViewSet` | `IsAdminOrHOD`; `graduate` same | role name | No |
| `/api/v1/nmc-records/` writes | `NmcRecordViewSet` | `IsAdminOrHODOrRegistrar` | role name | No |
| `/api/v1/privacy/consents/` create/revoke | `PrivacyConsentViewSet` | `IsAuthenticated`; queryset scopes to own record unless Admin | custom model lookup | No |
| `/api/v1/privacy/export-requests/` create/process/download | `DataExportRequestViewSet` | `IsAuthenticated`; ownership via queryset/object checks | custom model lookup | No |
| `/api/v1/privacy/export-requests/<id>/anonymize/` | `DataExportRequestViewSet.anonymize` | `IsAdminGroup` | role name | No |
| `/api/v1/service-requests/` writes | `ServiceRequestViewSet` | create `IsAuthenticated`; other writes `IsAdminOrHODOrRegistrar` | role name/custom model lookup | No |
| `/api/v1/announcements/` writes | `AnnouncementViewSet` | `IsStaffRole`; method guards prevent tutor impersonation/urgent/all-target misuse | role name/custom model lookup | No |
| `/api/v1/notifications/` writes | `AppNotificationViewSet` | partial update `IsAuthenticated`; other writes `IsStaffRole`; mark-all-read `IsAuthenticated` | role name/custom model lookup | No |
| `/api/v1/sms-logs/` | `SmsLogViewSet` | read-only `IsAdminOrHOD` | role name | No |
| `/api/v1/calendar-events/` writes | `CalendarEventViewSet` | `IsAdminOrReadOnly` | role name | No |
| `/api/v1/audit-logs/` | `AuditLogViewSet` | read-only `IsStaffRole` | role name | No |
| `/api/v1/exam-slots/` writes | `ExamSlotViewSet` | `IsAdminOrHOD` | role name | No |
| `/api/v1/class-schedules/` writes | `ClassScheduleViewSet` | `IsAdminOrHOD` | role name | No |
| `/api/v1/feature-flags/` writes | `SystemFeatureFlagViewSet` | `IsAdminGroup` | role name | No |
| `/api/v1/institution-settings/` writes | `InstitutionSettingsViewSet` | `IsAdminGroup` | role name | No |
| `/api/v1/request-types/` writes | `RequestTypeConfigViewSet` | `IsAdminGroup` | role name | No |
| `/api/v1/early-warning/config/` | `EarlyWarningConfigViewSet` | `IsAdminGroup` for all actions including current/update_config | role name | No |
| `/api/v1/early-warning/interventions/` writes | `EarlyWarningInterventionViewSet` | `IsStaffRole` | role name | No |
| `/api/v1/onboarding/` writes | `OnboardingChecklistViewSet` | `IsAuthenticated`; ownership/step restrictions in methods | custom model lookup | No |
| `/api/v1/onboarding/summary/` | `OnboardingChecklistViewSet.summary` | `IsStaffRole` | role name | No |
| `/api/v1/guardians/` writes | `GuardianViewSet` | `IsAdminGroup`; list/retrieve/dashboard `IsAuthenticated` with queryset scoping | role name/custom model lookup | No |
| `/api/v1/hostels/` writes/read | `HostelViewSet` | reads `IsStaffRole`; writes `IsAdminOrHOD` | role name | No |
| `/api/v1/rooms/` writes/read | `RoomViewSet` | reads `IsStaffRole`; writes `IsAdminOrHOD` | role name | No |
| `/api/v1/room-allocations/` writes | `RoomAllocationViewSet` | create/update/delete `IsAdminOrHOD` | role name | No |
| `/api/v1/room-allocations/<id>/checkout/` | `RoomAllocationViewSet.checkout` | `IsAuthenticated`; queryset scopes students to own allocation only | custom model lookup | No |
| `/api/v1/room-allocations/<id>/transfer/` | `RoomAllocationViewSet.transfer` | `IsAuthenticated`; queryset scopes students to own allocation only | custom model lookup | No |
| `/api/v1/job-logs/` | `JobRunLogViewSet` | read-only `IsAdminGroup` | role name | No |
| `/api/v1/system/reset/` | `admin_system_reset` | `IsAdminGroup` plus environment/token guard | role name/custom model lookup | No |
| `/api/v1/system/integrity/scan/` | `system_integrity_scan` | `IsAdminGroup` | role name | No |
| `/api/v1/system/integrity/purge/` | `system_integrity_purge` | `IsAdminGroup` | role name | No |
| `/api/v1/health/` | `health_check` | `AllowAny`; liveness only | none | No |
| `/api/v1/health/diagnostics/` | `health_diagnostics` | `IsAdminGroup` | role name | No |
| `/api/v1/staff/<staff_id>/` | `get_staff_profile` | `IsAuthenticated` | none | No |
| `/api/v1/me/` | `get_current_user` | `IsAuthenticated`; injects effective permissions | none | No |
| `/api/v1/auth/resolve-email/` | `resolve_user_email` | `AllowAny` plus throttle and masked output | none | No |
| `/api/v1/auth/local-login/` | `local_password_login` | `AllowAny` plus local-env gate and throttle | custom model lookup | No |

### Inventory conclusion

No audited endpoint enforces privilege-page codenames as the authorization decision. The privileges system is populated and returned to the frontend, but DRF enforcement is role/group/ownership based.

## 3. High-Risk Endpoint List

### User role assignment and privilege editing

| Endpoint | Risk | Current check |
| --- | --- | --- |
| `/api/v1/users/<id>/permissions/` | Changes base role and user permission overrides | Admin group only |
| `/api/v1/user-auth-map/` | Direct auth mapping and role cache mutation | Admin group only |
| `/api/v1/staff-profiles/`, `/bulk-create/` | Creates staff and roles; creates auth mappings | Admin group only |
| `/api/v1/students/bulk-create/` | Creates accounts/profiles at scale | Admin group only |

### Results approval, publishing, and release

| Endpoint | Risk | Current check |
| --- | --- | --- |
| `/api/v1/results/bulk-upload/` | Creates/updates result rows and CA/exam values | Staff role plus method-level scope |
| `/api/v1/results/correct/` | Reopens/corrects results | Admin or HOD |
| `/api/v1/results/dept-approve/`, `/dept-return/` | Moves results through department gate | Admin or HOD plus department scope |
| `/api/v1/results/principal-approve/` | Final academic approval | Admin or Principal |
| `/api/v1/results/publish/` | Makes results visible and updates GPA flow | Admin only |
| `/api/v1/results/historical-import/` | Imports historical academic records | Admin only |
| `/api/v1/gpa-snapshots/save-snapshot/` | Writes GPA snapshot rows | Admin or HOD |

### Finance writes

| Endpoint | Risk | Current check |
| --- | --- | --- |
| `/api/v1/fees/`, `/fees/bulk-adjust/` | Fee catalog and amount changes | Admin/HOD; bulk adjust Admin only |
| `/api/v1/bills/`, `/bills/bulk-generate/` | Bill creation and billed amount state | Admin/HOD/Registrar; bulk generate Admin only |
| `/api/v1/payments/` | Payment recording/edit/deletion | Admin/HOD/Registrar plus department scope |
| `/api/v1/bill-items/` | Line item manipulation | Admin/HOD/Registrar plus department scope |

### Academic setup

| Endpoint | Risk | Current check |
| --- | --- | --- |
| `/api/v1/academic-config/` | Opens/closes active academic period and gates | Admin only |
| `/api/v1/academic-sessions/` | Academic year creation and resit/attendance flags | Admin only |
| `/api/v1/semesters/` | Semester creation/editing | Admin or HOD |
| `/api/v1/courses/`, `/course-offerings/` | Curriculum and mounted offering state | Admin or HOD plus HOD scope on offerings |
| `/api/v1/programmes/`, `/programme-courses/`, `/course-prerequisites/` | Programme curriculum rules | Admin or HOD |
| `/api/v1/mounting/*` | Bulk course mount and clone operations | Admin or HOD |

### Promotion, graduation, demotion

| Endpoint | Risk | Current check |
| --- | --- | --- |
| `/api/v1/promotion/promote/`, `/bulk-promote-all/` | Executes promotion at scale | Admin only |
| `/api/v1/students/<id>/promote/`, `/bulk-promote/` | Student promotion actions | Admin only |
| `/api/v1/students/<id>/demote/` | Demotion | Admin only |
| `/api/v1/graduation-records/graduate/` | Graduation execution | Admin or HOD |

### System settings and configuration

| Endpoint | Risk | Current check |
| --- | --- | --- |
| `/api/v1/system/reset/` | Deletes large sets of operational data | Admin only plus token/env guard |
| `/api/v1/feature-flags/` | Enables/disables platform features | Admin only |
| `/api/v1/institution-settings/` | Institution metadata | Admin only |
| `/api/v1/request-types/` | Service request types | Admin only |
| `/api/v1/early-warning/config/` | Early warning thresholds | Admin only |
| `/api/v1/promotion-rules/` | Promotion policy | Admin only |

### Audit, export, and bulk operations

| Endpoint | Risk | Current check |
| --- | --- | --- |
| `/api/v1/audit-logs/` | Sensitive audit trail read | Staff role |
| `/api/v1/job-logs/` | Background job visibility | Admin only |
| `/api/v1/privacy/export-requests/<id>/download/` | Personal data export | Authenticated owner/Admin via queryset |
| `/api/v1/privacy/export-requests/<id>/anonymize/` | Erases/anonymizes PII | Admin only |
| `/api/v1/dashboard/student-analytics/export/` | Cohort analytics export | Admin or HOD |

## 4. Role-Permission Gap Analysis

### Admin

| Dimension | Observed state |
| --- | --- |
| Current endpoint access | Broadest access through `IsAdminGroup`, `IsAdminOrHOD`, `IsAdminOrPrincipal`, `IsAdminOrHODOrRegistrar`, and `is_staff`. |
| Privileges-page template | Admin group receives all seeded custom permissions. Frontend `usePrivileges()` also treats Admin as a bypass. |
| Gap | Low functional gap. Admin already has all role-based access and all template codenames. The main gap is conceptual: backend does not use `users.assign_roles`, `system.settings`, `results.publish`, etc.; it uses Admin group membership. |

### HOD

| Dimension | Observed state |
| --- | --- |
| Current endpoint access | Can write many academic, course, result department, registration, attendance, clinical, graduation, finance, clearance, and accommodation endpoints depending on role class and department scope. Cannot access Admin-only role management, result publish, system reset, feature flags, audit-sensitive admin configs, or promotion execution endpoints. |
| Privileges-page template | Includes broad academic and department permissions: students edit/promote, results CA/exam/submit/dept approve/return, courses create/edit/mount, registration manage, attendance manage, holds create/release, reports export, requests manage, limited user management, announcements. |
| Mismatches | Template includes `students.promote`, but several actual promotion endpoints are Admin only. Template includes `users.create`, `users.edit`, and `users.reset_password`, but staff profile/user management endpoints are mostly Admin only. Template lacks some actual HOD write abilities such as graduation execution and some finance actions available through `IsAdminOrHODOrRegistrar`/`IsAdminOrHOD`. If codename enforcement were enabled literally, HODs would lose access where templates do not include matching codenames. |

### Tutor

| Dimension | Observed state |
| --- | --- |
| Current endpoint access | Can bulk-upload results through `IsStaffRole` with assigned-tutor/context checks, record attendance on assigned offerings, create tutor assessments in staff-seed contexts, write assessment components only for owned mounts, and create announcements with method-level restrictions. Cannot approve/publish results or manage admin areas. |
| Privileges-page template | Includes students view/directory, results view/enter CA/submit, courses view, clinical attendance/log skills/OSCE score, attendance record, announcements create, reports view analytics. |
| Mismatches | Backend allows `results/bulk-upload` via `IsStaffRole`, but the template does not include `results.enter_exam`; method logic and UI are expected to keep tutors out of exam fields. Template includes `clinical.score_osce`, but OSCE score endpoints are Admin/HOD only. Template includes reports analytics, while several analytics endpoints are Admin/HOD only. |

### Student

| Dimension | Observed state |
| --- | --- |
| Current endpoint access | Can read own records through queryset/object scoping, register courses through authenticated self-service gates, create tutor evaluations, manage own privacy consent/export requests, and update own onboarding. |
| Privileges-page template | Includes students view, results view, courses view, registration view/create, fees view, clinical view, attendance view, holds view, announcements view, own service request view/create. |
| Mismatches | Several student self-service flows are enforced by object ownership and business rules, not codenames. If codename enforcement were introduced without ownership-aware exceptions, normal self-service actions like course registration, onboarding, tutor assessment submission, privacy consent, and data export could be blocked. |

### Principal

| Dimension | Observed state |
| --- | --- |
| Current endpoint access | Can principal-approve results and access staff-report reads guarded by `IsStaffRole` if `is_staff` is synced. Route guards allow approvals, staff analytics, published results, board report, cohort analytics, and graduation. |
| Privileges-page template | Includes students view/directory, results view/approve principal, courses view, registrations view, fees view, clearance view, announcements create, reports analytics/export, and own requests. |
| Mismatches | Principal can use `results/principal-approve`, matching `results.approve_principal`. Principal template includes `reports.export`, but some export/admin endpoints remain Admin or Admin/HOD. Principal template includes `announcements.create`, and backend `AnnouncementViewSet` allows all staff writes, so this currently aligns if Principal is `is_staff`. |

### Registrar

Registrar is present in backend permission classes and the seeded role templates, but `types.ts` and several frontend role guards do not include `REGISTRAR`. Backend access exists through `IsAdminOrHODOrRegistrar` for finance, holds, clearance, NMC, service requests, and related reads/writes. The frontend/admin privileges role set should be reviewed before hardening because a backend-visible Registrar role may not be fully represented in TypeScript route/UI logic.

## 5. Risk Assessment

### Overall risk

The privileges UI can create a false sense of fine-grained backend enforcement. Admins can grant or remove codenames, and users will receive those codenames through `/me/`, but most real API decisions ignore them. This is a correctness and governance risk rather than an immediate "unprotected admin" finding.

### Likely lockouts if codename enforcement is enabled directly

| Role | Likely impact |
| --- | --- |
| HOD | High. HOD currently gets broad access by group name and department scope. Some current accesses do not map cleanly to seeded codenames, including user/staff actions, graduation execution, and some finance/academic setup operations. |
| Tutor | Medium to high. Tutor currently relies on `IsStaffRole` plus assigned-offering checks. A direct codename conversion could block result bulk upload, attendance aggregation, assessment component writes, and analytics unless mapped carefully. |
| Student | High for self-service if ownership exceptions are not preserved. Student actions are mostly object/business-rule based, not administrative codenames. |
| Principal | Medium. Principal approval aligns with `results.approve_principal`, but report/export/announcement behavior needs explicit mapping. |
| Registrar | High implementation risk because backend recognizes Registrar but frontend type/route support appears incomplete. |

### Endpoints with no endpoint-specific role protection

These are not necessarily vulnerabilities; most use object ownership or public/login semantics. They need explicit review before Task B because codename-only hardening could break legitimate self-service flows.

| Endpoint | Current protection model | Risk note |
| --- | --- | --- |
| `/api/v1/health/` | `AllowAny` | Liveness only; acceptable if response remains non-sensitive. |
| `/api/v1/auth/resolve-email/` | `AllowAny` + throttle + masked output | Login helper; enumeration controls matter. |
| `/api/v1/auth/local-login/` | `AllowAny` + throttle + local-env gate | Acceptable only while production local password auth stays disabled. |
| `/api/v1/me/` | Any authenticated user | Expected current-user profile endpoint. |
| `/api/v1/staff/<staff_id>/` | Any authenticated user | Sensitive read candidate; verify the returned fields and caller scoping. |
| `/api/v1/registrations/` create/finalize/destroy | Any authenticated user plus method gates | Self-service workflow; depends on ownership and eligibility checks. |
| `/api/v1/resits/<id>/register/` | Any authenticated user plus eligibility checks | Self-service resit registration. |
| `/api/v1/tutor-assessments/` create | Any authenticated user plus ownership/course/window checks | Student evaluation workflow. |
| `/api/v1/assessment-components/` writes | Any authenticated user plus custom Admin/HOD/assigned Tutor check | Endpoint-level permission is broad; method-level guard is essential. |
| `/api/v1/holds/check-actions/` | Any authenticated user | Should be limited to own student/action context. |
| `/api/v1/privacy/consents/` create/revoke | Any authenticated user plus queryset owner scoping | Own consent workflow. |
| `/api/v1/privacy/export-requests/` create/process/download | Any authenticated user plus ownership checks | Own data export workflow. |
| `/api/v1/onboarding/` writes | Any authenticated user plus ownership/field restrictions | Own onboarding workflow. |
| `/api/v1/notifications/mark_all_read/` and partial update | Any authenticated user | Expected own-notification workflow if queryset scoping is correct. |
| `/api/v1/room-allocations/<id>/checkout/`, `/transfer/` | Any authenticated user plus queryset scoping | Review carefully; students are scoped to own allocation, but action semantics are operationally sensitive. |

### Endpoints that currently expose sensitive reads by staff role

| Endpoint | Current check | Risk |
| --- | --- | --- |
| `/api/v1/audit-logs/` | `IsStaffRole` | Any staff role can read audit logs; privileges page has `reports.audit_log`, but this is not enforced. |
| `/api/v1/results/board-report/` | `IsStaffRole` | Broad report read across staff unless queryset/method scope narrows it. |
| `/api/v1/results/published-summary/` | `IsStaffRole` | Broad summary read across staff unless method scope narrows it. |
| `/api/v1/early-warning/interventions/` | `IsStaffRole` | Staff-wide intervention access unless queryset filters are sufficient. |

## Recommendations For Task B

1. Do not flip all endpoints to codename enforcement at once.
2. Add a backend permission class that checks the same effective permission set used by `/me/`: group permissions plus user overrides under content type `api.uniflow_permission`.
3. Preserve ownership and scope gates. Codenames should answer "may this user perform this capability"; object checks must still answer "may this user perform it on this object/cohort/department/offering."
4. Start with high-risk admin endpoints where role-codename mapping is direct:
   - `users.assign_roles` for `/users/<id>/permissions/`
   - `results.publish` for `/results/publish/`
   - `results.approve_principal` for `/results/principal-approve/`
   - `results.approve_dept` for `/results/dept-approve/`
   - `fees.record_payment` for `/payments/` writes
   - `system.settings` for system/settings endpoints
   - `reports.audit_log` for `/audit-logs/`
5. Build the dry-run matrix before enforcing any endpoint. It should compare current role access against proposed codename access for Admin, HOD, Tutor, Student, Principal, and Registrar.
6. Update the privileges page only after the backend has an authoritative endpoint-to-codename map, so the UI can show enforced, unmapped, and retired codenames accurately.

## Verification Notes

Read-only/static commands used:

```powershell
Get-Content -LiteralPath 'C:\Users\matte\Downloads\PRIVILEGES_AUDIT_AND_FIX_TASKS.md'
Get-Content -LiteralPath 'C:\Users\matte\Desktop\uniflow-sis\backend\api\urls.py'
rg -n "router\.register|path\(|@permission_classes|get_permissions\(|permission_classes\s*=|@action\(" 'C:\Users\matte\Desktop\uniflow-sis\backend\api\urls.py' 'C:\Users\matte\Desktop\uniflow-sis\backend\api\views'
rg -n "PERMISSION_TREE|ROLE_TEMPLATES|_get_effective_permissions|permission_tree|role_templates|user_permissions|_inject_permissions|_assign_role|UserAuthMap|permissions" ...
rg -n "\.has_perm\(|has_perms\(|DjangoModelPermissions|permission_required|IsAdminGroup|IsAdminOrHOD|IsAdminOrPrincipal|IsAdminOrHODOrRegistrar|IsStaffRole" 'C:\Users\matte\Desktop\uniflow-sis\backend\api'
```

Targeted test already run during this audit pass:

```powershell
& 'C:\Users\matte\Desktop\uniflow-sis\backend\.venv\Scripts\python.exe' manage.py test api.tests.test_codex_round5_fixes.UserPermissionsSyncTests --verbosity 2
```

Result:

```text
Ran 1 test in 2.446s
OK
```

Static enforcement check result:

```text
No backend API view was found using user.has_perm(), has_perms(), DjangoModelPermissions,
or a custom permission-codename enforcement class for UniFlow codenames.
```

# UniFlow SIS - Agent Reference

Lookup material moved out of `CLAUDE.md`. Rules and invariants stay in `CLAUDE.md`.

## Project Map

Frontend layout:

```text
App.tsx                         Route table and role guards
Layout.tsx                      App shell, Sidebar, TopBar, ErrorBoundary, FAB
types.ts                        Shared TypeScript domain types
context/AuthContext.tsx         Auth state, local token restore, current user cache
services/dataService.ts         Compatibility exports over services/api
services/api/_shared.ts         API base config, auth headers, apiFetch, fetchPage, fetchList
services/api/*.ts               Domain API modules
hooks/useActiveSession.ts       React Query active AcademicConfig/session/semester source
hooks/queries/*                 React Query keys and domain query hooks
components/ui/*                 Shared UI primitives
components/admin/*              Academic setup, mounting, promotion panels
pages/*                         Feature pages
pages/results-entry/*           Results entry workflow
pages/course-registration/*     Student course registration workflow
pages/early-warning/*           Early warning workflow
pages/notification-log/*        Notification log workflow
```

Backend layout:

```text
backend/authentication.py        Firebase and local-dev DRF authentication
backend/uniflow/settings.py      Django settings, DRF, CORS, Celery, auth config
backend/uniflow/urls.py          Mounts /api/v1/
backend/api/urls.py              DRF routers and orchestration endpoints
backend/api/models/              Domain models
backend/api/serializers/         Domain serializers
backend/api/views/               Domain ViewSets and function endpoints
backend/api/services/            Workflow/business logic services
backend/api/management/commands/ Backfills and operational commands
backend/api/tests/               Backend regression tests
backend/tests/                   Pytest workflow tests
```

Important backend services (`backend/api/services/`):

- `registration_service.py` - registration gate, fee gate, bill checks.
- `registration_completeness_service.py` - expected registrations and pollution checks.
- `result_service.py` - publication, score correction, GPA activation rules.
- `gpa_service.py` - GPA snapshots and student GPA/CGPA updates.
- `mounting_service.py` - bulk mounting, resit cloning, semester cloning.
- `promotion_service.py` - preview, promotion, graduation, attendance gates.
- `promotion_rules.py` - resolved promotion/graduation thresholds.
- `academic_completion_service.py` - semester completion checks.
- `dashboard_analytics_service.py` - progression and student analytics.
- `automation_service.py` - controlled admin automations.

## Core API Modules (`services/api/`)

```text
academicService.ts              sessions, semesters, configs, courses, mounting helpers
authService.ts                  login, /me, password update
studentService.ts               students, onboarding, guardian flows
resultService.ts                results, approvals, transcripts, tutor assessments
financeService.ts               fees, bills, payments, reports
governanceService.ts            holds, clearance, graduation, NMC, privacy
clinicalService.ts              clinical postings, attendance, skills, OSCE
systemService.ts                users, staff, settings, audit, notifications, hostels
orchestration.ts                mounting, promotion, automation endpoints
promotionRulesService.ts        promotion rule settings
dashboardAnalyticsService.ts    student/progression analytics
```

## Login Flow

1. `loginUserDjango()` first attempts `/auth/local-login/` when local password auth is enabled.
2. It resolves non-email identifiers through `GET /auth/resolve-email/?identifier=...`.
3. It signs in through Firebase Auth when local login is unavailable.
4. It calls `/me/` to load the Django-backed user profile and permissions.
5. `AuthContext` stores the active user in `sessionStorage` and restores local tokens when present.

## Current Feature Areas

Academic operations:

- Academic setup and active-session banner.
- Course catalog, curriculum map, course manager, bulk mounting, individual mounting.
- Resit cloning, trail registrations, resit registration.
- Course registration, registration status, exam register.
- Results entry, returned results, approvals, published results, result reports, academic board report.
- Student directory, result correction, transcripts, degree audit, GPA predictor.
- Student promotions, promotion rules, progression analytics, student analytics, cohort analytics.

Administration and governance:

- User management, privileges, feature flags, audit log, admin settings.
- Fees, bills, payments, finance reports.
- Holds, clearance, graduation, NMC, alumni.
- Requests, announcements, notifications, SMS logs.
- Past records import, exports, privacy settings.

Clinical and student support:

- Clinical postings, facilities, attendance, skills logbook, OSCE.
- Early warning, attendance corrections, timetable/calendar.
- Onboarding, guardians, hostels.

## Key Endpoints

Base URL: `http://localhost:8000/api/v1`

Open endpoints:

```text
GET  /health/
GET  /auth/resolve-email/?identifier=...
POST /auth/local-login/          local/dev only when enabled
```

Frequently used authenticated endpoints:

```text
GET  /me/
GET  /academic-config/current/
GET  /academic-config/latest/
GET  /academic-sessions/
GET  /semesters/
GET  /course-offerings/
POST /mounting/preview/
POST /mounting/bulk-mount/
POST /mounting/clone-resit/
POST /mounting/clone-semester/
GET  /registrations/
POST /registrations/
GET  /registrations/completeness/
POST /registrations/finalize/
GET  /results/
POST /results/bulk-upload/
POST /results/dept-approve/
POST /results/principal-approve/
POST /results/publish/
GET  /students/{student_id}/transcript/
GET  /students/{student_id}/official-transcript/
POST /promotion/preview/
POST /promotion/promote/
POST /promotion/bulk-promote-all/
GET  /promotion/card-status/
GET  /dashboard/student-analytics/
GET  /dashboard/student-analytics/export/
GET  /permissions/tree/
```

## Test Commands

Frontend:

```powershell
npm test
npm run build
npm run test:e2e
npm run test:e2e:headed
npm run test:e2e:mobile
npm run test:visual
npm run test:visual:update
```

Workflow suites:

```powershell
npm run test:workflow:pytest
npm run test:workflow:e2e
npm run test:workflow:visual
npm run test:workflow:all
```

Backend:

```powershell
backend\.venv\Scripts\python.exe backend\manage.py test api.tests
backend\.venv\Scripts\python.exe backend\manage.py test api.tests.test_tutor_eval_gate
backend\.venv\Scripts\python.exe backend\manage.py test api.tests.test_final_exam_gate_and_max_scores
backend\.venv\Scripts\python.exe backend\manage.py test api.tests.test_registration_completeness
backend\.venv\Scripts\python.exe backend\manage.py test api.tests.test_promotion_rules_and_graduation
backend\.venv\Scripts\python.exe backend\manage.py test api.tests.test_student_directory_result_correction
```

Other management commands:

```powershell
backend\.venv\Scripts\python.exe backend\manage.py migrate
backend\.venv\Scripts\python.exe backend\manage.py shell
backend\.venv\Scripts\python.exe backend\manage.py check
backend\.venv\Scripts\python.exe backend\manage.py backfill_transcript_data
backend\.venv\Scripts\python.exe backend\manage.py backfill_programme_year_history
npm run types:generate
```

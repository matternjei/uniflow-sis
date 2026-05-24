# UniFlow SIS - Agent Instructions

## Operating Rules

- Preserve working code and user data. Extend or wrap existing behavior; do not remove features or reset data unless explicitly asked.
- Use the real Django/PostgreSQL backend. Do not add demo data, mock-only workflow paths, or frontend shortcuts for production behavior.
- For academic progression, registration, result approval, promotion, and graduation workflows, verify through the live frontend whenever possible. Backend shell assertions are for auditing and invariants, not for bypassing normal user workflows.
- Fix bugs generically across programmes, levels, semesters, and academic years. Avoid one-off data patches unless the user explicitly authorizes a repair.
- Do not commit unless the user explicitly asks.

## Local Development

Repository:

```powershell
C:\Users\matte\Desktop\uniflow-sis
```

Frontend server:

```powershell
npm run dev
# http://localhost:3000
```

Backend server:

```powershell
backend\.venv\Scripts\python.exe backend\manage.py runserver 127.0.0.1:8000
# http://localhost:8000/api/v1
```

Common commands:

```powershell
backend\.venv\Scripts\python.exe backend\manage.py migrate
backend\.venv\Scripts\python.exe backend\manage.py shell
backend\.venv\Scripts\python.exe backend\manage.py check
backend\.venv\Scripts\python.exe backend\manage.py backfill_transcript_data
backend\.venv\Scripts\python.exe backend\manage.py backfill_programme_year_history
npm run types:generate
```

Environment:

- Frontend config lives in `.env.local`.
- Backend config lives in `backend/.env`.
- Local database is PostgreSQL, normally `uniflow_db` on `localhost:5432`.
- Local password auth is disabled unless `LOCAL_PASSWORD_AUTH_ENABLED=true`, `DJANGO_DEBUG=true`, and `ENVIRONMENT` is local/development/test. Do not enable it in production.

Admin login:

- Identifier/email: `admin` or `admin@ntcbolga.edu`
- Password: use the local demo password configured by the seed/auth setup.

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

Important backend services:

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

## Data And API Layer

- Components should call domain functions from `services/api/*` or `services/dataService.ts`; do not call `fetch` directly from pages/components.
- Use `apiFetch()` for single-object endpoints.
- Use `fetchPage()` for server-side paginated tables.
- Use `fetchList()` only when the caller intentionally needs every page unwrapped.
- DRF list endpoints return `{ count, next, previous, results }`; never call `.map()` on an `apiFetch()` list response.
- Keep generated API types in `types/api-generated.ts` current with `npm run types:generate` after backend schema changes.

Core API modules:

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

## Authentication And Roles

Login flow:

1. `loginUserDjango()` first attempts `/auth/local-login/` when local password auth is enabled.
2. It resolves non-email identifiers through `GET /auth/resolve-email/?identifier=...`.
3. It signs in through Firebase Auth when local login is unavailable.
4. It calls `/me/` to load the Django-backed user profile and permissions.
5. `AuthContext` stores the active user in `sessionStorage` and restores local tokens when present.

Backend authentication:

- `LocalDevTokenAuthentication` accepts `Bearer local:<token>` only when local password auth is enabled.
- `FirebaseAuthentication` verifies Firebase ID tokens, auto-provisions Django users, and resolves role through `UserAuthMap`, staff profile, or claims.
- Role and permission enforcement must be server-side. Frontend guards are usability only.

Roles used by routes and permissions:

```text
ADMIN, HOD, PRINCIPAL, REGISTRAR, TUTOR, STUDENT, PARENT
```

## Academic Setup And Mounting

- `AcademicConfig` is the active academic period source. Only one config may have `is_open=True`.
- `useActiveSession()` fetches active config, sessions, and semesters with React Query. Invalidate/refetch it after changing academic period state.
- `AcademicSetup` owns academic year/session creation and setup workflow.
- `CourseManager` owns academic period selection/status, mounting, assigned tutors, and resit workflow entry points.
- Course Catalog displays programme curriculum mappings, not only base course departments.
- Bulk mounting lives in Course Manager -> Mount Courses.
- Resit Management handles clone resit offerings, trail registration generation, and next-step links.
- `CourseOffering` is scoped by `course`, `semester`, `year`, `level`, `semester_type`, and `programme_id`; do not assume course code alone is unique.

## Registration And Fees

- Registration requires a valid academic config, correct mounted courses, no blocking holds, and registration gates open.
- When the finance gate is enabled and fees exist for the semester, students must have issued/paid bills before registration is allowed.
- `AcademicConfig.fee_gate_open` is a semester readiness gate. It does not replace per-student payment status.
- Registration completeness must be checked before result entry, publication, promotion, and transcript verification.
- Level 100/200/300/400 rows must not pollute each other when auditing a progression phase.

## Results Workflow

Lifecycle:

```text
Mount courses
Register students
Enter CA and final exam
Submit
HOD approve or return
Principal/admin approve or return
Publish
Student completes tutor evaluation when required
Student views result/transcript
```

Result states:

```text
DRAFT
SUBMITTED
DEPT_APPROVED
DEPT_RETURNED
PRINCIPAL_APPROVED
EXAMS_APPROVED
EXAMS_RETURNED
BOARD_APPROVED
PUBLISHED
ARCHIVED
```

Rules:

- Scores are backend-authoritative.
- Standard weights are quiz 15%, midsem 25%, exam 60%.
- Final exam entry is explicit; `exam_entered` and max-score gates must stay coherent.
- Publishing sets `is_ca_published=True`.
- Published attempts drive GPA only when `is_active_for_gpa=True`.
- Result correction must preserve mount-specific max scores. Max fields are locked; only score fields should be editable.
- Result APIs support `mount_id` filtering. Prefer mount identity over course-code-only matching.
- Tutor assessments must stamp `course_id == CourseOffering.id`, `year == CourseOffering.year`, and `semester == CourseOffering.semester`.
- Students can be blocked from results/transcripts by pending tutor evaluations.
- Tutors should only see assigned courses.

## Promotion, Graduation, And Alumni

- Promotion uses backend services and frontend workflows; do not promote by direct DB edits.
- Attendance completeness is required before promotion unless an admin explicitly enables the session bypass.
- Promotion rules are configurable in `PromotionRulesSettings` and resolved through `promotion_rules.py`.
- Diploma completion proceeds through clearance, graduation, NMC, and alumni state.
- BSc students continue through Level 400 before final graduation workflows.
- GPA snapshots, transcript payloads, failed-course counts, carried-forward flags, and programme-year history must be consistent before promotion.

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

## Debugging Discipline

For workflow bugs, audit upstream state before editing:

```text
Auth and role
AcademicConfig, AcademicSession, Semester
Programme curriculum mappings and CourseOfferings
Fees, holds, registration gates
Registrations and result rows
Approval status and publication flags
Tutor evaluations and student visibility gates
GPA snapshots, transcripts, promotion state
```

When the UI disagrees with the backend:

- Identify the canonical backend row first.
- Check whether React Query or session storage is stale.
- Check domain service mapping in `services/api/*`.
- Then inspect the page/component.

Use direct backend scripts only for audits or explicitly approved repairs. Normal workflow proof must come from the frontend.

## Testing

Live workflow verification:

- For frontend workflow changes, test the affected path in the live browser at `http://localhost:3000`.
- Pair live-browser checks with backend assertions against the same records, mounts, results, fees, or workflow state.
- If the browser shows a failure or the backend assertion disagrees with the UI, fix the underlying issue and rerun both checks.
- Do not treat passing unit tests or backend-only scripts as proof that a user-facing workflow works.
- When a workflow advances academic state, verify the visible UI state, the relevant API response, and the persisted database state before moving on.

Frontend tests:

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

Backend tests:

```powershell
backend\.venv\Scripts\python.exe backend\manage.py test api.tests
backend\.venv\Scripts\python.exe backend\manage.py test api.tests.test_tutor_eval_gate
backend\.venv\Scripts\python.exe backend\manage.py test api.tests.test_final_exam_gate_and_max_scores
backend\.venv\Scripts\python.exe backend\manage.py test api.tests.test_registration_completeness
backend\.venv\Scripts\python.exe backend\manage.py test api.tests.test_promotion_rules_and_graduation
backend\.venv\Scripts\python.exe backend\manage.py test api.tests.test_student_directory_result_correction
```

Before moving an academic workflow forward, run targeted backend assertions, targeted frontend tests for touched areas, the live-browser workflow check, and `npm run build`.

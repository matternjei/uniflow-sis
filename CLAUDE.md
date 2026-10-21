# UniFlow SIS - Agent Instructions

Project map, API modules, endpoints, feature areas, and full test commands: `docs/agent-reference.md`.

## Operating Rules

- Preserve working code and user data. Extend or wrap existing behavior; do not remove features or reset data unless explicitly asked.
- Use the real Django/PostgreSQL backend. No demo data, mock-only workflow paths, or frontend shortcuts for production behavior.
- For registration, result approval, promotion, and graduation, verify through the live frontend. Backend shell assertions are for audits and invariants, not for bypassing user workflows.
- Fix bugs generically across programmes, levels, semesters, and academic years. No one-off data patches unless the user authorizes a repair.
- Do not commit unless the user explicitly asks.

## Local Development

- Frontend: `npm run dev` → http://localhost:3000 (config `.env.local`)
- Backend: `backend\.venv\Scripts\python.exe backend\manage.py runserver 127.0.0.1:8000` → http://localhost:8000/api/v1 (config `backend/.env`)
- Database: PostgreSQL `uniflow_db` on `localhost:5432`.
- Local password auth needs `LOCAL_PASSWORD_AUTH_ENABLED=true`, `DJANGO_DEBUG=true`, and `ENVIRONMENT` local/development/test. Never enable it in production.
- Admin login: `admin` or `admin@ntcbolga.edu`, with the local demo password from the seed/auth setup.
- Run `npm run types:generate` after backend schema changes to keep `types/api-generated.ts` current.

## Data And API Layer

- Pages/components call domain functions in `services/api/*` or `services/dataService.ts`, never `fetch` directly.
- `apiFetch()` for single objects; `fetchPage()` for server-paginated tables; `fetchList()` only when every page is intentionally needed.
- DRF lists return `{ count, next, previous, results }`; never `.map()` an `apiFetch()` list response.

## Authentication And Roles

- `LocalDevTokenAuthentication` accepts `Bearer local:<token>` only when local password auth is enabled.
- `FirebaseAuthentication` verifies Firebase ID tokens, auto-provisions Django users, and resolves role via `UserAuthMap`, staff profile, or claims.
- Roles: ADMIN, HOD, PRINCIPAL, REGISTRAR, TUTOR, STUDENT, PARENT. Enforcement must be server-side; frontend guards are usability only.

## Academic Setup And Mounting

- `AcademicConfig` is the active period source; only one may have `is_open=True`. Invalidate/refetch `useActiveSession()` after changing period state.
- `AcademicSetup` owns year/session creation. `CourseManager` owns period selection/status, mounting (Mount Courses), assigned tutors, and resit entry points.
- Course Catalog shows programme curriculum mappings, not only base course departments.
- `CourseOffering` is scoped by `course`, `semester`, `year`, `level`, `semester_type`, `programme_id`; course code alone is not unique.

## Registration And Fees

- Registration requires a valid config, correct mounted courses, no blocking holds, and open registration gates.
- With the finance gate enabled and fees set for the semester, students need issued/paid bills. `AcademicConfig.fee_gate_open` is a readiness gate, not per-student payment status.
- Check registration completeness before result entry, publication, promotion, and transcript verification. Level 100/200/300/400 rows must not pollute each other.

## Results Workflow

Lifecycle: mount → register → enter CA + exam → submit → HOD approve/return → principal/admin approve/return → publish → tutor evaluation (if required) → student views result/transcript.

States: DRAFT, SUBMITTED, DEPT_APPROVED, DEPT_RETURNED, PRINCIPAL_APPROVED, EXAMS_APPROVED, EXAMS_RETURNED, BOARD_APPROVED, PUBLISHED, ARCHIVED.

- Scores are backend-authoritative. Weights: quiz 15%, midsem 25%, exam 60%.
- Final exam entry is explicit; `exam_entered` and max-score gates must stay coherent.
- Publishing sets `is_ca_published=True`. Published attempts count for GPA only when `is_active_for_gpa=True`.
- Corrections preserve mount-specific max scores: max fields locked, only score fields editable.
- Prefer `mount_id` filtering over course-code-only matching.
- Tutor assessments must stamp `course_id == CourseOffering.id`, `year == CourseOffering.year`, `semester == CourseOffering.semester`.
- Pending tutor evaluations can block results/transcripts. Tutors see only assigned courses.

## Promotion, Graduation, And Alumni

- Promote through backend services and frontend workflows, never direct DB edits.
- Attendance completeness is required unless an admin enables the session bypass.
- Rules live in `PromotionRulesSettings`, resolved via `promotion_rules.py`.
- Diploma: clearance → graduation → NMC → alumni. BSc continues through Level 400 first.
- GPA snapshots, transcripts, failed-course counts, carried-forward flags, and programme-year history must be consistent before promotion.

## Debugging Discipline

Audit upstream state before editing, in order: auth/role → AcademicConfig/Session/Semester → curriculum mappings and CourseOfferings → fees, holds, registration gates → registrations and result rows → approval/publication flags → tutor evaluations and visibility gates → GPA snapshots, transcripts, promotion state.

When UI disagrees with backend: find the canonical backend row, check stale React Query/sessionStorage, check mapping in `services/api/*`, then the page/component. Direct backend scripts are for audits or approved repairs only.

## Testing

- Test frontend workflow changes in the live browser at http://localhost:3000, paired with backend assertions on the same records.
- If browser and backend disagree, fix the root cause and rerun both. Passing unit tests or backend scripts alone are not proof a workflow works.
- When a workflow advances academic state, verify visible UI, API response, and persisted DB state before moving on.
- Before moving a workflow forward: targeted backend tests (`backend\.venv\Scripts\python.exe backend\manage.py test api.tests...`), targeted frontend tests (`npm test`, `npm run test:e2e`), the live-browser check, and `npm run build`.

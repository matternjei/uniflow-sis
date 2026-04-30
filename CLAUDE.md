# UniFlow SIS — Claude Code Instructions

## Golden Rules
- **Never delete existing working code** — only extend or wrap it.
- Run `npm test` after every change. Run `npm run build` before deploying.
- **Production only** — no demo/mock data. All data comes from real PostgreSQL via Django.

---

## Local Development

```bash
# Backend (always python3 — WSL has no python alias)
cd /home/mattern/nursing-sms-new/backend
source venv/bin/activate
python3 manage.py runserver        # http://localhost:8000

# Frontend
cd /home/mattern/nursing-sms-new
npm run dev                        # http://localhost:3000

# Useful commands
python3 manage.py migrate
python3 manage.py shell
python3 manage.py backfill_transcript_data
python3 manage.py backfill_programme_year_history
fuser -k 8000/tcp                  # kill port if already in use

# Celery (separate terminals; tasks run eagerly in tests, no broker needed there)
celery -A uniflow worker -l info   # processes queued tasks
celery -A uniflow beat   -l info   # fires periodic tasks (django_celery_beat schedule)
```

**Database:** PostgreSQL local — `uniflow_db`, user `uniflow`, `localhost:5432`

**Env file:** `backend/.env` — `DB_NAME`, `DB_USER`, `DB_PASS`, `DB_HOST`, `DB_PORT`, `FIREBASE_PROJECT_ID`, `GOOGLE_APPLICATION_CREDENTIALS`, `SMS_ENABLED`, `HUBTEL_CLIENT_ID`, `HUBTEL_CLIENT_SECRET`

---

## Admin Credentials
- **Email:** `admin@ntcbolga.edu` | **Password:** `123456` | **Firebase Auth UID:** `qNrS8cpllFeNVcFa8TL5l3vY3LB2`
- All new users: password `123456`, `mustChangePassword: true`.
- Lost password: see password reset command in Auth section below.

---

## Project Structure
```
/home/mattern/nursing-sms-new/
├── App.tsx                        # React Router — all page routes
├── Layout.tsx                     # Shell: Sidebar + TopBar + ErrorBoundary + FAB
├── types.ts                       # ALL TypeScript interfaces (single source of truth)
├── pages/                         # One file per page/feature
├── components/
│   ├── Sidebar.tsx                # Navigation (NavGroup/NavItem)
│   ├── TopBar.tsx                 # Theme toggle + user menu
│   ├── MobileBottomNav.tsx        # Mobile tab bar (lg:hidden)
│   ├── FloatingActionButton.tsx   # Role-aware FAB (mobile only)
│   ├── CommandPalette.tsx
│   ├── ForcePasswordChange.tsx    # mustChangePassword wall
│   ├── Confetti.tsx
│   ├── Toast.tsx                  # Toast context + hook
│   └── ui/                        # Design system (Button, Card, Modal, Badge, Tabs, etc.)
│       └── index.ts               # Re-exports all ui components
├── context/
│   └── AuthContext.tsx            # Firebase auth state + user profile (role, id, name)
├── services/
│   └── apiClient.ts               # ALL backend calls (~2500 lines). Only file that hits Django.
├── hooks/
│   └── usePrivileges.ts           # RBAC from Django /api/v1/permissions/tree/
├── backend/
│   ├── manage.py
│   ├── authentication.py          # FirebaseAuthentication — token verify + Django user provisioning
│   ├── requirements.txt
│   ├── .env                       # DB creds, FIREBASE_PROJECT_ID, SMS keys
│   ├── uniflow/
│   │   ├── settings.py
│   │   └── urls.py                # Mounts /api/v1/
│   └── api/
│       ├── urls.py                # 60+ ViewSet router registrations
│       ├── grade_service.py       # Grade computation (queries GradeScale table)
│       ├── sms_service.py         # Hubtel SMS gateway
│       ├── signals.py             # AcademicResult post_save → attempt tracking
│       ├── models/
│       │   ├── academics.py       # AcademicSession, Semester, Course, CourseOffering, AcademicConfig
│       │   ├── students.py        # StudentProfile, StudentProgrammeYearHistory, OnboardingChecklist
│       │   ├── results.py         # AcademicResult, GpaSnapshot, ResitMount, GradeScale
│       │   ├── finance.py         # FeeItem, StudentBill, StudentBillItem, PaymentRecord
│       │   ├── clinical.py        # ClinicalPosting, ClinicalAttendance, OsceStation, OsceScore
│       │   ├── governance.py      # Hold, ClearanceRecord, GraduationRecord, AuditLog, ServiceRequest
│       │   ├── notifications.py   # AppNotification, Announcement, SmsLog
│       │   └── system.py          # SystemFeatureFlag, StaffProfile, UserAuthMap, PrivacyConsent
│       ├── views/
│       │   ├── academics.py       # StudentViewSet, CourseViewSet, CourseOfferingViewSet, SemesterViewSet
│       │   ├── results.py         # AcademicResultViewSet, GpaSnapshotViewSet, StudentTranscriptView
│       │   ├── finance.py         # FeeItemViewSet, StudentBillViewSet, PaymentViewSet
│       │   ├── clinical.py        # ClinicalPosting/Attendance/Skill/OSCE ViewSets
│       │   ├── governance.py      # Hold, Clearance, Graduation, NMC, AuditLog ViewSets
│       │   ├── notifications.py   # AppNotification, Announcement, SmsLog ViewSets
│       │   ├── permissions.py     # RBAC: permission_tree, role_templates, user_permissions
│       │   ├── students.py        # get_staff_profile, get_current_user, resolve_user_email
│       │   └── system.py          # health_check, FeatureFlag, StaffProfile, EarlyWarning ViewSets
│       ├── management/commands/
│       │   ├── backfill_transcript_data.py
│       │   └── backfill_programme_year_history.py
│       └── serializers/           # One file per domain, mirrors models/
```

## Stack
React 19.2 + TypeScript + Vite + Tailwind CSS + React Router 7.9 + Firebase Auth + Django REST + PostgreSQL + Gemini AI + Paystack + Recharts + vite-plugin-pwa + idb + @react-pdf/renderer

---

## Auth & Login Flow

```
Browser → Firebase signInWithEmailAndPassword
        → ID token (JWT, 1hr) stored in AuthContext
        → Every apiClient.ts call: Authorization: Bearer <token>
        → Django authentication.py FirebaseAuthentication:
            ├── firebase_admin.auth.verify_id_token(token)
            ├── Auto-create Django User on first login (set_unusable_password)
            ├── Sync role from Firebase custom claim → Django Group
            └── Returns (django_user, decoded_token)
```

**Role resolution order (Django):** (1) Firebase custom claim `role` → (2) Django Group → (3) `_resolve_role_from_db()` via `UserAuthMap`

**Login identifier resolution (`loginUserDjango()`):**
1. Contains `@` → use directly as email
2. `admin` → hardcoded `admin@ntcbolga.edu`
3. `POST /api/v1/auth/resolve-email/` with `{identifier}`
4. Firebase Cloud Function `resolveUserEmail` as fallback
5. Throw "User not found" if all fail

**Password reset (Django shell):**
```bash
cd /home/mattern/nursing-sms-new/backend
python3 manage.py shell -c "
import firebase_admin.auth
firebase_admin.auth.update_user('<FIREBASE_UID>', password='123456')
print('Done')
"
```

---

## Coding Conventions
- All service functions wrapped in try/catch.
- Role guard: `canWrite = user?.role === UserRole.ADMIN || user?.role === UserRole.HOD`
- Tutor write: `canEnter = canManage || user?.role === UserRole.TUTOR`
- All Django calls go through `apiClient.ts` — never call endpoints directly from components.
- **`fetchList()` for list endpoints, `apiFetch()` for single objects.** DRF returns `{count, results:[]}` — calling `apiFetch()` on a list endpoint then `.map()` will crash.
- Always use `python3`, not `python` — WSL has no `python` alias.

---

## Result Workflow
**Lifecycle:** Mount → Register (+ fee gate) → Enter CA → Submit → HOD Approve → Principal Approve → Publish → Student views

**Approval states:**
```
DRAFT (tutor saves)
  → SUBMITTED + is_ca_published=True (tutor releases)  ← student sees CA
    → DEPT_APPROVED (HOD)
    → DEPT_RETURNED (HOD returns for correction) → tutor resubmits to SUBMITTED
      → PRINCIPAL_APPROVED (Admin)
        → PUBLISHED  ← student sees full result + grade
```

**Score weights:** Quiz 15% / Midsem 25% / Exam 60%. Backend is authoritative — `bulk_upload` recalculates server-side when all three components are present. Frontend totals are display-only.

**Result entry locking:**
- Tutors can only edit results in `DRAFT` or `DEPT_RETURNED` status. Once `SUBMITTED`, the UI locks and the backend rejects tutor overwrites with a 400.
- HOD/Admin can edit at any status.
- Backend guard in `bulk_upload`: non-Admin/HOD requests targeting status outside `{DRAFT, DEPT_RETURNED}` → 400 error.

**Result fetch:** Staff result-entry page queries `/api/v1/results/?course_code=<code>&semester_id=<id>`. Both params required — omitting either returns no results.

**GPA & student visibility:**
- GPA calculated only from `PUBLISHED` results.
- Student must complete Tutor Evaluation before viewing published results (evaluation gate).

**Fee gate (presence-of-policy):** Armed only when an active `FeeItem` exists for the semester — then `AcademicConfig.fee_gate_open` must be True AND `StudentBill.status=='PAID'`. No `FeeItem` → unrestricted (school billing externally). Kill-switch: `SystemFeatureFlag('fee_gate_enabled')`. Logic: `backend/api/services/registration_service.py`.

**Known API field:** Approval endpoint uses `ids`, not `result_ids` — always verify in `apiClient.ts`.

**Traffic lights:** Green = REGISTERED/PAID, Red = Unregistered/Pending.

---

## Key API Endpoints

Base URL (local): `http://localhost:8000/api/v1/`

All endpoints require `Authorization: Bearer <firebase_id_token>` except:
- `GET /health/` — no auth
- `POST /auth/resolve-email/` — no auth (pre-login)

| Method | Endpoint | Notes |
|--------|----------|-------|
| GET | `/me/` | Current user profile |
| POST | `/auth/resolve-email/` | `{identifier}` → `{email}` |
| GET/POST | `/students/` | `?search=`, `?student_id=` |
| GET/PATCH | `/students/{id}/` | |
| GET | `/students/{id}/transcript/` | Full transcript + GPA breakdown |
| POST | `/students/{id}/demote/` | Demote to previous year |
| GET/POST | `/courses/` | Course catalog |
| GET/POST | `/course-offerings/` | Mounted courses. `?semester=&year=` |
| GET/POST | `/semesters/` | `?semester_type=REGULAR/RESIT` |
| GET/POST | `/registrations/` | POST validates fee gate |
| GET/POST | `/results/` | `?course_code=X&semester_id=Y` (both required) |
| GET/PATCH | `/results/{id}/` | Update scores/status |
| POST | `/results/bulk-upload/` | Upsert scores; status guard enforced |
| POST | `/results/dept-approve/` | HOD approval — body: `{ ids: [...] }` |
| POST | `/results/principal-approve/` | Admin approval — body: `{ ids: [...] }` |
| POST | `/results/publish/` | Publish — body: `{ ids: [...] }` |
| GET/POST | `/holds/` | Student holds (academic/finance) |
| GET/POST | `/clearance-records/` | |
| GET/POST | `/gpa-snapshots/` | `?student=&semester_id=` |
| GET/POST | `/announcements/` | |
| GET | `/notifications/` | For current user |
| GET | `/audit-logs/` | |
| GET/POST | `/academic-config/` | Semester open/close toggle |
| GET | `/feature-flags/` | |
| GET | `/permissions/tree/` | RBAC tree for current user role |

**List endpoint pattern:** DRF returns `{count, next, previous, results:[]}`. Always use `fetchList()` in `apiClient.ts`, not `apiFetch()`.

---

## Security
- **Rate limiting:** Django middleware on all API endpoints.
- **Role enforcement:** Django permission classes (`IsAdminGroup`, `IsStaffRole`, `IsTutorRole`) on every view — role sourced from PostgreSQL, not Firebase claims.

---

## Testing
```bash
# Frontend unit tests (vitest)
npm test
npm run test:watch

# Django backend tests
cd backend && python3 manage.py test api.tests

# E2E (Playwright)
npm run test:e2e
npm run test:e2e:headed
npm run test:e2e:mobile          # Pixel 5

# Visual regression
npm run test:visual
npm run test:visual:update       # Regenerate after intentional UI changes

# Full pipeline: unit → build → deploy → E2E → visual
npm run test:all
```
Key backend test: `backend/api/tests/test_backfill.py` — covers CGPA integrity.

---

# Dependency-First Debugging

**Mandatory rule:** Never write a single line of fix code until the full dependency chain is audited. Every broken feature is a symptom — the root cause always lives upstream.

**System hierarchy:** Admin configures → HOD governs → Tutors act → Students experience.

The student-facing UI is always the last place to look, never the first.

## Layer Index

| # | Layer | Gate condition | Key files |
|---|-------|---------------|-----------|
| 1 | Auth & Role | Firebase Auth token valid + Django resolves role from PostgreSQL + `AuthContext` exposes correct `user.role` | `AuthContext.tsx`, `firebaseConfig.ts`, `backend/api/views/permissions.py` |
| 2 | Academic Setup | `AcademicConfig.is_open=True` + Semester + CourseOfferings exist (no `is_active` flag on models — current inferred from AcademicConfig) | `backend/api/models/academics.py`, `backend/api/views/academics.py`, `apiClient.ts` |
| 3 | Course Registration | Layer 2 clean + `AcademicConfig.is_open=True` + fee gate passed + no holds | `backend/api/views/academics.py` (POST `/api/v1/registrations/`), `pages/course-registration/` |
| 4 | Result Entry | Layer 3 clean + tutor assigned to CourseOffering + status `DRAFT`→`SUBMITTED` | `pages/results-entry/`, `apiClient.ts`, `backend/api/views/results.py` |
| 5 | Result Approval | Layer 4 clean + `ids` field (not `result_ids`) + full chain: DEPT_APPROVED → PRINCIPAL_APPROVED → PUBLISHED | `pages/Approvals.tsx`, `apiClient.ts`, `backend/api/views/results.py` |
| 6 | Tutor Evaluation | Layers 2–3 clean + eval gate active + not already submitted | `pages/TutorEvaluation.tsx`, `apiClient.ts` |
| 7 | Student Portal | Layers 1–6 clean + `isCAPublished` set + cache not stale | `pages/StudentResults.tsx`, `apiClient.ts`, `AuthContext.tsx` |
| 8 | Admin/HOD Portal | Layer 1 clean + `IsAdminGroup`/`IsStaffRole` + toggle states correct | `pages/admin/`, `hooks/usePrivileges.ts`, `permissions.py` |
| 9 | Notifications | Layers 1–2 clean + correct role targeting + Hubtel SMS reachable | `backend/api/views/notifications.py`, `backend/api/sms_service.py` |
| 10 | Clinical | Layers 1–2 clean + student has posting + correct `posting_id` | `pages/clinical/`, `apiClient.ts`, `backend/api/views/clinical.py` |

---

## Mandatory Audit Block

Output this block in full before writing any fix code:

```
DEPENDENCY AUDIT
Issue reported: [restate exactly]
Module identified: [layer name and number]

Layer audit:
- Layer 1 — Auth & Role:         CLEAN | ISSUE: [description]  ← Firebase token valid? Django role resolved?
- Layer 2 — Academic Setup:       CLEAN | ISSUE: [description]
- Layer 3 — Course Registration:  CLEAN | ISSUE: [description]   ← skip if not relevant
- Layer 4 — Result Entry:         CLEAN | ISSUE: [description]   ← skip if not relevant
- Layer 5 — Result Approval:      CLEAN | ISSUE: [description]   ← skip if not relevant
- Layer 6 — Tutor Evaluation:     CLEAN | ISSUE: [description]   ← skip if not relevant
- Layer 7 — Student Portal:       CLEAN | ISSUE: [description]   ← only after layers above
- Layer 8 — Admin/HOD Portal:     CLEAN | ISSUE: [description]   ← if relevant
- Layer 9 — Notifications:        CLEAN | ISSUE: [description]   ← if relevant
- Layer 10 — Clinical:            CLEAN | ISSUE: [description]   ← if relevant

Root cause confirmed at: Layer [N] — [name]
Scope of fix: [exact files, functions, Django endpoints, or PostgreSQL models]
Downstream verification plan: [layers to re-check after fix]
```

After fixing: re-check every downstream layer. If a secondary issue surfaces, audit it separately — do not chain fixes silently. Report what was fixed, at which layer, and what was verified downstream.
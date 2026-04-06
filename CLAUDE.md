# UniFlow SIS — Claude Code Instructions

## Golden Rules
- **Never delete existing working code** — only extend it. Strictly add to or wrap existing functionality without breaking any current implementation.
- Always run `npm test` after changes to verify nothing is broken.
- Always run `npm run build` before deploying to verify the build passes.
- **This is a PRODUCTION application** — no demo/mock data. All data comes from real Firestore. Do not add demo fallbacks or mock data to any new code.

## Deployment
- **Live URL:** https://gen-lang-client-0681402585.web.app
- **Firebase Project:** `gen-lang-client-0681402585`
- **Hosting:** Firebase Hosting
- **Deploy commands:**
  ```
  npm run build
  firebase deploy --only hosting
  ```
- **Deploy Cloud Functions:**
  ```
  cd functions && npm run build && cd ..
  firebase deploy --only functions
  ```
- **Deploy everything:**
  ```
  npm run build && cd functions && npm run build && cd ..
  firebase deploy
  ```
- Must run `firebase login --no-localhost` first if not authenticated (WSL environment).

### Django Backend (Cloud Run)
- **Service URL:** `https://uniflow-backend-939399476292.us-central1.run.app`
- **Health check:** `curl https://uniflow-backend-939399476292.us-central1.run.app/api/v1/health/`
- **Cloud SQL:** `uniflow-db` (POSTGRES_16, db-f1-micro, us-central1)
- **Artifact Registry:** `us-central1-docker.pkg.dev/gen-lang-client-0681402585/uniflow/backend:latest`
- **Secrets:** `db-password`, `django-secret-key` in Google Secret Manager
- **Rebuild & redeploy backend:**
  ```
  gcloud builds submit --tag us-central1-docker.pkg.dev/gen-lang-client-0681402585/uniflow/backend:latest backend/
  gcloud run deploy uniflow-backend --image us-central1-docker.pkg.dev/gen-lang-client-0681402585/uniflow/backend:latest --region us-central1
  ```
- **Cost:** ~$9-14/month (Cloud SQL ~$8, Cloud Run scales to zero)

## Admin Login
- **Email:** `admin@ntcbolga.edu`
- **Password:** `123456`
- **Firebase Auth UID:** `qNrS8cpllFeNVcFa8TL5l3vY3LB2`
- **Firestore doc ID:** `admin1`
- Admin bootstrap is handled by `bootstrapAuthMap` Cloud Function (Admin SDK) — creates Firestore user doc + `user_auth_map` on first login.
- All new users created via User Management get password `123456` with `mustChangePassword: true`.
- **If admin password is lost:** reset via Firebase Console (Authentication → find user) or deploy a temporary Cloud Function using `admin.auth().updateUser(uid, {password:'123456'})`.

## Project Structure
Flat layout — no `src/` subdirectory.
```
/home/mattern/nursing-sms-new/
├── App.tsx                    # All routes (HashRouter)
├── Layout.tsx                 # ErrorBoundary per pathname + OfflineBanner
├── types.ts                   # All TypeScript interfaces (single source of truth)
├── pages/                     # All page components
├── components/
│   ├── Sidebar.tsx            # Navigation (NavGroup/NavItem)
│   └── OfflineBanner.tsx      # Offline detection + pending writes
├── services/
│   ├── firebaseService.ts     # All Firestore service functions (~4300 lines)
│   ├── notificationService.ts # Email queue (mail_queue collection)
│   ├── offlineStorage.ts      # IndexedDB via idb
│   ├── apiClient.ts           # Django REST client (enabled, Cloud Run backend)
│   └── webauthnService.ts     # WebAuthn passkey functions
├── context/AuthContext.tsx     # Auth state + onAuthStateChanged + user_auth_map retry
├── firebaseConfig.ts          # Firebase init (ignoreUndefinedProperties: true)
├── __tests__/
│   ├── setup.ts               # In-memory Firestore mock
│   ├── student-lifecycle.test.ts  # 125 tests — full lifecycle
│   └── login-password.test.ts     # 13 tests — login/password protection
├── functions/                 # Cloud Functions (bootstrapAuthMap, WebAuthn, geminiProxy)
│   └── src/
│       ├── index.ts           # Exports all functions
│       ├── bootstrapAuthMap.ts # Admin bootstrap + user_auth_map provisioning
│       ├── webauthnVerify.ts   # 6 WebAuthn Cloud Functions
│       ├── geminiProxy.ts     # Gemini AI proxy
│       └── cleanupChallenges.ts
├── backend/                   # Django REST backend (LIVE on Cloud Run)
├── firestore.rules            # Security rules
└── .env.local                 # Environment variables (not committed)
```

## Stack
React 19.2 + TypeScript + Vite + Tailwind CSS + React Router 7.9 + Firebase Firestore + Firebase Auth + Google Gemini AI + Paystack + Recharts + vite-plugin-pwa + idb + @react-pdf/renderer

## Production Login Flow (firebaseService.ts)
1. Resolve email from identifier: `admin` → `admin@ntcbolga.edu`, email addresses used directly, other IDs resolved via `resolveUserEmail` Cloud Function
2. `signInWithEmailAndPassword` — all users must have Firebase Auth accounts (created via User Management)
3. `bootstrapAuthMap` Cloud Function (Admin SDK, bypasses security rules) — creates `user_auth_map` entry + admin user doc if missing
4. Fallback: `user_auth_map` lookup → email query → ID query
5. No demo seeding — all users managed via admin User Management page

## Deployed Cloud Functions
- `bootstrapAuthMap` — solves chicken-and-egg auth problem; auto-creates admin user doc for `admin@ntcbolga.edu` on first login
- `geminiProxy` — proxies Gemini AI requests
- `webauthnGenerateRegistrationOptions` / `webauthnVerifyRegistration` / `webauthnGenerateAuthOptions` / `webauthnVerifyAuthentication` / `webauthnListCredentials` / `webauthnRemoveCredential` — WebAuthn passkey auth

## Key Firestore Collections
- `users` — all user profiles (admin, staff, students)
- `user_auth_map` — maps Firebase Auth UID → Firestore user ID + role
- `academic_results` / `results` — grades per student per course
- `course_offerings` / `mounted_courses` — courses per semester
- `registrations` — student enrollments
- `gpa_history` — GPA snapshots
- `fee_items` / `student_bills` / `student_bill_items` — fee system
- `holds` — academic/finance holds on students
- `payments` — payment transactions
- `clearance_records` / `graduation_records` — end-of-program
- `nmc_records` — NMC licensing data
- `clinical_*` — clinical postings, allocations, attendance, skills, OSCE
- `audit_logs` — all auditable actions
- `mail_queue` — email notifications
- `service_requests` — transcript/letter requests
- `webauthn_challenges` / `webauthn_auth_challenges` — passkey auth

## Firestore Security Rules Summary
- All reads/writes require authentication (`isAuth()`)
- Role lookup via `user_auth_map/{uid}.role` (not from user doc directly)
- Admin: full access to everything
- HOD/Registrar: manage academic data, users, results, fees
- Tutor: create/update results, attendance, clinical data
- Student: read own data, create registrations, read published results
- `bootstrapAuthMap` Cloud Function bypasses rules via Admin SDK

## Coding Conventions
- All Firestore writes use `serverTimestamp()` for `createdAt`
- All service functions wrapped in try/catch
- Role guard: `canWrite = user?.role === UserRole.ADMIN || user?.role === UserRole.HOD`
- Tutor write: `canEnter = canManage || user?.role === UserRole.TUTOR`
- `setDoc` with `merge: true` for upserts (never bare `setDoc` that overwrites)
- Sidebar: collapsible NavGroups (academics, students, admin, comm, clinical)

## Result Workflow & Calculations
- **Two-Tier Approval**: SUBMITTED (Tutor) → DEPT_APPROVED (HOD) → PRINCIPAL_APPROVED (Principal/Admin) → PUBLISHED.
- **Immediate CA Visibility**: Continuous Assessment (CA) scores (Quiz and Midsem) are immediately visible to students once the tutor clicks **"Release Results"** (Status: SUBMITTED, `isCAPublished: true`).
- **Calculation Weights (Nursing Standard)**:
  - **Quiz**: 15%
  - **Mid-Semester**: 25%
  - **Final Exam**: 60%
- **Backend Bulk Upload**: The `bulk_upload` endpoint performs an **upsert** (`update_or_create`) matching by `student_id` (index number), `course_code`, and `semester_id`.
- **Tutor Restrictions**: Tutors strictly enter CA scores; final publication to transcripts remains restricted to HOD/Admin.
- **Traffic Light Indicators**: Faculty result entry has "Traffic Light" (Green/Red) indicators for registration status (Green = REGISTERED/PAID, Red = Unregistered/Pending).

## Testing
```
npm test                  # vitest unit tests (single pass)
npm run test:watch        # vitest watch mode
npm run test:workflow:pytest # verify full cycle backend logic (Mounting -> Reg -> Scores -> Approve -> Publish)
npm run test:workflow:all # run both backend and Playwright E2E full workflow checks
npm run test:e2e          # Playwright functional E2E (185 tests, 18 spec files)
npm run test:e2e:headed   # E2E with visible browser
npm run test:e2e:mobile   # Mobile Chrome (Pixel 5) tests only
npm run test:visual       # Visual regression (58 baselines across all roles/modes)
npm run test:visual:update # Regenerate visual baselines after intentional UI changes
npm run test:all          # Full pipeline: unit → build → deploy → E2E → visual
```
- **Unit tests:** 135 tests in `__tests__/` — mock layer in `setup.ts` (in-memory `__firestoreStore` + `__auditLogs`)
- **E2E tests:** 185 tests in `e2e/*.spec.ts` (18 spec files) — auth, admin pages, role access, results pipeline, student/tutor/HOD flows, UI features, CRUD, workflows, privileges, accessibility, DataTable features, privacy/GDPR, clinical workflows, finance workflows, mobile responsiveness, cross-role data isolation
- **Playwright projects:** chromium (desktop) + mobile-chrome (Pixel 5)
- **Visual regression:** 58 baselines in `e2e/visual/` — admin (42), student (16), HOD (12), tutor (12), privileges (8), dark mode (6), mobile (6), login (1)

## Security Hardening
- **App Check:** reCAPTCHA Enterprise in `firebaseConfig.ts` (`enforceAppCheck: true` on all Cloud Functions — enforced)
- **Rate Limiting:** Firestore-based sliding-window limiter in `functions/src/rateLimiter.ts` — applied to all Cloud Functions
- **IDOR Prevention:** `service_requests` rules tightened to `isHODOrAbove()`, tutor analytics uses scoped query

## Environment Variables (.env.local)
- `VITE_FIREBASE_*` — Firebase config (required)
- `VITE_DEMO_MODE` — **removed** (demo seeding no longer exists; all users managed via admin UI)
- `VITE_EMAIL_SERVICE_ENABLED` — enables email notifications
- `VITE_USE_DJANGO_BACKEND=true` — Django REST mode enabled (Cloud Run backend)

## Recent Implementations (Phase 8 Finalization)
- **Conditional course registration fee gate** — `POST /api/v1/registrations/` checks if an active `FeeItem` exists for the semester.
   - If a `FeeItem` exists: Student's `StudentBill` must have `status='PAID'` to register.
   - If NO `FeeItem` exists: Registration is unrestricted (fee paying is optional).
   - Returns HTTP 400 with `fee_status` and `semester_id` fields on failure.
   - Wrapped in `transaction.atomic`.
- **Registration & Workflow**: 
  - **Fee Gate**: Registration is restricted to `PAID` students if a `FeeItem` exists; otherwise unrestricted.
  - **E2E Testing**: `e2e/workflow-full-results.spec.ts` covers the full lifecycle from mounting to published results.

---

# Dependency-First Debugging (Mandatory for Every Issue)

## The Foundational Rule

UniFlow SIS is a strictly layered system:

```
Admin configures → HOD governs → Tutors act → Students experience
```

Every broken feature or missing data is a **symptom**. The root cause always lives upstream. **You are never allowed to write a single line of fix code until you have audited the full dependency chain for the affected module.** This applies to every issue — small UI glitches, missing data, broken forms, wrong counts, and full feature failures alike.

---

## System Layer Map

Walk this map top-to-bottom whenever an issue is reported. Identify the module, then trace every layer above it before touching any code.

---

### Layer 1 — Authentication & Role Resolution
**This is the foundation. If anything here is wrong, every module below fails silently.**

Checks:
- Is the Firebase Auth UID present and valid in `user_auth_map/{uid}`?
- Does `user_auth_map/{uid}.role` match the expected role (`ADMIN`, `HOD`, `TUTOR`, `STUDENT`)?
- Is `AuthContext.tsx` correctly reading and exposing `user.role` and `user.id` to the frontend?
- Did `bootstrapAuthMap` run successfully on first login (check Cloud Function logs if auth is broken for a new user)?
- Is Django's `_extract_role()` / `_resolve_role_from_db()` correctly inferring the role from Firebase claims for API requests?
- Is the correct portal/dashboard being rendered for the role?
- Are `firestore.rules` granting the correct permissions for this role (role is checked via `user_auth_map/{uid}.role`, not the user doc)?

Key files: `context/AuthContext.tsx`, `functions/src/bootstrapAuthMap.ts`, `firestore.rules`, `backend/api/views/permissions.py`

**Downstream dependents:** Every single module below.

---

### Layer 2 — Academic Setup (Session & Semester)
**Nothing in UniFlow functions without an active session. This is the master gate for all academic data.**

Checks:
- Is there an active `AcademicSession` in Django with `is_active=True`?
- Does the active session have a correctly configured `Semester` (start date, end date, semester number)?
- Are courses mounted to the active semester via `MountedCourse` / `course_offerings`?
- Is the active session queryable by all downstream roles (check Django API response at `/api/v1/academic-sessions/?is_active=true`)?
- Are `SemesterCourse` records linked to the correct semester?

Key files: `backend/api/models/academic.py`, `backend/api/views/academic.py`, `services/apiClient.ts`

**Downstream dependents:** Course Registration, Result Entry, Tutor Evaluation, Student Portal, HOD/Admin views.

---

### Layer 3 — Course Registration (Student)
**Depends on Layer 2 being complete AND the admin registration toggle being open AND fee gate passing.**

Checks:
- Is the active session correctly set? (Layer 2)
- Is the Admin registration toggle set to `OPEN` in `AcademicConfig` or the relevant settings document?
- If a `FeeItem` exists for the semester: is the student's `StudentBill.status = 'PAID'`? (Fee gate — returns HTTP 400 with `fee_status` if not paid)
- Are `MountedCourse` records published for the active semester?
- Is the student's registration record written correctly to `registrations` (Firestore) and `Registration` model (Django)?
- Is the registration visible to the tutor's student list for result entry?
- Does the student have any `holds` (academic/finance) blocking registration?

Key files: `backend/api/views/academic.py` (`POST /api/v1/registrations/`), `pages/course-registration/`, `firestore.rules`

**Downstream dependents:** Result Entry, Tutor Evaluation, Student Portal course display, traffic light indicators in Result Entry.

---

### Layer 4 — Result Entry (Tutor)
**Depends on Layer 3. Tutors can only enter CA scores. HOD/Admin enter exam scores.**

Checks:
- Is the active session correctly set? (Layer 2)
- Is the tutor correctly assigned to the course (`CourseAssignment` or equivalent in Django)?
- Can the tutor see the correct list of registered students? (Traffic light = Green means REGISTERED/PAID)
- Is the result entry form POSTing/PATCHing to the correct endpoint (`/api/v1/results/` or `/api/v1/results/{id}/`)?
- Is the `AcademicResult` being written with the correct `student_id`, `course_code`, and `semester_id`?
- Is the session/semester context attached correctly at time of entry?
- Are `firestore.rules` / Django permissions allowing the tutor write? (Tutors: `canEnter = canManage || user?.role === UserRole.TUTOR`)
- Is the weighted score calculated via `_calc_weighted_score` (Quiz 15% / Midsem 25% / Exam 60%), not a raw sum?
- Is the result status correctly set (`DRAFT` on save, `SUBMITTED` + `isCAPublished: true` on release)?

Key files: `pages/results-entry/`, `services/apiClient.ts` (`updateResult`, approval functions), `backend/api/views/academic.py`, `backend/api/models/academic.py`

**Downstream dependents:** Result Approval/Moderation, Student Results display.

---

### Layer 5 — Result Approval & Moderation (HOD → Admin)
**Depends on Layer 4. Two-tier gate before results reach students.**

Approval states: `SUBMITTED` → `DEPT_APPROVED` (HOD) → `PRINCIPAL_APPROVED` (Admin) → `PUBLISHED`

Checks:
- Have tutors submitted results for all relevant courses (`status = SUBMITTED`)?
- Is the HOD approval API call sending `ids` (not `result_ids`) in the request body? (Known past bug — check `apiClient.ts` approval functions)
- Is `updateResult(result.id, { quizScore, midsemScore, examScore })` called with the correct ID, not the full object?
- Is the Global Assessment Gate configured correctly in admin settings?
- After HOD approval (`DEPT_APPROVED`), is Admin completing principal approval (`PRINCIPAL_APPROVED` → `PUBLISHED`)?
- Is the `PUBLISHED` result being written to the path that the student result fetch reads from?

Key files: `pages/Approvals.tsx`, `services/apiClient.ts` (approval functions), `backend/api/views/academic.py`

**Downstream dependents:** Student Results display.

---

### Layer 6 — Tutor Evaluation (Student → Gate for Published Results)
**Depends on Layers 2 and 3. Evaluation must be complete before student can view PUBLISHED results.**

Checks:
- Is the active session correctly set? (Layer 2)
- Is the student registered for courses? (Layer 3)
- Is the Evaluation Gate toggle active in admin settings?
- Has the student already submitted an evaluation for this tutor/course combination (idempotency check)?
- Is the evaluation submission writing to the correct Firestore path / Django endpoint?
- Is `hasCompletedEvaluation` (or equivalent flag) being correctly read back by the results visibility check in the student portal?

Key files: `pages/TutorEvaluation.tsx` (or equivalent), `services/firebaseService.ts` (evaluation completion check), admin settings document

**Downstream dependents:** Student Results display (evaluation is a hard gate on PUBLISHED results).

---

### Layer 7 — Student Portal (Dashboard, Results, Profile)
**The final consumer of all upstream layers. A broken student view is always the last symptom, never the first cause.**

Only investigate this layer after confirming Layers 1–6 are clean.

Checks:
- Auth & role correct? (Layer 1)
- Active session exists? (Layer 2)
- Student registered for courses? (Layer 3)
- Results submitted and approved through the full approval chain? (Layers 4–5)
- Tutor evaluation complete if gate is active? (Layer 6)
- Is `isCAPublished: true` set for CA-visible results (SUBMITTED status)?
- Is the TanStack Query cache stale — does a hard refresh or `queryClient.invalidateQueries()` resolve the display issue?
- Is the fetch in `apiClient.ts` hitting the correct Django endpoint with the correct `semester_id` and `student_id`?
- Are Firestore security rules allowing `student` role to read their own result documents?

Key files: `pages/StudentResults.tsx` (or equivalent), `services/apiClient.ts`, `context/AuthContext.tsx`

---

### Layer 8 — Admin / HOD Portal
**Depends on Layers 1 and 2.**

Checks:
- Role correctly identifies user as `ADMIN` or `HOD` via `user_auth_map`? (Layer 1)
- Active session exists for management views? (Layer 2)
- Are admin-only Firestore paths and Django permission classes (`IsAdminGroup`, `IsStaffRole`) correctly restricting access?
- Are toggle states (registration open, assessment gate, evaluation gate) being read from and written to the correct Firestore document or Django `AcademicConfig` model?
- Is `usePrivileges` hook loading RBAC permissions from Django, with the role-based fallback kicking in correctly when permissions are not yet loaded?

Key files: `pages/admin/`, `hooks/usePrivileges.ts`, `backend/api/views/permissions.py`, `firestore.rules`

---

### Layer 9 — Notifications & Announcements
**Depends on Layers 1 and 2.**

Checks:
- Is the notification targeted to the correct role(s)?
- Is the active session context attached where required?
- Is the Firestore listener or `mail_queue` fetch reading from the correct collection path?
- Is the Hubtel SMS gateway (`sms_service.py`) configured and reachable for SMS notifications?

Key files: `services/notificationService.ts`, `backend/api/views/system.py`, `backend/api/models/system.py` (SmsLog)

---

### Layer 10 — Clinical Workflows
**Depends on Layers 1 and 2. Orthogonal to the results pipeline but shares the same auth and session gates.**

Checks:
- Is the student assigned to a clinical posting for the active semester?
- Is attendance being written to `clinical_attendance` with the correct `posting_id` and `student_id`?
- Are OSCE scores being saved to the correct Django endpoint?
- Are Firestore rules permitting tutor writes to `clinical_*` collections?

Key files: `pages/clinical/`, `services/firebaseService.ts` (clinical functions), `backend/api/views/clinical.py`

---

## Mandatory Audit Block

Before writing a single line of fix code, output this block in full. Do not abbreviate. Do not skip layers. Do not begin fixing until the root cause layer is confirmed.

```
DEPENDENCY AUDIT
Issue reported: [restate the issue exactly as reported]
Module identified: [layer name and number from the map above]

Layer audit (walk each relevant layer top-to-bottom):
- Layer 1 — Auth & Role: CLEAN | ISSUE FOUND: [exact description]
- Layer 2 — Academic Setup: CLEAN | ISSUE FOUND: [exact description]
- Layer 3 — Course Registration: CLEAN | ISSUE FOUND: [exact description]  ← skip if not relevant
- Layer 4 — Result Entry: CLEAN | ISSUE FOUND: [exact description]          ← skip if not relevant
- Layer 5 — Result Approval: CLEAN | ISSUE FOUND: [exact description]       ← skip if not relevant
- Layer 6 — Tutor Evaluation: CLEAN | ISSUE FOUND: [exact description]      ← skip if not relevant
- Layer 7 — Student Portal: CLEAN | ISSUE FOUND: [exact description]        ← only after layers above
- Layer 8 — Admin/HOD Portal: CLEAN | ISSUE FOUND: [exact description]      ← if relevant
- Layer 9 — Notifications: CLEAN | ISSUE FOUND: [exact description]         ← if relevant
- Layer 10 — Clinical: CLEAN | ISSUE FOUND: [exact description]              ← if relevant

Root cause confirmed at: Layer [N] — [layer name]
Scope of fix: [exact file(s), function(s), Firestore path(s), or Django endpoint(s) to change]
Downstream verification plan: [which layers below the fix point will be checked after the fix]
```

---

## After the Fix

1. Re-check every layer **downstream** of the fix point and confirm they still behave correctly.
2. If fixing an upstream layer uncovers a secondary issue downstream, audit that issue separately using the same protocol. Do not chain fixes silently.
3. Report: what was fixed, at which layer, and what was verified downstream before declaring done.

---

## Non-Negotiable Summary

- Admin configures. HOD governs. Tutors act. Students experience.
- The full result lifecycle is: Mount → Register (+ fee gate) → Enter CA → Submit → Approve (HOD) → Approve (Admin) → Publish → Evaluate tutor → Student views results.
- Any broken upstream gate silently breaks everything below it.
- The student-facing UI is always the last place to look, never the first.
- The result approval API uses `ids` (not `result_ids`) — always verify this field name in `apiClient.ts`.
- Role is always resolved from `user_auth_map/{uid}.role` in Firestore, and from Firebase claims / `_resolve_role_from_db()` fallback in Django. Never trust the user doc alone.

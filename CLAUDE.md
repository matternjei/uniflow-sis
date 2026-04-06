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
- **Immediate CA Visibility**: Continuous Assessment (CA) scores (Quiz and Midsem) are immediately visible to students once the tutor clicks **"Release Results"** (Status: SUBMITTED).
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

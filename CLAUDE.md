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
1. Resolve email from identifier (supports `admin` or `admin@ntcbolga.edu`)
2. `signInWithEmailAndPassword` — if auth account doesn't exist, creates it via secondary Firebase app
3. `bootstrapAuthMap` Cloud Function (Admin SDK, bypasses security rules) — creates `user_auth_map` entry + admin user doc if missing
4. Fallback: `user_auth_map` lookup → email query → ID query
5. Firestore writes from client are wrapped in try/catch — security rules may block them pre-auth; `bootstrapAuthMap` handles provisioning via Admin SDK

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

## Two-Tier Result Approval
SUBMITTED → DEPT_APPROVED (HOD) → PRINCIPAL_APPROVED (Principal/Admin) → PUBLISHED
- Tutors enter CA scores (quiz, midsem) only — exam scores are blocked for tutors
- HOD/Admin enter exam scores and submit for approval
- HOD approves at department level, then Principal/Admin gives final approval and publishes
- No Registrar role in the approval flow

## Testing
```
npm test                  # vitest unit tests (single pass)
npm run test:watch        # vitest watch mode
npm run test:e2e          # Playwright functional E2E (147 tests, 9 spec files)
npm run test:e2e:headed   # E2E with visible browser
npm run test:visual       # Visual regression (94 baselines across all roles/modes)
npm run test:visual:update # Regenerate visual baselines after intentional UI changes
npm run test:all          # Full pipeline: unit → build → deploy → E2E → visual
```
- **Unit tests:** 138 tests in `__tests__/` — mock layer in `setup.ts` (in-memory `__firestoreStore` + `__auditLogs`)
- **E2E tests:** 152 tests in `e2e/*.spec.ts` — auth, admin pages, role access, results pipeline, student/tutor/HOD flows, UI features, CRUD, end-to-end workflows
- **Visual regression:** 94 baselines in `e2e/visual/` — admin (41), student (16), HOD (12), tutor (12), dark mode (6), mobile (6), login (1)

## Security Hardening
- **App Check:** reCAPTCHA Enterprise in `firebaseConfig.ts` (`enforceAppCheck: true` on all Cloud Functions — enforced)
- **Rate Limiting:** Firestore-based sliding-window limiter in `functions/src/rateLimiter.ts` — applied to all Cloud Functions
- **IDOR Prevention:** `service_requests` rules tightened to `isHODOrAbove()`, tutor analytics uses scoped query

## Environment Variables (.env.local)
- `VITE_FIREBASE_*` — Firebase config (required)
- `VITE_DEMO_MODE=true` — enables first-time auth account creation fallback
- `VITE_EMAIL_SERVICE_ENABLED` — enables email notifications
- `VITE_USE_DJANGO_BACKEND=true` — Django REST mode enabled (Cloud Run backend)
- `VITE_API_BASE_URL=https://uniflow-backend-939399476292.us-central1.run.app/api/v1` — Django API endpoint

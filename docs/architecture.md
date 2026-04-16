
# UniFlow Architecture Plans

## 1. Authentication & Biometrics

### Strategy
Firebase Auth (email/password) with optional WebAuthn passkeys for biometric sign-in.

### Web Passkeys (WebAuthn) — **Implemented**
- **Library**: `@simplewebauthn/browser` (frontend) + `@simplewebauthn/server` (Cloud Functions).
- **Firestore collections**: `webauthn_credentials/{credentialId}`, `webauthn_challenges/{uid}`, `webauthn_auth_challenges/{challenge}`.
- **Registration flow** (user must be signed in):
  1. `webauthnGenerateRegistrationOptions` Cloud Function returns a challenge; browser calls `startRegistration()`.
  2. `webauthnVerifyRegistration` Cloud Function verifies the attestation and stores the public key and counter.
- **Authentication flow** (no existing session):
  1. `webauthnGenerateAuthOptions` Cloud Function returns a challenge; browser calls `startAuthentication()` — native passkey picker appears.
  2. `webauthnVerifyAuthentication` Cloud Function verifies the assertion, updates the counter (replay protection), and mints a Firebase custom token.
  3. Client calls `signInWithCustomToken()` — `AuthContext.onAuthStateChanged` resolves the UniFlow user profile normally.
- **Browser support gate**: `window.PublicKeyCredential` check — UI is hidden entirely in unsupported browsers.
- **Server env vars**: `WEBAUTHN_RP_ID`, `WEBAUTHN_RP_NAME`, `WEBAUTHN_ORIGIN` (set via Firebase secrets or `functions/.env`).
- **UI**: Profile page → Security Settings → register passkeys with a device name, list and remove registered passkeys. Login page → "Sign in with Passkey" button.

### Mobile Biometrics (React Native) — Planned
- Uses `react-native-biometrics`.
- The private key is stored in the device's Secure Enclave / Keystore.
- On successful biometric prompt, the device signs a payload which is sent to the backend for verification.

---

## 2. Payment Integration

### Providers
- **Stripe** (International Cards)
- **Paystack/Flutterwave** (Mobile Money & Local Cards)

### Flow
1. **Initiate**: Student selects "Pay Fees" -> Frontend calls `POST /payments/initiate` -> Backend calls Payment Gateway -> Returns `checkout_url`.
2. **User Action**: User completes payment on Gateway page.
3. **Webhook**: Gateway calls `POST /payments/webhook` on Backend.
4. **Reconciliation**: Backend verifies signature, finds the Student account, and updates `financial_balance`.
5. **Notification**: Backend sends SMS/Email receipt.

---

## 3. Offline Synchronization (Mobile)

### Problem
Lecturers need to mark attendance or view lists in lecture halls with poor connectivity.

### Solution: Optimistic UI + Queue
1. **Local Store**: Use SQLite (Mobile) or IndexedDB (Web) to cache:
   - Student Lists
   - My Courses
   - Recent Attendance
2. **Action Queue**: When a user performs an action (e.g., "Mark Attendance") while offline:
   - Add action to a persistent `Redux` queue.
   - Update UI immediately (Optimistic update).
   - Tag record as `pending_sync`.
3. **Sync Process**:
   - `NetworkListener` detects online status.
   - Iterate through Queue -> Send API requests.
   - On success: Remove from queue.
   - On conflict (e.g., duplicate attendance): Server timestamp wins, update local cache.

---

## 4. PDF Generation

### Tools
- **Backend**: `WeasyPrint` or `ReportLab` (Python).
- **Templates**: HTML/CSS templates for Transcripts and Certificates.

### Security
- **QR Code**: Every generated PDF includes a signed QR code containing a hash of the document content and student ID for verification.
- **Watermark**: "OFFICIAL COPY" background.

---

## 5. Dual-Mode Data Layer (Firebase + Django REST API)

### Overview

UniFlow supports a **dual-mode** architecture: data can be served from either
Firebase Firestore (the current production source of truth) or the Django REST
API backed by PostgreSQL, controlled by a single environment variable.  This
enables a **gradual, zero-downtime migration** — individual deployments can opt
in per environment without touching the React component tree.

```
VITE_USE_DJANGO_BACKEND=false  →  all calls go through firebaseService.ts
VITE_USE_DJANGO_BACKEND=true   →  all calls go through services/api/* (domain services)
```

### Architecture Diagram

```
React Pages / Components
        │
        ▼
services/api/* (domain)  ──(VITE_USE_DJANGO_BACKEND=true)──►  Django REST API
                                                                    │
services/firebaseService.ts  ◄──(false, default)──                 ▼
        │                                                     PostgreSQL 15
        ▼
Firebase Firestore
```

### Key files

| File | Purpose |
|------|---------|
| `services/api/_shared.ts` | Fetch primitives — `apiFetch`, `fetchList`, Firebase Bearer injection, case conversion, DRF unwrapping |
| `services/api/{auth,student,academic,result,finance,clinical,governance,notification,permissions,system}Service.ts` | Per-domain HTTP wrappers (Rule 2 decomposition, 2026-04-15) |
| `services/api/orchestration.ts` | Preview→confirm admin bulk ops (mount / clone-resit / promote) |
| `services/api/index.ts` | Barrel re-exporting all domain services for `import { x } from 'services/api'` |
| `services/apiService.ts` | Legacy health-check utility (preserved) |
| `backend/authentication.py` | DRF `FirebaseAuthentication` — verifies Firebase ID tokens, auto-provisions Django users, maps roles to Groups |
| `backend/uniflow/settings.py` | `REST_FRAMEWORK`, `CORS`, Firebase Admin SDK init |
| `backend/api/models.py` | Django ORM models mirroring `types.ts` |
| `backend/api/serializers.py` | DRF serializers for all 12 models |
| `backend/api/views.py` | ViewSets with RBAC permission classes and business logic |
| `backend/api/urls.py` | `DefaultRouter` wiring all ViewSets under `/api/v1/` |
| `backend/api/migrations/0001_initial.py` | Initial migration — run `python manage.py migrate` |

### Toggling the backend

**Local development (Firebase mode — default):**
```bash
# .env.local
VITE_USE_DJANGO_BACKEND=false
```

**Local development (Django mode):**
```bash
# .env.local
VITE_API_BASE_URL=http://localhost:8000/api/v1
VITE_USE_DJANGO_BACKEND=true

# Start the Django backend
cd backend && python manage.py runserver
# (or) docker compose up db backend
```

**Production (Django mode):**
```bash
VITE_API_BASE_URL=https://api.your-domain.com/api/v1
VITE_USE_DJANGO_BACKEND=true
GOOGLE_APPLICATION_CREDENTIALS=/run/secrets/firebase-sa.json
DJANGO_SECRET_KEY=<strong-random-key>
```

### API endpoints

All endpoints live under `/api/v1/` and require `Authorization: Bearer <firebase_id_token>`.

| Endpoint | Methods | Notes |
|----------|---------|-------|
| `/api/v1/health/` | GET | Public, no auth required |
| `/api/v1/students/` | GET, POST, PATCH, DELETE | Students see only own profile |
| `/api/v1/courses/` | GET, POST | Catalog; write = Admin/HOD |
| `/api/v1/course-offerings/` | GET, POST | Semester offerings |
| `/api/v1/registrations/` | GET, POST | POST enforces fee-cleared gate |
| `/api/v1/fees/` | GET, POST | Admin/HOD/Registrar |
| `/api/v1/bills/` | GET, POST | Students see own bills |
| `/api/v1/payments/` | GET, POST | Payment records |
| `/api/v1/results/` | GET, POST, PATCH | Filter by `?status=` & `?semester_id=` |
| `/api/v1/resits/` | GET, POST | Admin/HOD mount; students list |
| `/api/v1/resits/{id}/register/` | POST | Validates failing result before registering |
| `/api/v1/resit-registrations/` | GET | Read-only |
| `/api/v1/clinical/postings/` | GET, POST | Posting management |
| `/api/v1/clinical/attendance/` | GET, POST | Daily attendance |

### Business rules enforced on the Django side

1. **Course registration fee gate** — `POST /api/v1/registrations/` checks that
   the student's `StudentBill` for the relevant semester has `status='PAID'`.
   Returns HTTP 400 with `fee_status` and `semester_id` fields on failure.
   Wrapped in `transaction.atomic`.

2. **Resit eligibility** — `POST /api/v1/resits/{id}/register/` validates:
   - Resit session is active (`is_active=True`).
   - Student has a published (`PUBLISHED` or `BOARD_APPROVED`) result for that `course_code`.
   - That result is failing (`score < 50`).
   - Student is not already registered.
   Wrapped in `transaction.atomic`.

### RBAC (Role-Based Access Control)

`FirebaseAuthentication` maps the Firebase `role` custom claim to Django Groups
(`Student`, `Tutor`, `HOD`, `Registrar`, `Admin`) and sets `is_staff`/`is_superuser`
on first login (auto-provisioning).  ViewSets enforce these boundaries via
custom `BasePermission` classes (`IsAdminGroup`, `IsStaffRole`, `IsAdminOrHOD`, …).

### Error handling contract

When `VITE_USE_DJANGO_BACKEND=true`:
- Network errors and HTTP 503 throw an `ApiError` and are **never** retried via
  Firebase.  The calling page must display an error message to the user.
- This prevents silent data-split scenarios where Firebase and PostgreSQL diverge.

### Running migrations

```bash
cd backend
python manage.py migrate          # apply 0001_initial + any future migrations
python manage.py createsuperuser  # optional: create Django admin user
```

Or via Docker Compose (migrations run automatically on container start):

```bash
docker compose up db backend
```

# Self-Adversarial Review (post-Codex F1–F26)

Date: 2026-04-18
Reviewer: Claude (Opus 4.7) — independent pass after Codex rounds 1–5
Scope: full backend + settings. Frontend not in scope for this pass (apiClient enforces backend round-trips anyway).

**Status: all S1–S5 + D1 + D2 fixed 2026-04-18 in this same session. D3 was
invalidated during plan-phase verification (`StudentProfile.student_id`
already has `unique=True`). See commit following this file for the patch.
119-test backend suite green after the fix.**

## Summary

Codex rounds 1–5 already closed the critical attack surface (fee-gate semester override, email-substring role inference, StudentBill cross-field bypass, admin reset prod guard, payment-record deletion bill staleness). I could not find a **critical** regression. I did find **5 medium / low findings** that I would flag as no-ship for a security-sensitive release, plus **3 defense-in-depth / correctness concerns** worth landing before general availability.

Severity rubric: HIGH = exploitable from a non-privileged session, MEDIUM = exploitable with privilege but creates integrity loss or expands blast radius, LOW = defense-in-depth / enumeration / misconfiguration.

---

## Findings

### S1 — MEDIUM · `bulk_adjust` and `bulk_generate` accept negative/zero amounts with no server-side validation — **FIXED 2026-04-18**
**Files:** `backend/api/views/finance.py:41-58`, `backend/api/views/finance.py:83-107`

`FeeItemViewSet.bulk_adjust` runs `FeeItem.objects.filter(pk=fee_id).update(amount=new_amount)` with no bounds check. `StudentBillViewSet.bulk_generate` does `total_amount = float(request.data.get('total_amount', 0))` and writes it straight into `total_amount` and `outstanding_amount`.

Exploit path (admin-scoped, but defense-in-depth matters): a negative `total_amount` produces `outstanding_amount < 0`, and `_recompute_bill` (finance models) flips the bill to `status='PAID'` the moment any payment row exists, opening the fee gate without money changing hands. A mis-entered UI value (`-5000` instead of `5000`) silently "pays" every bill in the semester.

Fix: reject `amount <= 0` and `total_amount <= 0` at the action, and add a `CheckConstraint(amount__gt=0)` on `FeeItem` and `total_amount__gt=0` on `StudentBill`. `bulk_adjust` is also NOT wrapped in `transaction.atomic` — a partial batch failure leaves inconsistent fee rows.

### S2 — MEDIUM · `StaffProfileViewSet.bulk_create` mis-keys Django User, making bulk-created staff log in as STUDENT — **FIXED 2026-04-18**
**File:** `backend/api/views/system.py:281-329`

`bulk_create` keys the Django User by `username=firebase_uid`, where `firebase_uid = rec.get('firebase_uid') or staff_id`. In practice, admins provisioning staff in bulk rarely have the real Firebase UID yet — they use the staff id as a placeholder. On first real login, `FirebaseAuthentication` calls `User.objects.get_or_create(username=decoded['uid'])`, creating a **second** Django user keyed by the real Firebase UID. That second user has no `StaffProfile` (the OneToOne still points at the placeholder user), so `_resolve_role_from_db` returns fallback `STUDENT`.

Net effect: every staff member imported via `bulk_create` logs in as a student until an admin manually patches `UserAuthMap` / `StaffProfile`. This is an operational bug, but it also means the "emergency revoke access by clearing StaffProfile.role" mental model is broken — the role being enforced is not the one in StaffProfile.

Fix: require the real Firebase UID at bulk-create time, or create the `UserAuthMap` row at the same time with a tombstone role and reject login until it is bound.

### S3 — MEDIUM · `ALLOWED_HOSTS = ['*']` hardcoded; no environment override — **FIXED 2026-04-18**
**File:** `backend/uniflow/settings.py:19`

```python
ALLOWED_HOSTS = ['*']
```

This disables Django's Host-header validation unconditionally. In production behind Cloud Run this is relied on as a sanity check against Host-header cache poisoning and off-origin absolute URL generation. Firebase owns password-reset emails so the classic exploit (poisoned reset link) is not present today, but any future `request.build_absolute_uri(...)` call or email template renders attacker-controlled domains.

Fix: `ALLOWED_HOSTS = os.environ.get('DJANGO_ALLOWED_HOSTS', 'localhost,127.0.0.1').split(',')` with the production domain set in env.

### S4 — LOW/MEDIUM · `resolve_user_email` is an email-enumeration oracle — **FIXED 2026-04-18**
**File:** `backend/api/views/system.py:1007-1056`

`GET /api/v1/auth/resolve-email/?identifier=<x>` is `AllowAny` and returns a distinguishable `200 {email: ...}` vs `404`. It accepts a raw email as `identifier` (match path 3), so a caller with an email list can confirm account existence for any `@foo.com`.

Throttle is `anon: 100/minute` — that's 144,000 probes/day per IP, trivial from a botnet. Student IDs follow predictable patterns (`NTC<YEAR><SEQ>`) so an attacker can enumerate every enrolled student in a few hours and harvest emails.

Fix: either (a) require the identifier to match an exact student_id format and drop the email-lookup branch, (b) always return 200 with a uniform response (`{email: null}` on miss) and side-channel the real result via Firebase's own sign-in method, or (c) tighten `anon` throttle to `5/minute` for this specific endpoint (`scope` throttle class).

### S5 — LOW · Tutors can read every student's `Hold` records (including reason text) — **FIXED 2026-04-18**
**File:** `backend/api/views/governance.py:26-34`

```python
if _in_group(user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
    return Hold.objects.select_related(...).all()
```

Tutors are granted access to every student's hold list, including the `reason` free-text field that disciplinary/financial notes often contain. A tutor in one department sees financial holds for students in every other department. Codex's round-3 "leak postings to students" fix applied the staff-bypass pattern; this viewset still uses the broadest read bucket.

Fix: scope tutors to students in courses they teach (via `CourseOffering`), or at minimum exclude `reason` for tutors via a separate serializer.

---

## Defense-in-depth (not no-ship, but worth landing)

### D1 — `AUDIT_EXEMPT_PATHS` uses substring match — **FIXED 2026-04-18**
**File:** `backend/uniflow/settings.py` (AUDIT_EXEMPT_PATHS) + `backend/api/middleware/audit_middleware.py`

The skip list includes short fragments like `/promote/` and `/standing/`. Any future URL containing these substrings gets silently exempted from audit, even if the view author did not intend it. Swap to exact-path or prefix matching.

### D2 — `UserAuthMap.role` and `StaffProfile.role` can drift — **FIXED 2026-04-18**
**Files:** `backend/authentication.py` (cache path), `backend/api/views/system.py:470-520` (only writer syncing both), `backend/api/signals.py:24-33` (only syncs Django Groups, not UserAuthMap)

Authorization is enforced via Django Groups and those ARE updated by the `post_save` signal on `StaffProfile`, so this is not a live privilege-escalation bug today. But the invariant "the authoritative role lives in three places (StaffProfile.role, UserAuthMap.role, Django Groups)" is enforced by convention only. Any future code that reads `UserAuthMap.role` for an authorization decision (there is precedent — see `_resolve_role_from_db`) will silently read stale data if the admin changed role via `StaffProfileViewSet` instead of `user_permissions`. Add a `post_save` receiver on `StaffProfile` that also updates `UserAuthMap.role`.

### D3 — `bulk_upload` and `historical_import` fall back to `student_id` lookup with no uniqueness guarantee across cohorts — **INVALIDATED**

Plan-phase verification confirmed `StudentProfile.student_id` already has `unique=True` at `backend/api/models/students.py:43`. `.filter(student_id=...).first()` therefore returns at most one profile; the finding does not apply.
**File:** `backend/api/views/results.py` (bulk_upload loop)

`profile = StudentProfile.objects.filter(student_id=student_id_number).first()` — if two profiles ever share a student_id (data-migration edge case, soft-delete reinstate), `.first()` picks by insertion order. A grade row can land on the wrong profile silently. Enforce `unique=True` on `StudentProfile.student_id` (migration) or raise on multiple matches.

---

## What I verified as CORRECT

- Result status machine: `bulk_upload` BULK_UPLOAD_STATUS_ALLOWLIST (role → set of allowed write statuses) blocks tutors from skipping approvals. `dept_approve` / `principal_approve` / `publish` all scope by prior status.
- Fee-gate semester override: `serializer.validated_data.pop('semester_id', None)` + `semester_id = offering.standard_semester_id` — caller cannot point the gate at a different already-paid semester (Codex fix held up).
- `PaymentViewSet.perform_create` locks student to `bill.student` when bill is supplied — F15 fix held up.
- `admin_system_reset` is prod-gated and confirm-token-gated.
- No raw SQL, no string-formatted QuerySet filter, no `AllowAny` on any write endpoint, no `DEBUG=True` hardcoded.
- Throttling IS configured (`anon: 100/min`, `user: 600/min`) despite CLAUDE.md suggesting a custom middleware — DRF's built-in throttling is wired correctly.

---

## Recommendation

Ship **S3, S4, D1, D2** in one hardening commit (low code churn, high hygiene value). **S1** and **S2** need small, testable patches; land them before the next admin-facing training. **S5** is a policy call — decide whether tutors need cross-department hold visibility and enforce that decision in the queryset.

Nothing here is on the level of the Codex-found criticals (those were real breakers). My read is the codebase is close to ship-ready for this risk class, with the caveats above.

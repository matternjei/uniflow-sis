# UniFlow SIS — Admin Setup Guide

These steps require your Firebase Console / Google Cloud credentials.

---

## 1. Firebase Trigger Email Extension

The `mail_queue` collection is already wired for email notifications (Phase 7).
You need to install the Firebase Extension that watches this collection and sends emails.

```bash
# 1. Go to Firebase Console → Extensions → Browse
# 2. Search "Trigger Email from Firestore"
# 3. Install with:
#    - Collection path: mail_queue
#    - Configure SMTP (SendGrid recommended):
#      SMTP host: smtp.sendgrid.net
#      SMTP port: 587
#      SMTP user: apikey
#      SMTP password: <your SendGrid API key>
#      Default FROM: noreply@ntcbolga.edu
#
# 4. After install, set in .env.local:
VITE_EMAIL_SERVICE_ENABLED=true

# 5. Deploy:
firebase deploy --only extensions
```

---

## 2. WebAuthn Passkey Secrets

The WebAuthn Cloud Functions need three server-side secrets.

```bash
# Set each secret (you'll be prompted to enter the value):
firebase functions:secrets:set WEBAUTHN_RP_ID
# → Enter your domain, e.g.: ntcbolga.web.app

firebase functions:secrets:set WEBAUTHN_RP_NAME
# → Enter display name, e.g.: Bolga NTC

firebase functions:secrets:set WEBAUTHN_ORIGIN
# → Enter full origin, e.g.: https://ntcbolga.web.app

# Then deploy functions:
firebase deploy --only functions
```

---

## 3. Gemini API Key

The AI Assistant feature requires a Google Gemini API key.

```bash
# 1. Go to https://aistudio.google.com/apikey
# 2. Create an API key for your project
# 3. Set it as a Firebase secret:
firebase functions:secrets:set GEMINI_API_KEY
# → Paste the key

# 4. Deploy:
firebase deploy --only functions
```

---

## 4. Firestore Automated Backups

```bash
# Option A: Via Google Cloud Console
# 1. Enable Cloud Scheduler API in Google Cloud Console
# 2. Go to Cloud Console → Firestore → Backups
# 3. Create backup schedule:
#    Frequency: Daily
#    Retention: 14 days
#    Region: same as your Firestore

# Option B: Via gcloud CLI
gcloud firestore backups schedules create \
  --database='(default)' \
  --recurrence=daily \
  --retention=14d
```

---

## 5. Error Monitoring (Sentry) — Optional

```bash
# 1. Sign up at https://sentry.io and create a React project
# 2. Install the SDK:
npm install @sentry/react

# 3. Add to index.tsx before ReactDOM.createRoot():
#    import * as Sentry from '@sentry/react';
#    Sentry.init({
#      dsn: "your-dsn-here",
#      environment: import.meta.env.MODE,
#    });

# 4. Optionally wrap <App /> with <Sentry.ErrorBoundary>
```

---

## 6. WebAuthn Challenge Cleanup

A scheduled Cloud Function `cleanupWebauthnChallenges` has been added that runs every 30 minutes
and deletes expired challenge documents (older than 5 minutes) from:
- `webauthn_challenges`
- `webauthn_auth_challenges`

This deploys automatically with `firebase deploy --only functions`.

---

## Environment Variables Checklist

| Variable | Where | Purpose |
|---|---|---|
| `VITE_DEMO_MODE` | `.env.local` | Enable demo user seeding (dev/staging only, NEVER production) |
| `VITE_EMAIL_SERVICE_ENABLED` | `.env.local` | Enable email notifications |
| `WEBAUTHN_RP_ID` | Firebase Secrets | Passkey domain |
| `WEBAUTHN_RP_NAME` | Firebase Secrets | Passkey display name |
| `WEBAUTHN_ORIGIN` | Firebase Secrets | Passkey origin URL |
| `GEMINI_API_KEY` | Firebase Secrets | AI Assistant API key |

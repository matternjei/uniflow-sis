# UniFlow SIS — Email Service Setup Guide

This guide explains how to enable automated email notifications in UniFlow SIS.
Emails are sent using the **Firebase Trigger Email** extension, which watches the
`mail_queue` Firestore collection and delivers messages via your SMTP/SendGrid
account.

---

## Step 1 — Install the Firebase Trigger Email Extension

1. Open the [Firebase Console](https://console.firebase.google.com/) and select
   your UniFlow project.
2. Click **Extensions** in the left-hand menu.
3. Search for **"Trigger Email"** (published by Firebase).
4. Click **Install** and follow the wizard.

---

## Step 2 — Configure SMTP or SendGrid

During installation (or afterwards via **Extensions → Trigger Email → Reconfigure**),
you will be asked for the following settings:

| Field | Description |
|-------|-------------|
| **SMTP connection URI** | Your SMTP server URL, e.g. `smtps://user%40gmail.com:password@smtp.gmail.com:465` |
| **Default FROM address** | The "From" address for all emails, e.g. `UniFlow SIS <noreply@yourschool.edu>` |
| **Default REPLY-TO address** | Optional reply-to address |
| **Users collection** | Leave as `users` (matches UniFlow's collection name) |
| **Mail collection** | Set to `mail_queue` (must match exactly) |

### Using SendGrid instead of SMTP

If you prefer SendGrid:

1. Create a SendGrid account and generate an **API key** with "Mail Send" permission.
2. Use the following URI format:
   ```
   smtps://apikey:<YOUR_SENDGRID_API_KEY>@smtp.sendgrid.net:465
   ```
3. Set the **Default FROM address** to a sender domain you have verified in SendGrid.

---

## Step 3 — Enable the Email Service in UniFlow

Once the extension is installed and working, activate queuing in the app:

1. Open (or create) the file `.env.local` in the project root
   (`/home/mattern/nursing-sms-new/.env.local`).
2. Add or update the following line:
   ```
   VITE_EMAIL_SERVICE_ENABLED=true
   ```
3. Restart the development server (`npm run dev`) or redeploy.

> **Important:** When `VITE_EMAIL_SERVICE_ENABLED` is `false` (the default),
> the app silently skips writing to `mail_queue`. No emails are sent and no
> errors are raised. This is safe for development and staging environments.

---

## Step 4 — Test the Email Pipeline

You can test the pipeline without deploying code by writing a document directly
to the `mail_queue` collection in Firestore:

1. In the Firebase Console, go to **Firestore Database**.
2. Click **Start collection** → name it `mail_queue`.
3. Add a document with the following fields:

   | Field | Type | Value |
   |-------|------|-------|
   | `to` | Array | `["your-email@example.com"]` |
   | `message.subject` | String | `Test from UniFlow` |
   | `message.html` | String | `<p>Hello from UniFlow SIS!</p>` |

4. Save the document. The Trigger Email extension will pick it up within a few
   seconds and attempt delivery.
5. Check the document's `delivery.state` field — it should change from `PENDING`
   to `SUCCESS` (or `ERROR` with a message if something went wrong).

---

## Troubleshooting

- **Extension not processing documents:** Check that the `mail_queue` collection
  name in the extension settings exactly matches `mail_queue`.
- **Authentication errors:** Verify your SMTP credentials. For Gmail, you may
  need to enable "App Passwords" if 2FA is active on your Google account.
- **Delivery state stuck at PENDING:** Check the extension's Cloud Function logs
  in the Firebase Console under **Functions → Logs**.
- **Failed notifications logged:** If `queueEmail` encounters a Firestore write
  error, a record is written to the `notification_errors` collection. Check that
  collection in the Firestore Console for details.

---

## Related Files

| File | Purpose |
|------|---------|
| `services/notificationService.ts` | Writes to `mail_queue`; set `VITE_EMAIL_SERVICE_ENABLED=true` to enable |
| `pages/NotificationLog.tsx` | Admin page at `/admin/notifications` showing recent `mail_queue` entries |
| `.env.local` | Local environment variables — **never commit this file** |

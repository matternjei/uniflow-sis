import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as admin from "firebase-admin";
import { checkRateLimit } from "./rateLimiter";

/**
 * sendPasswordReset — callable Cloud Function that sends a Firebase password
 * reset email to a user, given their User ID or email.
 *
 * - Does NOT require authentication (used from the login screen)
 * - Rate limited to prevent abuse / enumeration
 * - Always returns a success-like message to avoid leaking whether the account exists
 */
export const sendPasswordReset = onCall({ enforceAppCheck: false }, async (request) => {
    const identifier = request.data?.identifier;
    if (!identifier || typeof identifier !== "string") {
        throw new HttpsError("invalid-argument", "identifier is required");
    }

    const cleanId = identifier.trim();
    if (cleanId.length < 2 || cleanId.length > 100) {
        throw new HttpsError("invalid-argument", "Invalid identifier length");
    }

    // Rate limit by IP to prevent enumeration
    const rateLimitKey = request.rawRequest?.ip || "unknown";
    await checkRateLimit(rateLimitKey, "sendPasswordReset", { maxCalls: 5, windowSeconds: 300 });

    const db = admin.firestore();

    // Resolve identifier to email
    let email: string | null = null;

    // If it looks like an email already, use it directly
    if (cleanId.includes("@")) {
        email = cleanId.toLowerCase();
    } else {
        // Try to resolve via Firestore user document (by doc ID or studentId)
        const lookups = [cleanId, cleanId.toLowerCase(), cleanId.toUpperCase()];
        for (const id of lookups) {
            const doc = await db.collection("users").doc(id).get();
            if (doc.exists && doc.data()?.email) {
                email = doc.data()!.email;
                break;
            }
        }

        // Fallback: query by studentId field
        if (!email) {
            const studentQuery = await db.collection("users")
                .where("studentId", "==", cleanId)
                .limit(1)
                .get();
            if (!studentQuery.empty) {
                email = studentQuery.docs[0].data().email || null;
            }
        }
    }

    // If we found an email, try to send the reset link
    if (email) {
        try {
            // Verify the Firebase Auth account exists before sending
            await admin.auth().getUserByEmail(email);
            const resetLink = await admin.auth().generatePasswordResetLink(email);

            // Use Firestore mail_queue for sending (consistent with existing email system)
            await db.collection("mail_queue").add({
                to: email,
                subject: "UniFlow SIS — Password Reset",
                html: `
                    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 500px; margin: 0 auto; padding: 32px;">
                        <h2 style="color: #0284c7; margin-bottom: 16px;">Password Reset Request</h2>
                        <p style="color: #475569; line-height: 1.6;">
                            You (or someone on your behalf) requested a password reset for your UniFlow SIS account.
                        </p>
                        <p style="margin: 24px 0;">
                            <a href="${resetLink}" style="display: inline-block; padding: 12px 32px; background: #0284c7; color: white; text-decoration: none; border-radius: 8px; font-weight: 600;">
                                Reset My Password
                            </a>
                        </p>
                        <p style="color: #94a3b8; font-size: 13px;">
                            If you did not request this, you can safely ignore this email. The link expires in 1 hour.
                        </p>
                        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
                        <p style="color: #cbd5e1; font-size: 11px;">UniFlow Student Information System</p>
                    </div>
                `,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
            });
        } catch {
            // Silently fail — don't reveal whether the account exists
        }
    }

    // Always return the same message to prevent user enumeration
    return {
        status: "success",
        message: "If an account with that identifier exists, a password reset link has been sent to the associated email address.",
    };
});

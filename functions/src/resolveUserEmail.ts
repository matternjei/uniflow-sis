// Historical placeholder refusal list; independent of the deployed school.
import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as admin from "firebase-admin";
import { checkRateLimit } from "./rateLimiter";

/** Emails that are shared placeholders — not usable for individual auth */
const PLACEHOLDER_EMAILS = new Set([
    "student@ntc.com",
    "student@ntcbolga.edu",
    "tutor@ntc.com",
    "staff@ntc.com",
]);

/**
 * resolveUserEmail — callable Cloud Function that resolves a user ID / index number
 * to their real login email.
 *
 * Security notes:
 * - Unauthenticated (used pre-login), so it MUST NOT create credentials or
 *   side-effect-provision accounts. Any auto-provisioning here is an
 *   unauthenticated account-creation path and was removed (Codex review
 *   adversarial finding: critical — fixed URL below).
 * - Rate limited by IP to blunt enumeration.
 * - If the stored email is a shared placeholder, returns {email: null} so the
 *   client shows a generic "User not found". Admins must provision a real
 *   individual login via the user-management flow before the student can log in.
 */
export const resolveUserEmail = onCall({ enforceAppCheck: true }, async (request) => {
    const identifier = request.data?.identifier;
    if (!identifier || typeof identifier !== "string") {
        throw new HttpsError("invalid-argument", "identifier is required");
    }

    const cleanId = identifier.trim();
    if (cleanId.length < 2 || cleanId.length > 50) {
        throw new HttpsError("invalid-argument", "Invalid identifier length");
    }

    const rateLimitKey = request.rawRequest?.ip || "unknown";
    await checkRateLimit(rateLimitKey, "resolveUserEmail", { maxCalls: 5, windowSeconds: 60 });

    const db = admin.firestore();

    const maskEmail = (email: string): string => {
        const [local, domain] = email.split("@");
        if (!domain) return "***";
        const visibleLocal = local.length <= 2 ? local[0] + "***" : local.slice(0, 2) + "***";
        return `${visibleLocal}@${domain}`;
    };

    const resolveEmail = (data: admin.firestore.DocumentData | undefined): { email: string | null; maskedEmail: string | null } => {
        if (!data?.email) return { email: null, maskedEmail: null };
        if (PLACEHOLDER_EMAILS.has(String(data.email).toLowerCase())) {
            return { email: null, maskedEmail: null };
        }
        return { email: data.email, maskedEmail: maskEmail(data.email) };
    };

    // 1. Direct document lookup by ID
    const userDoc = await db.collection("users").doc(cleanId).get();
    if (userDoc.exists) return resolveEmail(userDoc.data());

    // 2. Case-insensitive variants
    if (cleanId !== cleanId.toLowerCase()) {
        const lowerDoc = await db.collection("users").doc(cleanId.toLowerCase()).get();
        if (lowerDoc.exists) return resolveEmail(lowerDoc.data());
    }
    if (cleanId !== cleanId.toUpperCase()) {
        const upperDoc = await db.collection("users").doc(cleanId.toUpperCase()).get();
        if (upperDoc.exists) return resolveEmail(upperDoc.data());
    }

    // 3. Query by studentId field
    const studentQuery = await db.collection("users")
        .where("studentId", "==", cleanId)
        .limit(1)
        .get();
    if (!studentQuery.empty) return resolveEmail(studentQuery.docs[0].data());

    return { email: null };
});

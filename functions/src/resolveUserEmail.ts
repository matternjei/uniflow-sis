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
 * Generate a unique, deterministic email for a student based on their index number.
 * e.g. NTCBGRGN250001 → ntcbgrgn250001@student.ntcbolga.edu
 */
function generateUniqueEmail(indexNumber: string): string {
    return `${indexNumber.toLowerCase()}@student.ntcbolga.edu`;
}

/**
 * Provision a Firebase Auth account + update Firestore for a student whose
 * record has a shared placeholder email. Returns the new unique email.
 */
async function provisionStudentAuth(
    db: admin.firestore.Firestore,
    userDocId: string,
    userData: admin.firestore.DocumentData,
    indexNumber: string
): Promise<string> {
    const uniqueEmail = generateUniqueEmail(indexNumber);
    const defaultPassword = "123456";

    // Check if an Auth account with this email already exists
    let uid: string;
    try {
        const existing = await admin.auth().getUserByEmail(uniqueEmail);
        uid = existing.uid;
    } catch {
        // Create new Firebase Auth account
        const newUser = await admin.auth().createUser({
            email: uniqueEmail,
            password: defaultPassword,
            displayName: userData.name || indexNumber,
        });
        uid = newUser.uid;
    }

    // Update Firestore user doc with unique email + mustChangePassword flag
    const batch = db.batch();

    batch.update(db.collection("users").doc(userDocId), {
        email: uniqueEmail,
        originalEmail: userData.email, // preserve the old placeholder
        mustChangePassword: true,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Create / update user_auth_map so login flow can find this user
    batch.set(db.collection("user_auth_map").doc(uid), {
        userId: userDocId,
        role: userData.role || "student",
    }, { merge: true });

    await batch.commit();

    return uniqueEmail;
}

/**
 * resolveUserEmail — callable Cloud Function that resolves a user ID / index number
 * to their email address for login purposes.
 *
 * When a student has a shared placeholder email (e.g. student@ntc.com), this
 * function auto-provisions a unique email ({indexnumber}@student.ntcbolga.edu),
 * creates their Firebase Auth account, and updates Firestore — so the client
 * can then sign in with the unique email.
 *
 * - Does NOT require authentication (used pre-login)
 * - Rate limited to prevent abuse
 * - Returns only the email (minimal data exposure)
 */
export const resolveUserEmail = onCall({ enforceAppCheck: false }, async (request) => {
    const identifier = request.data?.identifier;
    if (!identifier || typeof identifier !== "string") {
        throw new HttpsError("invalid-argument", "identifier is required");
    }

    const cleanId = identifier.trim();
    if (cleanId.length < 2 || cleanId.length > 50) {
        throw new HttpsError("invalid-argument", "Invalid identifier length");
    }

    // Rate limit by IP to prevent enumeration
    const rateLimitKey = request.rawRequest?.ip || "unknown";
    await checkRateLimit(rateLimitKey, "resolveUserEmail", { maxCalls: 20, windowSeconds: 60 });

    const db = admin.firestore();

    // Helper: check if email is a shared placeholder and provision if needed
    const resolveOrProvision = async (
        docId: string,
        data: admin.firestore.DocumentData
    ): Promise<{ email: string } | null> => {
        if (!data?.email) return null;

        if (PLACEHOLDER_EMAILS.has(data.email.toLowerCase())) {
            // Shared placeholder — provision unique email + auth account
            const uniqueEmail = await provisionStudentAuth(db, docId, data, cleanId);
            return { email: uniqueEmail };
        }

        return { email: data.email };
    };

    // 1. Try direct document lookup by ID (most common case)
    const userDoc = await db.collection("users").doc(cleanId).get();
    if (userDoc.exists) {
        const result = await resolveOrProvision(cleanId, userDoc.data()!);
        if (result) return result;
    }

    // 2. Try case-insensitive: lowercase ID
    if (cleanId !== cleanId.toLowerCase()) {
        const lowerDoc = await db.collection("users").doc(cleanId.toLowerCase()).get();
        if (lowerDoc.exists) {
            const result = await resolveOrProvision(cleanId.toLowerCase(), lowerDoc.data()!);
            if (result) return result;
        }
    }

    // 3. Try uppercase (index numbers are often uppercase)
    if (cleanId !== cleanId.toUpperCase()) {
        const upperDoc = await db.collection("users").doc(cleanId.toUpperCase()).get();
        if (upperDoc.exists) {
            const result = await resolveOrProvision(cleanId.toUpperCase(), upperDoc.data()!);
            if (result) return result;
        }
    }

    // 4. Query by studentId field (in case doc ID differs from studentId)
    const studentQuery = await db.collection("users")
        .where("studentId", "==", cleanId)
        .limit(1)
        .get();
    if (!studentQuery.empty) {
        const doc = studentQuery.docs[0];
        const result = await resolveOrProvision(doc.id, doc.data());
        if (result) return result;
    }

    // Not found
    return { email: null };
});

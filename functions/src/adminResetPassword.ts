import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as admin from "firebase-admin";
import { checkRateLimit } from "./rateLimiter";

/**
 * adminResetPassword — callable Cloud Function that allows admins to reset
 * any user's password via the Firebase Admin SDK.
 *
 * Only users with ADMIN or HOD role (verified via user_auth_map) can call this.
 * Resets the target user's password and sets mustChangePassword: true on their profile.
 */
export const adminResetPassword = onCall({ enforceAppCheck: true }, async (request) => {
    if (!request.auth) {
        throw new HttpsError("unauthenticated", "Must be signed in.");
    }

    const callerUid = request.auth.uid;
    await checkRateLimit(callerUid, "adminResetPassword", { maxCalls: 10, windowSeconds: 60 });

    const db = admin.firestore();

    // Verify caller is ADMIN. HOD was previously accepted here, which let any
    // HOD take over arbitrary Registrar/Tutor/Student accounts across the
    // institution (Codex adversarial finding: high). Password resets are now
    // admin-only; HODs route through admin.
    const callerMapSnap = await db.collection("user_auth_map").doc(callerUid).get();
    if (!callerMapSnap.exists) {
        throw new HttpsError("permission-denied", "No role mapping found for caller.");
    }
    const callerRole = callerMapSnap.data()!.role;
    if (callerRole !== "ADMIN") {
        throw new HttpsError("permission-denied", "Only ADMIN can reset passwords.");
    }

    const { targetUserId, newPassword } = request.data as {
        targetUserId: string;
        newPassword: string;
    };

    if (!targetUserId || !newPassword) {
        throw new HttpsError("invalid-argument", "targetUserId and newPassword are required.");
    }

    if (newPassword.length < 6) {
        throw new HttpsError("invalid-argument", "Password must be at least 6 characters.");
    }

    // Look up the target user's Firestore doc to find their authUid
    const userDoc = await db.collection("users").doc(targetUserId).get();
    if (!userDoc.exists) {
        throw new HttpsError("not-found", "Target user not found in Firestore.");
    }

    const userData = userDoc.data()!;
    const targetAuthUid = userData.authUid;

    if (!targetAuthUid) {
        throw new HttpsError(
            "failed-precondition",
            "Target user has no Firebase Auth account linked. They must log in at least once first."
        );
    }

    // Reset the password via Admin SDK
    await admin.auth().updateUser(targetAuthUid, { password: newPassword });

    // Set mustChangePassword flag so user is forced to change on next login
    await db.collection("users").doc(targetUserId).update({
        mustChangePassword: true,
    });

    return { status: "success", message: `Password reset for ${userData.name || targetUserId}.` };
});

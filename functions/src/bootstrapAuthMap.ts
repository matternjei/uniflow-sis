import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as admin from "firebase-admin";
import { checkRateLimit } from "./rateLimiter";

/**
 * Ensures user_auth_map exists for an already-provisioned Firebase user.
 *
 * Initial admin provisioning is deliberately out-of-band. This function must
 * never mint an ADMIN profile based only on a client-authenticated email.
 */
export const bootstrapAuthMap = onCall({ enforceAppCheck: true }, async (request) => {
    if (!request.auth) {
        throw new HttpsError("unauthenticated", "Must be signed in.");
    }

    const uid = request.auth.uid;
    await checkRateLimit(uid, "bootstrapAuthMap", { maxCalls: 10, windowSeconds: 60 });

    const db = admin.firestore();

    const mapDoc = await db.collection("user_auth_map").doc(uid).get();
    if (mapDoc.exists) {
        return { status: "exists", userId: mapDoc.data()!.userId };
    }

    let userSnap = await db.collection("users").where("authUid", "==", uid).limit(1).get();

    if (userSnap.empty) {
        const authUser = await admin.auth().getUser(uid);
        if (authUser.email) {
            userSnap = await db.collection("users").where("email", "==", authUser.email).limit(1).get();
        }
    }

    if (userSnap.empty) {
        throw new HttpsError(
            "not-found",
            "No provisioned user profile found for this account. Ask an administrator to create the account mapping.",
        );
    }

    const userDoc = userSnap.docs[0];
    const userData = userDoc.data();
    const userId = userDoc.id;
    const role = userData.role || "STUDENT";

    await db.collection("user_auth_map").doc(uid).set({ userId, role });

    if (!userData.authUid) {
        await db.collection("users").doc(userId).update({ authUid: uid });
    }

    return { status: "created", userId };
});

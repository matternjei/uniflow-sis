import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as admin from "firebase-admin";
import { checkRateLimit } from "./rateLimiter";

/**
 * bootstrapAuthMap — callable Cloud Function that ensures user_auth_map exists
 * for the currently authenticated user.
 *
 * This solves the chicken-and-egg problem where Firestore security rules depend
 * on user_auth_map to resolve roles, but user_auth_map can only be written by
 * an admin (who also needs user_auth_map to be recognized as admin).
 *
 * The function uses the Admin SDK (bypasses security rules) to:
 * 1. Check if user_auth_map/{uid} already exists
 * 2. If not, look up the user's profile in the 'users' collection by authUid or email
 * 3. Create the user_auth_map entry with the correct userId and role
 */
export const bootstrapAuthMap = onCall({ enforceAppCheck: true }, async (request) => {
    if (!request.auth) {
        throw new HttpsError("unauthenticated", "Must be signed in.");
    }

    const uid = request.auth.uid;
    await checkRateLimit(uid, "bootstrapAuthMap", { maxCalls: 10, windowSeconds: 60 });

    const db = admin.firestore();

    // 1. Check if user_auth_map already exists
    const mapDoc = await db.collection("user_auth_map").doc(uid).get();
    if (mapDoc.exists) {
        return { status: "exists", userId: mapDoc.data()!.userId };
    }

    // 2. Look up user profile by authUid
    let userSnap = await db.collection("users").where("authUid", "==", uid).limit(1).get();

    // 3. Fallback: look up by email from Firebase Auth
    if (userSnap.empty) {
        const authUser = await admin.auth().getUser(uid);
        if (authUser.email) {
            userSnap = await db.collection("users").where("email", "==", authUser.email).limit(1).get();
        }
    }

    // 4. If no user doc found, bootstrap admin for first-time setup.
    //    This handles production bootstrap: Firebase Auth account exists (created
    //    by the client-side seed), but no Firestore doc exists yet.
    if (userSnap.empty) {
        const authUser = await admin.auth().getUser(uid);
        const email = authUser.email || "";

        // Known admin email — create admin user doc via Admin SDK
        if (email === "admin@ntcbolga.edu") {
            const adminId = "admin1";
            const adminData = {
                id: adminId,
                name: "System Administrator",
                email: email,
                role: "ADMIN",
                department: "IT Services",
                authUid: uid,
                mustChangePassword: true,
            };
            await db.collection("users").doc(adminId).set(adminData, { merge: true });
            await db.collection("user_auth_map").doc(uid).set({ userId: adminId, role: "ADMIN" });
            return { status: "bootstrapped", userId: adminId };
        }

        // Client-provided user data — create user doc + auth map via Admin SDK
        // This handles demo/seed users whose Firestore writes were blocked by security rules
        const userData = request.data?.userData;
        if (userData && userData.id && userData.role && userData.email) {
            const userDocData = {
                id: userData.id,
                name: userData.name || "",
                email: userData.email,
                role: userData.role,
                department: userData.department || "",
                authUid: uid,
                mustChangePassword: false,
            };
            await db.collection("users").doc(userData.id).set(userDocData, { merge: true });
            await db.collection("user_auth_map").doc(uid).set({ userId: userData.id, role: userData.role });
            return { status: "bootstrapped", userId: userData.id };
        }

        throw new HttpsError("not-found", "No user profile found in Firestore for this account.");
    }

    const userDoc = userSnap.docs[0];
    const userData = userDoc.data();
    const userId = userDoc.id;
    const role = userData.role || "STUDENT";

    // 5. Create user_auth_map entry
    await db.collection("user_auth_map").doc(uid).set({ userId, role });

    // 6. Ensure authUid is set on the user document
    if (!userData.authUid) {
        await db.collection("users").doc(userId).update({ authUid: uid });
    }

    return { status: "created", userId };
});

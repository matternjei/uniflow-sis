import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as admin from "firebase-admin";
import {
    generateRegistrationOptions,
    verifyRegistrationResponse,
    generateAuthenticationOptions,
    verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import type { AuthenticatorTransportFuture } from "@simplewebauthn/types";
import { checkRateLimit } from "./rateLimiter";

// Environment variables — set via:
//   firebase functions:secrets:set WEBAUTHN_RP_ID
//   firebase functions:secrets:set WEBAUTHN_RP_NAME
//   firebase functions:secrets:set WEBAUTHN_ORIGIN
// Or add them to functions/.env for local emulation.
const getConfig = () => ({
    rpID: process.env.WEBAUTHN_RP_ID ?? "localhost",
    rpName: process.env.WEBAUTHN_RP_NAME ?? "UniFlow SIS",
    origin: process.env.WEBAUTHN_ORIGIN ?? "http://localhost:3000",
});

const db = () => admin.firestore();
const adminAuth = () => admin.auth();

// ─── Generate Registration Options ────────────────────────────────────────
export const webauthnGenerateRegistrationOptions = onCall({ enforceAppCheck: true }, async (request) => {
    if (!request.auth) {
        throw new HttpsError("unauthenticated", "You must be signed in to register a passkey.");
    }
    const uid = request.auth.uid;
    await checkRateLimit(uid, "webauthnGenRegOptions", { maxCalls: 10, windowSeconds: 60 });
    const { rpID, rpName } = getConfig();

    // Exclude already-registered credentials for this user
    const existingSnap = await db()
        .collection("users").doc(uid).collection("webauthn_credentials")
        .get();
    const excludeCredentials = existingSnap.docs.map((d) => ({
        id: Buffer.from(d.id, "base64url"),
        type: "public-key" as const,
        transports: (d.data().transports ?? []) as AuthenticatorTransportFuture[],
    }));

    const fbUser = await adminAuth().getUser(uid);

    const options = await generateRegistrationOptions({
        rpName,
        rpID,
        userID: uid,
        userName: fbUser.email ?? uid,
        userDisplayName: fbUser.displayName ?? fbUser.email ?? uid,
        attestationType: "none",
        excludeCredentials,
        authenticatorSelection: {
            residentKey: "preferred",
            userVerification: "preferred",
        },
    });

    // Persist the challenge for verification (keyed by Firebase UID)
    await db().collection("webauthn_challenges").doc(uid).set({
        challenge: options.challenge,
        type: "registration",
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return options;
});

// ─── Verify Registration ───────────────────────────────────────────────────
export const webauthnVerifyRegistration = onCall({ enforceAppCheck: true }, async (request) => {
    if (!request.auth) {
        throw new HttpsError("unauthenticated", "You must be signed in to register a passkey.");
    }
    const uid = request.auth.uid;
    await checkRateLimit(uid, "webauthnVerifyReg", { maxCalls: 10, windowSeconds: 60 });
    const { response, deviceName } = request.data as {
        response: unknown;
        deviceName?: string;
    };
    const { rpID, origin } = getConfig();

    const challengeDoc = await db().collection("webauthn_challenges").doc(uid).get();
    if (!challengeDoc.exists || challengeDoc.data()?.type !== "registration") {
        throw new HttpsError("failed-precondition", "No pending registration challenge found.");
    }
    const expectedChallenge = challengeDoc.data()!.challenge as string;

    try {
        const { verified, registrationInfo } = await verifyRegistrationResponse({
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            response: response as any,
            expectedChallenge,
            expectedOrigin: origin,
            expectedRPID: rpID,
        });

        if (!verified || !registrationInfo) {
            throw new HttpsError("aborted", "Passkey registration verification failed.");
        }

        // v9 API: credentialID (Uint8Array), credentialPublicKey (Uint8Array), counter
        const {
            credentialID,
            credentialPublicKey,
            counter,
        } = registrationInfo;

        // Encode credentialID as base64url for use as Firestore doc ID
        const credentialIdB64 = Buffer.from(credentialID).toString("base64url");

        // Store credential — doc ID is the base64url credential ID.
        // credentialId field is duplicated for collectionGroup queries during auth.
        await db().collection("users").doc(uid).collection("webauthn_credentials").doc(credentialIdB64).set({
            credentialId: credentialIdB64,
            publicKey: Buffer.from(credentialPublicKey).toString("base64url"),
            counter,
            transports: [], // v9 transports come from the response; stored as [] if not available
            deviceName: typeof deviceName === "string" && deviceName.trim() ? deviceName.trim() : "Passkey",
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        await db().collection("webauthn_challenges").doc(uid).delete();

        return { verified: true };
    } catch (e: unknown) {
        if (e instanceof HttpsError) throw e;
        throw new HttpsError("aborted", e instanceof Error ? e.message : "Registration failed.");
    }
});

// ─── Generate Authentication Options ──────────────────────────────────────
// No authentication required — the user is signing in.
export const webauthnGenerateAuthOptions = onCall({ enforceAppCheck: true }, async (request) => {
    // Auth not required (user is signing in), rate limit by IP-like identifier
    const uid = request.auth?.uid || request.rawRequest?.ip || "anonymous";
    await checkRateLimit(uid, "webauthnGenAuthOptions", { maxCalls: 15, windowSeconds: 60 });
    const { rpID } = getConfig();

    const options = await generateAuthenticationOptions({
        rpID,
        userVerification: "preferred",
        allowCredentials: [], // discoverable / usernameless flow
    });

    // Persist challenge keyed by the challenge string itself
    await db().collection("webauthn_auth_challenges").doc(options.challenge).set({
        challenge: options.challenge,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return options;
});

// ─── Verify Authentication ─────────────────────────────────────────────────
// No authentication required — verifies and mints a Firebase custom token.
export const webauthnVerifyAuthentication = onCall({ enforceAppCheck: true }, async (request) => {
    const uid = request.auth?.uid || request.rawRequest?.ip || "anonymous";
    await checkRateLimit(uid, "webauthnVerifyAuth", { maxCalls: 15, windowSeconds: 60 });
    const { response } = request.data as { response: Record<string, unknown> };
    if (!response?.id || !response?.clientDataJSON) {
        throw new HttpsError("invalid-argument", "Missing WebAuthn response data.");
    }
    const { rpID, origin } = getConfig();

    const credentialId = response.id as string;

    // Decode clientDataJSON to extract the challenge that was used
    let usedChallenge: string;
    try {
        const clientData = JSON.parse(
            Buffer.from(response.clientDataJSON as string, "base64url").toString("utf8")
        );
        usedChallenge = clientData.challenge;
    } catch {
        throw new HttpsError("invalid-argument", "Cannot decode clientDataJSON.");
    }

    // Verify the challenge exists and hasn't been used
    const challengeDoc = await db()
        .collection("webauthn_auth_challenges")
        .doc(usedChallenge)
        .get();
    if (!challengeDoc.exists) {
        throw new HttpsError("failed-precondition", "Challenge not found or already used.");
    }

    // Look up the credential via collectionGroup query on the stored credentialId field.
    // Each credential lives at users/{uid}/webauthn_credentials/{credentialId}.
    const credSnap = await db()
        .collectionGroup("webauthn_credentials")
        .where("credentialId", "==", credentialId)
        .limit(1)
        .get();

    if (credSnap.empty) {
        throw new HttpsError("not-found", "Passkey not registered. Please sign in with your password.");
    }
    const credDoc = credSnap.docs[0];
    const credData = credDoc.data();
    // Derive authUid from the document path: users/{uid}/webauthn_credentials/{credId}
    const authUid = credDoc.ref.parent.parent!.id;

    try {
        const { verified, authenticationInfo } = await verifyAuthenticationResponse({
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            response: response as any,
            expectedChallenge: usedChallenge,
            expectedOrigin: origin,
            expectedRPID: rpID,
            authenticator: {
                credentialID: Buffer.from(credentialId, "base64url"),
                credentialPublicKey: Buffer.from(credData.publicKey as string, "base64url"),
                counter: credData.counter as number,
                transports: (credData.transports ?? []) as AuthenticatorTransportFuture[],
            },
        });

        if (!verified) {
            throw new HttpsError("aborted", "Passkey verification failed.");
        }

        // Update signature counter (replay-attack protection)
        await credDoc.ref.update({ counter: authenticationInfo.newCounter });

        // Consume the challenge
        await challengeDoc.ref.delete();

        // Mint a Firebase custom token for this user
        const customToken = await adminAuth().createCustomToken(authUid);

        return { verified: true, customToken };
    } catch (e: unknown) {
        if (e instanceof HttpsError) throw e;
        throw new HttpsError("aborted", e instanceof Error ? e.message : "Authentication failed.");
    }
});

// ─── List Credentials ──────────────────────────────────────────────────────
export const webauthnListCredentials = onCall({ enforceAppCheck: true }, async (request) => {
    if (!request.auth) {
        throw new HttpsError("unauthenticated", "Sign in required.");
    }
    const uid = request.auth.uid;
    await checkRateLimit(uid, "webauthnListCreds", { maxCalls: 20, windowSeconds: 60 });

    const snap = await db()
        .collection("users").doc(uid).collection("webauthn_credentials")
        .orderBy("createdAt", "desc")
        .get();

    return snap.docs.map((d) => {
        const data = d.data();
        return {
            id: d.id,
            deviceName: (data.deviceName as string) ?? "Passkey",
            transports: (data.transports as string[]) ?? [],
            createdAt: data.createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
        };
    });
});

// ─── Remove Credential ─────────────────────────────────────────────────────
export const webauthnRemoveCredential = onCall({ enforceAppCheck: true }, async (request) => {
    if (!request.auth) {
        throw new HttpsError("unauthenticated", "Sign in required.");
    }
    const uid = request.auth.uid;
    await checkRateLimit(uid, "webauthnRemoveCred", { maxCalls: 5, windowSeconds: 60 });
    const { credentialId } = request.data as { credentialId: string };

    if (!credentialId) {
        throw new HttpsError("invalid-argument", "credentialId is required.");
    }

    const credDoc = await db()
        .collection("users").doc(uid).collection("webauthn_credentials").doc(credentialId).get();
    if (!credDoc.exists) {
        throw new HttpsError("not-found", "Credential not found.");
    }

    await credDoc.ref.delete();
    return { success: true };
});

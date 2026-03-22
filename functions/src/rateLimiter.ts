import * as admin from "firebase-admin";
import { HttpsError } from "firebase-functions/v2/https";

interface RateLimitConfig {
    maxCalls: number;
    windowSeconds: number;
}

/**
 * Firestore-based sliding-window rate limiter for Cloud Functions.
 * Uses Admin SDK (bypasses security rules) — clients cannot tamper.
 *
 * Doc path: rate_limits/{uid}_{functionName}
 * Fields: callCount, windowStart (Timestamp)
 */
export async function checkRateLimit(
    uid: string,
    functionName: string,
    config: RateLimitConfig
): Promise<void> {
    const db = admin.firestore();
    const docId = `${uid}_${functionName}`;
    const ref = db.collection("rate_limits").doc(docId);

    const now = Date.now();

    await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);

        if (!snap.exists) {
            tx.set(ref, {
                callCount: 1,
                windowStart: admin.firestore.Timestamp.fromMillis(now),
            });
            return;
        }

        const data = snap.data()!;
        const windowStart = (data.windowStart as admin.firestore.Timestamp).toMillis();
        const elapsed = now - windowStart;

        if (elapsed > config.windowSeconds * 1000) {
            // Window expired — reset
            tx.update(ref, {
                callCount: 1,
                windowStart: admin.firestore.Timestamp.fromMillis(now),
            });
            return;
        }

        const currentCount = (data.callCount as number) || 0;
        if (currentCount >= config.maxCalls) {
            throw new HttpsError(
                "resource-exhausted",
                `Rate limit exceeded for ${functionName}. ` +
                `Max ${config.maxCalls} calls per ${config.windowSeconds}s. ` +
                `Try again in ${Math.ceil((config.windowSeconds * 1000 - elapsed) / 1000)}s.`
            );
        }

        tx.update(ref, { callCount: currentCount + 1 });
    });
}

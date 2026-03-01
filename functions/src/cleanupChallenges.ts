/**
 * Scheduled function to clean up expired WebAuthn challenge documents.
 * Runs every 30 minutes and deletes challenges older than 5 minutes.
 */

import { onSchedule } from "firebase-functions/v2/scheduler";
import * as admin from "firebase-admin";

const FIVE_MINUTES_MS = 5 * 60 * 1000;
const BATCH_SIZE = 100;

async function deleteExpiredDocs(collectionPath: string): Promise<number> {
    const db = admin.firestore();
    const cutoff = new Date(Date.now() - FIVE_MINUTES_MS);
    let deleted = 0;

    // Query docs with createdAt older than cutoff
    const snapshot = await db
        .collection(collectionPath)
        .where("createdAt", "<", cutoff)
        .limit(BATCH_SIZE)
        .get();

    if (snapshot.empty) return 0;

    const batch = db.batch();
    snapshot.docs.forEach((doc) => {
        batch.delete(doc.ref);
        deleted++;
    });
    await batch.commit();

    // Recurse if we hit the batch limit (more may remain)
    if (deleted >= BATCH_SIZE) {
        deleted += await deleteExpiredDocs(collectionPath);
    }

    return deleted;
}

export const cleanupWebauthnChallenges = onSchedule(
    { schedule: "every 30 minutes", timeoutSeconds: 60 },
    async () => {
        const [regCount, authCount] = await Promise.all([
            deleteExpiredDocs("webauthn_challenges"),
            deleteExpiredDocs("webauthn_auth_challenges"),
        ]);

        if (regCount > 0 || authCount > 0) {
            console.log(
                `Cleaned up ${regCount} registration + ${authCount} auth challenge docs.`
            );
        }
    }
);

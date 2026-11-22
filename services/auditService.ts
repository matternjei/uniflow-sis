import { AuditAction } from "../types";
import { USE_DJANGO_BACKEND } from "./api";

/**
 * Write an immutable audit log entry.
 * Django mode: audit writes are owned by the server.
 * Firebase mode: addDoc to `audit_logs` Firestore collection.
 */
export const logAudit = async (
    userId: string,
    action: AuditAction,
    entityName: string,
    entityId: string,
    oldValue?: Record<string, unknown>,
    newValue?: Record<string, unknown>,
    details?: string
): Promise<void> => {
    if (USE_DJANGO_BACKEND) return;
    const entry = {
        userId,
        action,
        entityName,
        entityId,
        ...(oldValue !== undefined && { oldValue }),
        ...(newValue !== undefined && { newValue }),
        ...(details !== undefined && { details }),
    };

    // Firebase path
    try {
        const { collection, addDoc, serverTimestamp } = await import("firebase/firestore");
        const { db } = await import("../firebaseConfig");
        await addDoc(collection(db, "audit_logs"), { ...entry, timestamp: serverTimestamp() });
    } catch (e) {
        console.error("Audit log write failed:", e);
        try {
            const { collection, addDoc, serverTimestamp } = await import("firebase/firestore");
            const { db } = await import("../firebaseConfig");
            await addDoc(collection(db, "audit_errors"), {
                originalEntry: entry,
                error: e instanceof Error ? e.message : String(e),
                failedAt: serverTimestamp(),
            });
        } catch {
            // If audit_errors also fails there is nothing more we can do safely.
        }
    }
};

import { collection, addDoc, serverTimestamp } from "firebase/firestore";
import { db } from "../firebaseConfig";
import { AuditAction } from "../types";

/**
 * Write an immutable audit log entry to the `audit_logs` Firestore collection.
 * Audit failure must never crash the calling workflow — the catch block writes a
 * recovery record to `audit_errors` so admins can identify and replay missed entries.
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
    const entry = {
        userId,
        action,
        entityName,
        entityId,
        timestamp: serverTimestamp(),
        ...(oldValue !== undefined && { oldValue }),
        ...(newValue !== undefined && { newValue }),
        ...(details !== undefined && { details }),
    };
    try {
        await addDoc(collection(db, "audit_logs"), entry);
    } catch (e) {
        console.error("Audit log write failed:", e); // non-critical: logged only
        // Write to audit_errors so admins can identify and replay missed audit entries.
        try {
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

import { AuditAction } from "../types";
import { USE_DJANGO_BACKEND, apiFetch } from "./api";

/**
 * Write an immutable audit log entry.
 * Django mode: POST /api/v1/audit-logs/  (server also auto-logs via AuditMixin)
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
    const entry = {
        userId,
        action,
        entityName,
        entityId,
        ...(oldValue !== undefined && { oldValue }),
        ...(newValue !== undefined && { newValue }),
        ...(details !== undefined && { details }),
    };

    if (USE_DJANGO_BACKEND) {
        try {
            await apiFetch('/audit-logs/', {
                method: 'POST',
                body: JSON.stringify({
                    user_id: userId,
                    action,
                    entity_name: entityName,
                    entity_id: entityId,
                    old_value: oldValue,
                    new_value: newValue,
                    details,
                }),
            });
        } catch (e) {
            const status = typeof e === 'object' && e && 'status' in e ? (e as { status?: number }).status : undefined;
            if (status === 404 || status === 405) {
                console.info("Audit log endpoint is read-only/unavailable; relying on server-side audit hooks.");
            } else {
                console.error("Audit log write failed:", e);
            }
        }
        return;
    }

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

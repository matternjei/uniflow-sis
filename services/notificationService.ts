import { getInstitution } from './api/institutionService';
import { USE_DJANGO_BACKEND, apiFetch, fetchList } from "./api";

// ============================================================================
// MAIL QUEUE
// Django mode: POST /api/v1/notifications/
// Firebase mode: Writes to the `mail_queue` Firestore collection.
// Set VITE_EMAIL_SERVICE_ENABLED=true in .env.local to enable queuing.
// ============================================================================

const EMAIL_ENABLED = import.meta.env.VITE_EMAIL_SERVICE_ENABLED === 'true';

export interface MailQueueEntry {
    id: string;
    to: string[];
    message: {
        subject: string;
        html: string;
    };
    createdAt: any;
    delivery?: {
        state: 'PENDING' | 'PROCESSING' | 'SUCCESS' | 'ERROR';
        error?: string;
        endTime?: any;
    };
}

/**
 * Write a mail document to the `mail_queue` collection.
 * No-ops silently when VITE_EMAIL_SERVICE_ENABLED != 'true'.
 */
export const queueEmail = async (
    to: string,
    subject: string,
    html: string
): Promise<{ success: boolean; error?: string }> => {
    if (!EMAIL_ENABLED) {
        console.warn('[NotificationService] Email skipped — VITE_EMAIL_SERVICE_ENABLED is not set to true');
        return { success: true };
    }

    if (USE_DJANGO_BACKEND) {
        try {
            await apiFetch('/notifications/', {
                method: 'POST',
                body: JSON.stringify({ to: [to], subject, html }),
            });
            return { success: true };
        } catch (e) {
            const errorMessage = e instanceof Error ? e.message : String(e);
            console.error("queueEmail failed:", e);
            return { success: false, error: errorMessage };
        }
    }

    // Firebase path
    try {
        const { collection, addDoc, serverTimestamp } = await import("firebase/firestore");
        const { db } = await import("../firebaseConfig");
        await addDoc(collection(db, "mail_queue"), {
            to: [to],
            message: { subject, html },
            createdAt: serverTimestamp(),
        });
        return { success: true };
    } catch (e) {
        const errorMessage = e instanceof Error ? e.message : String(e);
        console.error("queueEmail failed:", e);
        try {
            const { collection, addDoc, serverTimestamp } = await import("firebase/firestore");
            const { db } = await import("../firebaseConfig");
            await addDoc(collection(db, "notification_errors"), {
                type: 'EMAIL',
                recipientId: to,
                error: errorMessage,
                failedAt: serverTimestamp(),
            });
        } catch {
            // If notification_errors also fails, nothing more can be done safely.
        }
        return { success: false, error: errorMessage };
    }
};

export const queueResultPublished = async (
    studentEmail: string,
    studentName: string,
    courseCount: number,
    semesterId: string
): Promise<void> => {
    await queueEmail(
        studentEmail,
        `Results Published — ${(await getInstitution()).shortName}`,
        `<p>Dear ${studentName},</p>
         <p>${courseCount} result(s) for semester <strong>${semesterId.replace(/_/g, '/')}</strong> have been published and are now available for your review.</p>
         <p>Please log in to the UniFlow Student Portal to view your results.</p>
         <p>Regards,<br/>UniFlow Academic Office</p>`
    );
};

export const queueRequestStatusChange = async (
    studentEmail: string,
    studentName: string,
    requestType: string,
    newStatus: string
): Promise<void> => {
    await queueEmail(
        studentEmail,
        `Service Request Update — ${requestType}`,
        `<p>Dear ${studentName},</p>
         <p>Your <strong>${requestType}</strong> request status has been updated to <strong>${newStatus}</strong>.</p>
         <p>Please log in to the UniFlow Student Portal to view your request details.</p>
         <p>Regards,<br/>UniFlow Registry Office</p>`
    );
};

export const queueHoldNotification = async (
    studentEmail: string,
    studentName: string,
    holdType: string,
    reason: string,
    isLift: boolean
): Promise<void> => {
    await queueEmail(
        studentEmail,
        isLift ? `Hold Removed — ${holdType}` : `Account Hold Placed — ${holdType}`,
        isLift
            ? `<p>Dear ${studentName},</p>
               <p>A <strong>${holdType}</strong> hold on your account has been removed. You may now access the previously restricted services.</p>
               <p>Please contact the Registry Office if you have questions.</p>
               <p>Regards,<br/>UniFlow Registry Office</p>`
            : `<p>Dear ${studentName},</p>
               <p>A <strong>${holdType}</strong> hold has been placed on your account for the following reason:</p>
               <blockquote style="border-left:4px solid #e5e7eb;padding-left:12px;color:#6b7280;">${reason}</blockquote>
               <p>Please contact the Registry Office to resolve this hold.</p>
               <p>Regards,<br/>UniFlow Registry Office</p>`
    );
};

export const queuePaymentConfirmation = async (
    studentEmail: string,
    studentName: string,
    amount: number,
    reference: string
): Promise<void> => {
    await queueEmail(
        studentEmail,
        `Payment Confirmation — ${(await getInstitution()).shortName}`,
        `<p>Dear ${studentName},</p>
         <p>Your payment of <strong>GHS ${amount.toFixed(2)}</strong> has been confirmed.</p>
         <p>Transaction reference: <code>${reference}</code></p>
         <p>Please log in to the UniFlow Student Portal to view your payment history.</p>
         <p>Regards,<br/>UniFlow Finance Office</p>`
    );
};

/**
 * Fetch recent mail queue entries — for the NotificationLog admin page.
 */
export const fetchMailQueue = async (limitCount = 50): Promise<MailQueueEntry[]> => {
    if (USE_DJANGO_BACKEND) {
        try {
            return await fetchList<MailQueueEntry>(`/notifications/?limit=${limitCount}&ordering=-created_at`);
        } catch (e) {
            console.error("fetchMailQueue error:", e);
            throw e;
        }
    }

    // Firebase path
    try {
        const { collection, getDocs, query, orderBy, limit } = await import("firebase/firestore");
        const { db } = await import("../firebaseConfig");
        const q = query(
            collection(db, "mail_queue"),
            orderBy("createdAt", "desc"),
            limit(limitCount)
        );
        const snap = await getDocs(q);
        return snap.docs.map(d => ({ id: d.id, ...d.data() } as MailQueueEntry));
    } catch (e) {
        console.error("fetchMailQueue error:", e);
        throw e;
    }
};

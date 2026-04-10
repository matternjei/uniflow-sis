import { MailQueueEntry } from '../../services/notificationService';

// ============================================================================
// TYPES
// ============================================================================

export type DeliveryState = 'PENDING' | 'PROCESSING' | 'SUCCESS' | 'ERROR';
export type NotificationCategory = 'all' | 'system' | 'academic' | 'financial' | 'administrative';

export interface TrendDataPoint {
    date: string;
    count: number;
}

export interface ComposeForm {
    recipientType: 'individual' | 'role' | 'department';
    recipientEmail: string;
    recipientRole: string;
    recipientDepartment: string;
    subject: string;
    body: string;
}

export const EMPTY_COMPOSE: ComposeForm = {
    recipientType: 'individual',
    recipientEmail: '',
    recipientRole: '',
    recipientDepartment: '',
    subject: '',
    body: '',
};

// ============================================================================
// HELPERS
// ============================================================================

export const formatTime = (ts: any): string => {
    try {
        const d = ts?.toDate ? ts.toDate() : new Date(ts);
        return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch { return '\u2014'; }
};

export const formatDateShort = (ts: any): string => {
    try {
        const d = ts?.toDate ? ts.toDate() : new Date(ts);
        return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
    } catch { return '\u2014'; }
};

export const getDeliveryState = (entry: MailQueueEntry): DeliveryState =>
    (entry.delivery?.state || 'PENDING') as DeliveryState;

export const getStatusVariant = (state: DeliveryState): 'success' | 'warning' | 'info' | 'danger' | 'neutral' => {
    switch (state) {
        case 'SUCCESS': return 'success';
        case 'PENDING': return 'warning';
        case 'PROCESSING': return 'info';
        case 'ERROR': return 'danger';
        default: return 'neutral';
    }
};

export const categorizeEmail = (entry: MailQueueEntry): string => {
    const subject = (entry.message?.subject || '').toLowerCase();
    if (subject.includes('result') || subject.includes('grade') || subject.includes('academic') || subject.includes('published')) return 'academic';
    if (subject.includes('payment') || subject.includes('fee') || subject.includes('finance') || subject.includes('bill')) return 'financial';
    if (subject.includes('hold') || subject.includes('request') || subject.includes('clearance') || subject.includes('transcript')) return 'administrative';
    return 'system';
};

export const getCategoryIcon = (cat: string): string => {
    switch (cat) {
        case 'academic': return 'fa-solid fa-graduation-cap';
        case 'financial': return 'fa-solid fa-coins';
        case 'administrative': return 'fa-solid fa-file-lines';
        default: return 'fa-solid fa-gear';
    }
};

export const getCategoryColor = (cat: string): string => {
    switch (cat) {
        case 'academic': return 'text-blue-600 dark:text-blue-400';
        case 'financial': return 'text-amber-600 dark:text-amber-400';
        case 'administrative': return 'text-purple-600 dark:text-purple-400';
        default: return 'text-slate-500 dark:text-slate-400';
    }
};

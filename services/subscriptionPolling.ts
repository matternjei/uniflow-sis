/**
 * UniFlow SIS — Polling-based Subscription Wrappers
 *
 * Replaces Firestore onSnapshot realtime subscriptions with periodic polling
 * against the Django REST API. Each function matches the original signature:
 *   subscribe*(args, callback) → unsubscribe()
 *
 * Default poll interval: 30 seconds (configurable via POLL_INTERVAL_MS).
 */

import type {
    AcademicResult,
    ServiceRequest,
    AppNotification,
} from '../types';
import * as django from './api';

const POLL_INTERVAL_MS = 30_000;

type Unsubscribe = () => void;

function isUnauthenticatedPoll(error: unknown): boolean {
    return error instanceof Error
        && error.message.includes('Not authenticated: no Firebase user is signed in');
}

/** Helper: immediate fetch + setInterval, returns cleanup function. */
function createPoller<T>(
    fetcher: () => Promise<T>,
    callback: (data: T) => void,
    interval = POLL_INTERVAL_MS,
    opts: { refreshOnFocus?: boolean; fallback?: T } = {},
): Unsubscribe {
    let active = true;
    let hasDelivered = false;
    const poll = async () => {
        if (!active) return;
        try {
            const data = await fetcher();
            if (active) { callback(data); hasDelivered = true; }
        } catch (e) {
            if (!isUnauthenticatedPoll(e)) {
                console.warn('[subscriptionPolling] poll error:', e);
            }
            if (!hasDelivered && active && opts.fallback !== undefined) {
                callback(opts.fallback);
                hasDelivered = true;
            }
        }
    };
    poll();
    const id = setInterval(poll, interval);

    const onFocus = () => { if (document.visibilityState === 'visible') poll(); };
    if (opts.refreshOnFocus && typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', onFocus);
        window.addEventListener('focus', onFocus);
    }

    return () => {
        active = false;
        clearInterval(id);
        if (opts.refreshOnFocus && typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', onFocus);
            window.removeEventListener('focus', onFocus);
        }
    };
}

// ─── Student Results ─────────────────────────────────────────────────────────

export const subscribeToStudentResults = (
    studentId: string,
    callback: (results: AcademicResult[]) => void,
): Unsubscribe =>
    createPoller(
        () => django.getResults({ student: studentId }),
        callback,
        POLL_INTERVAL_MS,
        { fallback: [] },
    );

// ─── Unread Results Count ────────────────────────────────────────────────────

export const subscribeToUnreadResultsCount = (
    studentId: string,
    callback: (count: number) => void,
): Unsubscribe =>
    createPoller(
        async () => {
            const results = await django.getResults({ student: studentId, status: 'PUBLISHED' });
            return results.filter((r: AcademicResult) => !r.isViewed).length;
        },
        callback,
        10_000,
        { fallback: 0 },
    );

// ─── Student Registrations ───────────────────────────────────────────────────

export const subscribeToStudentRegistrations = (
    studentId: string,
    callback: (courseIds: string[]) => void,
    academicYear?: string,
    semester?: string,
    level?: number,
): Unsubscribe =>
    createPoller(
        () => django.getStudentRegisteredCourseIds(studentId, academicYear, semester, level),
        callback,
        POLL_INTERVAL_MS,
        { fallback: [] },
    );

// ─── All Service Requests (Admin/HOD) ────────────────────────────────────────

export const subscribeToAllRequests = (
    callback: (reqs: ServiceRequest[]) => void,
): Unsubscribe =>
    createPoller(
        () => django.getAllRequests(),
        callback,
        POLL_INTERVAL_MS,
        { fallback: [] },
    );

// ─── Student Service Requests ────────────────────────────────────────────────

export const subscribeToStudentRequests = (
    studentId: string,
    callback: (reqs: ServiceRequest[]) => void,
): Unsubscribe =>
    createPoller(
        () => django.getStudentRequests(studentId),
        callback,
        POLL_INTERVAL_MS,
        { fallback: [] },
    );

// ─── Assessment Rules Active Flag ────────────────────────────────────────────

export const subscribeToAssessmentRules = (
    callback: (active: boolean) => void,
): Unsubscribe =>
    createPoller(
        async () => {
            const config = await django.getAssessmentConfig();
            return !!config?.isActive;
        },
        callback,
        5_000,
        { refreshOnFocus: true, fallback: false },
    );

// ─── User Notifications ──────────────────────────────────────────────────────

export const subscribeToUserNotifications = (
    userId: string,
    callback: (notifications: AppNotification[]) => void,
): Unsubscribe =>
    createPoller(
        () => django.getNotifications(),
        callback,
        15_000,
        { fallback: [] },
    );

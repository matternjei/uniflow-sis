/**
 * UniFlow SIS — Django REST API Client
 *
 * Django REST data layer. Firebase remains available for Auth and support
 * metadata, but SIS data access is routed through this API client.
 *
 * Design decisions:
 *  - Uses the native fetch API (no extra dependency required).
 *  - Attaches a fresh Firebase ID token to every request via
 *    getAuth().currentUser?.getIdToken(true) to avoid serving stale tokens.
 *  - On network errors or HTTP 503 the client throws — it does NOT silently
 *    fall back to Firebase.  Callers must surface the error to the user.
 *  - All exported function names and signatures mirror the corresponding
 *    functions in firebaseService.ts so call-sites can be swapped cleanly.
 *
 * Environment variables (set in .env.local):
 *   VITE_API_BASE_URL        — e.g. http://localhost:8000/api/v1
 *                              Defaults to empty string (disables this client).
 *   VITE_USE_DJANGO_BACKEND  — optional legacy flag. Only an explicit 'false'
 *                              in a dev/test build disables Django routing.
 */

import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, updatePassword } from 'firebase/auth';
import { sanitizeObject } from '../validation';
import type {
    Student,
    User,
    AcademicResult,
    CourseOffering,
    Course,
    MountedCourse,
    PaymentRecord,
    FeeItem,
    StudentBill,
    StudentBillItem,
    ClinicalPosting,
    ClinicalAttendance,
    ClinicalFacility,
    ClinicalAllocation,
    ClinicalSkillDefinition,
    ClinicalSkillLog,
    OsceStation,
    OsceScore,
    ResultStatus,
    Department,
    Programme,
    ProgrammeCourse,
    CoursePrerequisite,
    ClassSchedule,
    ServiceRequest,
    RequestStatus,
    RequestTypeConfig,
    AssessmentConfig,
    AssessmentQuestion,
    AssessmentComponent,
    TutorAssessment,
    AcademicConfig,
    Announcement,
    AppNotification,
    Hold,
    HoldType,
    HoldBlockedAction,
    GpaSnapshot,
    ClearanceRecord,
    ClearanceItem,
    ClearanceItemStatus,
    GraduationRecord,
    NmcRecord,
    AuditLog,
    ExamSlot,
    TranscriptResponse,
    Semester,
    CreateSemesterPayload,
} from '../../types';

// ─── Config ───────────────────────────────────────────────────────────────────

export const API_BASE_URL: string =
    (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://localhost:8000/api/v1';

/** When true, all data calls route through the Django REST API. */
export const USE_DJANGO_BACKEND: boolean =
    (import.meta.env.VITE_USE_DJANGO_BACKEND as string | undefined)?.toLowerCase() !== 'false' ||
    import.meta.env.PROD;

const LOCAL_AUTH_TOKEN_KEY = 'uniflow_local_auth_token';

export function setLocalAuthToken(token: string): void {
    sessionStorage.setItem(LOCAL_AUTH_TOKEN_KEY, token);
}

export function clearLocalAuthToken(): void {
    sessionStorage.removeItem(LOCAL_AUTH_TOKEN_KEY);
}

export function getLocalAuthToken(): string | null {
    return sessionStorage.getItem(LOCAL_AUTH_TOKEN_KEY);
}

// ─── Case Conversion Helpers ──────────────────────────────────────────────────

/** Convert a snake_case string to camelCase. */
function toCamel(s: string): string {
    return s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
}

/** Convert a camelCase string to snake_case. */
function toSnake(s: string): string {
    return s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

/**
 * Recursively convert all keys in a JSON-like value from snake_case to camelCase.
 * Handles objects, arrays, and nested structures. Leaves primitives, null,
 * Date instances, and other non-plain-objects untouched.
 */
function snakeToCamel<T>(data: T): T {
    if (data === null || data === undefined || typeof data !== 'object') return data;
    if (data instanceof Date) return data;
    if (Array.isArray(data)) return data.map(snakeToCamel) as unknown as T;
    // Only convert plain objects
    if (Object.getPrototypeOf(data) !== Object.prototype) return data;
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(data as Record<string, unknown>)) {
        out[toCamel(key)] = snakeToCamel(val);
    }
    return out as T;
}

/**
 * Recursively convert all keys in a JSON-like value from camelCase to snake_case.
 * Skips FormData, Blob, File, ArrayBuffer, and other non-plain-objects.
 */
function camelToSnake<T>(data: T): T {
    if (data === null || data === undefined || typeof data !== 'object') return data;
    if (data instanceof Date) return data;
    if (data instanceof FormData || data instanceof Blob || data instanceof File) return data;
    if (typeof ArrayBuffer !== 'undefined' && data instanceof ArrayBuffer) return data;
    if (Array.isArray(data)) return data.map(camelToSnake) as unknown as T;
    // Only convert plain objects
    if (Object.getPrototypeOf(data) !== Object.prototype) return data;
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(data as Record<string, unknown>)) {
        out[toSnake(key)] = camelToSnake(val);
    }
    return out as T;
}

// ─── Core fetch helper ────────────────────────────────────────────────────────

// Gate that resolves once Firebase Auth has determined the current user's state
// (signed-in or signed-out).  Created lazily on the first apiFetch call so that
// the Firebase app is guaranteed to be initialised.
let _authReadyPromise: Promise<void> | null = null;

function _waitForAuth(): Promise<void> {
    if (!_authReadyPromise) {
        _authReadyPromise = new Promise<void>((resolve) => {
            const unsubscribe = onAuthStateChanged(getAuth(), () => {
                unsubscribe();
                resolve();
            });
        });
    }
    return _authReadyPromise;
}

/**
 * Retrieve a fresh Firebase ID token for the currently signed-in user.
 * Waits for Firebase to finish rehydrating auth state before checking,
 * preventing spurious "Not authenticated" errors during cold load.
 * Throws if no user is authenticated or if the token fetch stalls.
 */
async function _getIdToken(): Promise<string> {
    const localToken = getLocalAuthToken();
    if (localToken) return localToken;

    await _waitForAuth();
    const user = getAuth().currentUser;
    if (!user) {
        throw new Error('Not authenticated: no Firebase user is signed in.');
    }
    // Use cached token (valid ~1 hour, auto-refreshed by Firebase SDK).
    // forceRefresh=true was causing quota exhaustion under heavy load.
    // 10 s timeout guards against a stalled Firebase SDK token refresh.
    const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new ApiError(0, 'Firebase token fetch timed out after 10 s')), 10_000),
    );
    return Promise.race([user.getIdToken(false), timeoutPromise]);
}

/**
 * Core fetch wrapper.
 *
 * - Injects Authorization: Bearer <firebase_id_token> on every request.
 * - Throws a descriptive ApiError on HTTP 4xx/5xx responses.
 * - Does NOT fall back to Firebase on failure (intentional).
 */
export async function apiFetch<T>(
    path: string,
    options: RequestInit = {},
): Promise<T> {
    const token = await _getIdToken();

    // ── Outgoing: sanitize + convert camelCase body → snake_case (skip FormData/Blob) ───
    let processedOptions = { ...options };
    if (typeof processedOptions.body === 'string') {
        try {
            const parsed = JSON.parse(processedOptions.body);
            const sanitized = sanitizeObject(parsed);
            processedOptions.body = JSON.stringify(camelToSnake(sanitized));
        } catch {
            // Not valid JSON — send as-is (e.g. plain text)
        }
    }

    const url = `${API_BASE_URL}${path}`;
    const isFormData = processedOptions.body instanceof FormData;
    const headers: HeadersInit = {
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        ...((processedOptions.headers as Record<string, string>) ?? {}),
    };

    let response: Response;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30_000);
    try {
        response = await fetch(url, { ...processedOptions, headers, signal: controller.signal });
    } catch (networkError: unknown) {
        const isAbort = networkError instanceof Error && networkError.name === 'AbortError';
        const msg = networkError instanceof Error ? networkError.message : String(networkError);
        console.warn(
            `[apiClient] ${isAbort ? 'Request timed out' : 'Network error'} reaching Django backend (${url}): ${msg}. ` +
                'The request has NOT been retried via Firebase to avoid data inconsistency.',
        );
        throw new ApiError(isAbort ? 408 : 0, isAbort ? 'Request timed out after 30 s' : `Network error: ${msg}`);
    } finally {
        clearTimeout(timeoutId);
    }

    if (response.status === 503) {
        console.warn(
            `[apiClient] Django backend returned 503 (${url}). ` +
                'The request has NOT been retried via Firebase to avoid data inconsistency.',
        );
        throw new ApiError(503, 'Django backend is temporarily unavailable (503).');
    }

    if (!response.ok) {
        let detail = `HTTP ${response.status}`;
        try {
            const body = await response.json();
            detail = body?.detail ?? body?.message ?? JSON.stringify(body);
        } catch {
            // non-JSON error body — keep the status line
        }
        throw new ApiError(response.status, detail);
    }

    // 204 No Content
    if (response.status === 204) {
        return undefined as unknown as T;
    }

    // ── Incoming: convert snake_case response → camelCase ────────────────────
    const json = await response.json();
    return snakeToCamel(json) as T;
}

export async function apiFetchText(
    path: string,
    options: RequestInit = {},
): Promise<string> {
    const token = await _getIdToken();
    const url = `${API_BASE_URL}${path}`;
    const headers: HeadersInit = {
        Accept: 'text/csv,text/plain,*/*',
        Authorization: `Bearer ${token}`,
        ...((options.headers as Record<string, string>) ?? {}),
    };
    const response = await fetch(url, { ...options, headers });
    if (!response.ok) {
        throw new ApiError(response.status, `HTTP ${response.status}`);
    }
    return response.text();
}

/** Structured error thrown by apiFetch. */
export class ApiError extends Error {
    /** HTTP status code. 0 indicates a network error (no response received). */
    public readonly status: number;
    /** True when the request never reached the server (network error or timeout). */
    public readonly isNetworkError: boolean;

    constructor(status: number, message: string) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.isNetworkError = status === 0;
    }
}

// ─── Paginated response shape (DRF PageNumberPagination) ─────────────────────

export interface PaginatedResponse<T> {
    count: number;
    next: string | null;
    previous: string | null;
    results: T[];
}

/** Fetch a SINGLE page from a DRF paginated endpoint. Use with server-side pagination. */
export async function fetchPage<T>(path: string): Promise<PaginatedResponse<T>> {
    const data = await apiFetch<PaginatedResponse<T> | T[]>(path);
    if (Array.isArray(data)) return { count: data.length, next: null, previous: null, results: data };
    return data as PaginatedResponse<T>;
}

/** Unwrap DRF paginated response into a plain array, fetching ALL pages. */
export async function fetchList<T>(path: string): Promise<T[]> {
    const data = await apiFetch<PaginatedResponse<T> | T[]>(path);
    if (Array.isArray(data)) return data;
    const paginated = data as PaginatedResponse<T>;
    const all: T[] = [...paginated.results];
    let nextUrl = paginated.next;
    while (nextUrl) {
        // next is an absolute URL; extract the path + query portion
        const url = new URL(nextUrl);
        const nextPath = url.pathname.replace(/^\/api\/v1/, '') + url.search;
        const page = await apiFetch<PaginatedResponse<T>>(nextPath);
        all.push(...page.results);
        nextUrl = page.next;
    }
    return all;
}

// ─── Health ───────────────────────────────────────────────────────────────────

export interface BackendHealthResult {
    status: 'ONLINE' | 'OFFLINE';
    latency?: number;
    version?: string;
}

/**
 * Check Django backend connectivity.
 * Does NOT require authentication (the /health/ endpoint is open).
 */
export async function checkDjangoBackendHealth(): Promise<BackendHealthResult> {
    const start = Date.now();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4_000);

    try {
        const response = await fetch(`${API_BASE_URL}/health/`, {
            signal: controller.signal,
            headers: { Accept: 'application/json' },
        });
        clearTimeout(timeoutId);
        if (response.ok) {
            const data = await response.json();
            return { status: 'ONLINE', latency: Date.now() - start, version: data.version };
        }
        return { status: 'OFFLINE' };
    } catch {
        clearTimeout(timeoutId);
        return { status: 'OFFLINE' };
    }
}

// ─── Students ─────────────────────────────────────────────────────────────────

// ─── Entity Mappers (Django → Frontend shape) ────────────────────────────────
//
// Note: apiFetch() already applies snakeToCamel to all responses, so keys
// arrive here in camelCase.  These mappers handle field aliasing, type
// coercion, and structural reshaping (e.g. flat → nested).

/**
 * Map Django StudentProfile response to frontend Student shape.
 * - Uses studentId (string) as the `id` field (frontend expects string IDs)
 * - Injects `role: 'STUDENT'` (not included in Django serializer)
 */
export function mapStudent(raw: Record<string, unknown>): Student {
    const studentId = String(raw.studentId || raw.student_id || raw.studentIdNumber || raw.student_id_number || '');
    const djangoPk = Number(raw.djangoPk || raw.id || 0);
    return {
        ...raw,
        id: String(studentId || raw.id || ''),
        studentId,
        // djangoPk: the raw integer PK from the DB — used for FK fields in POST requests
        djangoPk,
        role: 'STUDENT' as const,
    } as unknown as Student;
}

/**
 * Map Django CourseOffering response to frontend shape.
 * Handles both:
 *   - CourseOffering serializer (has courseCode, courseTitle, courseCredits)
 *   - Course serializer (has code, title, credits — flat format from /courses/)
 * Frontend expects nested `course: Course` object + `tutorId` string.
 */
export function mapCourseOffering(raw: Record<string, unknown>): CourseOffering {
    // Preserve the raw Course FK (integer PK) before overwriting with nested object
    const coursePk = typeof raw.course === 'number' ? raw.course : undefined;
    return {
        ...raw,
        id: String(raw.id || ''),
        coursePk,
        course: {
            code: (raw.courseCode || raw.code || '') as string,
            title: (raw.courseTitle || raw.title || '') as string,
            credits: (raw.courseCredits || raw.credits || 0) as number,
            department: (raw.courseDepartment || raw.course_department || raw.department || '') as string,
        },
        courseDepartment: String(raw.courseDepartment || raw.course_department || raw.department || ''),
        tutorId: String(raw.tutorFirebaseUid || raw.tutor_firebase_uid || raw.tutor || raw.tutorId || ''),
        tutorFirebaseUid: String(raw.tutorFirebaseUid || raw.tutor_firebase_uid || ''),
        tutorName: (raw.tutorName || '') as string,
        programmeId: String(raw.programmeId || raw.programme_id || ''),
        programmeName: (raw.programmeName || raw.programme_name || '') as string,
        trailCount: Number(raw.trailCount || raw.trail_count || 0),
        isRegistrationOpen: Boolean(raw.isRegistrationOpen ?? raw.is_registration_open ?? false),
        registrationDeadline: String(raw.registrationDeadline || raw.registration_deadline || ''),
        semesterType: (raw.semesterType || raw.semester_type || 'REGULAR') as 'REGULAR' | 'RESIT',
        gradingType: raw.gradingType || raw.grading_type,
    } as unknown as CourseOffering;
}

/**
 * Map Django StaffProfile response to frontend User shape.
 * - Converts integer `id` to string
 */
export function mapStaffUser(raw: Record<string, unknown>): User {
    return {
        ...raw,
        role: raw.role === 'PARENT' ? 'GUARDIAN' : raw.role,
        id: String(raw.id || raw.firebaseUid || ''),
    } as User;
}

/**
 * Map Django AcademicResult response to frontend AcademicResult shape.
 * - Aliases studentIdNumber → studentId (serializer field name differs)
 */
export function mapResult(raw: Record<string, unknown>): AcademicResult {
    return {
        ...raw,
        id: String(raw.id || ''),
        studentId: String(raw.studentIdNumber || raw.student_id_number || raw.studentId || raw.student || ''),
        studentName: String(raw.studentName || raw.student_name || ''),
        courseCode: String(raw.courseCode || raw.course_code || ''),
        quizScore: raw.quizScore ?? raw.quiz_score,
        midsemScore: raw.midsemScore ?? raw.midsem_score,
        examScore: raw.examScore ?? raw.exam_score,
        quizMax: raw.quizMax ?? raw.quiz_max,
        midsemMax: raw.midsemMax ?? raw.midsem_max,
        examMax: raw.examMax ?? raw.exam_max,
        semesterId: String(raw.semesterId || raw.semester_id || ''),
        mountId: raw.mountId != null || raw.mount_id != null ? String(raw.mountId ?? raw.mount_id) : undefined,
        courseDepartment: String(raw.courseDepartment || raw.course_department || raw.department || ''),
        registrationType: raw.registrationType ?? raw.registration_type,
        publishedAt: (raw.publishedAt ?? raw.published_at ?? null) as string | null,
        isActiveForGpa: raw.isActiveForGpa ?? raw.is_active_for_gpa,
        isCarriedForward: raw.isCarriedForward ?? raw.is_carried_forward,
        isCAPublished: raw.isCAPublished ?? raw.is_ca_published,
        isViewed: raw.isViewed ?? raw.is_viewed,
        returnReason: raw.returnReason ?? raw.return_reason,
        returnedAt: raw.returnedAt ?? raw.returned_at,
        returnedBy: raw.returnedBy ?? raw.returned_by,
        returnedByTier: raw.returnedByTier ?? raw.returned_by_tier,
    } as AcademicResult;
}

/**
 * Map Django CourseRegistration response to frontend CourseOffering shape.
 * Extracts the nested offeringDetail into a proper CourseOffering.
 */
export function mapRegistration(raw: Record<string, unknown>): CourseOffering {
    const detail = (raw.offeringDetail || {}) as Record<string, unknown>;
    if (detail && Object.keys(detail).length > 0) {
        const mapped = mapCourseOffering(detail);
        // detail.course is the Course FK (PK integer) before mapCourseOffering overwrites it
        const coursePk = detail.course;
        return {
            ...mapped,
            mountId: String(detail.id || ''),
            courseId: String(coursePk || mapped.course?.code || ''),
            registrationType: (raw.registrationType || 'REGULAR') as string,
            registrationStatus: (raw.registrationStatus || 'REGISTERED') as string,
        } as CourseOffering;
    }
    const mapped = mapCourseOffering(raw);
    return {
        ...mapped,
        mountId: String(raw.id || ''),
        courseId: String(raw.course || mapped.course?.code || ''),
        registrationStatus: (raw.registrationStatus || 'REGISTERED') as string,
    } as CourseOffering;
}

/** Mirrors firebaseService.fetchAllStudents / getAllStudents */

// ─── Helper: build query string ──────────────────────────────────────────────

export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
    const s = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null && v !== '') s.set(k, String(v));
    }
    return s.toString() ? `?${s.toString()}` : '';
}

export const GRADE_POINTS: Record<string, number> = {
    'A': 4.0, 'A+': 4.0,
    'B+': 3.5,
    'B': 3.0,
    'C+': 2.5,
    'C': 2.0,
    'D+': 1.5,
    'D': 1.0,
    'E': 0.0,
    'F': 0.0,
};

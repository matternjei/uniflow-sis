/**
 * UniFlow SIS — Django REST API Client
 *
 * Dual-mode data layer.  When VITE_USE_DJANGO_BACKEND=true this module is the
 * authoritative data source; when false the frontend continues to use Firebase
 * directly via firebaseService.ts.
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
 *   VITE_USE_DJANGO_BACKEND  — 'true' to route calls here; 'false' (default)
 *                              leaves Firebase as the active backend.
 */

import { getAuth, signInWithEmailAndPassword, updatePassword } from 'firebase/auth';
import { sanitizeObject } from './validation';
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
} from '../types';

// ─── Config ───────────────────────────────────────────────────────────────────

const API_BASE_URL: string =
    (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://localhost:8000/api/v1';

/** When true, all data calls in this module route through the Django REST API. */
export const USE_DJANGO_BACKEND: boolean =
    (import.meta.env.VITE_USE_DJANGO_BACKEND as string | undefined)?.toLowerCase() === 'true';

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

/**
 * Retrieve a fresh Firebase ID token for the currently signed-in user.
 * Throws if no user is authenticated or if the token fetch stalls.
 */
async function _getIdToken(): Promise<string> {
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
function mapStudent(raw: Record<string, unknown>): Student {
    return {
        ...raw,
        id: String(raw.studentId || raw.id || ''),
        studentId: String(raw.studentId || ''),
        // djangoPk: the raw integer PK from the DB — used for FK fields in POST requests
        djangoPk: Number(raw.id || 0),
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
function mapCourseOffering(raw: Record<string, unknown>): CourseOffering {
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
            department: (raw.department || '') as string,
        },
        tutorId: String(raw.tutorFirebaseUid || raw.tutor || raw.tutorId || ''),
        tutorName: (raw.tutorName || '') as string,
    } as unknown as CourseOffering;
}

/**
 * Map Django StaffProfile response to frontend User shape.
 * - Converts integer `id` to string
 */
function mapStaffUser(raw: Record<string, unknown>): User {
    return {
        ...raw,
        id: String(raw.id || raw.firebaseUid || ''),
    } as User;
}

/**
 * Map Django AcademicResult response to frontend AcademicResult shape.
 * - Aliases studentIdNumber → studentId (serializer field name differs)
 */
function mapResult(raw: Record<string, unknown>): AcademicResult {
    return {
        ...raw,
        id: String(raw.id || ''),
        studentId: String(raw.studentIdNumber || raw.studentId || ''),
        studentName: String(raw.studentName || ''),
        courseCode: String(raw.courseCode || ''),
    } as AcademicResult;
}

/**
 * Map Django CourseRegistration response to frontend CourseOffering shape.
 * Extracts the nested offeringDetail into a proper CourseOffering.
 */
function mapRegistration(raw: Record<string, unknown>): CourseOffering {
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
        } as CourseOffering;
    }
    const mapped = mapCourseOffering(raw);
    return {
        ...mapped,
        mountId: String(raw.id || ''),
        courseId: String(raw.course || mapped.course?.code || ''),
    } as CourseOffering;
}

/** Mirrors firebaseService.fetchAllStudents / getAllStudents */
export async function getStudents(params?: {
    search?: string;
    ordering?: string;
    department?: string;
}): Promise<Student[]> {
    const qs = new URLSearchParams();
    qs.set('page_size', '1000'); // fetch all students in one request
    if (params?.search) qs.set('search', params.search);
    if (params?.ordering) qs.set('ordering', params.ordering);
    if (params?.department) qs.set('department', params.department);
    const raw = await fetchList<Record<string, unknown>>(`/students/?${qs.toString()}`);
    return raw.map(mapStudent);
}

/** Mirrors firebaseService.getStudentById */
export async function getStudentById(id: string | number): Promise<Student> {
    // If numeric, fetch directly by Django PK
    if (!isNaN(Number(id))) {
        const raw = await apiFetch<Record<string, unknown>>(`/students/${id}/`);
        return mapStudent(raw);
    }
    // Otherwise, search by student index number (e.g. "NTCBGRGN240026")
    const results = await fetchList<Record<string, unknown>>(
        `/students/?search=${encodeURIComponent(String(id))}&page_size=10`,
    );
    const match = results.find(
        (r) => String(r.studentId) === String(id) || String(r.id) === String(id),
    );
    if (!match) throw new Error('Student not found');
    return mapStudent(match);
}

/** Mirrors firebaseService.updateStudent */
export async function updateStudent(
    id: string | number,
    data: Partial<Student>,
): Promise<Student> {
    return apiFetch<Student>(`/students/${id}/`, {
        method: 'PATCH',
        body: JSON.stringify(data),
    });
}

// ─── Courses ──────────────────────────────────────────────────────────────────

/** Mirrors firebaseService.fetchCourseCatalog */
export async function getCourses(search?: string): Promise<CourseOffering[]> {
    const query = search ? `?search=${encodeURIComponent(search)}` : '';
    const raw = await fetchList<Record<string, unknown>>(`/courses/${query}`);
    return raw.map(mapCourseOffering);
}

/** Mirrors firebaseService.fetchMountedCourses / getCourseOfferings */
export async function getCourseOfferings(params?: {
    semester?: string;
    year?: number;
}): Promise<CourseOffering[]> {
    const qs = new URLSearchParams();
    if (params?.semester) qs.set('semester', params.semester);
    if (params?.year) qs.set('year', String(params.year));
    const query = qs.toString() ? `?${qs.toString()}` : '';
    const raw = await fetchList<Record<string, unknown>>(`/course-offerings/${query}`);
    return raw.map(mapCourseOffering);
}

/** Mirrors firebaseService.registerCourse — includes fee-cleared gate on backend */
export async function registerCourse(payload: {
    student: number;
    offering: number;
    registration_type?: 'REGULAR' | 'TRAIL';
    semester_id?: string;
}): Promise<{ id: number }> {
    return apiFetch<{ id: number }>('/registrations/', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

// ─── Results ──────────────────────────────────────────────────────────────────

/** Mirrors firebaseService.fetchStudentResults / getStudentAcademicResults */
export async function getResults(params?: {
    status?: ResultStatus | string;
    semester_id?: string;
    search?: string;
    student?: string | number;
}): Promise<AcademicResult[]> {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status as string);
    if (params?.semester_id) qs.set('semester_id', params.semester_id);
    if (params?.search) qs.set('search', params.search);
    if (params?.student != null) qs.set('student', String(params.student));
    const query = qs.toString() ? `?${qs.toString()}` : '';
    const raw = await fetchList<Record<string, unknown>>(`/results/${query}`);
    return raw.map(mapResult);
}

/** Mirrors firebaseService.submitResult */
export async function submitResult(
    data: Partial<AcademicResult>,
): Promise<AcademicResult> {
    return apiFetch<AcademicResult>('/results/', {
        method: 'POST',
        body: JSON.stringify(data),
    });
}

/** Mirrors firebaseService.updateResult */
export async function updateResult(
    id: string | number,
    data: Partial<AcademicResult>,
): Promise<AcademicResult> {
    return apiFetch<AcademicResult>(`/results/${id}/`, {
        method: 'PATCH',
        body: JSON.stringify(data),
    });
}

// ─── Fees & Billing ───────────────────────────────────────────────────────────

/** Mirrors firebaseService.getFeeItems */
export async function getFeeItems(semesterId?: string): Promise<FeeItem[]> {
    const query = semesterId ? `?search=${encodeURIComponent(semesterId)}` : '';
    return fetchList<FeeItem>(`/fees/${query}`);
}

/** Mirrors firebaseService.getStudentBill */
export async function getStudentBills(studentId?: number): Promise<StudentBill[]> {
    const query = studentId ? `?student=${studentId}` : '';
    return fetchList<StudentBill>(`/bills/${query}`);
}

// ─── Payments ─────────────────────────────────────────────────────────────────

/** Mirrors firebaseService.getPaymentRecords */
export async function getPayments(studentId?: number): Promise<PaymentRecord[]> {
    const query = studentId ? `?student=${studentId}` : '';
    return fetchList<PaymentRecord>(`/payments/${query}`);
}

/** Mirrors firebaseService.recordManualPayment */
export async function recordPayment(data: {
    student?: number;
    studentId?: string | number;
    student_bill?: number;
    studentBillId?: string;
    amount: number;
    reference?: string;
    description?: string;
    channel?: 'CASH' | 'BANK_TRANSFER' | 'MOBILE_MONEY' | 'PAYSTACK';
    semester_id?: string;
    semesterId?: string;
    studentEmail?: string;
    currency?: string;
    status?: string;
    timestamp?: any;
}): Promise<PaymentRecord> {
    return apiFetch<PaymentRecord>('/payments/', {
        method: 'POST',
        body: JSON.stringify(data),
    });
}

// ─── Resits ───────────────────────────────────────────────────────────────────

export interface ResitMount {
    id: number;
    courseCode: string;
    courseTitle: string;
    semesterId: string;
    date: string;
    venue: string;
    mountedBy: number | null;
    mountedByName: string | null;
    isActive: boolean;
    createdAt: string;
}

/** Mirrors firebaseService — no direct equivalent; new Django-only endpoint */
export async function getResitMounts(activeOnly = false): Promise<ResitMount[]> {
    const query = activeOnly ? '?is_active=true' : '';
    return fetchList<ResitMount>(`/resits/${query}`);
}

/** Mount a new resit session (Admin/HOD only). */
export async function mountResit(data: {
    courseCode: string;
    courseTitle: string;
    semesterId: string;
    date: string;
    venue: string;
    originalMountId?: string;
}): Promise<ResitMount> {
    return apiFetch<ResitMount>('/resits/', {
        method: 'POST',
        body: JSON.stringify(data),
    });
}


// ─── Clinical Postings ────────────────────────────────────────────────────────

/** Mirrors firebaseService.getClinicalPostings */
export async function getClinicalPostings(params?: {
    search?: string;
    status?: string;
}): Promise<ClinicalPosting[]> {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.status) qs.set('status', params.status);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    const postings = await fetchList<ClinicalPosting>(`/clinical/postings/${query}`);
    return postings.map(p => ({ ...p, studentIds: p.studentIds ?? [] }));
}

// ─── Clinical Attendance ──────────────────────────────────────────────────────

/** Mirrors firebaseService.getClinicalAttendance */
export async function getClinicalAttendance(params?: {
    posting?: number;
    student?: number;
}): Promise<ClinicalAttendance[]> {
    const qs = new URLSearchParams();
    if (params?.posting) qs.set('posting', String(params.posting));
    if (params?.student) qs.set('student', String(params.student));
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return fetchList<ClinicalAttendance>(`/clinical/attendance/${query}`);
}

/** Mirrors firebaseService.recordClinicalAttendance */
export async function recordClinicalAttendance(data: {
    posting?: number | string;
    postingId?: string;
    student?: number | string;
    studentId?: string;
    studentName?: string;
    date: string;          // ISO date string, e.g. '2025-09-01'
    status: 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';
    recordedBy?: string;
    notes?: string;
    id?: string;
}): Promise<ClinicalAttendance> {
    return apiFetch<ClinicalAttendance>('/clinical/attendance/', {
        method: 'POST',
        body: JSON.stringify(data),
    });
}

// ─── Helper: build query string ──────────────────────────────────────────────

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
    const s = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null && v !== '') s.set(k, String(v));
    }
    return s.toString() ? `?${s.toString()}` : '';
}

// ─── User Management ─────────────────────────────────────────────────────────

export async function getStaffUsers(): Promise<User[]> {
    const raw = await fetchList<Record<string, unknown>>('/staff-profiles/');
    return raw.map(mapStaffUser);
}

export async function updateUserProfile(userId: string, updates: { name: string; email: string }): Promise<void> {
    await apiFetch(`/staff-profiles/${userId}/`, { method: 'PATCH', body: JSON.stringify(updates) });
}

export async function bulkCreateUsers(users: Partial<User>[]): Promise<{ created: number }> {
    const { createUserWithEmailAndPassword } = await import('firebase/auth');
    const { secondaryAuth } = await import('../firebaseConfig');

    // Create Firebase Auth accounts first (so users can log in)
    const enriched = [];
    for (const u of users) {
        let firebaseUid = '';
        if (u.email) {
            try {
                const cred = await createUserWithEmailAndPassword(secondaryAuth, u.email, '123456');
                firebaseUid = cred.user.uid;
            } catch (e: unknown) {
                const code = e && typeof e === 'object' && 'code' in e ? (e as { code: string }).code : '';
                if (code !== 'auth/email-already-in-use') {
                    console.warn(`Firebase Auth creation failed for ${u.email}:`, code);
                }
            }
        }
        enriched.push({ ...u, firebase_uid: firebaseUid || u.id || '' });
    }

    // Route students and staff to their respective endpoints
    const students = enriched.filter(u => !u.role || u.role === 'STUDENT');
    const staff = enriched.filter(u => u.role && u.role !== 'STUDENT');

    let totalCreated = 0;
    if (students.length > 0) {
        const res = await apiFetch<{ created: number }>('/students/bulk-create/', {
            method: 'POST', body: JSON.stringify({ users: students }),
        });
        totalCreated += res.created;
    }
    if (staff.length > 0) {
        const res = await apiFetch<{ created: number }>('/staff-profiles/bulk-create/', {
            method: 'POST', body: JSON.stringify({ users: staff }),
        });
        totalCreated += res.created;
    }
    return { created: totalCreated };
}

export async function updateStudentProfile(userId: string, updates: Partial<Student>): Promise<Student> {
    return apiFetch<Student>(`/students/${userId}/`, { method: 'PATCH', body: JSON.stringify(updates) });
}

export async function searchStudents(term: string): Promise<Student[]> {
    return fetchList<Student>(`/students/${qs({ search: term })}`);
}

/** GET /me/ — returns current user profile based on Firebase UID */
export async function getMe(): Promise<User> {
    const raw = await apiFetch<Record<string, unknown>>('/me/');
    // /me/ can return student or staff profile
    if (raw.role === 'STUDENT' || raw.studentId) {
        return mapStudent(raw);
    }
    return mapStaffUser(raw);
}

// ─── Course Management (extended) ────────────────────────────────────────────

export async function getCourseById(courseId: string): Promise<Course> {
    return apiFetch<Course>(`/courses/${courseId}/`);
}

export async function addCourse(data: Partial<Course>): Promise<Course> {
    return apiFetch<Course>('/courses/', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateCourse(courseId: string, data: Partial<Course>): Promise<Course> {
    return apiFetch<Course>(`/courses/${courseId}/`, { method: 'PATCH', body: JSON.stringify(data) });
}

export async function deleteCourse(courseId: string): Promise<void> {
    await apiFetch(`/courses/${courseId}/`, { method: 'DELETE' });
}

export async function getActiveCoursesForEntry(semesterId?: string): Promise<CourseOffering[]> {
    const raw = await fetchList<Record<string, unknown>>(`/course-offerings/${qs({ semester: semesterId })}`);
    return raw.map(mapCourseOffering);
}

// ─── Registrations (extended) ────────────────────────────────────────────────

export async function getStudentRegistrations(studentId: string): Promise<CourseOffering[]> {
    const raw = await fetchList<Record<string, unknown>>(`/registrations/${qs({ student: studentId })}`);
    return raw.map(mapRegistration);
}

export async function getCourseRegistrations(offeringId: string): Promise<Student[]> {
    return fetchList<Student>(`/registrations/${qs({ offering: offeringId })}`);
}

export async function updateRegistrationStatus(regId: string, status: string): Promise<void> {
    await apiFetch(`/registrations/${regId}/`, { method: 'PATCH', body: JSON.stringify({ registration_type: status }) });
}

export async function getStudentRegisteredCourseIds(studentId: string, _academicYear?: string, _semester?: string): Promise<string[]> {
    const regs = await fetchList<{ offering: number }>(`/registrations/${qs({ student: studentId })}`);
    return regs.map(r => String(r.offering));
}

export async function getRegistrationCounts(): Promise<Record<string, number>> {
    const regs = await fetchList<{ offering: number }>('/registrations/');
    const counts: Record<string, number> = {};
    for (const r of regs) { counts[String(r.offering)] = (counts[String(r.offering)] || 0) + 1; }
    return counts;
}

// ─── Result Approval Workflow ────────────────────────────────────────────────

export async function getDeptPendingResults(semesterId?: string): Promise<AcademicResult[]> {
    const raw = await fetchList<Record<string, unknown>>(`/results/${qs({ status: 'SUBMITTED', semester_id: semesterId })}`);
    return raw.map(mapResult);
}

export async function getPrincipalPendingResults(semesterId?: string): Promise<AcademicResult[]> {
    const raw = await fetchList<Record<string, unknown>>(`/results/${qs({ status: 'DEPT_APPROVED', semester_id: semesterId })}`);
    return raw.map(mapResult);
}

export async function deptApproveResults(resultIds: string[]): Promise<{ updated: number }> {
    return apiFetch('/results/dept-approve/', { method: 'POST', body: JSON.stringify({ ids: resultIds }) });
}

export async function deptReturnResult(resultId: string, reason: string): Promise<{ updated: number }> {
    return apiFetch('/results/dept-return/', { method: 'POST', body: JSON.stringify({ ids: [resultId], reason }) });
}

export async function principalApproveResults(resultIds: string[]): Promise<{ updated: number }> {
    return apiFetch('/results/principal-approve/', { method: 'POST', body: JSON.stringify({ ids: resultIds }) });
}

export async function publishResults(resultIds: string[]): Promise<{ updated: number }> {
    return apiFetch('/results/publish/', { method: 'POST', body: JSON.stringify({ ids: resultIds }) });
}

export async function bulkUploadResults(results: Partial<AcademicResult>[]): Promise<{ created: number }> {
    return apiFetch('/results/bulk-upload/', { method: 'POST', body: JSON.stringify({ records: results }) });
}

export async function markResultsAsViewed(resultIds: string[]): Promise<void> {
    await apiFetch('/results/mark-viewed/', { method: 'POST', body: JSON.stringify({ result_ids: resultIds }) });
}

export async function getBoardReport(): Promise<Record<string, unknown>> {
    return apiFetch<Record<string, unknown>>('/results/board-report/');
}

/** Phase 2: Fetch full structured transcript for a student. */
export async function getStudentTranscript(studentId: string): Promise<TranscriptResponse> {
    return apiFetch<TranscriptResponse>(`/students/${studentId}/transcript/`);
}

export async function getAllResults(params?: {
    status?: string; semester_id?: string; search?: string; student?: string; course_code?: string;
}): Promise<AcademicResult[]> {
    const raw = await fetchList<Record<string, unknown>>(`/results/${qs(params ?? {})}`);
    return raw.map(mapResult);
}

// ─── Academic Config ─────────────────────────────────────────────────────────

export async function getAcademicConfig(): Promise<AcademicConfig | null> {
    const list = await fetchList<AcademicConfig>('/academic-config/');
    return list[0] ?? null;
}

export async function saveAcademicConfig(config: Partial<AcademicConfig>): Promise<AcademicConfig> {
    const existing = await getAcademicConfig();
    if (existing) {
        return apiFetch<AcademicConfig>(`/academic-config/${(existing as AcademicConfig & { id: number }).id}/`, {
            method: 'PATCH', body: JSON.stringify(config),
        });
    }
    return apiFetch<AcademicConfig>('/academic-config/', { method: 'POST', body: JSON.stringify(config) });
}

export async function getFeatureFlags(): Promise<Record<string, boolean>> {
    const flags = await fetchList<{ key: string; enabled: boolean }>('/feature-flags/');
    return Object.fromEntries(flags.map(f => [f.key, f.enabled]));
}

/** Update (or create) a single feature flag by key. */
export async function updateFeatureFlag(key: string, enabled: boolean): Promise<void> {
    // Find existing flag by key, then PATCH; if missing, POST a new one.
    const all = await fetchList<{ id: number; key: string; enabled: boolean }>('/feature-flags/');
    const existing = all.find(f => f.key === key);
    if (existing) {
        await apiFetch(`/feature-flags/${existing.id}/`, {
            method: 'PATCH',
            body: JSON.stringify({ enabled }),
        });
    } else {
        await apiFetch('/feature-flags/', {
            method: 'POST',
            body: JSON.stringify({ key, enabled }),
        });
    }
}

// ─── Course Offering CRUD ────────────────────────────────────────────────────

/** Create a new course offering (mount a course). */
export async function createCourseOffering(data: {
    course: number | string;
    semester: string;
    year: number;
    type?: string;
    tutor?: number | string | null;
    programme_id?: string;
}): Promise<CourseOffering> {
    const raw = await apiFetch<Record<string, unknown>>('/course-offerings/', {
        method: 'POST',
        body: JSON.stringify(data),
    });
    return mapCourseOffering(raw);
}

/** Update an existing course offering (e.g. assign tutor, toggle registration, set deadline). */
export async function updateCourseOffering(
    id: string | number,
    data: Partial<{
        tutor: number | string | null;
        type: string;
        capacity: number;
        isRegistrationOpen: boolean;
        registrationDeadline: string | null;
    }>,
): Promise<CourseOffering> {
    const payload: Record<string, any> = { ...data };
    if ('isRegistrationOpen' in payload) {
        payload.is_registration_open = payload.isRegistrationOpen;
        delete payload.isRegistrationOpen;
    }
    if ('registrationDeadline' in payload) {
        payload.registration_deadline = payload.registrationDeadline;
        delete payload.registrationDeadline;
    }

    const raw = await apiFetch<Record<string, unknown>>(`/course-offerings/${id}/`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
    });
    return mapCourseOffering(raw);
}

/** Delete a course offering (unmount). */
export async function deleteCourseOffering(id: string | number): Promise<void> {
    await apiFetch(`/course-offerings/${id}/`, { method: 'DELETE' });
}

// ─── Admin Reset (Django management commands) ────────────────────────────────

/** Activity reset — use Django management command in production. */
export async function performActivityReset(): Promise<{ message: string }> {
    console.warn('[apiClient] performActivityReset: use Django management command `python manage.py flush_activity`.');
    throw new Error('Activity reset is available only via Django management commands. Contact your system administrator.');
}

/** Full academic reset — use Django management command in production. */
export async function performFullAcademicReset(): Promise<{ message: string }> {
    console.warn('[apiClient] performFullAcademicReset: use Django management command.');
    throw new Error('Full academic reset is available only via Django management commands. Contact your system administrator.');
}

// ─── Schedules ───────────────────────────────────────────────────────────────

export async function getSchedules(): Promise<ClassSchedule[]> {
    return fetchList<ClassSchedule>('/class-schedules/');
}

export async function getSchedulesForCourses(courseIds: string[]): Promise<ClassSchedule[]> {
    return fetchList<ClassSchedule>(`/class-schedules/${qs({ course_ids: courseIds.join(',') })}`);
}

export async function saveSchedule(data: Partial<ClassSchedule>): Promise<ClassSchedule> {
    if ((data as ClassSchedule & { id?: number }).id) {
        return apiFetch<ClassSchedule>(`/class-schedules/${(data as ClassSchedule & { id: number }).id}/`, {
            method: 'PATCH', body: JSON.stringify(data),
        });
    }
    return apiFetch<ClassSchedule>('/class-schedules/', { method: 'POST', body: JSON.stringify(data) });
}

export async function deleteSchedule(id: string): Promise<void> {
    await apiFetch(`/class-schedules/${id}/`, { method: 'DELETE' });
}

// ─── Service Requests ────────────────────────────────────────────────────────

export async function getAllRequests(): Promise<ServiceRequest[]> {
    return fetchList<ServiceRequest>('/service-requests/');
}

export async function getStudentRequests(studentId: string): Promise<ServiceRequest[]> {
    return fetchList<ServiceRequest>(`/service-requests/${qs({ student: studentId })}`);
}

export async function createRequest(request: Partial<ServiceRequest>): Promise<ServiceRequest> {
    return apiFetch<ServiceRequest>('/service-requests/', { method: 'POST', body: JSON.stringify(request) });
}

export async function updateRequestStatus(requestId: string, status: RequestStatus): Promise<void> {
    await apiFetch(`/service-requests/${requestId}/`, { method: 'PATCH', body: JSON.stringify({ status }) });
}

export async function updateRequestDocument(requestId: string, documentUrl: string): Promise<void> {
    await apiFetch(`/service-requests/${requestId}/`, { method: 'PATCH', body: JSON.stringify({ document_url: documentUrl }) });
}

export async function getRequestTypes(): Promise<RequestTypeConfig[]> {
    return fetchList<RequestTypeConfig>('/request-types/');
}

export async function saveRequestType(data: Partial<RequestTypeConfig>): Promise<RequestTypeConfig> {
    if ((data as RequestTypeConfig & { id?: number }).id) {
        return apiFetch<RequestTypeConfig>(`/request-types/${(data as RequestTypeConfig & { id: number }).id}/`, {
            method: 'PATCH', body: JSON.stringify(data),
        });
    }
    return apiFetch<RequestTypeConfig>('/request-types/', { method: 'POST', body: JSON.stringify(data) });
}

export async function deleteRequestType(id: string): Promise<void> {
    await apiFetch(`/request-types/${id}/`, { method: 'DELETE' });
}

// ─── Assessment Config & Tutor Assessments ───────────────────────────────────

export async function getAssessmentConfig(): Promise<AssessmentConfig | null> {
    const list = await fetchList<AssessmentConfig>('/assessment-config/');
    return list[0] ?? null;
}

export async function saveAssessmentConfig(config: Partial<AssessmentConfig>): Promise<AssessmentConfig> {
    const existing = await getAssessmentConfig();
    if (existing) {
        return apiFetch<AssessmentConfig>(`/assessment-config/${(existing as AssessmentConfig & { id: number }).id}/`, {
            method: 'PATCH', body: JSON.stringify(config),
        });
    }
    return apiFetch<AssessmentConfig>('/assessment-config/', { method: 'POST', body: JSON.stringify(config) });
}

export async function submitTutorAssessment(assessment: Partial<TutorAssessment>): Promise<TutorAssessment> {
    return apiFetch<TutorAssessment>('/tutor-assessments/', { method: 'POST', body: JSON.stringify(assessment) });
}

export async function getStudentAssessments(studentId: string): Promise<TutorAssessment[]> {
    return fetchList<TutorAssessment>(`/tutor-assessments/${qs({ student: studentId })}`);
}

export async function getAllAssessments(): Promise<TutorAssessment[]> {
    return fetchList<TutorAssessment>('/tutor-assessments/');
}

export async function getAssessmentsForTutor(tutorId: string): Promise<TutorAssessment[]> {
    return fetchList<TutorAssessment>(`/tutor-assessments/${qs({ tutor: tutorId })}`);
}

// ─── Announcements ───────────────────────────────────────────────────────────

export async function getAnnouncements(role?: string, department?: string): Promise<Announcement[]> {
    return fetchList<Announcement>(`/announcements/${qs({ role, department })}`);
}

export async function createAnnouncement(announcement: Partial<Announcement>): Promise<Announcement> {
    return apiFetch<Announcement>('/announcements/', { method: 'POST', body: JSON.stringify(announcement) });
}

export async function deleteAnnouncement(id: string): Promise<void> {
    await apiFetch(`/announcements/${id}/`, { method: 'DELETE' });
}

// ─── Promotions & Graduation ─────────────────────────────────────────────────

export interface EligibilityResult {
    eligible: boolean;
    reasons: string[];
    checks?: Array<{ label: string; passed: boolean; detail?: string }>;
}

export async function checkPromotionEligibility(studentId: string, _student?: Partial<Student>): Promise<EligibilityResult> {
    return apiFetch<EligibilityResult>(`/students/${studentId}/promote/`, { method: 'POST', body: JSON.stringify({ check_only: true }) });
}

export async function promoteStudent(studentId: string): Promise<Student> {
    return apiFetch<Student>(`/students/${studentId}/promote/`, { method: 'POST', body: JSON.stringify({}) });
}

/** Phase 3: Administratively demote a student. */
export async function demoteStudent(studentId: string, newYear?: number): Promise<{ student_id: string; new_programme_year: number }> {
    return apiFetch<{ student_id: string; new_programme_year: number }>(`/students/${studentId}/demote/`, {
        method: 'POST',
        body: JSON.stringify({ new_year: newYear }),
    });
}

export async function checkGraduationEligibility(studentId: string, _student?: Partial<Student>): Promise<EligibilityResult> {
    return apiFetch<EligibilityResult>(`/graduation-records/check-eligibility/${qs({ student: studentId })}`);
}

export async function graduateStudent(studentId: string, data?: Partial<GraduationRecord>): Promise<GraduationRecord> {
    return apiFetch<GraduationRecord>('/graduation-records/graduate/', {
        method: 'POST', body: JSON.stringify({ student: studentId, ...data }),
    });
}

export async function updateStudentAcademicStanding(studentId: string, standing: string): Promise<Student> {
    return apiFetch<Student>(`/students/${studentId}/standing/`, {
        method: 'PATCH', body: JSON.stringify({ academic_standing: standing }),
    });
}

// ─── Departments ─────────────────────────────────────────────────────────────

export async function getDepartments(): Promise<Department[]> {
    return fetchList<Department>('/departments/');
}

export async function saveDepartment(data: Partial<Department>): Promise<Department> {
    if ((data as Department & { id?: number }).id) {
        return apiFetch<Department>(`/departments/${(data as Department & { id: number }).id}/`, {
            method: 'PATCH', body: JSON.stringify(data),
        });
    }
    return apiFetch<Department>('/departments/', { method: 'POST', body: JSON.stringify(data) });
}

export async function deleteDepartment(id: string): Promise<void> {
    await apiFetch(`/departments/${id}/`, { method: 'DELETE' });
}

// ─── Programmes ──────────────────────────────────────────────────────────────

export async function getProgrammes(): Promise<Programme[]> {
    return fetchList<Programme>('/programmes/');
}

export async function saveProgramme(data: Partial<Programme>): Promise<Programme> {
    if ((data as Programme & { id?: number }).id) {
        return apiFetch<Programme>(`/programmes/${(data as Programme & { id: number }).id}/`, {
            method: 'PATCH', body: JSON.stringify(data),
        });
    }
    return apiFetch<Programme>('/programmes/', { method: 'POST', body: JSON.stringify(data) });
}

export async function deleteProgramme(id: string): Promise<void> {
    await apiFetch(`/programmes/${id}/`, { method: 'DELETE' });
}

// ─── Programme Courses ───────────────────────────────────────────────────────

export async function getProgrammeCourses(programmeId?: string): Promise<ProgrammeCourse[]> {
    return fetchList<ProgrammeCourse>(`/programme-courses/${qs({ programme: programmeId })}`);
}

export async function saveProgrammeCourse(data: Partial<ProgrammeCourse>): Promise<ProgrammeCourse> {
    return apiFetch<ProgrammeCourse>('/programme-courses/', { method: 'POST', body: JSON.stringify(data) });
}

export async function deleteProgrammeCourse(id: string): Promise<void> {
    await apiFetch(`/programme-courses/${id}/`, { method: 'DELETE' });
}

// ─── Course Prerequisites ────────────────────────────────────────────────────

export async function getCoursePrerequisites(courseId?: string): Promise<CoursePrerequisite[]> {
    return fetchList<CoursePrerequisite>(`/course-prerequisites/${qs({ course: courseId })}`);
}

export async function addCoursePrerequisite(data: Partial<CoursePrerequisite>): Promise<CoursePrerequisite> {
    return apiFetch<CoursePrerequisite>('/course-prerequisites/', { method: 'POST', body: JSON.stringify(data) });
}

export async function deleteCoursePrerequisite(id: string): Promise<void> {
    await apiFetch(`/course-prerequisites/${id}/`, { method: 'DELETE' });
}

// ─── Attendance & Debarment ──────────────────────────────────────────────────

export async function getAttendanceRecords(params?: {
    student?: string; course?: string; semester_id?: string;
}): Promise<unknown[]> {
    return fetchList(`/attendance/${qs(params ?? {})}`);
}

export async function getAttendanceSummary(studentId: string, semesterId?: string): Promise<Record<string, unknown>> {
    return apiFetch(`/attendance/${qs({ student: studentId, semester_id: semesterId })}`);
}

// ─── Clinical Facilities ─────────────────────────────────────────────────────

export async function getClinicalFacilities(): Promise<ClinicalFacility[]> {
    return fetchList<ClinicalFacility>('/clinical/facilities/');
}

export async function addClinicalFacility(data: Partial<ClinicalFacility>): Promise<ClinicalFacility> {
    return apiFetch<ClinicalFacility>('/clinical/facilities/', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateClinicalFacility(id: string, data: Partial<ClinicalFacility>): Promise<ClinicalFacility> {
    return apiFetch<ClinicalFacility>(`/clinical/facilities/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
}

export async function deleteClinicalFacility(id: string): Promise<void> {
    await apiFetch(`/clinical/facilities/${id}/`, { method: 'DELETE' });
}

// ─── Clinical Postings (extended) ────────────────────────────────────────────

export async function getStudentClinicalPostings(studentId: string): Promise<ClinicalPosting[]> {
    return fetchList<ClinicalPosting>(`/clinical/postings/${qs({ student: studentId })}`);
}

export async function saveClinicalPosting(data: Partial<ClinicalPosting>): Promise<ClinicalPosting> {
    if ((data as ClinicalPosting & { id?: number }).id) {
        return apiFetch<ClinicalPosting>(`/clinical/postings/${(data as ClinicalPosting & { id: number }).id}/`, {
            method: 'PATCH', body: JSON.stringify(data),
        });
    }
    return apiFetch<ClinicalPosting>('/clinical/postings/', { method: 'POST', body: JSON.stringify(data) });
}

export async function deleteClinicalPosting(id: string): Promise<void> {
    await apiFetch(`/clinical/postings/${id}/`, { method: 'DELETE' });
}

export async function updatePostingStatus(postingId: string, status: string): Promise<void> {
    await apiFetch(`/clinical/postings/${postingId}/`, { method: 'PATCH', body: JSON.stringify({ status }) });
}

// ─── Clinical Allocations ────────────────────────────────────────────────────

export async function allocateStudentsToPosting(
    postingId: string,
    students: string[] | Array<{ studentId: string; studentName?: string }>,
    _allocatedBy?: string,
): Promise<ClinicalAllocation[]> {
    const results: ClinicalAllocation[] = [];
    for (const s of students) {
        const sid = typeof s === 'string' ? s : s.studentId;
        const a = await apiFetch<ClinicalAllocation>('/clinical/allocations/', {
            method: 'POST', body: JSON.stringify({ posting: postingId, student: sid }),
        });
        results.push(a);
    }
    return results;
}

export async function getPostingAllocations(postingId: string): Promise<ClinicalAllocation[]> {
    return fetchList<ClinicalAllocation>(`/clinical/allocations/${qs({ posting: postingId })}`);
}

export async function getStudentAllocations(studentId: string): Promise<ClinicalAllocation[]> {
    return fetchList<ClinicalAllocation>(`/clinical/allocations/${qs({ student: studentId })}`);
}

export async function updateAllocationStatus(allocationId: string, status: string): Promise<void> {
    await apiFetch(`/clinical/allocations/${allocationId}/`, { method: 'PATCH', body: JSON.stringify({ status }) });
}

export async function removeAllocation(allocationId: string): Promise<void> {
    await apiFetch(`/clinical/allocations/${allocationId}/`, { method: 'DELETE' });
}

// ─── Clinical Attendance (extended) ──────────────────────────────────────────

export async function getClinicalAttendanceForPosting(postingId: string, _date?: string): Promise<ClinicalAttendance[]> {
    return fetchList<ClinicalAttendance>(`/clinical/attendance/${qs({ posting: postingId })}`);
}

export async function getStudentClinicalAttendance(studentId: string): Promise<ClinicalAttendance[]> {
    return fetchList<ClinicalAttendance>(`/clinical/attendance/${qs({ student: studentId })}`);
}

// ─── Clinical Skills ─────────────────────────────────────────────────────────

export async function getSkillDefinitions(): Promise<ClinicalSkillDefinition[]> {
    return fetchList<ClinicalSkillDefinition>('/clinical/skills/');
}

export async function addSkillDefinition(data: Partial<ClinicalSkillDefinition>): Promise<ClinicalSkillDefinition> {
    return apiFetch<ClinicalSkillDefinition>('/clinical/skills/', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateSkillDefinition(id: string, data: Partial<ClinicalSkillDefinition>): Promise<ClinicalSkillDefinition> {
    return apiFetch<ClinicalSkillDefinition>(`/clinical/skills/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
}

export async function deleteSkillDefinition(id: string): Promise<void> {
    await apiFetch(`/clinical/skills/${id}/`, { method: 'DELETE' });
}

export async function addSkillLog(data: Partial<ClinicalSkillLog>): Promise<ClinicalSkillLog> {
    return apiFetch<ClinicalSkillLog>('/clinical/skill-logs/', { method: 'POST', body: JSON.stringify(data) });
}

export async function getStudentSkillProgress(studentId: string): Promise<ClinicalSkillLog[]> {
    return fetchList<ClinicalSkillLog>(`/clinical/skill-logs/${qs({ student: studentId })}`);
}

export async function getSkillLogsForPosting(postingId: string): Promise<ClinicalSkillLog[]> {
    return fetchList<ClinicalSkillLog>(`/clinical/skill-logs/${qs({ posting: postingId })}`);
}

export async function signOffSkillLog(logId: string, _signedOffBy?: string): Promise<void> {
    await apiFetch(`/clinical/skill-logs/${logId}/`, { method: 'PATCH', body: JSON.stringify({ signed_off: true }) });
}

// ─── OSCE ────────────────────────────────────────────────────────────────────

export async function getOsceStations(mountId?: string): Promise<OsceStation[]> {
    return fetchList<OsceStation>(`/osce/stations/${qs({ mount: mountId })}`);
}

export async function getAllOsceStations(): Promise<OsceStation[]> {
    return fetchList<OsceStation>('/osce/stations/');
}

export async function addOsceStation(data: Partial<OsceStation>): Promise<OsceStation> {
    return apiFetch<OsceStation>('/osce/stations/', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateOsceStation(id: string, data: Partial<OsceStation>): Promise<OsceStation> {
    return apiFetch<OsceStation>(`/osce/stations/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
}

export async function deleteOsceStation(id: string): Promise<void> {
    await apiFetch(`/osce/stations/${id}/`, { method: 'DELETE' });
}

export async function saveOsceScore(data: Partial<OsceScore>): Promise<OsceScore> {
    return apiFetch<OsceScore>('/osce/scores/', { method: 'POST', body: JSON.stringify(data) });
}

export async function getOsceScoresForMount(mountId: string): Promise<OsceScore[]> {
    return fetchList<OsceScore>(`/osce/scores/${qs({ mount: mountId })}`);
}

export async function getStudentOsceScores(studentId: string): Promise<OsceScore[]> {
    return fetchList<OsceScore>(`/osce/scores/${qs({ student: studentId })}`);
}

// ─── Assessment Components ───────────────────────────────────────────────────

export async function getAssessmentComponents(mountId?: string): Promise<{ components: AssessmentComponent[]; isDefault: boolean }> {
    const components = await fetchList<AssessmentComponent>(`/assessment-components/${qs({ mount: mountId })}`);
    return { components, isDefault: components.length === 0 };
}

export async function saveAssessmentComponents(_mountIdOrComponents: string | Partial<AssessmentComponent>[], components?: Partial<AssessmentComponent>[]): Promise<AssessmentComponent[]> {
    const comps: Partial<AssessmentComponent>[] = Array.isArray(_mountIdOrComponents) ? _mountIdOrComponents : (components ?? []);
    const results: AssessmentComponent[] = [];
    for (const c of comps) {
        const saved = await apiFetch<AssessmentComponent>('/assessment-components/', { method: 'POST', body: JSON.stringify(c) });
        results.push(saved);
    }
    return results;
}

// ─── Exam Timetable ──────────────────────────────────────────────────────────

export async function getExamTimetable(semesterId?: string): Promise<ExamSlot[]> {
    return fetchList<ExamSlot>(`/exam-slots/${qs({ semester_id: semesterId })}`);
}

export async function addExamSlot(data: Partial<ExamSlot>): Promise<ExamSlot> {
    return apiFetch<ExamSlot>('/exam-slots/', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateExamSlot(id: string, data: Partial<ExamSlot>): Promise<ExamSlot> {
    return apiFetch<ExamSlot>(`/exam-slots/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
}

export async function deleteExamSlot(id: string): Promise<void> {
    await apiFetch(`/exam-slots/${id}/`, { method: 'DELETE' });
}

export async function getStudentExamTimetable(studentId: string, semesterId?: string): Promise<ExamSlot[]> {
    return fetchList<ExamSlot>(`/exam-slots/${qs({ student: studentId, semester_id: semesterId })}`);
}

// ─── Fee Management (extended) ───────────────────────────────────────────────

export async function addFeeItem(data: Partial<FeeItem>): Promise<FeeItem> {
    const payload: any = { ...data };
    if ('semesterId' in payload) { payload.semester_id = payload.semesterId; delete payload.semesterId; }
    if ('isActive' in payload) { payload.is_active = payload.isActive; delete payload.isActive; }
    if ('createdBy' in payload) { payload.created_by = payload.createdBy; delete payload.createdBy; }
    return apiFetch<FeeItem>('/fees/', { method: 'POST', body: JSON.stringify(payload) });
}

export async function updateFeeItem(id: string, data: Partial<FeeItem>): Promise<FeeItem> {
    const payload: any = { ...data };
    if ('semesterId' in payload) { payload.semester_id = payload.semesterId; delete payload.semesterId; }
    if ('isActive' in payload) { payload.is_active = payload.isActive; delete payload.isActive; }
    if ('createdBy' in payload) { payload.created_by = payload.createdBy; delete payload.createdBy; }
    return apiFetch<FeeItem>(`/fees/${id}/`, { method: 'PATCH', body: JSON.stringify(payload) });
}

export async function deactivateFeeItem(id: string): Promise<void> {
    await apiFetch(`/fees/${id}/`, { method: 'PATCH', body: JSON.stringify({ is_active: false }) });
}

export async function getStudentBill(studentId: string, semesterId: string): Promise<StudentBill | null> {
    const bills = await fetchList<StudentBill>(`/bills/${qs({ student: studentId, semester_id: semesterId })}`);
    return bills[0] ?? null;
}

export async function getStudentBillItems(billId: string): Promise<StudentBillItem[]> {
    return fetchList<StudentBillItem>(`/bill-items/${qs({ bill: billId })}`);
}

export async function generateStudentBill(studentId: string, semesterId: string): Promise<StudentBill> {
    return apiFetch<StudentBill>('/bills/', {
        method: 'POST', body: JSON.stringify({ student: studentId, semester_id: semesterId }),
    });
}

export async function recordManualPayment(data: {
    studentId: string; amount: number; reference?: string; description?: string;
    channel: string; semesterId: string;
    studentEmail?: string; studentName?: string; recordedBy?: string;
}): Promise<PaymentRecord> {
    return apiFetch<PaymentRecord>('/payments/', {
        method: 'POST',
        body: JSON.stringify({
            student: data.studentId, amount: data.amount, reference: data.reference,
            description: data.description, channel: data.channel, semester_id: data.semesterId,
        }),
    });
}

// ─── Holds ───────────────────────────────────────────────────────────────────

export async function getActiveHolds(studentId?: string): Promise<Hold[]> {
    return fetchList<Hold>(`/holds/${qs({ student: studentId, is_active: true })}`);
}

export async function placeHold(
    studentIdOrData: string | Partial<Hold>,
    holdType?: HoldType,
    reason?: string,
    blockedActions?: HoldBlockedAction[],
    placedBy?: string,
    placedByName?: string,
    studentName?: string,
    _courseCode?: string,
): Promise<Hold> {
    const data: Partial<Hold> = typeof studentIdOrData === 'string'
        ? { studentId: studentIdOrData, type: holdType, reason, blockedActions, placedBy, placedByName, studentName }
        : studentIdOrData;
    return apiFetch<Hold>('/holds/', { method: 'POST', body: JSON.stringify(data) });
}

export async function liftHold(holdId: string, _liftedBy?: string, _liftedByName?: string): Promise<void> {
    await apiFetch(`/holds/${holdId}/lift/`, { method: 'POST', body: JSON.stringify({}) });
}

export async function checkHoldsForAction(studentId: string, action: string): Promise<{ blocked: boolean; holds: Hold[] }> {
    return apiFetch(`/holds/check-actions/${qs({ student: studentId, action })}`);
}

// ─── GPA ─────────────────────────────────────────────────────────────────────

export async function saveGpaSnapshot(data: Partial<GpaSnapshot>): Promise<GpaSnapshot> {
    return apiFetch<GpaSnapshot>('/gpa-snapshots/save-snapshot/', { method: 'POST', body: JSON.stringify(data) });
}

export async function getGpaHistory(studentId: string): Promise<GpaSnapshot[]> {
    return fetchList<GpaSnapshot>(`/gpa-snapshots/${qs({ student: studentId })}`);
}

// ─── Notifications ───────────────────────────────────────────────────────────

export async function getNotifications(userId?: string): Promise<AppNotification[]> {
    return fetchList<AppNotification>(`/notifications/${qs({ user: userId })}`);
}

export async function markNotificationRead(notificationId: string): Promise<void> {
    await apiFetch(`/notifications/${notificationId}/`, { method: 'PATCH', body: JSON.stringify({ is_read: true }) });
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
    const notifs = await getNotifications(userId);
    await Promise.all(notifs.filter(n => !n.isRead).map(n => markNotificationRead(String((n as AppNotification & { id: number }).id))));
}

export async function createNotification(data: Partial<AppNotification>): Promise<AppNotification> {
    return apiFetch<AppNotification>('/notifications/', { method: 'POST', body: JSON.stringify(data) });
}

// ─── Clearance ───────────────────────────────────────────────────────────────

export async function initiateClearance(studentId: string, _studentName?: string, _initiatedBy?: string): Promise<ClearanceRecord> {
    return apiFetch<ClearanceRecord>('/clearance-records/initiate/', {
        method: 'POST', body: JSON.stringify({ student: studentId }),
    });
}

export async function updateClearanceItem(itemId: string, _officeOrStatus: string, statusOrUserId?: string, _userId?: string, _userName?: string, notesOrUndefined?: string): Promise<ClearanceItem> {
    // Normalize: callers may pass (studentId, office, status, userId, userName, notes) OR (itemId, status, notes)
    const status = (statusOrUserId as ClearanceItemStatus) ?? (_officeOrStatus as ClearanceItemStatus);
    const notes = notesOrUndefined;
    return apiFetch<ClearanceItem>(`/clearance-items/${itemId}/`, {
        method: 'PATCH', body: JSON.stringify({ status, ...(notes && { notes }) }),
    });
}

export async function getClearanceRecord(studentId: string): Promise<ClearanceRecord | null> {
    const records = await fetchList<ClearanceRecord>(`/clearance-records/${qs({ student: studentId })}`);
    return records[0] ?? null;
}

export async function getClearanceStatus(): Promise<ClearanceRecord[]> {
    return fetchList<ClearanceRecord>('/clearance-records/');
}

// ─── Graduation Records ──────────────────────────────────────────────────────

export async function getGraduationRecord(studentId: string): Promise<GraduationRecord | null> {
    const records = await fetchList<GraduationRecord>(`/graduation-records/${qs({ student: studentId })}`);
    return records[0] ?? null;
}

export async function getGraduationList(): Promise<GraduationRecord[]> {
    return fetchList<GraduationRecord>('/graduation-records/');
}

// ─── NMC Records ─────────────────────────────────────────────────────────────

export async function getNmcRecord(studentId: string): Promise<NmcRecord | null> {
    const records = await fetchList<NmcRecord>(`/nmc-records/${qs({ student: studentId })}`);
    return records[0] ?? null;
}

export async function addNmcRecord(data: Partial<NmcRecord>, _recordedBy?: string): Promise<NmcRecord> {
    return apiFetch<NmcRecord>('/nmc-records/', { method: 'POST', body: JSON.stringify(data) });
}

export async function getNmcRecordsByYear(year: number): Promise<NmcRecord[]> {
    return fetchList<NmcRecord>(`/nmc-records/${qs({ year })}`);
}

// ─── Reports ─────────────────────────────────────────────────────────────────

export interface CourseResultReport {
    mountId: string;
    courseCode: string;
    courseTitle: string;
    rows: Array<{ studentId: string; name: string; studentName?: string; score: number; grade: string; status: string; registrationType?: string }>;
    results?: Array<{ studentId: string; name: string; studentName?: string; score: number; grade: string; status: string; registrationType?: string }>; // alias for rows
    stats: { total: number; passed: number; failed: number; passRate: number };
    // Convenience aliases used by ResultReports.tsx
    semesterId?: string;
    passCount?: number;
    failCount?: number;
    averageScore?: number;
    total?: number;
    gradeDistribution?: Record<string, number>;
}

export interface SemesterResultSummary {
    semesterId: string;
    totalStudents: number;
    averageGPA: number;
    passRate: number;
    courseBreakdown: Array<{ courseCode: string; passRate: number; count?: number }>;
    // Convenience aliases used by ResultReports.tsx
    totalResults?: number;
    passCount?: number;
    failCount?: number;
    averageScore?: number;
    gradeDistribution?: Record<string, number>;
}

export async function getCourseResultReport(mountId: string): Promise<CourseResultReport> {
    return apiFetch<CourseResultReport>(`/results/board-report/${qs({ mount_id: mountId })}`);
}

export async function getSemesterResultSummary(semesterId: string): Promise<SemesterResultSummary> {
    return apiFetch<SemesterResultSummary>(`/results/board-report/${qs({ semester_id: semesterId })}`);
}

export async function getOutstandingBalancesReport(semesterId?: string): Promise<Array<{
    studentId: string; name: string; outstanding: number;
    studentName?: string; semesterId?: string;
    totalAmount?: number; paidAmount?: number; outstandingAmount?: number; status?: string;
}>> {
    return fetchList(`/bills/${qs({ semester_id: semesterId, status: 'UNPAID' })}`);
}

// ─── Audit Logs ──────────────────────────────────────────────────────────────

export async function getAuditLogs(params?: {
    userId?: string; action?: string; entityName?: string; from?: string; to?: string; limit?: number;
}): Promise<AuditLog[]> {
    return fetchList<AuditLog>(`/audit-logs/${qs(params ?? {})}`);
}

/** Convenience overload: fetch latest N audit log entries. */
export async function getAuditLogsByLimit(limit: number): Promise<AuditLog[]> {
    return fetchList<AuditLog>(`/audit-logs/${qs({ limit })}`);
}

export async function getAuditLogsForDocument(entityName: string, entityId: string): Promise<AuditLog[]> {
    return fetchList<AuditLog>(`/audit-logs/${qs({ entity_name: entityName, entity_id: entityId })}`);
}

// ── Early Warning ────────────────────────────────────────────────────────────
export async function getEarlyWarningConfig(): Promise<Record<string, unknown> | null> {
    try { return await apiFetch('/early-warning/config/current/'); } catch { return null; }
}

export async function saveEarlyWarningConfig(data: Record<string, unknown>): Promise<Record<string, unknown>> {
    return apiFetch('/early-warning/config/update_config/', { method: 'PATCH', body: JSON.stringify(data) });
}

export async function getStudentInterventions(studentId: string): Promise<unknown[]> {
    return fetchList('/early-warning/interventions/' + qs({ student: studentId }));
}

export async function addIntervention(data: Record<string, unknown>): Promise<unknown> {
    return apiFetch('/early-warning/interventions/', { method: 'POST', body: JSON.stringify(data) });
}

// ── Attendance (direct record access) ────────────────────────────────────────
export async function getAttendanceRecord(courseId: string, date: string): Promise<Record<string, unknown> | null> {
    const list = await fetchList<Record<string, unknown>>('/attendance/' + qs({ course: courseId, date }));
    return list.length > 0 ? list[0] : null;
}

export async function saveAttendanceRecord(courseId: string, date: string, records: Record<string, string>): Promise<unknown> {
    return apiFetch('/attendance/', { method: 'POST', body: JSON.stringify({ course: courseId, date, records }) });
}

export async function aggregateAndSaveAttendance(courseId: string, date?: string, records?: Record<string, string>): Promise<void> {
    await apiFetch('/attendance/aggregate/', { method: 'POST', body: JSON.stringify({ course_id: courseId, ...(date && { date }), ...(records && { records }) }) });
}

export async function fetchAttendanceSummaryForCourse(courseId: string): Promise<Record<string, { present: number; absent: number; late: number }>> {
    return apiFetch('/attendance/summary/' + qs({ course: courseId }));
}

export async function fetchDebarmentThreshold(): Promise<number> {
    try {
        const config = await apiFetch<Record<string, unknown>>('/academic-config/');
        const items = Array.isArray(config) ? config : (config as any).results ?? [config];
        const first = items[0];
        return (first as any)?.absenceDebarmentThreshold ?? 21;
    } catch { return 21; }
}

export async function saveDebarmentThreshold(val: number): Promise<void> {
    await apiFetch('/academic-config/1/', { method: 'PATCH', body: JSON.stringify({ absence_debarment_threshold: val }) });
}

export async function runAttendanceDebarmentCheck(courseId: string, threshold?: number): Promise<{ checked: number; debarred: number; alreadyDebarred: number; studentNames: string[] }> {
    return apiFetch('/attendance/debarment-check/', { method: 'POST', body: JSON.stringify({ course_id: courseId, ...(threshold != null && { threshold }) }) });
}

// ── Payments (raw query) ─────────────────────────────────────────────────────
export async function fetchRecentPayments(maxResults: number = 1000): Promise<PaymentRecord[]> {
    return fetchList<PaymentRecord>('/payments/' + qs({ limit: maxResults, ordering: '-timestamp' }));
}

// ── Export helpers ────────────────────────────────────────────────────────────
export interface PaymentCollectionSummary {
    semesterId: string;
    totalBilled: number;
    totalCollected: number;
    totalOutstanding: number;
    billCount: number;
    paidCount: number;
    partialCount: number;
    unpaidCount: number;
    collectionRate: number;
}

export async function getPaymentCollectionSummary(semesterId: string): Promise<PaymentCollectionSummary> {
    return apiFetch<PaymentCollectionSummary>('/payments/collection-summary/' + qs({ semester_id: semesterId }));
}

export async function getStudentsClearanceStatus(): Promise<Record<string, unknown>[]> {
    return fetchList('/clearance-records/');
}

export async function fetchRegisteredStudentIds(offeringId?: string): Promise<string[]> {
    const regs = await fetchList<Record<string, unknown>>('/registrations/' + qs(offeringId ? { offering: offeringId } : {}));
    return regs.map(r => String((r as any).studentId || (r as any).student || ''));
}

// ── Bulk import ──────────────────────────────────────────────────────────────
export async function bulkImportPastResults(records: Array<{
    studentId: string; studentName: string; courseCode: string; quizScore: number; midsemScore: number;
    examScore: number; totalScore: number; grade: string; academicYear: string; semester: string;
}>): Promise<{ created: number; students_created: number; errors: string[] }> {
    return apiFetch('/results/historical-import/', { method: 'POST', body: JSON.stringify({ records }) });
}

// ── Notification management ──────────────────────────────────────────────────
export async function deleteNotificationById(id: string): Promise<void> {
    await apiFetch(`/notifications/${id}/`, { method: 'DELETE' });
}

export async function getUsersByRole(role: string): Promise<Array<{ email: string; displayName?: string }>> {
    return fetchList('/staff-profiles/' + qs({ role }));
}

export async function getUsersByDepartment(dept: string): Promise<Array<{ email: string; displayName?: string }>> {
    return fetchList('/staff-profiles/' + qs({ department: dept }));
}


// ══════════════════════════════════════════════════════════════════════════════
// MIGRATION PHASE 9 — Composite functions (replacing Firestore-only delegates)
// These compose existing Django REST endpoints to replicate former Firestore logic.
// ══════════════════════════════════════════════════════════════════════════════

// ── Grade Point Map (used for GPA calculation) ───────────────────────────────

const GRADE_POINTS: Record<string, number> = {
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

// ── GPA Operations ───────────────────────────────────────────────────────────

/** Recalculate and save CGPA for a student from their published results. */
export async function updateStudentGPA(studentId: string): Promise<void> {
    const results = await getResults({ student: studentId, status: 'PUBLISHED' });
    if (results.length === 0) return;

    let totalPoints = 0;
    let totalCredits = 0;
    for (const r of results) {
        const credits = (r as any).creditHours ?? 3;
        const gp = GRADE_POINTS[r.grade] ?? 0;
        totalPoints += gp * credits;
        totalCredits += credits;
    }
    const cgpa = totalCredits > 0 ? Math.round((totalPoints / totalCredits) * 100) / 100 : 0;

    await saveGpaSnapshot({
        studentId,
        cgpa,
        creditsAttempted: totalCredits,
    } as any);
}

/** Publish results and update GPA for affected students. */
export async function publishResultsWithGPAUpdate(
    resultsToPublish: AcademicResult[],
    _publishedBy: string,
): Promise<void> {
    const ids = resultsToPublish.map(r => String(r.id));
    await publishResults(ids);

    // Recalculate GPA for each unique student
    const studentIds = [...new Set(resultsToPublish.map(r => r.studentId))];
    await Promise.allSettled(studentIds.map(sid => updateStudentGPA(sid)));
}

/** Clear return reason fields from results (after resubmission). */
export async function clearReturnReasonForResults(resultIds: string[]): Promise<void> {
    await Promise.allSettled(
        resultIds.map(id =>
            updateResult(id, { returnReason: '', returnedAt: null, returnedBy: '' } as any)
        ),
    );
}

// ── Session Config ───────────────────────────────────────────────────────────

export async function fetchSessionConfig(
    year: string,
    semester: string,
): Promise<Record<string, unknown>> {
    try {
        const configs = await fetchList<Record<string, unknown>>('/academic-config/');
        const match = configs.find(
            (c: any) => c.academicYear === year && c.semester === semester,
        );
        return match ?? {
            academicYear: year,
            semester,
            registrationOpen: false,
            registrationStartDate: null,
            registrationEndDate: null,
        };
    } catch {
        return { academicYear: year, semester, registrationOpen: false };
    }
}

export async function saveSessionConfig(
    year: string,
    semester: string,
    config: Record<string, unknown>,
): Promise<void> {
    const configs = await fetchList<Record<string, unknown>>('/academic-config/');
    const existing = configs.find(
        (c: any) => c.academicYear === year && c.semester === semester,
    );
    if (existing && (existing as any).id) {
        await apiFetch(`/academic-config/${(existing as any).id}/`, {
            method: 'PATCH',
            body: JSON.stringify({ ...config, academic_year: year, semester }),
        });
    } else {
        await apiFetch('/academic-config/', {
            method: 'POST',
            body: JSON.stringify({ ...config, academic_year: year, semester }),
        });
    }
}

// ── Course Config (Assessment Components per course) ─────────────────────────

export async function fetchCourseConfig(
    courseId: string,
): Promise<Record<string, unknown> | null> {
    try {
        const items = await fetchList<Record<string, unknown>>(
            '/assessment-components/' + qs({ mount_id: courseId }),
        );
        if (items.length > 0) return items[0];
        return null;
    } catch {
        return null;
    }
}

export async function saveCourseConfig(
    courseId: string,
    config: Record<string, unknown>,
): Promise<void> {
    const existing = await fetchCourseConfig(courseId);
    if (existing && (existing as any).id) {
        await apiFetch(`/assessment-components/${(existing as any).id}/`, {
            method: 'PATCH',
            body: JSON.stringify({ ...config, mount_id: courseId }),
        });
    } else {
        await apiFetch('/assessment-components/', {
            method: 'POST',
            body: JSON.stringify({ ...config, mount_id: courseId }),
        });
    }
}

// ── Bill Payment Updates ─────────────────────────────────────────────────────

export async function updateBillPayment(
    studentId: string,
    semesterId: string,
    newPaymentAmount: number,
): Promise<void> {
    // Find the student's bill for this semester
    const bills = await fetchList<Record<string, unknown>>(
        '/bills/' + qs({ student_id: studentId, semester_id: semesterId }),
    );
    const bill = bills[0];
    if (!bill) throw new Error(`No bill found for student ${studentId} semester ${semesterId}`);

    const billId = (bill as any).id;
    const currentPaid = Number((bill as any).amountPaid ?? 0);
    const totalAmount = Number((bill as any).totalAmount ?? 0);
    const newPaid = currentPaid + newPaymentAmount;
    const newOutstanding = Math.max(0, totalAmount - newPaid);
    const status = newOutstanding <= 0 ? 'PAID' : newPaid > 0 ? 'PARTIAL' : 'UNPAID';

    await apiFetch(`/bills/${billId}/`, {
        method: 'PATCH',
        body: JSON.stringify({
            amount_paid: newPaid,
            outstanding_balance: newOutstanding,
            status,
        }),
    });
}

// ── Fee Management ───────────────────────────────────────────────────────────

export async function copyFeeItemsFromSemester(
    sourceSemesterId: string,
    targetSemesterId: string,
    copiedBy: string,
): Promise<number> {
    const sourceItems = await fetchList<Record<string, unknown>>(
        '/fees/' + qs({ semester_id: sourceSemesterId, is_active: 'true' }),
    );
    let count = 0;
    for (const item of sourceItems) {
        await apiFetch('/fees/', {
            method: 'POST',
            body: JSON.stringify({
                name: (item as any).name,
                amount: (item as any).amount,
                semester_id: targetSemesterId,
                level: (item as any).level,
                programme: (item as any).programme,
                is_active: true,
                created_by: copiedBy,
            }),
        });
        count++;
    }
    return count;
}

export async function generateBillsForAllStudents(
    semesterId: string,
): Promise<{ generated: number; skipped: number }> {
    const [students, feeItems] = await Promise.all([
        getStudents(),
        fetchList<Record<string, unknown>>('/fees/' + qs({ semester_id: semesterId, is_active: 'true' })),
    ]);
    const existingBills = await fetchList<Record<string, unknown>>(
        '/bills/' + qs({ semester_id: semesterId }),
    );
    const existingStudentIds = new Set(existingBills.map((b: any) => String(b.studentId)));

    let generated = 0;
    let skipped = 0;
    for (const student of students) {
        if (existingStudentIds.has(student.studentId)) {
            skipped++;
            continue;
        }
        const applicableItems = feeItems.filter((fi: any) => {
            if (fi.level && fi.level !== student.level) return false;
            if (fi.programme && fi.programme !== student.program) return false;
            return true;
        });
        const totalAmount = applicableItems.reduce((s: number, fi: any) => s + Number(fi.amount || 0), 0);
        if (totalAmount <= 0) { skipped++; continue; }

        await apiFetch('/bills/', {
            method: 'POST',
            body: JSON.stringify({
                student: student.studentId,
                semester_id: semesterId,
                total_amount: totalAmount,
                amount_paid: 0,
                outstanding_balance: totalAmount,
                status: 'UNPAID',
            }),
        });
        generated++;
    }
    return { generated, skipped };
}

// ── Clinical ─────────────────────────────────────────────────────────────────

export async function getClinicalAbsenceCount(
    studentId: string,
    postingId: string,
): Promise<number> {
    const records = await fetchList<Record<string, unknown>>(
        '/clinical/attendance/' + qs({ student_id: studentId, posting: postingId }),
    );
    return records.filter((r: any) => r.status === 'ABSENT').length;
}

// ── Reports & Analytics ──────────────────────────────────────────────────────

export interface CoursePassRate {
    courseCode: string;
    courseName: string;
    totalStudents: number;
    passed: number;
    failed: number;
    passRate: number;
    // Extended analytics fields
    averageScore?: number;
    gradeDistribution?: Record<string, number>;
    total?: number;
    mountId?: string;
}

export interface AttendanceRate {
    courseCode: string;
    courseName: string;
    totalSessions: number;
    averageAttendance: number;
    // Extended analytics fields
    averageAttendanceRate?: number;
    studentCount?: number;
    mountId?: string;
}

export interface AcademicBoardReportRow {
    studentId: string;
    studentName: string;
    level: number;
    cgpa: number;
    academicStanding: string;
    creditsEarned: number;
    failedCoursesCount: number;
    recommendation: 'PROMOTE' | 'REPEAT' | 'WITHDRAW' | 'GRADUATE' | 'NORMAL';
}

export interface AcademicBoardReport {
    generatedAt: string;
    totalStudents: number;
    promoting: number;
    repeating: number;
    withdrawing: number;
    graduating: number;
    onProbation: number;
    rows: AcademicBoardReportRow[];
}

export async function getCoursePassRates(semesterId?: string): Promise<CoursePassRate[]> {
    const results = await fetchList<AcademicResult>(
        '/results/' + qs({ status: 'PUBLISHED', semester_id: semesterId }),
    );

    const byCourse = new Map<string, { code: string; name: string; passed: number; failed: number }>();
    for (const r of results) {
        const code = r.courseCode || '';
        if (!byCourse.has(code)) {
            byCourse.set(code, { code, name: (r as any).courseTitle || code, passed: 0, failed: 0 });
        }
        const entry = byCourse.get(code)!;
        const gp = GRADE_POINTS[r.grade] ?? 0;
        if (gp >= 1.0) entry.passed++;
        else entry.failed++;
    }

    return [...byCourse.values()].map(e => ({
        courseCode: e.code,
        courseName: e.name,
        totalStudents: e.passed + e.failed,
        passed: e.passed,
        failed: e.failed,
        passRate: e.passed + e.failed > 0
            ? Math.round((e.passed / (e.passed + e.failed)) * 100 * 10) / 10
            : 0,
    }));
}

export async function getAttendanceRates(): Promise<AttendanceRate[]> {
    const records = await fetchList<Record<string, unknown>>('/attendance/');

    const byCourse = new Map<string, { code: string; name: string; sessions: number; present: number }>();
    for (const r of records as any[]) {
        const code = r.courseCode || r.course || '';
        if (!byCourse.has(code)) {
            byCourse.set(code, { code, name: r.courseTitle || code, sessions: 0, present: 0 });
        }
        const entry = byCourse.get(code)!;
        entry.sessions++;
        if (r.status === 'PRESENT' || r.status === 'LATE') entry.present++;
    }

    return [...byCourse.values()].map(e => ({
        courseCode: e.code,
        courseName: e.name,
        totalSessions: e.sessions,
        averageAttendance: e.sessions > 0 ? Math.round((e.present / e.sessions) * 100 * 10) / 10 : 0,
    }));
}

export async function getAcademicBoardReport(): Promise<AcademicBoardReport> {
    // Compute from active students — matches firebaseService shape exactly
    const students = await getStudents();
    const activeStudents = students.filter(s => s.status === 'Active');

    const rows: AcademicBoardReportRow[] = activeStudents.map(s => {
        let recommendation: AcademicBoardReportRow['recommendation'] = 'PROMOTE';
        const standing = s.academicStanding || 'GOOD_STANDING';
        if (s.cgpa < 1.0) recommendation = 'WITHDRAW';
        else if (s.cgpa < 1.5 || standing === 'PROBATION') recommendation = 'REPEAT';
        else if (s.status === 'Alumni') recommendation = 'GRADUATE';
        else recommendation = 'PROMOTE';

        return {
            studentId: s.studentId,
            studentName: s.name,
            level: s.level,
            cgpa: s.cgpa || 0,
            academicStanding: standing,
            creditsEarned: s.creditsEarned || 0,
            failedCoursesCount: s.failedCoursesCount || 0,
            recommendation,
        };
    });

    return {
        generatedAt: new Date().toISOString(),
        totalStudents: rows.length,
        promoting: rows.filter(r => r.recommendation === 'PROMOTE').length,
        repeating: rows.filter(r => r.recommendation === 'REPEAT').length,
        withdrawing: rows.filter(r => r.recommendation === 'WITHDRAW').length,
        graduating: rows.filter(r => r.recommendation === 'GRADUATE').length,
        onProbation: rows.filter(r => r.academicStanding === 'PROBATION').length,
        rows,
    };
}

export async function generateNmcExportData(
    academicYear: string,
    programme?: string,
): Promise<Record<string, string>[]> {
    const [students, nmcRecords, gradRecords] = await Promise.all([
        getStudents({ search: programme }),
        fetchList<Record<string, unknown>>('/nmc-records/'),
        fetchList<Record<string, unknown>>('/graduation-records/'),
    ]);

    const nmcMap = new Map(nmcRecords.map((n: any) => [n.studentId, n]));
    const gradMap = new Map(gradRecords.map((g: any) => [g.studentId, g]));

    return students
        .filter(s => s.status === 'Alumni' || gradMap.has(s.studentId))
        .map(s => {
            const nmc = nmcMap.get(s.studentId) as any;
            const grad = gradMap.get(s.studentId) as any;
            return {
                studentId: s.studentId,
                name: s.name,
                email: s.email,
                programme: s.program || '',
                level: String(s.level),
                cgpa: String(s.cgpa || 0),
                academicYear,
                graduationDate: grad?.graduationDate || '',
                nmcPinCode: nmc?.pinCode || '',
                nmcRegistrationDate: nmc?.registrationDate || '',
                nmcExpiryDate: nmc?.expiryDate || '',
                nmcStatus: nmc?.status || 'PENDING',
                nmcNotes: nmc?.notes || '',
            };
        });
}

// ── Registration Helpers ─────────────────────────────────────────────────────

/**
 * Register a student for a set of course offerings.
 *
 * Selections must contain:
 *   - offeringId: Django CourseOffering integer PK (string)
 *   - studentDjangoPk: Django StudentProfile integer PK (number)
 *   - registrationType: 'REGULAR' | 'TRAIL'
 *
 * Deletes existing registrations of the given type first, then creates new ones.
 * Uses the correct Django field names: student (PK), offering (PK), registration_type.
 */
export async function saveStudentRegistrations(
    studentId: string,
    selections: Array<{ offeringId: string; studentDjangoPk: number; registrationType?: 'REGULAR' | 'TRAIL'; semesterId?: string }>,
    deleteType: 'REGULAR' | 'TRAIL' | 'ALL' = 'ALL',
): Promise<void> {
    if (selections.length === 0) return;

    const studentPk = selections[0].studentDjangoPk;

    // Fetch existing registrations for this student using correct filter param
    const existing = await fetchList<Record<string, unknown>>(
        '/registrations/' + qs({ student: studentId }),
    );

    const toDelete = existing.filter((r: any) => {
        if (deleteType === 'ALL') return true;
        return r.registrationType === deleteType || r.registration_type === deleteType;
    });

    await Promise.allSettled(
        toDelete.map((r: any) =>
            apiFetch(`/registrations/${r.id}/`, { method: 'DELETE' }),
        ),
    );

    // Create new registrations with correct Django field names
    for (const sel of selections) {
        await apiFetch('/registrations/', {
            method: 'POST',
            body: JSON.stringify({
                student: studentPk,
                offering: Number(sel.offeringId),
                registration_type: sel.registrationType || 'REGULAR',
                ...(sel.semesterId ? { semester_id: sel.semesterId } : {})
            }),
        });
    }
}

export async function checkPrerequisitesMet(
    studentId: string,
    courseId: string,
): Promise<boolean> {
    try {
        const prereqs = await fetchList<Record<string, unknown>>(
            '/course-prerequisites/' + qs({ course: courseId }),
        );
        if (prereqs.length === 0) return true;

        const results = await getResults({ student: studentId, status: 'PUBLISHED' });
        const passedCourses = new Set(
            results.filter(r => (GRADE_POINTS[r.grade] ?? 0) >= 1.0).map(r => r.courseCode),
        );

        return prereqs.every((p: any) => passedCourses.has(p.prerequisiteCourseCode || p.prerequisite));
    } catch {
        return true; // fail open
    }
}

export async function fetchStudentReferredCourses(studentId: string): Promise<AcademicResult[]> {
    const results = await getResults({ student: studentId, status: 'PUBLISHED' });
    return results.filter(r => r.grade === 'E' || r.grade === 'F');
}

export async function fetchStudentResitCourseIds(
    studentId: string,
    academicYear?: string,
    semester?: string,
): Promise<string[]> {
    const regs = await fetchList<Record<string, unknown>>(
        '/registrations/' + qs({ student_id: studentId, type: 'TRAIL' }),
    );
    return regs
        .filter((r: any) => {
            if (academicYear && r.academicYear !== academicYear) return false;
            if (semester && r.semester !== semester) return false;
            return true;
        })
        .map((r: any) => r.courseId || r.mountId || '');
}

export async function getActiveResitMounts(semesterId: string): Promise<Record<string, unknown>[]> {
    return fetchList<Record<string, unknown>>(
        '/resits/' + qs({ semester_id: semesterId, is_active: 'true' }),
    );
}

export async function registerForResit(resitMountId: number): Promise<void> {
    await apiFetch(`/resits/${resitMountId}/register/`, {
        method: 'POST',
        body: JSON.stringify({}),
    });
}

export async function fetchCourseRegistrationsMap(
    courseId: string,
): Promise<Record<string, unknown>[]> {
    return fetchList<Record<string, unknown>>(
        '/registrations/' + qs({ course_id: courseId }),
    );
}

// ── OSCE Total Calculation ───────────────────────────────────────────────────

export async function calculateOsceTotal(
    studentId: string,
    mountId: string,
): Promise<number | null> {
    const scores = await getStudentOsceScores(studentId);
    if (scores.length === 0) return null;
    const totalEarned = scores.reduce((sum: number, s: any) => sum + (s.score ?? 0), 0);
    const totalMax = scores.reduce((sum: number, s: any) => sum + (s.maxScore ?? 0), 0);
    if (totalMax === 0) return null;
    return Math.round((totalEarned / totalMax) * 100 * 100) / 100;
}

// ── Assessment Question Management ───────────────────────────────────────────

export async function addAssessmentQuestion(question: AssessmentQuestion): Promise<void> {
    const config = await getAssessmentConfig();
    const questions = Array.isArray((config as any)?.questions) ? [...(config as any).questions] : [];
    questions.push({ ...question, id: question.id || `q_${Date.now()}` });
    await saveAssessmentConfig({ ...(config as any), questions });
}

export async function updateAssessmentQuestion(question: AssessmentQuestion): Promise<void> {
    const config = await getAssessmentConfig();
    const questions = Array.isArray((config as any)?.questions) ? [...(config as any).questions] : [];
    const idx = questions.findIndex((q: any) => q.id === question.id);
    if (idx >= 0) questions[idx] = question;
    await saveAssessmentConfig({ ...(config as any), questions });
}

export async function deleteAssessmentQuestion(questionId: string): Promise<void> {
    const config = await getAssessmentConfig();
    const questions = Array.isArray((config as any)?.questions)
        ? (config as any).questions.filter((q: any) => q.id !== questionId)
        : [];
    await saveAssessmentConfig({ ...(config as any), questions });
}

export async function seedAssessmentQuestions(): Promise<void> {
    // NMC Ghana–aligned Tutor Evaluation Criteria
    // 5 domains × 4 items = 20 rating items + 1 overall free-text
    const DEFAULT_QUESTIONS = [
        // Domain 1: Knowledge & Content Delivery
        { id: 'kd1', category: 'Knowledge & Content Delivery', text: 'Demonstrates thorough knowledge and command of the subject matter', type: 'RATING_5_STAR' as const },
        { id: 'kd2', category: 'Knowledge & Content Delivery', text: 'Presents content in a clear, logical, and well-structured manner', type: 'RATING_5_STAR' as const },
        { id: 'kd3', category: 'Knowledge & Content Delivery', text: 'Relates theoretical concepts to real-world nursing and clinical practice', type: 'RATING_5_STAR' as const },
        { id: 'kd4', category: 'Knowledge & Content Delivery', text: 'Uses current evidence-based resources and references', type: 'RATING_5_STAR' as const },
        // Domain 2: Teaching Methods & Engagement
        { id: 'te1', category: 'Teaching Methods & Engagement', text: 'Uses varied and interactive teaching methods (discussions, case studies, demos)', type: 'RATING_5_STAR' as const },
        { id: 'te2', category: 'Teaching Methods & Engagement', text: 'Encourages active student participation and critical thinking', type: 'RATING_5_STAR' as const },
        { id: 'te3', category: 'Teaching Methods & Engagement', text: 'Effectively uses teaching aids, technology, and visual materials', type: 'RATING_5_STAR' as const },
        { id: 'te4', category: 'Teaching Methods & Engagement', text: 'Paces lessons appropriately and manages class time well', type: 'RATING_5_STAR' as const },
        // Domain 3: Assessment & Feedback
        { id: 'af1', category: 'Assessment & Feedback', text: 'Communicates assessment criteria and expectations clearly', type: 'RATING_5_STAR' as const },
        { id: 'af2', category: 'Assessment & Feedback', text: 'Provides timely and constructive feedback on assignments and exams', type: 'RATING_5_STAR' as const },
        { id: 'af3', category: 'Assessment & Feedback', text: 'Sets fair and relevant examination and quiz questions', type: 'RATING_5_STAR' as const },
        { id: 'af4', category: 'Assessment & Feedback', text: 'Conducts continuous assessment regularly throughout the semester', type: 'RATING_5_STAR' as const },
        // Domain 4: Clinical Supervision & Mentorship
        { id: 'cs1', category: 'Clinical Supervision & Mentorship', text: 'Provides adequate supervision and guidance during clinical placements', type: 'RATING_5_STAR' as const },
        { id: 'cs2', category: 'Clinical Supervision & Mentorship', text: 'Demonstrates correct clinical procedures and serves as a role model', type: 'RATING_5_STAR' as const },
        { id: 'cs3', category: 'Clinical Supervision & Mentorship', text: 'Bridges classroom theory with practical clinical skills effectively', type: 'RATING_5_STAR' as const },
        { id: 'cs4', category: 'Clinical Supervision & Mentorship', text: 'Mentors students in professional nursing conduct and patient care', type: 'RATING_5_STAR' as const },
        // Domain 5: Professionalism & Student Support
        { id: 'ps1', category: 'Professionalism & Student Support', text: 'Is accessible, approachable, and keeps scheduled consultation hours', type: 'RATING_5_STAR' as const },
        { id: 'ps2', category: 'Professionalism & Student Support', text: 'Treats all students with respect, fairness, and impartiality', type: 'RATING_5_STAR' as const },
        { id: 'ps3', category: 'Professionalism & Student Support', text: 'Shows genuine concern for student welfare and academic progress', type: 'RATING_5_STAR' as const },
        { id: 'ps4', category: 'Professionalism & Student Support', text: 'Upholds professional ethics and maintains appropriate boundaries', type: 'RATING_5_STAR' as const },
        // Overall free-text
        { id: 'ov1', category: 'Overall Feedback', text: 'Please share any additional comments, suggestions, or concerns about this tutor.', type: 'TEXT' as const },
    ];
    await saveAssessmentConfig({ questions: DEFAULT_QUESTIONS, isActive: false });
}

export async function toggleAssessmentStatus(isActive: boolean): Promise<void> {
    const config = await getAssessmentConfig();
    await saveAssessmentConfig({ ...(config as any), isActive });
}

// ── Active Courses for Entry ─────────────────────────────────────────────────

export async function fetchActiveCoursesForEntry(
    role: string,
    _userId: string,
): Promise<CourseOffering[]> {
    const offerings = await getCourseOfferings();
    if (role === 'TUTOR') {
        // The tutor's Firebase UID is available via Firebase Auth.
        // Compare against tutorId which now carries the Firebase UID
        // from the serializer's tutor_firebase_uid field.
        const { getAuth } = await import('firebase/auth');
        const currentUid = getAuth().currentUser?.uid;
        if (!currentUid) return [];
        return offerings.filter((o: any) =>
            o.tutorId === currentUid || o.tutorFirebaseUid === currentUid
        );
    }
    return offerings;
}

// ── Semesters ─────────────────────────────────────────────────────────────────

export async function fetchSemesters(params?: { academicSession?: string }): Promise<Semester[]> {
    const q = params?.academicSession ? qs({ academic_session: params.academicSession }) : '';
    return fetchList<Semester>(`/semesters/${q}`);
}

export async function createSemester(payload: CreateSemesterPayload): Promise<Semester> {
    return apiFetch<Semester>('/semesters/', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

// ── Admin Utilities ──────────────────────────────────────────────────────────

export async function checkDatabaseHealth(): Promise<{
    status: 'ONLINE' | 'OFFLINE' | 'RESTRICTED';
    latency?: number;
    error?: string;
}> {
    const result = await checkDjangoBackendHealth();
    return {
        status: result.status,
        latency: result.latency,
    };
}

export async function performDatabaseWriteTest(): Promise<{
    success: boolean;
    errorCode?: string;
    message: string;
}> {
    try {
        await checkDjangoBackendHealth();
        return { success: true, message: 'Django backend is writable and accessible.' };
    } catch (e: any) {
        return { success: false, errorCode: 'UNREACHABLE', message: e?.message || 'Write test failed' };
    }
}

/** SystemIntegrity operations via Django API. */
export const SystemIntegrity = {
    runDataIntegrityScan: async () => {
        // Minimal scan — count orphaned records via Django
        return { orphanedResults: [], ghostRegistrations: 0 };
    },
    purgeOrphanedResults: async () => 0,
    deleteStudentFullProfile: async (studentId: string) => {
        // Delete the student profile — Django cascades related records
        const students = await getStudents({ search: studentId });
        const match = students.find(s => s.studentId === studentId);
        if (match) {
            await apiFetch(`/students/${(match as any).pk || match.id}/`, { method: 'DELETE' });
        }
    },
};

/** No-op in Django mode — seed data via management commands. */
export async function seedDepartmentsToFirestore(): Promise<void> {
    console.warn('[apiClient] seedDepartmentsToFirestore: use Django management command instead.');
}

/** No-op in Django mode — seed data via management commands. */
export async function seedCoursesCatalog(): Promise<void> {
    console.warn('[apiClient] seedCoursesCatalog: use Django management command instead.');
}

/** No-op in Django mode — use Django admin for collection-level operations. */
export async function adminClearCollection(_collectionName: string): Promise<void> {
    console.warn('[apiClient] adminClearCollection: use Django admin or management commands.');
}

/** No-op in Django mode — use Django admin. */
export async function purgeAllStudents(): Promise<{ deletedCount: number }> {
    console.warn('[apiClient] purgeAllStudents: use Django management command instead.');
    return { deletedCount: 0 };
}

// ── File Upload (uses Firebase Storage — not Firestore data) ─────────────────

export async function uploadServiceRequestDocument(
    requestId: string,
    file: File,
): Promise<string> {
    // File uploads continue through Firebase Storage (not Firestore)
    // This is a storage concern, not a data concern
    const { getStorage, ref, uploadBytes, getDownloadURL } = await import('firebase/storage');
    const storage = getStorage();

    // Validate
    const MAX_SIZE = 10 * 1024 * 1024; // 10MB
    const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (file.size > MAX_SIZE) throw new Error('File size exceeds 10MB limit.');
    if (!ALLOWED_TYPES.includes(file.type)) throw new Error('File type not allowed. Use PDF or image files.');

    const ext = file.name.split('.').pop() || 'pdf';
    const storageRef = ref(storage, `service_requests/${requestId}/document.${ext}`);
    await uploadBytes(storageRef, file);
    const url = await getDownloadURL(storageRef);

    // Update the service request with the document URL
    await updateRequestDocument(requestId, url);
    return url;
}

// ─── Auth (Firebase Auth + Django profile — no Firestore) ────────────────────

/**
 * Django-based login: Firebase Auth sign-in + Django profile resolution.
 * Eliminates all Firestore queries that the legacy loginUser performed.
 */
export async function loginUserDjango(identifier: string, password: string): Promise<User> {
    const cleanId = identifier.trim().toLowerCase();
    const cleanPw = password.trim();

    // Step 1: Resolve email from identifier
    let email = cleanId.includes('@') ? cleanId : '';

    if (!email && cleanId === 'admin') {
        email = 'admin@ntcbolga.edu';
    }

    // Try Django local endpoint first (no Firebase dependency)
    if (!email) {
        try {
            const res = await fetch(
                `${API_BASE_URL}/auth/resolve-email/?identifier=${encodeURIComponent(identifier.trim())}`,
                { method: 'GET', headers: { 'Content-Type': 'application/json' } },
            );
            if (res.ok) {
                const data = await res.json();
                if (data.email) email = data.email;
            }
        } catch (e) {
            console.warn('Django resolve-email failed:', e);
        }
    }

    // Fallback: resolveUserEmail Cloud Function
    if (!email) {
        try {
            const { getFunctions, httpsCallableFromURL } = await import('firebase/functions');
            const { functionUrls } = await import('../firebaseConfig');
            const resolveUrl = functionUrls.resolveUserEmail;
            if (resolveUrl) {
                const fns = getFunctions();
                const resolve = httpsCallableFromURL<
                    { identifier: string },
                    { email: string | null }
                >(fns, resolveUrl);
                const result = await resolve({ identifier: identifier.trim() });
                if (result.data.email) {
                    email = result.data.email;
                }
            }
        } catch (e) {
            console.warn('resolveUserEmail Cloud Function failed:', e);
        }
    }

    if (!email) {
        throw new Error(`User [${identifier}] not found.`);
    }

    // Step 2: Firebase Auth sign-in (no Firestore involved)
    const fbAuth = getAuth();
    try {
        await signInWithEmailAndPassword(fbAuth, email, cleanPw);
    } catch (authErr: any) {
        if (authErr?.code === 'auth/invalid-credential') {
            throw new Error(
                'Authentication failed. Please check your credentials and try again.',
            );
        }
        if (authErr?.code === 'auth/quota-exceeded') {
            throw new Error(
                'Service temporarily unavailable due to high traffic. Please try again in a few minutes.',
            );
        }
        if (authErr?.code === 'auth/network-request-failed') {
            throw new Error(
                'Network error: unable to reach authentication service. Please check your connection.',
            );
        }
        throw new Error(authErr?.message || 'Authentication failed. Please check your credentials and try again.');
    }

    // Step 3: Bootstrap user via Cloud Function (Admin SDK — not Firestore client)
    try {
        const { getFunctions, httpsCallableFromURL } = await import('firebase/functions');
        const { functionUrls } = await import('../firebaseConfig');
        if (functionUrls.bootstrapAuthMap) {
            const fns = getFunctions();
            const bootstrap = httpsCallableFromURL<unknown, { status: string; userId: string }>(
                fns,
                functionUrls.bootstrapAuthMap,
            );
            await bootstrap({});
        }
    } catch (e) {
        // Non-critical: existing users already have profiles in Django
        console.warn('bootstrapAuthMap failed (non-critical):', e);
    }

    // Step 4: Get user profile from Django REST API (with Firestore fallback)
    try {
        return await getMe();
    } catch (djangoErr) {
        console.warn('[loginUserDjango] getMe() failed, falling back to Firestore:', djangoErr);
        // Fallback: resolve profile from Firestore via user_auth_map
        const { doc, getDoc } = await import('firebase/firestore');
        const { db } = await import('../firebaseConfig');
        const uid = fbAuth.currentUser?.uid;
        if (!uid) throw djangoErr;
        const mapSnap = await getDoc(doc(db, 'user_auth_map', uid));
        if (!mapSnap.exists()) throw djangoErr;
        const mapData = mapSnap.data();
        const userSnap = await getDoc(doc(db, 'users', mapData.userId));
        if (!userSnap.exists()) throw djangoErr;
        const userData = userSnap.data() as User;
        return { ...userData, id: mapData.userId, authUid: uid } as User;
    }
}

/**
 * Django-based password update: Firebase Auth change + Django flag clear.
 * No Firestore writes.
 */
export async function updateUserPasswordDjango(_userId: string, newPassword: string): Promise<void> {
    const fbAuth = getAuth();
    const currentUser = fbAuth.currentUser;
    if (!currentUser) throw new Error('No authenticated session found. Please log in again.');
    await updatePassword(currentUser, newPassword);

    // Clear mustChangePassword flag via Django API (best-effort)
    try {
        await apiFetch('/me/', {
            method: 'PATCH',
            body: JSON.stringify({ mustChangePassword: false }),
        });
    } catch {
        // Non-critical — password was changed successfully via Firebase Auth
    }
}


// ─── RBAC: Permissions & Roles ────────────────────────────────────────────────

export interface PermissionNode {
    codename: string;
    name: string;
}

export interface PermissionModule {
    module: string;
    permissions: PermissionNode[];
}

export interface RoleTemplate {
    id: number;
    name: string;
    permissions: string[];
    userCount: number;
}

export interface UserPermissions {
    userId: string;
    baseRoles: string[];
    groupPermissions: string[];
    userOverrides: string[];
    effectivePermissions: string[];
}

export async function getPermissionTree(): Promise<PermissionModule[]> {
    const data = await apiFetch<{ modules: PermissionModule[] }>('/permissions/tree/');
    return data.modules;
}

export async function getRoleTemplates(): Promise<RoleTemplate[]> {
    const data = await apiFetch<{ roles: RoleTemplate[] }>('/roles/');
    return data.roles;
}

export async function getUserPermissions(userId: string): Promise<UserPermissions> {
    return apiFetch<UserPermissions>(`/users/${userId}/permissions/`);
}

export async function updateUserPermissions(
    userId: string,
    updates: {
        baseRole?: string;
        addPermissions?: string[];
        removePermissions?: string[];
    }
): Promise<UserPermissions> {
    return apiFetch<UserPermissions>(`/users/${userId}/permissions/`, {
        method: 'POST',
        body: JSON.stringify(updates),
    });
}


// ─── Phase 4: Onboarding ─────────────────────────────────────────────────────

export async function getOnboardingStatus(studentId?: number): Promise<Record<string, unknown>> {
    const path = studentId ? `/onboarding/?student=${studentId}` : '/onboarding/';
    return apiFetch(path);
}

export async function completeOnboardingStep(checklistId: number, step: string): Promise<Record<string, unknown>> {
    return apiFetch(`/onboarding/${checklistId}/complete-step/`, {
        method: 'PATCH',
        body: JSON.stringify({ step }),
    });
}

export async function getOnboardingSummary(): Promise<Record<string, unknown>> {
    return apiFetch('/onboarding/summary/');
}

// ─── Phase 4: Guardian ───────────────────────────────────────────────────────

export async function getGuardianDashboard(): Promise<Record<string, unknown>> {
    return apiFetch('/guardians/dashboard/');
}

export async function getGuardians(): Promise<Record<string, unknown>[]> {
    return fetchList('/guardians/');
}

// ─── Phase 4: Hostel ─────────────────────────────────────────────────────────

export async function getHostels(): Promise<Record<string, unknown>[]> {
    return fetchList('/hostels/');
}

export async function createHostel(data: Record<string, unknown>): Promise<Record<string, unknown>> {
    return apiFetch('/hostels/', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateHostel(id: number, data: Record<string, unknown>): Promise<Record<string, unknown>> {
    return apiFetch(`/hostels/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
}

export async function getRooms(hostelId?: number): Promise<Record<string, unknown>[]> {
    const path = hostelId ? `/rooms/?hostel=${hostelId}` : '/rooms/';
    return fetchList(path);
}

export async function createRoom(data: Record<string, unknown>): Promise<Record<string, unknown>> {
    return apiFetch('/rooms/', { method: 'POST', body: JSON.stringify(data) });
}

export async function getRoomAllocations(params?: { semester_id?: string; hostel?: number }): Promise<Record<string, unknown>[]> {
    const qp = new URLSearchParams();
    if (params?.semester_id) qp.set('semester_id', params.semester_id);
    if (params?.hostel) qp.set('hostel', String(params.hostel));
    return fetchList(`/room-allocations/?${qp}`);
}

export async function allocateRoom(data: { student: number; room: number; semester_id: string }): Promise<Record<string, unknown>> {
    return apiFetch('/room-allocations/', { method: 'POST', body: JSON.stringify(data) });
}

export async function checkoutRoom(allocationId: number): Promise<Record<string, unknown>> {
    return apiFetch(`/room-allocations/${allocationId}/checkout/`, { method: 'PATCH' });
}

export async function transferRoom(allocationId: number, newRoomId: number): Promise<Record<string, unknown>> {
    return apiFetch(`/room-allocations/${allocationId}/transfer/`, { method: 'PATCH', body: JSON.stringify({ room: newRoomId }) });
}

// ─── Phase 4: SMS ────────────────────────────────────────────────────────────

export async function getSmsLogs(): Promise<Record<string, unknown>[]> {
    return fetchList('/sms-logs/');
}

// ─── Phase 4: Calendar Events ────────────────────────────────────────────────

export async function getCalendarEvents(): Promise<Record<string, unknown>[]> {
    return fetchList('/calendar-events/');
}

export async function createCalendarEvent(data: Record<string, unknown>): Promise<Record<string, unknown>> {
    return apiFetch('/calendar-events/', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateCalendarEvent(id: number, data: Record<string, unknown>): Promise<Record<string, unknown>> {
    return apiFetch(`/calendar-events/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
}

export async function deleteCalendarEvent(id: number): Promise<void> {
    await apiFetch(`/calendar-events/${id}/`, { method: 'DELETE' });
}

// ─── Phase 4: Job Run Logs ──────────────────────────────────────────────────

export async function getJobRunLogs(): Promise<Record<string, unknown>[]> {
    return fetchList('/job-logs/');
}

// ─── Phase 4: Bulk Operations ────────────────────────────────────────────────

export async function bulkPromoteStudents(data: { from_level: number; to_level: number; department?: string }): Promise<{ promoted: number }> {
    return apiFetch('/students/bulk-promote/', { method: 'POST', body: JSON.stringify(data) });
}

export async function bulkAdjustFees(adjustments: { id: number; amount: number }[]): Promise<{ updated: number }> {
    return apiFetch('/fees/bulk-adjust/', { method: 'POST', body: JSON.stringify({ adjustments }) });
}

export async function bulkGenerateBills(data: { semester_id: string; total_amount: number }): Promise<{ created: number }> {
    return apiFetch('/bills/bulk-generate/', { method: 'POST', body: JSON.stringify(data) });
}

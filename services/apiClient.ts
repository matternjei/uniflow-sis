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

import { getAuth } from 'firebase/auth';
import type {
    Student,
    AcademicResult,
    CourseOffering,
    PaymentRecord,
    FeeItem,
    StudentBill,
    ClinicalPosting,
    ClinicalAttendance,
    ResultStatus,
} from '../types';

// ─── Config ───────────────────────────────────────────────────────────────────

const API_BASE_URL: string =
    (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://localhost:8000/api/v1';

/** When true, all data calls in this module route through the Django REST API. */
export const USE_DJANGO_BACKEND: boolean =
    (import.meta.env.VITE_USE_DJANGO_BACKEND as string | undefined)?.toLowerCase() === 'true';

// ─── Core fetch helper ────────────────────────────────────────────────────────

/**
 * Retrieve a fresh Firebase ID token for the currently signed-in user.
 * Throws if no user is authenticated.
 */
async function _getIdToken(): Promise<string> {
    const user = getAuth().currentUser;
    if (!user) {
        throw new Error('Not authenticated: no Firebase user is signed in.');
    }
    // forceRefresh=true ensures the token is not stale
    return user.getIdToken(true);
}

/**
 * Core fetch wrapper.
 *
 * - Injects Authorization: Bearer <firebase_id_token> on every request.
 * - Throws a descriptive ApiError on HTTP 4xx/5xx responses.
 * - Does NOT fall back to Firebase on failure (intentional).
 */
async function apiFetch<T>(
    path: string,
    options: RequestInit = {},
): Promise<T> {
    const token = await _getIdToken();

    const url = `${API_BASE_URL}${path}`;
    const headers: HeadersInit = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        ...((options.headers as Record<string, string>) ?? {}),
    };

    let response: Response;
    try {
        response = await fetch(url, { ...options, headers });
    } catch (networkError: unknown) {
        const msg =
            networkError instanceof Error ? networkError.message : String(networkError);
        console.warn(
            `[apiClient] Network error reaching Django backend (${url}): ${msg}. ` +
                'The request has NOT been retried via Firebase to avoid data inconsistency.',
        );
        throw new ApiError(0, `Network error: ${msg}`);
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

    return response.json() as Promise<T>;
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

interface PaginatedResponse<T> {
    count: number;
    next: string | null;
    previous: string | null;
    results: T[];
}

/** Unwrap DRF paginated response into a plain array. */
async function fetchList<T>(path: string): Promise<T[]> {
    const data = await apiFetch<PaginatedResponse<T> | T[]>(path);
    if (Array.isArray(data)) return data;
    return (data as PaginatedResponse<T>).results;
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

/** Mirrors firebaseService.fetchAllStudents / getAllStudents */
export async function getStudents(params?: {
    search?: string;
    ordering?: string;
}): Promise<Student[]> {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.ordering) qs.set('ordering', params.ordering);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return fetchList<Student>(`/students/${query}`);
}

/** Mirrors firebaseService.getStudentById */
export async function getStudentById(id: string | number): Promise<Student> {
    return apiFetch<Student>(`/students/${id}/`);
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
    return fetchList<CourseOffering>(`/courses/${query}`);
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
    return fetchList<CourseOffering>(`/course-offerings/${query}`);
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
}): Promise<AcademicResult[]> {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status as string);
    if (params?.semester_id) qs.set('semester_id', params.semester_id);
    if (params?.search) qs.set('search', params.search);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return fetchList<AcademicResult>(`/results/${query}`);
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
    student: number;
    student_bill?: number;
    amount: number;
    reference: string;
    description: string;
    channel: 'CASH' | 'BANK_TRANSFER' | 'MOBILE_MONEY' | 'PAYSTACK';
    semester_id?: string;
}): Promise<PaymentRecord> {
    return apiFetch<PaymentRecord>('/payments/', {
        method: 'POST',
        body: JSON.stringify(data),
    });
}

// ─── Resits ───────────────────────────────────────────────────────────────────

export interface ResitMount {
    id: number;
    course_code: string;
    course_title: string;
    semester_id: string;
    date: string;
    venue: string;
    mounted_by: number | null;
    mounted_by_name: string | null;
    is_active: boolean;
    created_at: string;
}

/** Mirrors firebaseService — no direct equivalent; new Django-only endpoint */
export async function getResitMounts(activeOnly = false): Promise<ResitMount[]> {
    const query = activeOnly ? '?is_active=true' : '';
    return fetchList<ResitMount>(`/resits/${query}`);
}

/** Mount a new resit session (Admin/HOD only). */
export async function mountResit(data: {
    course_code: string;
    course_title: string;
    semester_id: string;
    date: string;
    venue: string;
    original_mount_id?: string;
}): Promise<ResitMount> {
    return apiFetch<ResitMount>('/resits/', {
        method: 'POST',
        body: JSON.stringify(data),
    });
}

/**
 * Register the signed-in student for a resit.
 * Backend validates that the student has a published failing result.
 */
export async function registerForResit(resitMountId: number): Promise<{ id: number }> {
    return apiFetch<{ id: number }>(`/resits/${resitMountId}/register/`, {
        method: 'POST',
        body: JSON.stringify({}),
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
    return fetchList<ClinicalPosting>(`/clinical/postings/${query}`);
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
    posting: number;
    student: number;
    date: string;          // ISO date string, e.g. '2025-09-01'
    status: 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';
    notes?: string;
}): Promise<ClinicalAttendance> {
    return apiFetch<ClinicalAttendance>('/clinical/attendance/', {
        method: 'POST',
        body: JSON.stringify(data),
    });
}

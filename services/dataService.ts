/**
 * UniFlow SIS — Data Service Barrel
 *
 * Central switch between Firebase Firestore (firebaseService.ts) and the Django
 * REST API (apiClient.ts).  Set VITE_USE_DJANGO_BACKEND=true in .env.local to
 * activate Django mode; the default is Firebase (false).
 *
 * ┌─────────────────────────────────────────────────────────────┐
 * │  VITE_USE_DJANGO_BACKEND=false  →  all calls → Firebase     │
 * │  VITE_USE_DJANGO_BACKEND=true   →  all calls → Django API   │
 * └─────────────────────────────────────────────────────────────┘
 *
 * Usage in components (gradual migration path):
 *   // Instead of:
 *   import { fetchStudents } from '../services/firebaseService';
 *   // Use:
 *   import { getStudents } from '../services/dataService';
 *
 * Functions covered here correspond 1:1 with the Django REST endpoints.
 * All other Firebase functions (not yet migrated) should still be imported
 * directly from firebaseService.ts — this barrel does not break them.
 *
 * Error contract when VITE_USE_DJANGO_BACKEND=true:
 *   Network errors and HTTP 503 throw ApiError with isNetworkError=true.
 *   The caller MUST surface this to the user (e.g., via ApiErrorBanner).
 *   There is NO silent fallback to Firebase.
 */

import type {
    Student,
    AcademicResult,
    CourseOffering,
    FeeItem,
    StudentBill,
    PaymentRecord,
    ClinicalPosting,
    ClinicalAttendance,
    ResultStatus,
} from '../types';

// Re-export toggle flag and error class for caller convenience
export { USE_DJANGO_BACKEND } from './apiClient';
export { ApiError } from './apiClient';
export type { BackendHealthResult } from './apiClient';
export { checkDjangoBackendHealth } from './apiClient';

import { USE_DJANGO_BACKEND } from './apiClient';
import * as django from './apiClient';
import {
    fetchStudents,
    fetchCourses,
    fetchMountedCourses,
    fetchStudentResults,
    fetchClinicalPostings,
    fetchStudentPayments,
} from './firebaseService';


// ─── Students ─────────────────────────────────────────────────────────────────

/**
 * Fetch a list of students.
 * Firebase mode: returns all students (fetchStudents).
 * Django mode:   supports optional search/ordering query params.
 */
export const getStudents: (params?: { search?: string; ordering?: string }) => Promise<Student[]> =
    USE_DJANGO_BACKEND
        ? django.getStudents
        : async (params?: { search?: string }) => {
              const all = await fetchStudents();
              if (!params?.search) return all;
              const q = params.search.toLowerCase();
              return all.filter(
                  (s) =>
                      s.name?.toLowerCase().includes(q) ||
                      s.email?.toLowerCase().includes(q) ||
                      s.studentId?.toLowerCase().includes(q),
              );
          };

/**
 * Fetch a single student by internal DB id (Django) or firebase UID (Firebase).
 */
export const getStudentById: (id: string | number) => Promise<Student> =
    USE_DJANGO_BACKEND
        ? django.getStudentById
        : async (id: string | number) => {
              const all = await fetchStudents();
              const match = all.find(
                  (s) => String(s.id) === String(id) || s.studentId === String(id),
              );
              if (!match) throw new Error(`Student ${id} not found`);
              return match;
          };

/**
 * Update a student record.
 */
export const updateStudent: (id: string | number, data: Partial<Student>) => Promise<Student> =
    USE_DJANGO_BACKEND
        ? django.updateStudent
        : async (_id, _data) => {
              throw new Error('updateStudent is only available in Django mode.');
          };


// ─── Courses ──────────────────────────────────────────────────────────────────

/**
 * Fetch the course catalog.
 * Firebase mode: fetchCourses() returns CourseOffering[] (mounted courses).
 * Django mode:   getCourses() returns from /api/courses/ endpoint.
 */
export const getCourses: (search?: string) => Promise<CourseOffering[]> =
    USE_DJANGO_BACKEND
        ? django.getCourses
        : async (_search?: string) => fetchCourses();

/**
 * Fetch mounted course offerings for a specific semester/year.
 * Firebase mode: wraps fetchMountedCourses().raw array.
 * Django mode:   GET /api/course-offerings/ with optional query params.
 */
export const getCourseOfferings: (params?: {
    semester?: string;
    year?: number;
}) => Promise<CourseOffering[]> =
    USE_DJANGO_BACKEND
        ? django.getCourseOfferings
        : async (_params?: { semester?: string; year?: number }) => {
              const { raw } = await fetchMountedCourses();
              return raw as unknown as CourseOffering[];
          };

/**
 * Register a student for a course (Django: enforces fee-cleared gate atomically).
 * Firebase mode: delegates to firebaseService.saveStudentRegistrations.
 *                NOTE — fee check is NOT enforced in Firebase mode.
 */
export const registerCourse: (payload: {
    student: number;
    offering: number;
    registration_type?: 'REGULAR' | 'TRAIL';
    semester_id?: string;
}) => Promise<{ id: number }> =
    USE_DJANGO_BACKEND
        ? django.registerCourse
        : async (_payload) => {
              throw new Error(
                  'registerCourse via dataService is only available in Django mode. ' +
                      'Use saveStudentRegistrations from firebaseService for Firebase.',
              );
          };


// ─── Academic Results ─────────────────────────────────────────────────────────

/**
 * Fetch academic results.
 * Firebase mode: wraps fetchStudentResults for the authenticated student.
 *                Staff-facing multi-student queries are not proxied here —
 *                import fetchPendingResults / fetchCourseResults from firebaseService.
 * Django mode:   GET /api/results/ with optional status/semester_id filter.
 */
export const getResults: (params?: {
    status?: ResultStatus | string;
    semester_id?: string;
    search?: string;
    studentId?: string;
}) => Promise<AcademicResult[]> =
    USE_DJANGO_BACKEND
        ? django.getResults
        : async (params?: { studentId?: string }) => {
              if (!params?.studentId) return [];
              return fetchStudentResults(params.studentId);
          };

/**
 * Submit a new academic result (Django mode only).
 * Firebase mode: use updateResult / bulkUploadResults from firebaseService.
 */
export const submitResult: (data: Partial<AcademicResult>) => Promise<AcademicResult> =
    USE_DJANGO_BACKEND
        ? django.submitResult
        : async (_data) => {
              throw new Error(
                  'submitResult via dataService is only available in Django mode. ' +
                      'Use updateResult / bulkUploadResults from firebaseService.',
              );
          };

/**
 * Update an existing result.
 */
export const updateResult: (
    id: string | number,
    data: Partial<AcademicResult>,
) => Promise<AcademicResult> =
    USE_DJANGO_BACKEND
        ? django.updateResult
        : async (_id, _data) => {
              throw new Error('updateResult via dataService is only available in Django mode.');
          };


// ─── Fees ─────────────────────────────────────────────────────────────────────

/**
 * Fetch fee catalogue items.
 * Firebase mode: reads fee_items collection (no direct wrapper in firebaseService —
 *                import from firebaseService directly until migrated).
 */
export const getFeeItems: (semesterId?: string) => Promise<FeeItem[]> =
    USE_DJANGO_BACKEND
        ? django.getFeeItems
        : async (_semesterId?: string) => {
              // Fee items are not yet wrapped in a standalone firebaseService function.
              // Import getFeeItems directly from firebaseService for Firebase mode.
              throw new Error(
                  'getFeeItems via dataService in Firebase mode: ' +
                      'import getFeeItems directly from firebaseService.',
              );
          };

/**
 * Fetch student bills.
 */
export const getStudentBills: (studentId?: number) => Promise<StudentBill[]> =
    USE_DJANGO_BACKEND
        ? django.getStudentBills
        : async (_studentId?: number) => {
              throw new Error(
                  'getStudentBills via dataService in Firebase mode: ' +
                      'import getStudentBills directly from firebaseService.',
              );
          };


// ─── Payments ─────────────────────────────────────────────────────────────────

/**
 * Fetch payment records.
 * Firebase mode: wraps fetchStudentPayments(studentId).
 */
export const getPayments: (studentId?: number | string) => Promise<PaymentRecord[]> =
    USE_DJANGO_BACKEND
        ? (id?: number) => django.getPayments(id)
        : async (studentId?: number | string) => {
              if (!studentId) return [];
              return fetchStudentPayments(String(studentId)) as Promise<PaymentRecord[]>;
          };

/**
 * Record a manual payment (Django mode only).
 * Firebase mode: use recordPayment from firebaseService.
 */
export const recordPayment: (data: {
    student: number;
    student_bill?: number;
    amount: number;
    reference: string;
    description: string;
    channel: 'CASH' | 'BANK_TRANSFER' | 'MOBILE_MONEY' | 'PAYSTACK';
    semester_id?: string;
}) => Promise<PaymentRecord> =
    USE_DJANGO_BACKEND
        ? django.recordPayment
        : async (_data) => {
              throw new Error(
                  'recordPayment via dataService is only available in Django mode. ' +
                      'Use recordPayment from firebaseService for Firebase.',
              );
          };


// ─── Resits ───────────────────────────────────────────────────────────────────

/** Resit endpoints are Django-only (no Firestore equivalent). */
export const getResitMounts = django.getResitMounts;
export const mountResit = django.mountResit;
export const registerForResit = django.registerForResit;


// ─── Clinical ─────────────────────────────────────────────────────────────────

/**
 * Fetch clinical postings.
 * Firebase mode: wraps fetchClinicalPostings().
 */
export const getClinicalPostings: (params?: {
    search?: string;
    status?: string;
}) => Promise<ClinicalPosting[]> =
    USE_DJANGO_BACKEND
        ? django.getClinicalPostings
        : async (_params?: { search?: string; status?: string }) =>
              fetchClinicalPostings() as Promise<ClinicalPosting[]>;

/**
 * Fetch clinical attendance records.
 * Firebase mode: clinical attendance from firebaseService is not directly
 *                wrapped here — import getClinicalAttendance from firebaseService.
 */
export const getClinicalAttendance: (params?: {
    posting?: number;
    student?: number;
}) => Promise<ClinicalAttendance[]> =
    USE_DJANGO_BACKEND
        ? django.getClinicalAttendance
        : async (_params?) => {
              throw new Error(
                  'getClinicalAttendance via dataService in Firebase mode: ' +
                      'import getClinicalAttendance directly from firebaseService.',
              );
          };

/**
 * Record clinical attendance (staff/tutor only).
 */
export const recordClinicalAttendance: (data: {
    posting: number;
    student: number;
    date: string;
    status: 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';
    notes?: string;
}) => Promise<ClinicalAttendance> =
    USE_DJANGO_BACKEND
        ? django.recordClinicalAttendance
        : async (_data) => {
              throw new Error(
                  'recordClinicalAttendance via dataService is only available in Django mode.',
              );
          };

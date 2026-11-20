/**
 * resultService.ts — decomposed from services/apiClient.ts (Rule 2).
 * All function bodies copied verbatim; imports rewired to ./_shared.
 */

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
import { GRADE_POINTS, apiFetch, fetchList, mapResult, qs } from './_shared';

export async function getResults(params?: {
    status?: ResultStatus | string;
    semester_id?: string;
    search?: string;
    student?: string | number;
    course_code?: string;
    mount_id?: string | number;
    mountId?: string | number;
}): Promise<AcademicResult[]> {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status as string);
    if (params?.semester_id) qs.set('semester_id', params.semester_id);
    if (params?.search) qs.set('search', params.search);
    if (params?.student != null) qs.set('student', String(params.student));
    if (params?.course_code) qs.set('course_code', params.course_code);
    if (params?.mount_id != null) qs.set('mount_id', String(params.mount_id));
    if (params?.mountId != null) qs.set('mount_id', String(params.mountId));
    const query = qs.toString() ? `?${qs.toString()}` : '';
    const raw = await fetchList<Record<string, unknown>>(`/results/${query}`);
    return raw.map(mapResult);
}

export async function submitResult(
    data: Partial<AcademicResult>,
): Promise<AcademicResult> {
    return apiFetch<AcademicResult>('/results/', {
        method: 'POST',
        body: JSON.stringify(data),
    });
}

export async function updateResult(
    id: string | number,
    data: Partial<AcademicResult>,
): Promise<AcademicResult> {
    return apiFetch<AcademicResult>(`/results/${id}/`, {
        method: 'PATCH',
        body: JSON.stringify(data),
    });
}

// ─── Result Approval Workflow ────────────────────────────────────────────────

export interface CorrectStudentResultPayload {
    studentId: string;
    offeringId: string | number;
    semesterId?: string;
    quizScore?: number;
    midsemScore?: number;
    examScore: number;
    quizMax?: number;
    midsemMax?: number;
    examMax?: number;
}

export async function correctStudentResult(
    payload: CorrectStudentResultPayload,
): Promise<{ created: boolean; result: AcademicResult }> {
    const raw = await apiFetch<{ created: boolean; result: Record<string, unknown> }>('/results/correct/', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
    return {
        created: raw.created,
        result: mapResult(raw.result),
    };
}

export async function getDeptPendingResults(semesterId?: string): Promise<AcademicResult[]> {
    const raw = await fetchList<Record<string, unknown>>(`/results/${qs({ status: 'SUBMITTED', semester_id: semesterId })}`);
    return raw.map(mapResult);
}

export async function getPrincipalPendingResults(semesterId?: string): Promise<AcademicResult[]> {
    const [deptApproved, principalApproved] = await Promise.all([
        fetchList<Record<string, unknown>>(`/results/${qs({ status: 'DEPT_APPROVED', semester_id: semesterId })}`),
        fetchList<Record<string, unknown>>(`/results/${qs({ status: 'PRINCIPAL_APPROVED', semester_id: semesterId })}`),
    ]);
    const byId = new Map<string, Record<string, unknown>>();
    [...deptApproved, ...principalApproved].forEach(row => {
        const id = String((row as any).id);
        byId.set(id, row);
    });
    return Array.from(byId.values()).map(mapResult);
}

export interface DeptApproveEdit {
    id: string | number;
    quiz_score?: number;
    midsem_score?: number;
    exam_score?: number;
    quiz_max?: number;
    midsem_max?: number;
    exam_max?: number;
}

export async function deptApproveResults(
    resultIds: string[],
    edits?: DeptApproveEdit[],
): Promise<{ approved: number; edited?: number }> {
    const body: Record<string, unknown> = { ids: resultIds };
    if (edits && edits.length) body.edits = edits;
    return apiFetch('/results/dept-approve/', {
        method: 'POST',
        body: JSON.stringify(body),
    });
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

export async function bulkUploadResults(
    results: Partial<AcademicResult>[],
    options?: { entryContext?: 'ASSIGNED_TUTOR' },
): Promise<{ created: number; updated?: number; errors?: string[] }> {
    return apiFetch('/results/bulk-upload/', {
        method: 'POST',
        body: JSON.stringify({
            records: results,
            entryContext: options?.entryContext,
        }),
    });
}

export async function markResultsAsViewed(studentId: string): Promise<void> {
    await apiFetch('/results/mark-viewed/', { method: 'POST', body: JSON.stringify({ student_id: studentId }) });
}

export async function getBoardReport(): Promise<Record<string, unknown>> {
    return apiFetch<Record<string, unknown>>('/results/board-report/');
}

export interface PublishedResultCourseSummary {
    courseCode: string;
    courseTitle: string;
    department: string;
    totalStudents: number;
    published: number;
    pending: number;
    averageScore: number;
    publishedAt?: string | null;
}

export interface ResultReportFilters {
    department?: string;
    programmeId?: string;
    programme?: string;
}

export async function getPublishedResultSummary(semesterId: string, filters: ResultReportFilters = {}): Promise<PublishedResultCourseSummary[]> {
    return apiFetch<PublishedResultCourseSummary[]>(`/results/published-summary/${qs({
        semester_id: semesterId,
        department: filters.department,
        programme_id: filters.programmeId,
        programme: filters.programme,
    })}`);
}

export async function getAllResults(params?: {
    status?: string; semester_id?: string; search?: string; student?: string; course_code?: string;
    mount_id?: string | number; mountId?: string | number;
    department?: string; programme_id?: string; programme?: string;
}): Promise<AcademicResult[]> {
    const raw = await fetchList<Record<string, unknown>>(`/results/${qs(params ?? {})}`);
    return raw.map(mapResult);
}

// ─── GPA ─────────────────────────────────────────────────────────────────────

export async function saveGpaSnapshot(data: Partial<GpaSnapshot>): Promise<GpaSnapshot> {
    return apiFetch<GpaSnapshot>('/gpa-snapshots/save-snapshot/', { method: 'POST', body: JSON.stringify(data) });
}

export async function getGpaHistory(studentId: string): Promise<GpaSnapshot[]> {
    return fetchList<GpaSnapshot>(`/gpa-snapshots/${qs({ student: studentId })}`);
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

export async function getCourseResultReport(mountId: string, filters: ResultReportFilters = {}): Promise<CourseResultReport> {
    const [courseCode, semesterId] = mountId.includes('|')
        ? mountId.split('|', 2)
        : [mountId, undefined];
    const results = await getAllResults({
        status: 'PUBLISHED',
        course_code: courseCode,
        ...(semesterId ? { semester_id: semesterId } : {}),
        department: filters.department,
        programme_id: filters.programmeId,
        programme: filters.programme,
    });
    const rows = results.map(r => ({
        studentId: r.studentId,
        name: r.studentName,
        studentName: r.studentName,
        score: Number(r.score ?? 0),
        grade: r.grade || '',
        status: r.status,
        registrationType: r.registrationType,
    }));
    const total = rows.length;
    const passCount = rows.filter(r => r.score >= 50).length;
    const failCount = total - passCount;
    const averageScore = total
        ? Math.round((rows.reduce((sum, r) => sum + r.score, 0) / total) * 10) / 10
        : 0;
    return {
        mountId,
        courseCode,
        courseTitle: '',
        semesterId,
        rows,
        results: rows,
        stats: {
            total,
            passed: passCount,
            failed: failCount,
            passRate: total ? Math.round((passCount / total) * 100) : 0,
        },
        passCount,
        failCount,
        averageScore,
        total,
    };
}

export async function getSemesterResultSummary(semesterId: string, filters: ResultReportFilters = {}): Promise<SemesterResultSummary> {
    const results = await getAllResults({
        status: 'PUBLISHED',
        semester_id: semesterId,
        department: filters.department,
        programme_id: filters.programmeId,
        programme: filters.programme,
    });
    const totalResults = results.length;
    const passCount = results.filter(r => Number(r.score ?? 0) >= 50).length;
    const failCount = totalResults - passCount;
    const averageScore = totalResults
        ? Math.round((results.reduce((sum, r) => sum + Number(r.score ?? 0), 0) / totalResults) * 10) / 10
        : 0;
    const gradeDistribution = results.reduce<Record<string, number>>((acc, r) => {
        const grade = r.grade || 'N/A';
        acc[grade] = (acc[grade] || 0) + 1;
        return acc;
    }, {});
    const courseMap = new Map<string, { total: number; passed: number }>();
    for (const result of results) {
        const courseCode = result.courseCode || 'Unknown';
        const current = courseMap.get(courseCode) || { total: 0, passed: 0 };
        current.total += 1;
        if (Number(result.score ?? 0) >= 50) current.passed += 1;
        courseMap.set(courseCode, current);
    }
    const courseBreakdown = Array.from(courseMap, ([courseCode, stats]) => ({
        courseCode,
        count: stats.total,
        passRate: stats.total ? Math.round((stats.passed / stats.total) * 100) : 0,
    })).sort((a, b) => a.courseCode.localeCompare(b.courseCode));
    return {
        semesterId,
        totalStudents: totalResults,
        averageGPA: 0,
        passRate: totalResults ? Math.round((passCount / totalResults) * 100) : 0,
        courseBreakdown,
        totalResults,
        passCount,
        failCount,
        averageScore,
        gradeDistribution,
    };
}

export type HistoricalImportMode = 'CURRENT_STUDENT' | 'ALUMNI_WITH_SCORES' | 'ALUMNI_SERVICE_ONLY';

export interface HistoricalImportErrorRow {
    row: number | null;
    message: string;
}

export interface HistoricalImportValidationSummary {
    mode: HistoricalImportMode;
    totalRows: number;
    validRows: number;
    rejectedRows: number;
    affectedStudents: number;
    affectedAcademicYears: string[];
    duplicatesFound: number;
    errors: HistoricalImportErrorRow[];
}

export interface HistoricalImportResult {
    mode: HistoricalImportMode;
    created: number;
    skipped: number;
    inactiveAttempts: number;
    offeringsCreated: number;
    registrationsCreated: number;
    registrationsSkipped: number;
    profilesCreated: number;
    studentsCreated: number;
    errors: HistoricalImportErrorRow[];
    validationSummary: HistoricalImportValidationSummary;
}

function historicalImportFormData(file: File, mode: HistoricalImportMode): FormData {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('mode', mode);
    return formData;
}

export async function validatePastResultsImport(
    file: File,
    mode: HistoricalImportMode = 'CURRENT_STUDENT',
): Promise<HistoricalImportValidationSummary> {
    return apiFetch('/results/historical-import-validate/', {
        method: 'POST',
        body: historicalImportFormData(file, mode),
    });
}

export async function bulkImportPastResults(
    file: File,
    mode: HistoricalImportMode = 'CURRENT_STUDENT',
): Promise<HistoricalImportResult> {
    return apiFetch('/results/historical-import/', {
        method: 'POST',
        body: historicalImportFormData(file, mode),
    });
}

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

export async function clearReturnReasonForResults(resultIds: string[]): Promise<void> {
    await Promise.allSettled(
        resultIds.map(id =>
            updateResult(id, { returnReason: '', returnedAt: null, returnedBy: '' } as any)
        ),
    );
}

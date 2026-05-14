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

export async function bulkUploadResults(results: Partial<AcademicResult>[]): Promise<{ created: number; updated?: number; errors?: string[] }> {
    return apiFetch('/results/bulk-upload/', { method: 'POST', body: JSON.stringify({ records: results }) });
}

export async function markResultsAsViewed(studentId: string): Promise<void> {
    await apiFetch('/results/mark-viewed/', { method: 'POST', body: JSON.stringify({ student_id: studentId }) });
}

export async function getBoardReport(): Promise<Record<string, unknown>> {
    return apiFetch<Record<string, unknown>>('/results/board-report/');
}

export async function getAllResults(params?: {
    status?: string; semester_id?: string; search?: string; student?: string; course_code?: string;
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

export async function getCourseResultReport(mountId: string): Promise<CourseResultReport> {
    return apiFetch<CourseResultReport>(`/results/board-report/${qs({ semester_id: mountId })}`);
}

export async function getSemesterResultSummary(semesterId: string): Promise<SemesterResultSummary> {
    return apiFetch<SemesterResultSummary>(`/results/board-report/${qs({ semester_id: semesterId })}`);
}

export type HistoricalImportMode = 'CURRENT_STUDENT' | 'ALUMNI_WITH_SCORES' | 'ALUMNI_SERVICE_ONLY';

export async function bulkImportPastResults(
    records: Array<Record<string, unknown>>,
    mode: HistoricalImportMode = 'CURRENT_STUDENT',
): Promise<{ mode: HistoricalImportMode; created: number; profiles_created: number; students_created: number; errors: string[] }> {
    return apiFetch('/results/historical-import/', { method: 'POST', body: JSON.stringify({ mode, records }) });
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

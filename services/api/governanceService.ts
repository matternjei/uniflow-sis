/**
 * governanceService.ts — decomposed from services/apiClient.ts (Rule 2).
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
import { apiFetch, fetchList, qs } from './_shared';
import { getStudents, EligibilityResult } from './studentService';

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

export async function updateRequestStatus(
    requestId: string,
    status: RequestStatus,
    notes?: string,
    rejectionReason?: string,
): Promise<void> {
    await apiFetch(`/service-requests/${requestId}/`, {
        method: 'PATCH',
        body: JSON.stringify({
            status,
            ...(notes !== undefined ? { notes } : {}),
            ...(rejectionReason !== undefined ? { rejectionReason } : {}),
        }),
    });
}

export async function updateRequestDocument(requestId: string, documentUrl: string): Promise<void> {
    await apiFetch(`/service-requests/${requestId}/`, {
        method: 'PATCH',
        body: JSON.stringify({
            documentUrl,
            uploadedAt: new Date().toISOString(),
            status: 'READY',
        }),
    });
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

export async function checkGraduationEligibility(studentId: string, _student?: Partial<Student>): Promise<EligibilityResult> {
    return apiFetch<EligibilityResult>(`/graduation-records/check-eligibility/${qs({ student_id: studentId })}`);
}

export async function graduateStudent(studentId: string, data?: Partial<GraduationRecord>): Promise<GraduationRecord> {
    return apiFetch<GraduationRecord>('/graduation-records/graduate/', {
        method: 'POST', body: JSON.stringify({ student: studentId, ...data }),
    });
}

export interface BulkGraduationStudent {
    studentPk: number;
    studentId: string;
    name: string;
    programme: string;
    reason?: string;
}

export interface BulkGraduationResponse {
    dryRun: boolean;
    previewEligibleCount: number;
    eligibleCount: number;
    graduatedCount: number;
    skippedCount: number;
    graduated: BulkGraduationStudent[];
    eligible: BulkGraduationStudent[];
    skipped: BulkGraduationStudent[];
}

export async function bulkGraduateEligibleStudents(
    body: { academicSessionId: number | string; dryRun: boolean; previewStudentIds?: number[] },
): Promise<BulkGraduationResponse> {
    return apiFetch<BulkGraduationResponse>('/graduation-records/bulk-graduate/', {
        method: 'POST',
        body: JSON.stringify(body),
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
    return apiFetch(`/holds/check-actions/${qs({ student_id: studentId, action })}`);
}

// ─── Clearance ───────────────────────────────────────────────────────────────

export async function initiateClearance(studentId: string, _studentName?: string, _initiatedBy?: string): Promise<ClearanceRecord> {
    return apiFetch<ClearanceRecord>('/clearance-records/initiate/', {
        method: 'POST', body: JSON.stringify({ student: studentId }),
    });
}

export async function updateClearanceItem(itemId: string, _officeOrStatus: string, statusOrUserId?: string, _userId?: string, _userName?: string, notesOrUndefined?: string): Promise<ClearanceItem> {
    // Normalize: callers may pass (studentId, office, status, userId, userName, notes) OR (itemId, status, notes)
    const statuses: ClearanceItemStatus[] = ['PENDING', 'CLEARED', 'BLOCKED'];
    const status = statuses.includes(_officeOrStatus as ClearanceItemStatus)
        ? (_officeOrStatus as ClearanceItemStatus)
        : (statusOrUserId as ClearanceItemStatus);
    const notes = statuses.includes(_officeOrStatus as ClearanceItemStatus)
        ? statusOrUserId
        : notesOrUndefined;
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

// ─── Audit Logs ──────────────────────────────────────────────────────────────

export async function getAuditLogs(params?: {
    userId?: string; action?: string; entityName?: string; from?: string; to?: string; limit?: number;
}): Promise<AuditLog[]> {
    return fetchList<AuditLog>(`/audit-logs/${qs(params ?? {})}`);
}

export async function getAuditLogsByLimit(limit: number): Promise<AuditLog[]> {
    return fetchList<AuditLog>(`/audit-logs/${qs({ limit })}`);
}

export async function getAuditLogsForDocument(entityName: string, entityId: string): Promise<AuditLog[]> {
    return fetchList<AuditLog>(`/audit-logs/${qs({ entity_name: entityName, entity_id: entityId })}`);
}

export async function getStudentsClearanceStatus(): Promise<Record<string, unknown>[]> {
    return fetchList('/clearance-records/');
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

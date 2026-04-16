/**
 * clinicalService.ts — decomposed from services/apiClient.ts (Rule 2).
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

export async function getResitMounts(activeOnly = false): Promise<ResitMount[]> {
    const query = activeOnly ? '?is_active=true' : '';
    return fetchList<ResitMount>(`/resits/${query}`);
}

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

export async function getClinicalAbsenceCount(
    studentId: string,
    postingId: string,
): Promise<number> {
    const records = await fetchList<Record<string, unknown>>(
        '/clinical/attendance/' + qs({ student_id: studentId, posting: postingId }),
    );
    return records.filter((r: any) => r.status === 'ABSENT').length;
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

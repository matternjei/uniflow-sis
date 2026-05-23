/**
 * studentService.ts — decomposed from services/apiClient.ts (Rule 2).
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
import { apiFetch, fetchList, mapStudent, qs } from './_shared';
import { getResults } from './resultService';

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

export async function updateStudent(
    id: string | number,
    data: Partial<Student>,
): Promise<Student> {
    return apiFetch<Student>(`/students/${id}/`, {
        method: 'PATCH',
        body: JSON.stringify(data),
    });
}

export async function updateStudentProfile(userId: string, updates: Partial<Student>): Promise<Student> {
    return apiFetch<Student>(`/students/${userId}/`, { method: 'PATCH', body: JSON.stringify(updates) });
}

export async function searchStudents(term: string): Promise<Student[]> {
    const raw = await fetchList<Record<string, unknown>>(`/students/${qs({ search: term })}`);
    return raw.map(mapStudent);
}

export async function getStudentTranscript(studentId: string): Promise<TranscriptResponse> {
    return apiFetch<TranscriptResponse>(`/students/${studentId}/transcript/`);
}

export async function getOfficialStudentTranscript(studentId: string): Promise<TranscriptResponse> {
    return apiFetch<TranscriptResponse>(`/students/${studentId}/official-transcript/`);
}

// ─── Promotions & Graduation ─────────────────────────────────────────────────

export interface EligibilityResult {
    eligible: boolean;
    reasons: string[];
    checks?: Array<{ label: string; passed: boolean; detail?: string }>;
}

export async function checkPromotionEligibility(studentId: string, _student?: Partial<Student>, academicSessionId?: string | number): Promise<EligibilityResult> {
    return apiFetch<EligibilityResult>(`/students/${studentId}/promote/`, {
        method: 'POST',
        body: JSON.stringify({
            check_only: true,
            ...(academicSessionId ? { academic_session_id: academicSessionId } : {}),
        }),
    });
}

export async function promoteStudent(studentId: string, academicSessionId?: string | number): Promise<Student> {
    return apiFetch<Student>(`/students/${studentId}/promote/`, {
        method: 'POST',
        body: JSON.stringify(academicSessionId ? { academic_session_id: academicSessionId } : {}),
    });
}

export async function demoteStudent(studentId: string, newYear?: number): Promise<{ student_id: string; new_programme_year: number }> {
    return apiFetch<{ student_id: string; new_programme_year: number }>(`/students/${studentId}/demote/`, {
        method: 'POST',
        body: JSON.stringify({ new_year: newYear }),
    });
}

export async function updateStudentAcademicStanding(studentId: string, standing: string): Promise<Student> {
    return apiFetch<Student>(`/students/${studentId}/standing/`, {
        method: 'PATCH', body: JSON.stringify({ academic_standing: standing }),
    });
}

export async function saveStudentRegistrations(
    studentId: string,
    selections: Array<{ offeringId: string; studentDjangoPk: number; registrationType?: 'REGULAR' | 'TRAIL'; semesterId?: string }>,
    deleteType: 'REGULAR' | 'TRAIL' | 'ALL' = 'ALL',
): Promise<void> {
    if (selections.length === 0) return;

    const studentPk = selections[0].studentDjangoPk;
    const hasOnlyRegular = selections.every(sel => (sel.registrationType || 'REGULAR') === 'REGULAR');
    if (hasOnlyRegular && deleteType !== 'TRAIL') {
        await apiFetch('/registrations/finalize/', {
            method: 'POST',
            body: JSON.stringify({
                student: studentPk,
                offerings: selections.map(sel => Number(sel.offeringId)),
            }),
        });
        return;
    }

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

export async function fetchStudentReferredCourses(studentId: string): Promise<AcademicResult[]> {
    const results = await getResults({ student: studentId, status: 'PUBLISHED' });
    return results.filter(r =>
        (r.isActiveForGpa ?? true) &&
        (r.grade === 'E' || r.grade === 'F')
    );
}

export interface StudentResitRegistrationInfo {
    id: string;
    resitMountId: string;
    courseCode: string;
    courseTitle: string;
    semesterId: string;
    originalResultId: string;
    originalScore?: number;
    originalGrade: string;
    originalMountId: string;
    originalSemesterId: string;
}

export async function fetchStudentResitRegistrations(
    studentId: string,
    academicYear?: string,
    semester?: string,
): Promise<StudentResitRegistrationInfo[]> {
    const regs = await fetchList<Record<string, unknown>>('/resit-registrations/');
    const regularToken = academicYear && semester
        ? `${academicYear.replace('/', '_')}_${semester}`
        : '';
    const resitToken = regularToken ? `${regularToken}_RESIT` : '';

    return regs
        .filter((r: any) => {
            const mount = r.resitMountDetail || r.resit_mount_detail || {};
            if (regularToken || resitToken) {
                const semesterId = mount.semesterId || mount.semester_id || '';
                if (semesterId !== regularToken && semesterId !== resitToken) return false;
            }
            return true;
        })
        .map((r: any) => {
            const mount = r.resitMountDetail || r.resit_mount_detail || {};
            return {
                id: String(r.id || ''),
                resitMountId: String(r.resitMount || r.resit_mount || ''),
                courseCode: String(mount.courseCode || mount.course_code || r.originalCourseCode || r.original_course_code || ''),
                courseTitle: String(mount.courseTitle || mount.course_title || ''),
                semesterId: String(mount.semesterId || mount.semester_id || ''),
                originalResultId: String(r.originalResult || r.original_result || ''),
                originalScore: r.originalScore ?? r.original_score,
                originalGrade: String(r.originalGrade || r.original_grade || ''),
                originalMountId: String(r.originalMountId || r.original_mount_id || ''),
                originalSemesterId: String(r.originalSemesterId || r.original_semester_id || ''),
            };
        })
        .filter(reg => reg.resitMountId && reg.courseCode);
}

export async function fetchStudentResitCourseIds(
    studentId: string,
    academicYear?: string,
    semester?: string,
): Promise<string[]> {
    const regs = await fetchStudentResitRegistrations(studentId, academicYear, semester);
    return regs.map(reg => reg.resitMountId);
}

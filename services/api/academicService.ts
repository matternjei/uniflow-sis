/**
 * academicService.ts — decomposed from services/apiClient.ts (Rule 2).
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
    RegistrationClearance,
    RegistrationClearancePendingStudent,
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
    AcademicSession,
    Semester,
    CreateSemesterPayload,
} from '../../types';
import { GRADE_POINTS, apiFetch, fetchList, mapCourseOffering, mapRegistration, qs } from './_shared';
import { getResults } from './resultService';

export async function getCourses(search?: string): Promise<CourseOffering[]> {
    const query = search ? `?search=${encodeURIComponent(search)}` : '';
    const raw = await fetchList<Record<string, unknown>>(`/courses/${query}`);
    return raw.map(mapCourseOffering);
}

export async function getCourseOfferings(params?: {
    semester?: string;
    year?: number;
    sessionId?: string;
    semesterId?: string;
    semesterType?: 'REGULAR' | 'RESIT' | string;
    forResultsEntry?: boolean;
    assignedToMe?: boolean;
    department?: string;
    programmeId?: string;
}): Promise<CourseOffering[]> {
    const qs = new URLSearchParams();
    if (params?.semester) qs.set('semester', params.semester);
    if (params?.year) qs.set('year', String(params.year));
    if (params?.sessionId) qs.set('session_id', params.sessionId);
    if (params?.semesterId) qs.set('semester_id', params.semesterId);
    if (params?.semesterType) qs.set('semester_type', params.semesterType);
    if (params?.forResultsEntry) qs.set('for_results_entry', '1');
    if (params?.assignedToMe) qs.set('assigned_to_me', '1');
    if (params?.department) qs.set('department', params.department);
    if (params?.programmeId) qs.set('programme_id', params.programmeId);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    const raw = await fetchList<Record<string, unknown>>(`/course-offerings/${query}`);
    return raw.map(mapCourseOffering);
}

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

export async function getStudentRegisteredCourseIds(studentId: string, _academicYear?: string, _semester?: string, _level?: number): Promise<string[]> {
    const regs = await fetchList<Record<string, unknown>>(`/registrations/${qs({ student: studentId })}`);
    return regs
        .map(mapRegistration)
        .filter((reg: CourseOffering & { registrationType?: string; year?: number | string; semester?: string }) => {
            if ((reg.registrationType || 'REGULAR') !== 'REGULAR') return false;
            if (_academicYear) {
                const startYear = Number(_academicYear.split('/')[0]);
                if (Number(reg.year) !== startYear) return false;
            }
            if (_semester && String(reg.semester) !== String(_semester)) return false;
            if (_level && Number(reg.level) !== Number(_level)) return false;
            return true;
        })
        .map(reg => String(reg.courseId || ''))
        .filter(Boolean);
}

export async function getRegistrationCounts(): Promise<Record<string, number>> {
    const regs = await fetchList<{ offering: number }>('/registrations/');
    const counts: Record<string, number> = {};
    for (const r of regs) { counts[String(r.offering)] = (counts[String(r.offering)] || 0) + 1; }
    return counts;
}

// ─── Academic Config ─────────────────────────────────────────────────────────

function mapAcademicConfig(raw: Record<string, unknown>): AcademicConfig {
    return {
        ...(raw as unknown as AcademicConfig),
        academicYear: String(raw.academicYear ?? raw.academic_year ?? ''),
        semester: String(raw.semester ?? ''),
        isOpen: Boolean(raw.isOpen ?? raw.is_open ?? false),
        registrationCloseDate: (raw.registrationCloseDate ?? raw.registration_close_date ?? undefined) as string | undefined,
        registrationOpenAt: (raw.registrationOpenAt ?? raw.registration_open_at ?? null) as string | null,
        registrationCloseAt: (raw.registrationCloseAt ?? raw.registration_close_at ?? null) as string | null,
        autoGateEnabled: Boolean(raw.autoGateEnabled ?? raw.auto_gate_enabled ?? false),
        lateRegistrationMode: Boolean(raw.lateRegistrationMode ?? raw.late_registration_mode ?? false),
        lateRegistrationEnabledAt: (raw.lateRegistrationEnabledAt ?? raw.late_registration_enabled_at ?? null) as string | null,
        lateRegistrationEnabledBy: (raw.lateRegistrationEnabledBy ?? raw.late_registration_enabled_by ?? null) as string | number | null,
        lateRegistrationEnabledByName: String(raw.lateRegistrationEnabledByName ?? raw.late_registration_enabled_by_name ?? ''),
        feeGateOpen: Boolean(raw.feeGateOpen ?? raw.fee_gate_open ?? false),
        autoPublishOnFinalApproval: Boolean(raw.autoPublishOnFinalApproval ?? raw.auto_publish_on_final_approval ?? false),
    };
}

export async function setLateRegistrationMode(
    academicConfigId: string | number,
    enabled: boolean,
): Promise<AcademicConfig> {
    const raw = await apiFetch<Record<string, unknown>>(`/academic-config/${academicConfigId}/late-registration-mode/`, {
        method: 'POST',
        body: JSON.stringify({ enabled }),
    });
    return mapAcademicConfig(raw);
}

export async function fetchRegistrationClearances(params: {
    academicConfigId: string | number;
    registrationType?: 'REGULAR' | 'TRAIL';
}): Promise<RegistrationClearance[]> {
    return fetchList<RegistrationClearance>('/registration-clearances/' + qs({
        academic_config_id: params.academicConfigId,
        registration_type: params.registrationType || 'REGULAR',
    }));
}

export async function fetchPendingRegistrationClearances(params: {
    academicConfigId: string | number;
    registrationType?: 'REGULAR' | 'TRAIL';
}): Promise<{ count: number; students: RegistrationClearancePendingStudent[] }> {
    return apiFetch('/registration-clearances/pending/' + qs({
        academic_config_id: params.academicConfigId,
        registration_type: params.registrationType || 'REGULAR',
    }));
}

export async function fetchEffectiveRegistrationClearance(params: {
    academicConfigId: string | number;
    registrationType?: 'REGULAR' | 'TRAIL';
    student?: string | number;
}): Promise<{
    decision: 'NORMAL' | 'DENIED' | 'LOCKED' | 'CLEARED' | 'PENDING';
    lateMode: boolean;
    hasRegistration: boolean;
    status?: string;
    reason?: string;
}> {
    return apiFetch('/registration-clearances/effective/' + qs({
        academic_config_id: params.academicConfigId,
        registration_type: params.registrationType || 'REGULAR',
        student: params.student,
    }));
}

export async function saveRegistrationClearance(data: {
    student: string | number;
    academicConfig: string | number;
    registrationType: 'REGULAR' | 'TRAIL';
    status: 'CLEARED' | 'DENIED';
    reason?: string;
}): Promise<RegistrationClearance> {
    return apiFetch<RegistrationClearance>('/registration-clearances/', {
        method: 'POST',
        body: JSON.stringify({
            student: data.student,
            academic_config: data.academicConfig,
            registration_type: data.registrationType,
            status: data.status,
            reason: data.reason || '',
        }),
    });
}

export async function bulkSaveRegistrationClearances(data: {
    studentIds: Array<string | number>;
    academicConfig: string | number;
    registrationType: 'REGULAR' | 'TRAIL';
    status: 'CLEARED' | 'DENIED';
    reason?: string;
}): Promise<{ updated: number; records: RegistrationClearance[] }> {
    return apiFetch('/registration-clearances/bulk/', {
        method: 'POST',
        body: JSON.stringify({
            student_ids: data.studentIds,
            academic_config: data.academicConfig,
            registration_type: data.registrationType,
            status: data.status,
            reason: data.reason || '',
        }),
    });
}

export async function deleteRegistrationClearance(id: string | number): Promise<void> {
    await apiFetch(`/registration-clearances/${id}/`, { method: 'DELETE' });
}

export async function getAcademicConfig(): Promise<AcademicConfig | null> {
    try {
        return mapAcademicConfig(await apiFetch<Record<string, unknown>>('/academic-config/current/'));
    } catch (e: any) {
        if (e?.status === 404) return null;
        throw e;
    }
}

export async function getLatestAcademicConfig(): Promise<AcademicConfig | null> {
    try {
        return mapAcademicConfig(await apiFetch<Record<string, unknown>>('/academic-config/latest/'));
    } catch (e: any) {
        if (e?.status === 404) return null;
        throw e;
    }
}

/** Student pages choose a period first, then show offerings from that same semester. */
export async function getStudentRegistrationConfig(): Promise<AcademicConfig | null> {
    const active = await getAcademicConfig();
    if (active) return active;
    const configs = (await fetchList<Record<string, unknown>>('/academic-config/')).map(mapAcademicConfig);
    const late = configs.filter(config => config.lateRegistrationMode)
        .sort((a, b) => b.academicYear.localeCompare(a.academicYear) || Number(b.semester) - Number(a.semester))[0];
    return late ?? getLatestAcademicConfig();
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

export interface MountMeta {
    isUpdate: boolean;
    previousTutorId: string | number | null;
}

export interface IndividualMountInput {
    course: string | number;
    semester: string;
    year: number;
    level?: number;
    programme_id?: string;
    tutor?: string | number | null;
    type?: string;
}

export async function bulkMountOfferings(items: IndividualMountInput[]): Promise<Array<CourseOffering & {mountMeta?: MountMeta}>> {
    const rows = await apiFetch<Array<Record<string,unknown>>>('/course-offerings/bulk-mount/', {
        method:'POST',body:JSON.stringify({offerings:items}),
    });
    return rows.map(raw=>({...mapCourseOffering(raw),mountMeta:raw.mountMeta as MountMeta}));
}

export async function bulkUpdateRegistration(ids: Array<string|number>, changes: {isRegistrationOpen:boolean;registrationDeadline:string|null}): Promise<CourseOffering[]> {
    const rows = await apiFetch<Array<Record<string,unknown>>>('/course-offerings/bulk-registration/', {
        method:'POST',body:JSON.stringify({ids,is_registration_open:changes.isRegistrationOpen,registration_deadline:changes.registrationDeadline}),
    });
    return rows.map(mapCourseOffering);
}

export async function createCourseOffering(data: {
    course: number | string;
    semester: string;
    year: number;
    type?: string;
    tutor?: number | string | null;
    programme_id?: string;
    level?: number;
}): Promise<CourseOffering & { mountMeta?: MountMeta }> {
    const raw = await apiFetch<Record<string, unknown>>('/course-offerings/', {
        method: 'POST',
        body: JSON.stringify(data),
    });
    const mapped = mapCourseOffering(raw) as CourseOffering & { mountMeta?: MountMeta };
    const rawMeta = (raw as any).mountMeta;
    if (rawMeta && typeof rawMeta === 'object') {
        mapped.mountMeta = {
            isUpdate: !!rawMeta.isUpdate,
            previousTutorId: rawMeta.previousTutorId ?? null,
        };
    }
    return mapped;
}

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

export async function deleteCourseOffering(id: string | number): Promise<void> {
    await apiFetch(`/course-offerings/${id}/`, { method: 'DELETE' });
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

function mapProgrammeCourse(row: ProgrammeCourse & {
    programme?: string | number;
    course?: string | number;
}): ProgrammeCourse {
    return {
        ...row,
        id: String(row.id),
        programmeId: String(row.programmeId ?? row.programme ?? ''),
        courseId: String(row.courseId ?? row.course ?? ''),
        levelId: Number(row.levelId),
        semesterNumber: Number(row.semesterNumber),
        isCompulsory: Boolean(row.isCompulsory),
    };
}

export async function getProgrammeCourses(programmeId?: string): Promise<ProgrammeCourse[]> {
    const rows = await fetchList<ProgrammeCourse>(`/programme-courses/${qs({ programme: programmeId })}`);
    const mapped = rows.map(mapProgrammeCourse);
    if (!programmeId) return mapped;
    return mapped.filter(row => String(row.programmeId) === String(programmeId));
}

export async function saveProgrammeCourse(data: Partial<ProgrammeCourse>): Promise<ProgrammeCourse> {
    const saved = await apiFetch<ProgrammeCourse>('/programme-courses/', { method: 'POST', body: JSON.stringify(data) });
    return mapProgrammeCourse(saved);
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

export async function fetchRegisteredStudentIds(offeringId?: string): Promise<string[]> {
    const regs = await fetchList<Record<string, unknown>>('/registrations/' + qs(offeringId ? { offering: offeringId } : {}));
    const identifiers = new Set<string>();
    for (const r of regs) {
        [
            (r as any).studentIdNumber,
            (r as any).student_id_number,
            (r as any).studentId,
            (r as any).student_id,
            (r as any).student,
        ].forEach(value => {
            if (value !== undefined && value !== null && String(value) !== '') {
                identifiers.add(String(value));
            }
        });
    }
    return Array.from(identifiers);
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

export async function fetchCourseRegistrationsMap(
    courseId: string,
    options?: { forResultsEntry?: boolean },
): Promise<Record<string, unknown>[]> {
    const rows = await fetchList<Record<string, unknown>>(
        '/registrations/' + qs({ course_id: courseId, for_results_entry: options?.forResultsEntry ? 1 : undefined }),
    );
    return rows.map(row => ({
        ...row,
        studentId: row.studentId ?? row.studentIdNumber ?? row.student_id_number ?? row.student,
        studentIdNumber: row.studentIdNumber ?? row.student_id_number ?? row.studentId ?? row.student,
        studentName: row.studentName ?? row.student_name ?? '',
        offeringId: row.offeringId ?? row.offering,
        registrationType: row.registrationType ?? row.registration_type,
        registrationStatus: row.registrationStatus ?? row.registration_status ?? 'REGISTERED',
    }));
}

export interface RegistrationCompletenessCourse {
    id?: number;
    code: string;
    title: string;
    credits?: number;
    offering_id?: number;
}

export interface RegistrationCompletenessStudent {
    student_id: string;
    student_pk: number;
    student_name: string;
    programme_id: number | null;
    programme_name: string;
    department: string;
    level: number;
    complete: boolean;
    registered_courses: RegistrationCompletenessCourse[];
    required_courses: RegistrationCompletenessCourse[];
    missing_courses: RegistrationCompletenessCourse[];
    setup_gaps: RegistrationCompletenessCourse[];
    photo_url?: string;
}

export interface RegistrationCompletenessResponse {
    academic_year: string;
    semester: string;
    complete: RegistrationCompletenessStudent[];
    incomplete: RegistrationCompletenessStudent[];
    summary: { complete: number; incomplete: number; total: number };
}

export interface ExamRegisterResponse {
    academicYear: string;
    semester: string;
    department?: string;
    courses: Array<{ code: string; title: string }>;
    students: RegistrationCompletenessStudent[];
    heldOff: Array<{studentId:string; studentName:string; holdType:string}>;
    summary: { students: number; courses: number; heldOff:number };
}

export async function getRegistrationCompleteness(params: {
    academicYear: string;
    semester: string;
    department?: string;
    programme?: string;
    level?: string | number;
}): Promise<RegistrationCompletenessResponse> {
    return apiFetch<RegistrationCompletenessResponse>('/registrations/completeness/' + qs({
        academic_year: params.academicYear,
        semester: params.semester,
        department: params.department,
        programme: params.programme,
        level: params.level,
    }));
}

export async function getExamRegister(params: {
    academicYear: string;
    semester: string;
    department?: string;
    programme?: string;
    level?: string | number;
}): Promise<ExamRegisterResponse> {
    return apiFetch<ExamRegisterResponse>('/registrations/exam-register/' + qs({
        academic_year: params.academicYear,
        semester: params.semester,
        department: params.department,
        programme: params.programme,
        level: params.level,
    }));
}

export async function fetchSemesters(params?: { academicSession?: string }): Promise<Semester[]> {
    const q = params?.academicSession ? qs({ academic_session: params.academicSession }) : '';
    return fetchList<Semester>(`/semesters/${q}`);
}

export async function fetchAcademicSessions(): Promise<AcademicSession[]> {
    return fetchList<AcademicSession>('/academic-sessions/');
}

export async function createAcademicSession(payload: {
    startYear: number;
    label: string;
}): Promise<AcademicSession> {
    return apiFetch<AcademicSession>('/academic-sessions/', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export async function setAcademicSessionResitWindow(
    sessionId: string | number,
    closed: boolean,
): Promise<AcademicSession> {
    return apiFetch<AcademicSession>(`/academic-sessions/${sessionId}/resit-window/`, {
        method: 'POST',
        body: JSON.stringify({ closed }),
    });
}

export async function setAcademicSessionAttendanceBypass(
    sessionId: string | number,
    enabled: boolean,
): Promise<AcademicSession> {
    return apiFetch<AcademicSession>(`/academic-sessions/${sessionId}/bypass-attendance-check/`, {
        method: 'POST',
        body: JSON.stringify({ enabled }),
    });
}

export async function createSemester(payload: CreateSemesterPayload): Promise<Semester> {
    return apiFetch<Semester>('/semesters/', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

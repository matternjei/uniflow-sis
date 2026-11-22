/**
 * systemService.ts — decomposed from services/apiClient.ts (Rule 2).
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
    TutorAssessmentRead,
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
    InstitutionSettings,
} from '../../types';
import { GRADE_POINTS, apiFetch, checkDjangoBackendHealth, fetchList, mapStaffUser, qs } from './_shared';
import { getAcademicConfig, getCourseOfferings } from './academicService';
import { getStudents } from './studentService';
import { generateTemporaryPassword, type CreatedUserCredential, type BulkCreateUsersResult } from '../tempPassword';
import { invalidateInstitution } from './institutionService';

export { generateTemporaryPassword } from '../tempPassword';
export type { CreatedUserCredential, BulkCreateUsersResult } from '../tempPassword';

// ─── User Management ─────────────────────────────────────────────────────────

export async function getStaffUsers(): Promise<User[]> {
    const raw = await fetchList<Record<string, unknown>>('/staff-profiles/');
    return raw.map(mapStaffUser);
}

export async function updateUserProfile(userId: string, updates: Partial<User>): Promise<void> {
    await apiFetch(`/staff-profiles/${userId}/`, { method: 'PATCH', body: JSON.stringify(updates) });
}

export async function bulkCreateUsers(users: Partial<User>[]): Promise<import('../tempPassword').BulkCreateUsersOutcome> {
    const { createUserWithEmailAndPassword } = await import('firebase/auth');
    const { secondaryAuth } = await import('../../firebaseConfig');
    const results = new Map<number, import('../tempPassword').BulkUserRowResult>();
    const credentials = new Map<number, CreatedUserCredential>();
    const orphanLogins: string[] = [];
    const unknownLogins: string[] = [];
    const rows = users.map((u, index) => ({ ...u, client_row: index + 1 }));
    const groups = [
        { endpoint: '/students/bulk-create/', rows: rows.filter(u => !u.role || u.role === 'STUDENT') },
        { endpoint: '/staff-profiles/bulk-create/', rows: rows.filter(u => u.role && u.role !== 'STUDENT') },
    ];
    type Response = { created: number; results: import('../tempPassword').BulkUserRowResult[] };
    for (const group of groups) {
        if (!group.rows.length) continue;
        try {
            const preview = await apiFetch<Response>(group.endpoint, {
                method: 'POST', body: JSON.stringify({ users: group.rows, dry_run: true }),
            });
            if (!Array.isArray(preview.results)) throw new Error('Invalid validation response');
            for (const row of group.rows) {
                const outcome = preview.results.find(r => r.row === row.client_row);
                results.set(row.client_row, outcome || { row: row.client_row, inputId: String(row.id || ''), status: 'skipped', reason: 'Validation outcome missing' });
            }
        } catch {
            for (const row of group.rows) results.set(row.client_row, { row: row.client_row, inputId: String(row.id || ''), status: 'skipped', reason: 'Validation unavailable; no login created' });
        }
    }
    for (const group of groups) {
        const ready: Array<Partial<User> & { client_row: number; firebase_uid: string }> = [];
        for (const row of group.rows) {
            if (results.get(row.client_row)?.status !== 'accepted') continue;
            const tempPassword = generateTemporaryPassword();
            try {
                if (!row.email) throw new Error('Email required');
                const account = await createUserWithEmailAndPassword(secondaryAuth, row.email, tempPassword);
                ready.push({ ...row, firebase_uid: account.user.uid });
                credentials.set(row.client_row, { id: String(row.id || ''), email: row.email, tempPassword });
            } catch (error: unknown) {
                const code = error && typeof error === 'object' && 'code' in error ? error.code : '';
                results.set(row.client_row, { row: row.client_row, inputId: String(row.id || ''), status: 'skipped', reason: code === 'auth/email-already-in-use' ? 'login already exists; no new profile created; contact administration' : 'login could not be created' });
            }
        }
        if (!ready.length) continue;
        let response: Response | null = null;
        try {
            response = await apiFetch<Response>(group.endpoint, { method: 'POST', body: JSON.stringify({ users: ready }) });
        } catch { /* A transport failure does not establish whether the server committed. */ }
        for (const row of ready) {
            const outcome = response?.results?.find(r => r.row === row.client_row);
            if (outcome && (outcome.status === 'created' || outcome.status === 'skipped')) {
                results.set(row.client_row, outcome);
                if (outcome.status === 'skipped' && row.email) orphanLogins.push(row.email);
            } else {
                results.set(row.client_row, { row: row.client_row, inputId: String(row.id || ''), status: 'unknown', reason: 'outcome unknown, reload to check', firebaseUid: row.firebase_uid });
                if (row.email) unknownLogins.push(row.email);
            }
        }
    }
    const final = [...results.values()].sort((a, b) => a.row - b.row);
    return {
        created: final.filter(r => r.status === 'created').length,
        credentials: final.filter(r => r.status === 'created').flatMap(r => credentials.has(r.row) ? [credentials.get(r.row)!] : []),
        results: final,
        skipped: final.filter(r => r.status === 'skipped').map(r => ({ row: r.row, id: r.inputId, reason: r.reason })),
        orphanLogins, unknownLogins,
    };
}

export async function deleteUserFullProfile(user: Pick<User, 'id' | 'role'>): Promise<import('../tempPassword').DeleteAccountResult> {
    let pk: string | number = user.id;
    let endpoint = 'staff-profiles';
    if (user.role === 'STUDENT') {
        endpoint = 'students';
        const students = await getStudents({ search: user.id });
        const match = students.find(s => s.studentId === user.id);
        if (!match) throw new Error('Student profile not found; reload to check.');
        pk = Number((match as unknown as { djangoPk: number }).djangoPk);
        if (!pk) throw new Error('Student profile identity unavailable; reload to check.');
    }
    return apiFetch<import('../tempPassword').DeleteAccountResult>(`/${endpoint}/${pk}/`, { method: 'DELETE' });
}

export async function getFeatureFlags(): Promise<Record<string, boolean>> {
    const flags = await fetchList<{ key: string; enabled: boolean }>('/feature-flags/');
    return Object.fromEntries(flags.map(f => [f.key, f.enabled]));
}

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

export async function getInstitutionSettings(): Promise<InstitutionSettings> {
    const list = await fetchList<InstitutionSettings>('/institution-settings/');
    if (list[0]) return list[0];
    return apiFetch<InstitutionSettings>('/institution-settings/', {
        method: 'POST',
        body: JSON.stringify({}),
    });
}

export async function saveInstitutionSettings(
    settings: Partial<InstitutionSettings>,
): Promise<InstitutionSettings> {
    const current = await getInstitutionSettings();
    const saved = await apiFetch<InstitutionSettings>(`/institution-settings/${current.id ?? 1}/`, {
        method: 'PATCH',
        body: JSON.stringify(settings),
    });
    invalidateInstitution();
    return saved;
}

export async function performActivityReset(): Promise<{ message: string }> {
    console.warn('[apiClient] performActivityReset: use Django management command `python manage.py flush_activity`.');
    throw new Error('Activity reset is available only via Django management commands. Contact your system administrator.');
}

export async function performFullAcademicReset(): Promise<AdminFullResetSummary> {
    return adminFullReset();
}

// ─── Schedules ───────────────────────────────────────────────────────────────

function mapClassSchedule(raw: Record<string, unknown>): ClassSchedule {
    const time = (value: unknown): string => {
        const text = String(value ?? '');
        return /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/.test(text) ? text.slice(0, 5) : text;
    };
    return {
        id: String(raw.id), courseId: String(raw.course),
        courseCode: String(raw.courseCode ?? ''), courseTitle: String(raw.courseTitle ?? ''),
        dayOfWeek: String(raw.dayOfWeek ?? ''), startTime: time(raw.startTime), endTime: time(raw.endTime),
        venue: String(raw.venue ?? ''), tutorId: raw.tutor == null ? '' : String(raw.tutor),
        tutorName: String(raw.tutorName ?? ''),
    };
}

function toClassSchedulePayload(data: Partial<ClassSchedule>) {
    const positiveId = (value: unknown) => /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value));
    if (!positiveId(data.courseId)) throw new Error('Select a valid course.');
    if (data.tutorId && !positiveId(data.tutorId)) {
        throw new Error("This course's tutor has no linked account; assign the tutor again in Course Manager.");
    }
    return {
        course: Number(data.courseId), course_code: data.courseCode, course_title: data.courseTitle,
        day_of_week: data.dayOfWeek, start_time: data.startTime, end_time: data.endTime,
        venue: data.venue, tutor: data.tutorId ? Number(data.tutorId) : null,
    };
}

export async function getSchedules(): Promise<ClassSchedule[]> {
    return (await fetchList<Record<string, unknown>>('/class-schedules/')).map(mapClassSchedule);
}

export async function getSchedulesForCourses(courseIds: string[]): Promise<ClassSchedule[]> {
    // Keep an explicitly empty filter: an empty selection must never mean all courses.
    const query = new URLSearchParams({ course_ids: courseIds.join(',') });
    return (await fetchList<Record<string, unknown>>(`/class-schedules/?${query}`)).map(mapClassSchedule);
}

export async function saveSchedule(data: Partial<ClassSchedule>): Promise<ClassSchedule> {
    const body = JSON.stringify(toClassSchedulePayload(data));
    const persisted = /^\d+$/.test(String(data.id ?? ''));
    const raw = await apiFetch<Record<string, unknown>>(persisted ? `/class-schedules/${data.id}/` : '/class-schedules/', {
        method: persisted ? 'PATCH' : 'POST', body,
    });
    return mapClassSchedule(raw);
}

export async function deleteSchedule(id: string): Promise<void> {
    await apiFetch(`/class-schedules/${id}/`, { method: 'DELETE' });
}

// ─── Assessment Config & Tutor Assessments ───────────────────────────────────

export async function getAssessmentConfig(): Promise<AssessmentConfig | null> {
    const [list, activeConfig] = await Promise.all([
        fetchList<AssessmentConfig>('/assessment-config/'),
        getAcademicConfig().catch(() => null),
    ]);
    const activeSemester = activeConfig?.semester ? String(activeConfig.semester) : '';
    return (
        (activeSemester ? list.find(config => String(config.semester) === activeSemester) : undefined) ||
        list.find(config => config.isActive) ||
        list[0] ||
        null
    );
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

export async function getStudentAssessments(studentId: string): Promise<TutorAssessmentRead[]> {
    return fetchList<TutorAssessmentRead>(`/tutor-assessments/${qs({ student: studentId })}`);
}

export async function getAllAssessments(): Promise<TutorAssessmentRead[]> {
    return fetchList<TutorAssessmentRead>('/tutor-assessments/');
}

export async function getAssessmentsForTutor(tutorId: string): Promise<TutorAssessmentRead[]> {
    return fetchList<TutorAssessmentRead>(`/tutor-assessments/${qs({ tutor: tutorId })}`);
}

// ─── Departments ─────────────────────────────────────────────────────────────

export async function getDepartments(): Promise<Department[]> {
    const rows = await fetchList<Record<string, unknown>>('/departments/');
    return rows.map(row => ({
        ...row,
        id: String(row.id ?? ''),
        name: String(row.name ?? ''),
        code: String(row.code ?? ''),
        hodId: row.hod != null ? String(row.hod) : null,
    })) as Department[];
}

export async function saveDepartment(data: Partial<Department>): Promise<Department> {
    const payload: Record<string, unknown> = { ...data };
    if ('hodId' in payload) {
        payload.hod = payload.hodId || null;
        delete payload.hodId;
    }
    const id = (data as Department & { id?: string | number }).id;
    const isExistingId = id != null && /^\d+$/.test(String(id));
    if (!isExistingId) {
        delete payload.id;
    }
    const saved = isExistingId
        ? await apiFetch<Record<string, unknown>>(`/departments/${id}/`, {
            method: 'PATCH', body: JSON.stringify(payload),
        })
        : await apiFetch<Record<string, unknown>>('/departments/', { method: 'POST', body: JSON.stringify(payload) });
    return {
        ...saved,
        id: String(saved.id ?? ''),
        name: String(saved.name ?? ''),
        code: String(saved.code ?? ''),
        hodId: saved.hod != null ? String(saved.hod) : null,
    } as Department;
}

export async function deleteDepartment(id: string): Promise<void> {
    await apiFetch(`/departments/${id}/`, { method: 'DELETE' });
}

// Assessment Components

type AssessmentComponentRow = Partial<AssessmentComponent> & Record<string, unknown>;

const DEFAULT_COMPONENT_MAX: Record<'quiz' | 'midsem' | 'exam', number> = {
    quiz: 15,
    midsem: 25,
    exam: 100,
};

const getAssessmentComponentId = (row: AssessmentComponentRow): string =>
    String((row as any).componentId ?? (row as any).component_id ?? row.id ?? '');

const getAssessmentMountId = (row: AssessmentComponentRow): string =>
    String((row as any).mountId ?? (row as any).mount_id ?? '');

const defaultMaxForComponent = (componentId: string): number =>
    DEFAULT_COMPONENT_MAX[componentId as keyof typeof DEFAULT_COMPONENT_MAX] ?? 100;

const normalizeAssessmentComponent = (row: AssessmentComponentRow): AssessmentComponent => {
    const componentId = getAssessmentComponentId(row);
    const maxScore = (row as any).maxScore ?? (row as any).max_score ?? defaultMaxForComponent(componentId);
    const isExamOnly = (row as any).isExamOnly ?? (row as any).is_exam_only ?? componentId === 'exam';
    return {
        id: componentId,
        label: String(row.label ?? componentId),
        weight: Number(row.weight ?? 0),
        maxScore: Number(maxScore),
        isExamOnly: Boolean(isExamOnly),
        order: Number(row.order ?? 0),
    };
};

const assessmentComponentPayload = (mountId: string, comp: Partial<AssessmentComponent>) => {
    const componentId = String(comp.id ?? '');
    return {
        mount_id: mountId,
        component_id: componentId,
        label: comp.label ?? componentId,
        weight: comp.weight ?? 0,
        max_score: comp.maxScore ?? defaultMaxForComponent(componentId),
        is_exam_only: !!comp.isExamOnly,
        order: comp.order ?? 0,
    };
};

export async function getAssessmentComponents(mountId?: string): Promise<{ components: AssessmentComponent[]; isDefault: boolean }> {
    const rows = await fetchList<AssessmentComponentRow>(`/assessment-components/${qs({ mount_id: mountId })}`);
    const filtered = mountId
        ? rows.filter(row => getAssessmentMountId(row) === String(mountId))
        : rows;
    const components = filtered
        .map(normalizeAssessmentComponent)
        .filter(component => component.id)
        .sort((a, b) => a.order - b.order);
    return { components, isDefault: components.length === 0 };
}

export async function saveAssessmentComponents(_mountIdOrComponents: string | Partial<AssessmentComponent>[], components?: Partial<AssessmentComponent>[]): Promise<AssessmentComponent[]> {
    if (Array.isArray(_mountIdOrComponents)) {
        const results: AssessmentComponent[] = [];
        for (const c of _mountIdOrComponents) {
            const saved = await apiFetch<AssessmentComponentRow>('/assessment-components/', { method: 'POST', body: JSON.stringify(c) });
            results.push(normalizeAssessmentComponent(saved));
        }
        return results;
    }

    const mountId = _mountIdOrComponents;
    const comps = components ?? [];
    const existing = await fetchList<AssessmentComponentRow>(`/assessment-components/${qs({ mount_id: mountId })}`);
    const byComponentId = new Map<string, AssessmentComponentRow>();
    for (const row of existing) {
        if (getAssessmentMountId(row) !== String(mountId)) continue;
        byComponentId.set(getAssessmentComponentId(row), row);
    }

    const results: AssessmentComponent[] = [];
    for (const comp of comps) {
        const componentId = String(comp.id ?? '');
        if (!componentId) continue;
        const existingRow = byComponentId.get(componentId);
        const payload = assessmentComponentPayload(mountId, comp);
        const saved = existingRow?.id
            ? await apiFetch<AssessmentComponentRow>(`/assessment-components/${existingRow.id}/`, { method: 'PATCH', body: JSON.stringify(payload) })
            : await apiFetch<AssessmentComponentRow>('/assessment-components/', { method: 'POST', body: JSON.stringify(payload) });
        results.push(normalizeAssessmentComponent(saved));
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

export interface AttendanceCorrection {
    id: string | number;
    originalAttendance: string | number;
    studentIdNumber?: string;
    studentName?: string;
    courseCode?: string;
    courseTitle?: string;
    originalStatus?: string;
    newStatus: string;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    reason: string;
    requestedByName?: string;
    approvedByName?: string;
    requestedAt?: string;
    approvedAt?: string | null;
}

export async function getAttendanceToday(): Promise<{ date: string }> {
    return apiFetch('/attendance/today/');
}

export async function getAttendanceRecord(courseId: string, date: string): Promise<Record<string, unknown> | null> {
    const list = await fetchList<Record<string, unknown>>('/attendance/' + qs({ course: courseId, date }));
    if (list.length === 0) return null;
    const records: Record<string, string> = {};
    const recordIds: Record<string, string> = {};
    for (const row of list) {
        const studentKey = String((row as any).student || (row as any).studentId || '');
        const status = String((row as any).effectiveStatus || (row as any).status || '');
        if (studentKey && status) records[studentKey] = status;
        if (studentKey && (row as any).id) recordIds[studentKey] = String((row as any).id);
    }
    return { records, recordIds };
}

export async function saveAttendanceRecord(courseId: string, _date: string, records: Record<string, string>): Promise<unknown> {
    return apiFetch('/attendance/aggregate/', { method: 'POST', body: JSON.stringify({ course_id: courseId, records }) });
}

export async function aggregateAndSaveAttendance(courseId: string, records?: Record<string, string>): Promise<void> {
    await apiFetch('/attendance/aggregate/', { method: 'POST', body: JSON.stringify({ course_id: courseId, ...(records && { records }) }) });
}

export async function fetchAttendanceSummaryForCourse(courseId: string): Promise<Record<string, { present: number; absent: number; late: number }>> {
    return apiFetch('/attendance/summary/' + qs({ course: courseId }));
}

export async function fetchAttendanceCorrections(status?: string): Promise<AttendanceCorrection[]> {
    return fetchList<AttendanceCorrection>('/attendance-corrections/' + qs({ status }));
}

export async function requestAttendanceCorrection(data: {
    originalAttendance: string | number;
    newStatus: string;
    reason: string;
}): Promise<AttendanceCorrection> {
    return apiFetch('/attendance-corrections/', {
        method: 'POST',
        body: JSON.stringify({
            original_attendance: data.originalAttendance,
            new_status: data.newStatus,
            reason: data.reason,
        }),
    });
}

export async function approveAttendanceCorrection(id: string | number): Promise<AttendanceCorrection> {
    return apiFetch(`/attendance-corrections/${id}/approve/`, { method: 'POST', body: JSON.stringify({}) });
}

export async function rejectAttendanceCorrection(id: string | number): Promise<AttendanceCorrection> {
    return apiFetch(`/attendance-corrections/${id}/reject/`, { method: 'POST', body: JSON.stringify({}) });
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

export async function getUsersByRole(role: string): Promise<Array<{ email: string; displayName?: string }>> {
    return fetchList('/staff-profiles/' + qs({ role }));
}

export async function getUsersByDepartment(dept: string): Promise<Array<{ email: string; displayName?: string }>> {
    return fetchList('/staff-profiles/' + qs({ department: dept }));
}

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

// AssessmentComponent rows are one-per-component_id (quiz/midsem/exam),
// keyed uniquely by (mount_id, component_id). fetch/save below flatten the
// three rows into a single {quizMax, midsemMax, examMax} config for the UI.
const COMPONENT_DEFAULTS: Array<{
    component_id: 'quiz' | 'midsem' | 'exam';
    label: string;
    weight: number;
    order: number;
}> = [
    { component_id: 'quiz',   label: 'Quiz',            weight: 15, order: 1 },
    { component_id: 'midsem', label: 'Mid-Semester',    weight: 25, order: 2 },
    { component_id: 'exam',   label: 'Final Exam',      weight: 60, order: 3 },
];

export async function fetchCourseConfig(
    courseId: string,
): Promise<{ quizMax: number; midsemMax: number; examMax: number } | null> {
    try {
        const items = await fetchList<Record<string, unknown>>(
            '/assessment-components/' + qs({ mount_id: courseId }),
        );
        const forMount = items.filter(it => String((it as any).mountId ?? (it as any).mount_id) === String(courseId));
        if (forMount.length === 0) return null;
        const pick = (id: 'quiz' | 'midsem' | 'exam'): number | null => {
            const row = forMount.find(it => String((it as any).componentId ?? (it as any).component_id) === id);
            if (!row) return null;
            const raw = (row as any).maxScore ?? (row as any).max_score;
            return typeof raw === 'number' ? raw : raw != null ? Number(raw) : null;
        };
        const quizMax = pick('quiz');
        const midsemMax = pick('midsem');
        const examMax = pick('exam');
        if (quizMax == null && midsemMax == null && examMax == null) return null;
        return {
            quizMax: quizMax ?? DEFAULT_COMPONENT_MAX.quiz,
            midsemMax: midsemMax ?? DEFAULT_COMPONENT_MAX.midsem,
            examMax: examMax ?? DEFAULT_COMPONENT_MAX.exam,
        };
    } catch {
        return null;
    }
}

export async function saveCourseConfig(
    courseId: string,
    config: { quizMax?: number; midsemMax?: number; examMax?: number; [k: string]: unknown },
): Promise<void> {
    const existing = await fetchList<Record<string, unknown>>(
        '/assessment-components/' + qs({ mount_id: courseId }),
    );
    const byComponentId = new Map<string, Record<string, unknown>>();
    for (const it of existing) {
        const mId = String((it as any).mountId ?? (it as any).mount_id);
        if (mId !== String(courseId)) continue;
        const cId = String((it as any).componentId ?? (it as any).component_id);
        byComponentId.set(cId, it);
    }

    const desired: Record<'quiz' | 'midsem' | 'exam', number | undefined> = {
        quiz:   config.quizMax,
        midsem: config.midsemMax,
        exam:   config.examMax,
    };

    for (const def of COMPONENT_DEFAULTS) {
        const maxScore = desired[def.component_id];
        if (maxScore == null) continue;
        const row = byComponentId.get(def.component_id);
        if (row && (row as any).id) {
            await apiFetch(`/assessment-components/${(row as any).id}/`, {
                method: 'PATCH',
                body: JSON.stringify({ max_score: maxScore }),
            });
        } else {
            await apiFetch('/assessment-components/', {
                method: 'POST',
                body: JSON.stringify({
                    mount_id: courseId,
                    component_id: def.component_id,
                    label: def.label,
                    weight: def.weight,
                    order: def.order,
                    max_score: maxScore,
                }),
            });
        }
    }
}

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
    const activeConfig = await getAcademicConfig().catch(() => null);
    await saveAssessmentConfig({ semester: activeConfig?.semester || '1', questions: DEFAULT_QUESTIONS, isActive: false });
}

export async function toggleAssessmentStatus(isActive: boolean): Promise<void> {
    const [config, activeConfig] = await Promise.all([
        getAssessmentConfig(),
        getAcademicConfig().catch(() => null),
    ]);
    await saveAssessmentConfig({ ...(config as any), semester: activeConfig?.semester || config?.semester || '1', isActive });
}

export function courseOfferingBelongsToTutor(offering: Record<string, unknown>, identifiers: Iterable<string>): boolean {
    const tutorIdentifiers = new Set(Array.from(identifiers).filter(Boolean).map(value => String(value)));
    if (tutorIdentifiers.size === 0) return false;
    return [
        offering.tutorId,
        offering.tutorFirebaseUid,
        offering.tutor_firebase_uid,
        offering.tutor,
        offering.tutor_id,
    ].some(value => value != null && tutorIdentifiers.has(String(value)));
}

export function activeCourseOfferingParams(activeConfig: Pick<AcademicConfig, 'academicYear' | 'semester'> | null | undefined): { year?: number; semester?: string } {
    const yearStart = activeConfig?.academicYear?.split('/')[0];
    const year = yearStart ? Number(yearStart) : undefined;
    return {
        year: Number.isFinite(year) ? year : undefined,
        semester: activeConfig?.semester,
    };
}

async function getActiveCourseOfferingScope(): Promise<{ year?: number; semester?: string }> {
    const activeConfig = await getAcademicConfig();
    return activeCourseOfferingParams(activeConfig);
}

async function attachTrailCounts(offerings: CourseOffering[]): Promise<CourseOffering[]> {
    const resitOfferings = offerings.filter(offering => offering.semesterType === 'RESIT');
    if (resitOfferings.length === 0) return offerings;

    const registrations = await fetchList<Record<string, unknown>>('/resit-registrations/');
    const counts = new Map<string, number>();
    registrations.forEach(registration => {
        const detail = registration.resitMountDetail;
        if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return;
        const mount = detail as Record<string, unknown>;
        const courseCode = String(mount.courseCode || '');
        const semesterId = String(mount.semesterId || '');
        const originalMountId = String(
            registration.originalMountId ||
            mount.originalMountId ||
            ''
        );
        if (!courseCode || !semesterId || !originalMountId) return;
        const key = `${courseCode}|${semesterId}|${originalMountId}`;
        counts.set(key, (counts.get(key) || 0) + 1);
    });
    const regularOfferingByKey = new Map<string, CourseOffering>();
    offerings.forEach(offering => {
        if (offering.semesterType === 'RESIT') return;
        const key = [
            offering.course.code,
            offering.year,
            offering.semester,
            offering.level ?? '',
            offering.programmeId ?? '',
        ].join('|');
        regularOfferingByKey.set(key, offering);
    });

    return offerings.map(offering => {
        if (offering.semesterType !== 'RESIT') return offering;
        const semesterId = `${offering.year}_${offering.year + 1}_${offering.semester}_RESIT`;
        const regularKey = [
            offering.course.code,
            offering.year,
            offering.semester,
            offering.level ?? '',
            offering.programmeId ?? '',
        ].join('|');
        const originalOffering = regularOfferingByKey.get(regularKey);
        const derivedTrailCount = originalOffering
            ? counts.get(`${offering.course.code}|${semesterId}|${originalOffering.id}`) || 0
            : 0;
        return {
            ...offering,
            trailCount: derivedTrailCount,
        };
    });
}

export async function fetchActiveCoursesForEntry(
    role: string,
    userId: string,
    options?: { resultEntry?: boolean; assignedToMe?: boolean },
): Promise<CourseOffering[]> {
    let offerings: CourseOffering[];
    const activeScope: { year?: number; semester?: string } = await getActiveCourseOfferingScope().catch(() => ({}));
    if (options?.resultEntry) {
        offerings = await getCourseOfferings({
            forResultsEntry: true,
            assignedToMe: options?.assignedToMe,
            semester: activeScope.semester,
            year: activeScope.year,
        });
        offerings = await attachTrailCounts(offerings);
    } else {
        offerings = await getCourseOfferings(activeScope);
    }
    if (role === 'TUTOR') {
        // Prefer the app user id passed by AuthContext, and also accept the
        // Firebase current user if it has finished hydrating after account switches.
        const { getAuth } = await import('firebase/auth');
        const currentUid = getAuth().currentUser?.uid;
        const tutorIdentifiers = new Set(
            [userId, currentUid].filter(Boolean).map(value => String(value))
        );
        try {
            const me = await apiFetch<Record<string, unknown>>('/me/');
            [
                me.id,
                me.userId,
                me.user_id,
                me.firebaseUid,
                me.firebase_uid,
                me.authUid,
                me.auth_uid,
            ].forEach(value => {
                if (value !== undefined && value !== null && String(value) !== '') {
                    tutorIdentifiers.add(String(value));
                }
            });
        } catch {
            // If the profile refresh fails, fall back to the identifiers already available.
        }
        return offerings.filter((o: any) => courseOfferingBelongsToTutor(o, tutorIdentifiers));
    }
    return offerings;
}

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

export interface SystemIntegrityReport {
    multipleActiveResults: string[];
    orphanedResults: string[];
    ghostRegistrations: number;
    invalidRegistrations: string[];
    duplicateStudentIds: string[];
    duplicateEmails: string[];
    missingAuthMappings: string[];
    missingProfileMappings: string[];
    identityConflicts: string[];
    counts: Record<string, number>;
    safePurge: {
        orphanedResultIds: number[];
        missingProfileMappingUids: string[];
    };
}

export const SystemIntegrity = {
    runDataIntegrityScan: async (): Promise<SystemIntegrityReport> => {
        // Minimal scan — count orphaned records via Django
        return apiFetch<SystemIntegrityReport>('/system/integrity/scan/');
    },
    purgeOrphanedResults: async (): Promise<number> => {
        const result = await apiFetch<{ deletedCount: number }>('/system/integrity/purge/', {
            method: 'POST',
            body: JSON.stringify({}),
        });
        return result.deletedCount;
    },
    deleteUserFullProfile,
    deleteStudentFullProfile: async (studentId: string) => deleteUserFullProfile({ id: studentId, role: 'STUDENT' as User['role'] }),
};

export async function seedDepartmentsToFirestore(): Promise<void> {
    console.warn('[apiClient] seedDepartmentsToFirestore: use Django management command instead.');
}

export async function seedCoursesCatalog(): Promise<void> {
    console.warn('[apiClient] seedCoursesCatalog: use Django management command instead.');
}

export async function adminClearCollection(collectionName: string): Promise<number> {
    // Scoped deletes only. `results` is deliberately excluded because the
    // backend has no results-only action — results are bundled into
    // `full_reset` alongside registrations, assessments, and GPA snapshots.
    // Callers that want a full reset must use `adminFullReset()`.
    const actionMap: Record<string, { action: string; key: string }> = {
        registrations:     { action: 'clear_registrations', key: 'registrations' },
        tutor_assessments: { action: 'reset_assessments',   key: 'assessments'   },
    };
    const mapping = actionMap[collectionName];
    if (!mapping) throw new Error(`Unsupported collection for scoped clear: ${collectionName}. Use adminFullReset() for full resets.`);
    const res = await apiFetch<{ deleted: Record<string, number> }>('/system/reset/', {
        method: 'POST',
        body: JSON.stringify({ action: mapping.action }),
    });
    return res.deleted?.[mapping.key] ?? 0;
}

export interface AdminFullResetSummary {
    deleted: Record<string, number>;
    total: number;
    registrations: number;
    assessments: number;
    results: number;
    academicSetup: number;
    offerings: number;
    attendance: number;
    payments: number;
    clearanceGraduation: number;
    serviceRequests: number;
    holds: number;
    schedules: number;
    assessmentSetup: number;
    auditLogs: number;
    progressionHistory: number;
    studentsReset: number;
}

export async function adminFullReset(): Promise<AdminFullResetSummary> {
    const res = await apiFetch<{ deleted: Record<string, number> }>('/system/reset/', {
        method: 'POST',
        body: JSON.stringify({ action: 'full_reset' }),
    });
    const d = res.deleted ?? {};
    const sum = (...keys: string[]) => keys.reduce((total, key) => total + (d[key] ?? 0), 0);
    return {
        deleted: d,
        total: Object.values(d).reduce((total, count) => total + count, 0),
        registrations: d.registrations ?? 0,
        assessments: d.tutor_assessments ?? d.assessments ?? 0,
        results: d.results ?? 0,
        academicSetup: sum('academic_configs', 'semesters', 'academic_sessions'),
        offerings: d.course_offerings ?? 0,
        attendance: sum('attendance_records', 'attendance_corrections'),
        payments: sum('payments', 'student_bill_items', 'student_bills'),
        clearanceGraduation: sum('clearance_items', 'clearance_records', 'graduation_records'),
        serviceRequests: d.service_requests ?? 0,
        holds: d.holds ?? 0,
        schedules: sum('class_schedules', 'exam_slots', 'calendar_events'),
        assessmentSetup: sum('assessment_configs', 'assessment_components'),
        auditLogs: d.audit_logs ?? 0,
        progressionHistory: d.programme_year_history ?? 0,
        studentsReset: d.students_reset ?? 0,
    };
}

export async function purgeAllStudents(): Promise<{ deletedCount: number }> {
    console.warn('[apiClient] purgeAllStudents: use Django management command instead.');
    return { deletedCount: 0 };
}

export async function uploadServiceRequestDocument(
    requestId: string,
    file: File,
): Promise<string> {
    // File uploads continue through Firebase Storage (not Firestore)
    // This is a storage concern, not a data concern
    const { auth, authReady } = await import('../../firebaseConfig');
    await authReady;
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Document upload needs your school sign-in. Sign out and sign in again.');
    const { getStorage, ref, uploadBytes, getDownloadURL } = await import('firebase/storage');
    const storage = getStorage();

    // Validate
    const MAX_SIZE = 10 * 1024 * 1024; // 10MB
    const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (file.size > MAX_SIZE) throw new Error('File size exceeds 10MB limit.');
    if (!ALLOWED_TYPES.includes(file.type)) throw new Error('File type not allowed. Use PDF or image files.');

    const ext = file.name.split('.').pop() || 'pdf';
    const storageRef = ref(storage, `service_requests/${uid}/${requestId.replace(/\//g, '_')}/document.${ext}`);
    await uploadBytes(storageRef, file);
    const url = await getDownloadURL(storageRef);

    return url;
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

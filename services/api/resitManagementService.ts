import type { AcademicResult, Student } from '../../types';
import { apiFetch, fetchList, mapResult, mapStudent, qs } from './_shared';

/*
 * Implementation findings:
 * - Result entry receives CourseOffering rows from /course-offerings/.
 * - Existing /resit-registrations/ exposes confirmed ResitRegistration rows.
 * - No new endpoint is required; this service groups existing resit registrations
 *   and joins them with resit AcademicResult rows for score-entry state.
 */

export type ResitDisplayStatus =
    | 'eligible'
    | 'confirmed'
    | 'pending_payment'
    | 'graded'
    | 'not_registered';

export interface ResitManagementRecord {
    id: string;
    semesterId: string;
    resitMountId: string;
    originalResultId: string;
    studentPk: number;
    studentId: string;
    studentName: string;
    courseCode: string;
    courseTitle: string;
    date: string;
    venue: string;
    trailStatus: ResitDisplayStatus;
    confirmationStatus: ResitDisplayStatus;
    scoreEntered: boolean;
    score?: number;
    resultStatus?: string;
    originalScore?: number;
    originalGrade?: string;
    originalStatus?: string;
    originalMountId?: string;
    originalSemesterId?: string;
}

export interface ResitCourseSummary {
    id: string;
    semesterId: string;
    courseCode: string;
    courseTitle: string;
    resitMountId: string;
    date: string;
    venue: string;
    totalTrailRecords: number;
    confirmedCount: number;
    gradedCount: number;
    records: ResitManagementRecord[];
}

export interface ResitManagementData {
    periods: string[];
    summaries: ResitCourseSummary[];
}

type StudentWithPk = Student & { djangoPk?: number | string };

interface ResitMountDetail {
    id?: number | string;
    courseCode?: string;
    courseTitle?: string;
    semesterId?: string;
    date?: string;
    venue?: string;
}

interface RawResitRegistration {
    id?: number | string;
    student?: number | string;
    resitMount?: number | string;
    resitMountDetail?: ResitMountDetail;
    originalResult?: number | string;
    registeredAt?: string;
    studentName?: string;
    studentIdNumber?: string;
    originalScore?: number;
    originalGrade?: string;
    originalStatus?: string;
    originalMountId?: string;
    originalSemesterId?: string;
}

const asRecord = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};

const asString = (value: unknown): string =>
    value === undefined || value === null ? '' : String(value);

const asNumber = (value: unknown): number | undefined => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
};

export const mapResitRecord = (
    raw: RawResitRegistration,
    resultByStudentCoursePeriod: Map<string, AcademicResult>,
    studentByKey: Map<string, StudentWithPk>,
): ResitManagementRecord => {
    const mount = asRecord(raw.resitMountDetail);
    const semesterId = asString(mount.semesterId);
    const courseCode = asString(mount.courseCode);
    const rawStudentKey = asString(raw.student);
    const student = studentByKey.get(rawStudentKey) || studentByKey.get(asString(raw.studentIdNumber));
    const studentId = asString(raw.studentIdNumber || student?.studentId || raw.student);
    const result = resultByStudentCoursePeriod.get(`${studentId}|${courseCode}|${semesterId}`);
    const scoreEntered = result?.examScore !== undefined && result.examScore !== null;

    return {
        id: asString(raw.id),
        semesterId,
        resitMountId: asString(raw.resitMount || mount.id),
        originalResultId: asString(raw.originalResult),
        studentPk: asNumber(raw.student) ?? 0,
        studentId,
        studentName: asString(raw.studentName || student?.name || studentId),
        courseCode,
        courseTitle: asString(mount.courseTitle),
        date: asString(mount.date),
        venue: asString(mount.venue),
        trailStatus: 'eligible',
        confirmationStatus: 'confirmed',
        scoreEntered,
        score: scoreEntered ? result?.score : undefined,
        resultStatus: result?.status,
        originalScore: asNumber(raw.originalScore),
        originalGrade: asString(raw.originalGrade),
        originalStatus: asString(raw.originalStatus),
        originalMountId: asString(raw.originalMountId),
        originalSemesterId: asString(raw.originalSemesterId),
    };
};

export const mapResitCourseSummary = (
    semesterId: string,
    courseCode: string,
    courseTitle: string,
    resitMountId: string,
    date: string,
    venue: string,
    records: ResitManagementRecord[],
): ResitCourseSummary => ({
    id: `${semesterId}|${courseCode}`,
    semesterId,
    courseCode,
    courseTitle,
    resitMountId,
    date,
    venue,
    totalTrailRecords: records.length,
    confirmedCount: records.filter(record => record.confirmationStatus === 'confirmed').length,
    gradedCount: records.filter(record => record.scoreEntered).length,
    records,
});

export async function getResitManagementData(period?: string): Promise<ResitManagementData> {
    const [registrations, rawStudents] = await Promise.all([
        fetchList<RawResitRegistration>('/resit-registrations/'),
        fetchList<Record<string, unknown>>('/students/?page_size=1000'),
    ]);
    const studentByKey = new Map<string, StudentWithPk>();
    rawStudents.map(mapStudent).forEach(student => {
        const row = student as StudentWithPk;
        if (row.djangoPk) studentByKey.set(asString(row.djangoPk), row);
        if (row.studentId) studentByKey.set(row.studentId, row);
        if (row.id) studentByKey.set(row.id, row);
    });
    const periods = Array.from(new Set(
        registrations
            .map(reg => asString(asRecord(reg.resitMountDetail).semesterId))
            .filter(Boolean),
    )).sort();

    const resultRows = (
        await Promise.all(
            periods.map(semesterId =>
                fetchList<Record<string, unknown>>(`/results/${qs({ semester_id: semesterId })}`),
            ),
        )
    ).flat().map(mapResult);

    const resultByStudentCoursePeriod = new Map<string, AcademicResult>();
    resultRows.forEach(result => {
        resultByStudentCoursePeriod.set(`${result.studentId}|${result.courseCode}|${result.semesterId || ''}`, result);
    });

    const records = registrations
        .map(reg => mapResitRecord(reg, resultByStudentCoursePeriod, studentByKey))
        .filter(record => record.semesterId)
        .filter(record => !period || record.semesterId === period);

    const grouped = new Map<string, ResitManagementRecord[]>();
    records.forEach(record => {
        const key = `${record.semesterId}|${record.courseCode}`;
        grouped.set(key, [...(grouped.get(key) || []), record]);
    });

    const summaries = Array.from(grouped.values())
        .map(group => mapResitCourseSummary(
            group[0].semesterId,
            group[0].courseCode,
            group[0].courseTitle,
            group[0].resitMountId,
            group[0].date,
            group[0].venue,
            group.sort((a, b) => a.studentId.localeCompare(b.studentId)),
        ))
        .sort((a, b) => a.semesterId.localeCompare(b.semesterId) || a.courseCode.localeCompare(b.courseCode));

    return { periods, summaries };
}

export async function updateResitMountDetails(
    resitMountId: string,
    data: { date: string; venue: string },
): Promise<ResitMountDetail> {
    return apiFetch<ResitMountDetail>(`/resits/${encodeURIComponent(resitMountId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(data),
    });
}

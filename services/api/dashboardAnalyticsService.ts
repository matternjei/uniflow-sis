import type {
    DashboardLevelCountsResponse,
    DashboardProgrammeCountsResponse,
    StudentAnalyticsFilters,
    StudentAnalyticsResponse,
} from '../../types';
import { apiFetch, apiFetchText, qs } from './_shared';

function analyticsQuery(filters?: StudentAnalyticsFilters): string {
    return qs({
        academic_session_id: filters?.academicSessionId,
        department: filters?.department,
        programme: filters?.programme,
        level: filters?.level,
        gender: filters?.gender,
        completion_year: filters?.completionYear,
        graduation_year: filters?.graduationYear,
        search: filters?.search,
        page: filters?.page,
        page_size: filters?.pageSize,
    });
}

export function getDashboardLevelCounts(filters?: Pick<StudentAnalyticsFilters, 'academicSessionId'>): Promise<DashboardLevelCountsResponse> {
    return apiFetch<DashboardLevelCountsResponse>(`/dashboard/level-counts/${analyticsQuery(filters)}`);
}

export function getDashboardProgrammeCounts(filters?: Pick<StudentAnalyticsFilters, 'academicSessionId'>): Promise<DashboardProgrammeCountsResponse> {
    return apiFetch<DashboardProgrammeCountsResponse>(`/dashboard/programme-counts/${analyticsQuery(filters)}`);
}

export function getDashboardGraduationEligible(filters?: Pick<StudentAnalyticsFilters, 'academicSessionId'>): Promise<DashboardProgrammeCountsResponse> {
    return apiFetch<DashboardProgrammeCountsResponse>(`/dashboard/graduation-eligible/${analyticsQuery(filters)}`);
}

export function getDashboardEarlierCompletion(filters?: Pick<StudentAnalyticsFilters, 'academicSessionId'>): Promise<DashboardProgrammeCountsResponse> {
    return apiFetch<DashboardProgrammeCountsResponse>(`/dashboard/earlier-completion/${analyticsQuery(filters)}`);
}

export function getStudentAnalytics(filters?: StudentAnalyticsFilters): Promise<StudentAnalyticsResponse> {
    return apiFetch<StudentAnalyticsResponse>(`/dashboard/student-analytics/${analyticsQuery(filters)}`);
}

export function studentAnalyticsExportPath(filters?: StudentAnalyticsFilters): string {
    return `/dashboard/student-analytics/export/${analyticsQuery(filters)}`;
}

export function exportStudentAnalyticsCsv(filters?: StudentAnalyticsFilters): Promise<string> {
    return apiFetchText(studentAnalyticsExportPath(filters));
}

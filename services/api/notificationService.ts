/**
 * notificationService.ts — decomposed from services/apiClient.ts (Rule 2).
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

// ─── Announcements ───────────────────────────────────────────────────────────

export async function getAnnouncements(role?: string, department?: string): Promise<Announcement[]> {
    return fetchList<Announcement>(`/announcements/${qs({ role, department })}`);
}

export async function createAnnouncement(announcement: Partial<Announcement>): Promise<Announcement> {
    return apiFetch<Announcement>('/announcements/', { method: 'POST', body: JSON.stringify(announcement) });
}

export async function deleteAnnouncement(id: string): Promise<void> {
    await apiFetch(`/announcements/${id}/`, { method: 'DELETE' });
}

// ─── Notifications ───────────────────────────────────────────────────────────

export async function getNotifications(userId?: string): Promise<AppNotification[]> {
    return fetchList<AppNotification>(`/notifications/${qs({ user: userId })}`);
}

export async function markNotificationRead(notificationId: string): Promise<void> {
    await apiFetch(`/notifications/${notificationId}/`, { method: 'PATCH', body: JSON.stringify({ is_read: true }) });
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
    const notifs = await getNotifications(userId);
    await Promise.all(notifs.filter(n => !n.isRead).map(n => markNotificationRead(String((n as AppNotification & { id: number }).id))));
}

export async function createNotification(data: Partial<AppNotification>): Promise<AppNotification> {
    return apiFetch<AppNotification>('/notifications/', { method: 'POST', body: JSON.stringify(data) });
}

export async function deleteNotificationById(id: string): Promise<void> {
    await apiFetch(`/notifications/${id}/`, { method: 'DELETE' });
}

// ─── Phase 4: SMS ────────────────────────────────────────────────────────────

export async function getSmsLogs(): Promise<Record<string, unknown>[]> {
    return fetchList('/sms-logs/');
}

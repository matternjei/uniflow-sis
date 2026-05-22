/**
 * permissionsService.ts — decomposed from services/apiClient.ts (Rule 2).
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
import { apiFetch } from './_shared';

// ─── RBAC: Permissions & Roles ────────────────────────────────────────────────

export interface PermissionNode {
    codename: string;
    name: string;
}

export interface PermissionModule {
    module: string;
    permissions: PermissionNode[];
}

export interface RoleTemplate {
    id: number;
    name: string;
    permissions: string[];
    userCount: number;
}

export interface UserPermissions {
    userId: string;
    baseRoles: string[];
    groupPermissions: string[];
    userOverrides: string[];
    deniedPermissions: string[];
    effectivePermissions: string[];
}

export async function getPermissionTree(): Promise<PermissionModule[]> {
    const data = await apiFetch<{ modules: PermissionModule[] }>('/permissions/tree/');
    return data.modules;
}

export async function getRoleTemplates(): Promise<RoleTemplate[]> {
    const data = await apiFetch<{ roles: RoleTemplate[] }>('/roles/');
    return data.roles;
}

export async function getUserPermissions(userId: string): Promise<UserPermissions> {
    return apiFetch<UserPermissions>(`/users/${userId}/permissions/`);
}

export async function updateUserPermissions(
    userId: string,
    updates: {
        baseRole?: string;
        addPermissions?: string[];
        removePermissions?: string[];
    }
): Promise<UserPermissions> {
    return apiFetch<UserPermissions>(`/users/${userId}/permissions/`, {
        method: 'POST',
        body: JSON.stringify(updates),
    });
}

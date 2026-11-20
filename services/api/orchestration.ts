/**
 * Phase 3 — Orchestration endpoints (MountingService + PromotionService HTTP wrappers).
 *
 * Two-step preview → confirm flow for admin bulk ops. Backend endpoints are
 * idempotent per Architecture Rule 8; a second confirm call creates zero
 * additional records.
 *
 * NOTE: apiFetch() auto-converts response keys from snake_case → camelCase
 * and request body keys from camelCase → snake_case. All interfaces here
 * use camelCase to match the post-conversion JS objects.
 */

import { apiFetch } from './_shared';
import type { PromotionCardStatusResponse } from '../../types';

export interface MountPreviewEntry {
    courseCode: string;
    courseName: string;
    creditHours: number;
    level: number;
}

export interface MountPreviewResponse {
    programmeId: number;
    semesterId: number;
    semesterLabel: string;
    level: number;
    toMount: MountPreviewEntry[];
    alreadyMounted: MountPreviewEntry[];
    totalToMount: number;
}

export interface MountResult {
    created: string[];
    skipped: string[];
}

export async function previewBulkMount(
    body: { programmeId: number; semesterId: number; level: number }
): Promise<MountPreviewResponse> {
    return apiFetch<MountPreviewResponse>('/mounting/preview/', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

export async function bulkMountCourses(
    body: { programmeId: number; semesterId: number; level: number }
): Promise<MountResult> {
    return apiFetch<MountResult>('/mounting/bulk-mount/', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

export async function cloneResitOfferings(
    body: { regularSemesterId: number; resitSemesterId: number }
): Promise<MountResult> {
    return apiFetch<MountResult>('/mounting/clone-resit/', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

export interface ResitWorkflowSemester {
    id: number;
    label: string;
    academicSession: string;
    semesterNumber: number;
    semesterType: 'REGULAR' | 'RESIT';
}

export interface ResitWorkflowOffering {
    courseCode: string;
    courseTitle: string;
    level: number;
    programmeId: string;
}

export interface ResitWorkflowFailedCourse {
    courseCode: string;
    score: number | null;
    grade: string;
    registrationExisting: boolean;
}

export interface ResitWorkflowStudent {
    studentPk: number;
    studentId: string;
    studentName: string;
    failedCourses: ResitWorkflowFailedCourse[];
}

export interface ResitWorkflowSetupResponse {
    dryRun: boolean;
    regularSemester: ResitWorkflowSemester;
    resitSemester: ResitWorkflowSemester;
    offeringsToClone: ResitWorkflowOffering[];
    offeringsAlreadyExist: ResitWorkflowOffering[];
    offeringsToCloneCount: number;
    offeringsAlreadyExistCount: number;
    studentsWithFailures: number;
    failedCourseCount: number;
    unverifiedServiceSources: number;
    students: ResitWorkflowStudent[];
    registrationsToCreate: number;
    registrationsAlreadyExist: number;
    offeringsCloned?: string[];
    offeringsSkipped?: string[];
    mountsCreated?: string[];
    registrationsCreated?: string[];
    registrationsSkipped?: string[];
    notificationsCreated?: number;
}

export async function setupResitWorkflow(
    body: { regularSemesterId: number; dryRun?: boolean }
): Promise<ResitWorkflowSetupResponse> {
    return apiFetch<ResitWorkflowSetupResponse>('/resit-workflow/setup/', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

export interface CloneSemesterSection {
    toCreate: string[];
    alreadyPresent: string[];
}

export interface CloneSemesterResponse {
    sourceSemesterId: number;
    targetSemesterId: number;
    offerings: CloneSemesterSection;
    fees: CloneSemesterSection;
    config: { toCreate: boolean; alreadyPresent: boolean };
    dryRun: boolean;
    createdOfferings?: string[];
    createdFees?: string[];
    createdConfig?: boolean;
}

export async function cloneSemesterSetup(
    body: {
        sourceSemesterId: number;
        targetSemesterId: number;
        includeOfferings?: boolean;
        includeFees?: boolean;
        includeConfig?: boolean;
        dryRun?: boolean;
    },
): Promise<CloneSemesterResponse> {
    return apiFetch<CloneSemesterResponse>('/mounting/clone-semester/', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

export interface PromotionPreviewStudent {
    studentId: string;
    name: string;
    currentYear: number;
    newYear: number;
    newLevel: number | null;
    outcome?: string;
    carryForwardCourseCodes?: string[];
}

export interface PromotionPreviewResponse {
    academicSession: string;
    eligibleCount: number;
    students: PromotionPreviewStudent[];
}

export interface PromotionResult {
    promoted: string[];
    skipped: string[];
}

export async function previewPromotion(
    body: { academicSessionId: number }
): Promise<PromotionPreviewResponse> {
    return apiFetch<PromotionPreviewResponse>('/promotion/preview/', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

export async function promoteStudentsBatch(
    body: { academicSessionId: number }
): Promise<PromotionResult> {
    return apiFetch<PromotionResult>('/promotion/promote/', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

export type BulkPromoteAction = 'promote' | 'skip' | 'standing';
export type BulkPromoteSkipReason =
    | 'already_promoted'
    | 'level_cap'
    | 'resit_window_open'
    | 'repeat_rule'
    | 'withdrawal_rule'
    | 'second_repeat_withdrawal'
    | 'attendance_not_recorded'
    | 'attendance_barred'
    | 'blocked_standing'
    | 'incomplete_results'
    | 'target_level_mismatch'
    | string;

export interface BulkPromotePlanRow {
    studentId: string;
    action: BulkPromoteAction;
    reason?: BulkPromoteSkipReason;
    recommendedStanding?: string;
    outcome?: string;
    carryForwardCourseCodes?: string[];
    liveFailedCount?: number;
    currentYear?: number;
    newYear?: number;
    newLevel?: number | null;
}

export interface BulkPromoteResponse {
    academicSession: string;
    eligibleCount: number;
    promoteCount: number;
    skipCount: number;
    plan: BulkPromotePlanRow[];
    dryRun: boolean;
    promoted?: string[];
    skipped?: string[];
}

export async function bulkPromoteAllEligible(
    body: { academicSessionId: number; dryRun?: boolean }
): Promise<BulkPromoteResponse> {
    return apiFetch<BulkPromoteResponse>('/promotion/bulk-promote-all/', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

export async function getPromotionCardStatus(
    academicSessionId: string | number,
): Promise<PromotionCardStatusResponse> {
    return apiFetch<PromotionCardStatusResponse>(
        `/promotion/card-status/?academic_session_id=${encodeURIComponent(String(academicSessionId))}`,
    );
}

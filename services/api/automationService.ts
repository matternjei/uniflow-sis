/**
 * Automation orchestration client.
 *
 * Wraps the /automation/* endpoints. Each call mirrors the backend service
 * shape: pass `dryRun: true` for a preview that writes nothing, then call
 * again with `dryRun: false` to commit.
 */

import { apiFetch } from './_shared';

export interface DebarmentPlanEntry {
    studentPk: number;
    studentId: string;
    absences: number;
    reason?: 'already_held';
}

export interface DebarmentResponse {
    threshold: number;
    eligibleCount: number;
    placeCount: number;
    skipCount: number;
    toPlace: DebarmentPlanEntry[];
    skipped: DebarmentPlanEntry[];
    dryRun: boolean;
    placed?: string[];
}

export async function applyDebarmentHolds(
    body: { dryRun?: boolean } = {},
): Promise<DebarmentResponse> {
    return apiFetch<DebarmentResponse>('/automation/apply-debarment/', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

export interface TrailGenerationResponse {
    sourceSemesterId: string;
    targetSemesterId: string;
    failedResultCount: number;
    distinctCourses: number;
    mountsToCreate: number;
    registrationsToCreate: number;
    dryRun: boolean;
    createdMounts?: string[];
    createdRegistrations?: string[];
    skippedRegistrations?: string[];
}

export async function generateTrailRegistrations(
    body: {
        sourceSemesterId: string;
        targetSemesterId: string;
        targetVenue?: string;
        targetDate?: string;
        dryRun?: boolean;
    },
): Promise<TrailGenerationResponse> {
    return apiFetch<TrailGenerationResponse>('/automation/generate-trails/', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

export interface BulkClearancePlanEntry {
    studentId: string;
    studentPk: number;
    action: 'initiate' | 'skip';
    reason?: string;
    preCleared?: string[];
}

export interface BulkClearanceResponse {
    eligibleCount: number;
    initiateCount: number;
    skipCount: number;
    plan: BulkClearancePlanEntry[];
    dryRun: boolean;
    initiated?: string[];
    preClearedPerStudent?: Record<string, string[]>;
}

export async function bulkInitiateClearance(
    body: { dryRun?: boolean } = {},
): Promise<BulkClearanceResponse> {
    return apiFetch<BulkClearanceResponse>('/automation/bulk-clearance/', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

export interface RecalcGpaResponse {
    semesterId: string;
    recalculatedCount: number;
    recalculated: string[];
}

export async function recalcGpa(
    body: { semesterId: string; studentIds?: string[] },
): Promise<RecalcGpaResponse> {
    return apiFetch<RecalcGpaResponse>('/automation/recalc-gpa/', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

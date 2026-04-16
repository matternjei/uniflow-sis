/**
 * Phase 3 — Orchestration endpoints (MountingService + PromotionService HTTP wrappers).
 *
 * Two-step preview → confirm flow for admin bulk ops. Backend endpoints are
 * idempotent per Architecture Rule 8; a second confirm call creates zero
 * additional records.
 */

import { apiFetch } from './_shared';

export interface MountPreviewEntry {
    course_code: string;
    course_name: string;
    credit_hours: number;
    level: number;
}

export interface MountPreviewResponse {
    programme_id: number;
    semester_id: number;
    semester_label: string;
    level: number;
    to_mount: MountPreviewEntry[];
    already_mounted: MountPreviewEntry[];
    total_to_mount: number;
}

export interface MountResult {
    created: string[];
    skipped: string[];
}

export async function previewBulkMount(
    body: { programme_id: number; semester_id: number; level: number }
): Promise<MountPreviewResponse> {
    return apiFetch<MountPreviewResponse>('/mounting/preview/', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

export async function bulkMountCourses(
    body: { programme_id: number; semester_id: number; level: number }
): Promise<MountResult> {
    return apiFetch<MountResult>('/mounting/bulk-mount/', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

export async function cloneResitOfferings(
    body: { regular_semester_id: number; resit_semester_id: number }
): Promise<MountResult> {
    return apiFetch<MountResult>('/mounting/clone-resit/', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

export interface PromotionPreviewStudent {
    student_id: string;
    name: string;
    current_year: number;
    new_year: number;
    new_level: number | null;
}

export interface PromotionPreviewResponse {
    academic_session: string;
    eligible_count: number;
    students: PromotionPreviewStudent[];
}

export interface PromotionResult {
    promoted: string[];
    skipped: string[];
}

export async function previewPromotion(
    body: { academic_session_id: number }
): Promise<PromotionPreviewResponse> {
    return apiFetch<PromotionPreviewResponse>('/promotion/preview/', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

export async function promoteStudentsBatch(
    body: { academic_session_id: number }
): Promise<PromotionResult> {
    return apiFetch<PromotionResult>('/promotion/promote/', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

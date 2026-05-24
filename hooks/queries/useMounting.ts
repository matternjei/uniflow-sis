import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
    previewBulkMount,
    bulkMountCourses,
    cloneResitOfferings,
    setupResitWorkflow,
} from '../../services/api/orchestration';
import { OFFERING_KEYS, RESULT_KEYS } from './keys';

/**
 * Preview is read-only; exposing it as a mutation keeps the UI's preview →
 * confirm pair symmetric and avoids stale cached previews as admins tweak
 * programme/semester/level inputs.
 */
export function usePreviewBulkMount() {
    return useMutation({
        mutationFn: previewBulkMount,
    });
}

export function useBulkMountCourses() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: bulkMountCourses,
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: OFFERING_KEYS.all });
        },
    });
}

export function useCloneResitOfferings() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: cloneResitOfferings,
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: OFFERING_KEYS.all });
            qc.invalidateQueries({ queryKey: RESULT_KEYS.all });
        },
    });
}

export function useSetupResitWorkflow() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: setupResitWorkflow,
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: OFFERING_KEYS.all });
            qc.invalidateQueries({ queryKey: RESULT_KEYS.all });
        },
    });
}

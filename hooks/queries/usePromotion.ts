import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
    previewPromotion,
    promoteStudentsBatch,
    bulkPromoteAllEligible,
} from '../../services/api/orchestration';
import { STUDENT_KEYS } from './keys';

export function usePreviewPromotion() {
    return useMutation({
        mutationFn: previewPromotion,
    });
}

export function usePromoteStudentsBatch() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: promoteStudentsBatch,
        onSuccess: (result) => {
            qc.invalidateQueries({ queryKey: STUDENT_KEYS.all });
            (result.promoted ?? []).forEach((sid) => {
                qc.invalidateQueries({ queryKey: STUDENT_KEYS.detail(sid) });
            });
        },
    });
}

export function useBulkPromoteAllEligible() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: bulkPromoteAllEligible,
        onSuccess: (result) => {
            if (result.dryRun) return;
            qc.invalidateQueries({ queryKey: STUDENT_KEYS.all });
            (result.promoted ?? []).forEach((sid) => {
                qc.invalidateQueries({ queryKey: STUDENT_KEYS.detail(sid) });
            });
        },
    });
}

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
    getResults,
    updateResult,
    publishResults,
    deptApproveResults,
    principalApproveResults,
} from '../../services/api';
import type { AcademicResult } from '../../types';
import { RESULT_KEYS, STUDENT_KEYS } from './keys';

export function useResults(params?: Parameters<typeof getResults>[0]) {
    return useQuery({
        queryKey: [...RESULT_KEYS.all, params ?? null],
        queryFn: () => getResults(params),
    });
}

export function useUpdateResultScore() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data }: { id: string | number; data: Partial<AcademicResult> }) =>
            updateResult(id, data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: RESULT_KEYS.all });
        },
    });
}

export function useBulkApproveResults() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async ({ ids, stage }: { ids: string[]; stage: 'dept' | 'principal' }): Promise<{ approved: number; edited?: number }> => {
            if (stage === 'dept') {
                return deptApproveResults(ids);
            }
            const res = await principalApproveResults(ids);
            return { approved: res.updated };
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: RESULT_KEYS.all });
        },
    });
}

export function usePublishResults() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async ({ ids, studentIds }: { ids: string[]; studentIds?: string[] }) => {
            const r = await publishResults(ids);
            return { r, studentIds };
        },
        onSuccess: ({ studentIds }) => {
            qc.invalidateQueries({ queryKey: RESULT_KEYS.all });
            (studentIds ?? []).forEach((sid) => {
                qc.invalidateQueries({ queryKey: STUDENT_KEYS.transcript(sid) });
                qc.invalidateQueries({ queryKey: STUDENT_KEYS.detail(sid) });
            });
        },
    });
}

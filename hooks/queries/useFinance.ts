import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
    getStudentBills,
    getFeeItems,
    recordPayment,
    saveAcademicConfig,
} from '../../services/api';
import { FINANCE_KEYS, STUDENT_KEYS, ACADEMIC_CONFIG_KEY } from './keys';

export function useStudentBills(studentDjangoPk?: number) {
    return useQuery({
        queryKey: studentDjangoPk ? FINANCE_KEYS.billByStudent(studentDjangoPk) : FINANCE_KEYS.bills,
        queryFn: () => getStudentBills(studentDjangoPk),
    });
}

export function useFeeItems(semesterId?: string) {
    return useQuery({
        queryKey: [...FINANCE_KEYS.feeItems, semesterId ?? null],
        queryFn: () => getFeeItems(semesterId),
    });
}

export function useRecordPayment() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (data: Parameters<typeof recordPayment>[0]) => recordPayment(data),
        onSuccess: (_, data) => {
            qc.invalidateQueries({ queryKey: FINANCE_KEYS.bills });
            const sid = data.student ?? data.studentId;
            if (sid !== undefined && sid !== null) {
                qc.invalidateQueries({ queryKey: STUDENT_KEYS.detail(sid) });
            }
        },
    });
}

/**
 * Toggles fee_gate_open (or any AcademicConfig field). Per Phase 3 Task 3.5,
 * this invalidates both academicConfig and finance.bills — flipping the gate
 * changes which students can register, which shifts bill statuses downstream.
 */
export function useToggleAcademicConfig() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (config: Parameters<typeof saveAcademicConfig>[0]) => saveAcademicConfig(config),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ACADEMIC_CONFIG_KEY });
            qc.invalidateQueries({ queryKey: FINANCE_KEYS.bills });
        },
    });
}

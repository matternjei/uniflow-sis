import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getResults,
  getAllResults,
  submitResult,
  updateResult,
  getDeptPendingResults,
  getPrincipalPendingResults,
  deptApproveResults,
  principalApproveResults,
  publishResults,
} from '../services/dataService';
import type { AcademicResult } from '../types';

export function useResults(studentId?: string) {
  return useQuery<AcademicResult[]>({
    queryKey: ['results', studentId],
    queryFn: () => getResults({ student: studentId }),
    enabled: !!studentId,
  });
}

export function useAllResults(filters?: { semesterId?: string; status?: string }) {
  return useQuery<AcademicResult[]>({
    queryKey: ['results', 'all', filters],
    queryFn: () => getAllResults(filters ? { semester_id: filters.semesterId, status: filters.status } : undefined),
  });
}

export function useDeptPendingResults() {
  return useQuery<AcademicResult[]>({
    queryKey: ['results', 'dept-pending'],
    queryFn: () => getDeptPendingResults(),
  });
}

export function usePrincipalPendingResults() {
  return useQuery<AcademicResult[]>({
    queryKey: ['results', 'principal-pending'],
    queryFn: () => getPrincipalPendingResults(),
  });
}

export function useSubmitResult() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (result: Partial<AcademicResult>) => submitResult(result),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['results'] }),
  });
}

export function useUpdateResult() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, updates }: { id: string; updates: Partial<AcademicResult> }) =>
      updateResult(id, updates),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['results'] }),
  });
}

export function useDeptApprove() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => deptApproveResults(ids),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['results'] }),
  });
}

export function usePrincipalApprove() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => principalApproveResults(ids),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['results'] }),
  });
}

export function usePublishResults() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => publishResults(ids),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['results'] }),
  });
}

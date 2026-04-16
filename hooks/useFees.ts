import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getFeeItems,
  getStudentBills,
  getStudentBill,
  getStudentBillItems,
  addFeeItem,
  updateFeeItem,
  deactivateFeeItem,
  generateStudentBill,
  recordManualPayment,
  getPayments,
  recordPayment,
} from '../services/dataService';
import type { FeeItem, StudentBill, StudentBillItem, PaymentRecord } from '../types';

export function useFeeItems() {
  return useQuery<FeeItem[]>({
    queryKey: ['feeItems'],
    queryFn: () => getFeeItems(),
  });
}

export function useStudentBills(studentId?: string) {
  return useQuery<StudentBill[]>({
    queryKey: ['bills', studentId],
    queryFn: () => getStudentBills(studentId != null ? Number(studentId) : undefined),
  });
}

export function useStudentBill(studentId: string, semesterId: string) {
  return useQuery<StudentBill>({
    queryKey: ['bill', studentId, semesterId],
    queryFn: () => getStudentBill(studentId, semesterId),
    enabled: !!studentId && !!semesterId,
  });
}

export function useStudentBillItems(billId: string) {
  return useQuery<StudentBillItem[]>({
    queryKey: ['billItems', billId],
    queryFn: () => getStudentBillItems(billId),
    enabled: !!billId,
  });
}

export function usePayments(studentId?: string) {
  return useQuery<PaymentRecord[]>({
    queryKey: ['payments', studentId],
    queryFn: () => getPayments(studentId != null ? Number(studentId) : undefined),
  });
}

export function useAddFeeItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (item: Partial<FeeItem>) => addFeeItem(item),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['feeItems'] }),
  });
}

export function useUpdateFeeItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, updates }: { id: string; updates: Partial<FeeItem> }) =>
      updateFeeItem(id, updates),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['feeItems'] }),
  });
}

export function useRecordPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Parameters<typeof recordPayment>[0]) => recordPayment(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['payments'] });
      qc.invalidateQueries({ queryKey: ['bills'] });
    },
  });
}

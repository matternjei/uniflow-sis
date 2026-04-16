import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getStudents, updateStudentProfile, searchStudents } from '../services/dataService';
import type { Student } from '../types';

export function useStudents() {
  return useQuery<Student[]>({
    queryKey: ['students'],
    queryFn: () => getStudents(),
  });
}

export function useStudentSearch(query: string) {
  return useQuery<Student[]>({
    queryKey: ['students', 'search', query],
    queryFn: () => searchStudents(query),
    enabled: query.length >= 2,
  });
}

export function useUpdateStudent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, updates }: { id: string; updates: Partial<Student> }) =>
      updateStudentProfile(id, updates),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['students'] }),
  });
}

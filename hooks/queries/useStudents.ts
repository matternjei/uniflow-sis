import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
    getStudents,
    getStudentById,
    updateStudent,
    getStudentTranscript,
} from '../../services/api/studentService';
import type { Student } from '../../types';
import { STUDENT_KEYS } from './keys';

export function useStudents(params?: Parameters<typeof getStudents>[0]) {
    return useQuery({
        queryKey: [...STUDENT_KEYS.all, params ?? null],
        queryFn: () => getStudents(params),
    });
}

export function useStudent(id: string) {
    return useQuery({
        queryKey: STUDENT_KEYS.detail(id),
        queryFn: () => getStudentById(id),
        enabled: !!id,
    });
}

export function useStudentTranscript(studentId: string) {
    return useQuery({
        queryKey: STUDENT_KEYS.transcript(studentId),
        queryFn: () => getStudentTranscript(studentId),
        enabled: !!studentId,
    });
}

export function useUpdateStudent() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data }: { id: string; data: Partial<Student> }) =>
            updateStudent(id, data),
        onSuccess: (_, { id }) => {
            qc.invalidateQueries({ queryKey: STUDENT_KEYS.detail(id) });
            qc.invalidateQueries({ queryKey: STUDENT_KEYS.all });
        },
    });
}

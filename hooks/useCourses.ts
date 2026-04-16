import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getCourses,
  getCourseOfferings,
  addCourse,
  updateCourse,
  deleteCourse,
  registerCourse,
  getStudentRegistrations,
} from '../services/dataService';
import type { Course, CourseOffering } from '../types';

export function useCourses() {
  return useQuery<Course[]>({
    queryKey: ['courses'],
    queryFn: () => getCourses() as unknown as Promise<Course[]>,
  });
}

export function useCourseOfferings(filters?: { semester?: string; year?: string | number }) {
  return useQuery<CourseOffering[]>({
    queryKey: ['courseOfferings', filters],
    queryFn: () => getCourseOfferings(filters ? {
      ...filters,
      year: filters.year != null ? Number(filters.year) : undefined,
    } : undefined),
  });
}

export function useStudentRegistrations(studentId: string) {
  return useQuery({
    queryKey: ['registrations', studentId],
    queryFn: () => getStudentRegistrations(studentId),
    enabled: !!studentId,
  });
}

export function useAddCourse() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (course: Partial<Course>) => addCourse(course),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['courses'] }),
  });
}

export function useUpdateCourse() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, updates }: { id: string; updates: Partial<Course> }) =>
      updateCourse(id, updates),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['courses'] }),
  });
}

export function useDeleteCourse() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteCourse(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['courses'] }),
  });
}

export function useRegisterCourse() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { student: number; offering: number; registration_type?: 'REGULAR' | 'TRAIL'; semester_id?: string }) =>
      registerCourse(data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['registrations'] }),
  });
}

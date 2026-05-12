import { useQuery } from '@tanstack/react-query';
import { getOfficialStudentTranscript, getStudentTranscript } from '../services/dataService';
import type { TranscriptResponse } from '../types';

/**
 * Phase 2: React Hook for fetching a student's structured transcript.
 * Grouped by programme year and semester, including GPA/CGPA and running credit totals.
 *
 * @param studentId The unique index number of the student
 * @returns React Query result containing TranscriptResponse
 */
export function useTranscript(studentId?: string) {
  return useQuery<TranscriptResponse>({
    queryKey: ['transcript', studentId],
    queryFn: () => {
      if (!studentId) throw new Error('Student ID is required');
      return getStudentTranscript(studentId);
    },
    enabled: !!studentId,
    staleTime: 5 * 60 * 1000, // 5 minutes cache (transcripts don't change often)
    retry: 1,
  });
}

export function useOfficialTranscript(studentId?: string) {
  return useQuery<TranscriptResponse>({
    queryKey: ['official-transcript', studentId],
    queryFn: () => {
      if (!studentId) throw new Error('Student ID is required');
      return getOfficialStudentTranscript(studentId);
    },
    enabled: !!studentId,
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });
}

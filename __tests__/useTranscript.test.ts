/**
 * Phase 2 tests: useTranscript hook
 * Tests hook configuration (queryKey, enabled, staleTime, queryFn) without
 * requiring jsdom or @testing-library/react — env is 'node'.
 */

import { vi, describe, it, expect, beforeEach } from 'vitest';

// ── Mock the data service ──────────────────────────────────────────────────
// vi.hoisted ensures these fn refs are available when vi.mock factories run.
const mockGetStudentTranscript = vi.hoisted(() => vi.fn());
vi.mock('../services/dataService', () => ({
  getStudentTranscript: mockGetStudentTranscript,
}));

// ── Mock TanStack Query — capture options passed to useQuery ───────────────
const mockUseQuery = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-query', () => ({
  useQuery: mockUseQuery,
}));

// Import after mocks are set up
import { useTranscript } from '../hooks/useTranscript';

// ── Helpers ────────────────────────────────────────────────────────────────
const FIVE_MINUTES_MS = 5 * 60 * 1000;

function capturedOptions() {
  return mockUseQuery.mock.calls.at(-1)?.[0] as Record<string, unknown>;
}

describe('useTranscript', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseQuery.mockReturnValue({ data: undefined, isLoading: true, isError: false });
  });

  it('is disabled when studentId is undefined', () => {
    useTranscript(undefined);
    expect(capturedOptions().enabled).toBe(false);
  });

  it('is enabled when studentId is provided', () => {
    useTranscript('STU001');
    expect(capturedOptions().enabled).toBe(true);
  });

  it('uses [transcript, studentId] as the query key', () => {
    useTranscript('STU001');
    expect(capturedOptions().queryKey).toEqual(['transcript', 'STU001']);
  });

  it('includes a 5-minute staleTime', () => {
    useTranscript('STU001');
    expect(capturedOptions().staleTime).toBe(FIVE_MINUTES_MS);
  });

  it('queryFn calls getStudentTranscript with the provided studentId', async () => {
    const fixture = { years: [], final_cgpa: '0.00', total_credits_earned: 0 };
    mockGetStudentTranscript.mockResolvedValueOnce(fixture);

    useTranscript('STU099');
    const { queryFn } = capturedOptions() as { queryFn: () => Promise<unknown> };
    const result = await queryFn();

    expect(mockGetStudentTranscript).toHaveBeenCalledWith('STU099');
    expect(result).toEqual(fixture);
  });

  it('queryKey changes when studentId changes', () => {
    useTranscript('STU001');
    useTranscript('STU002');

    const firstKey = (mockUseQuery.mock.calls[0][0] as Record<string, unknown>).queryKey;
    const secondKey = (mockUseQuery.mock.calls[1][0] as Record<string, unknown>).queryKey;

    expect(firstKey).toEqual(['transcript', 'STU001']);
    expect(secondKey).toEqual(['transcript', 'STU002']);
  });
});

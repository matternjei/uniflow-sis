import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchList = vi.fn();

vi.mock('../services/api/_shared', () => ({
  apiFetch: vi.fn(),
  fetchList: (...args: any[]) => fetchList(...args),
  mapResult: (row: any) => ({
    id: String(row.id),
    courseCode: row.course_code,
    status: row.status,
  }),
  qs: (params: Record<string, unknown>) => {
    const pairs = Object.entries(params)
      .filter(([, value]) => value !== undefined && value !== null && value !== '')
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    return pairs.length ? `?${pairs.join('&')}` : '';
  },
  GRADE_POINTS: {},
}));

import { getPrincipalPendingResults } from '../services/api/resultService';

describe('resultService approval workflow', () => {
  beforeEach(() => {
    fetchList.mockReset();
  });

  it('loads both principal-review and principal-approved rows for the Principal tab', async () => {
    fetchList
      .mockResolvedValueOnce([{ id: 1, course_code: 'ANA101', status: 'DEPT_APPROVED' }])
      .mockResolvedValueOnce([{ id: 2, course_code: 'BNS111', status: 'PRINCIPAL_APPROVED' }]);

    const rows = await getPrincipalPendingResults('2029_2030_1');

    expect(fetchList).toHaveBeenCalledWith('/results/?status=DEPT_APPROVED&semester_id=2029_2030_1');
    expect(fetchList).toHaveBeenCalledWith('/results/?status=PRINCIPAL_APPROVED&semester_id=2029_2030_1');
    expect(rows.map(row => [row.courseCode, row.status])).toEqual([
      ['ANA101', 'DEPT_APPROVED'],
      ['BNS111', 'PRINCIPAL_APPROVED'],
    ]);
  });
});

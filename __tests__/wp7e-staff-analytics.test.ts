import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, it, expect, vi } from 'vitest';
import { buildStaffIdentityIndex, staffIdentityValues } from '../utils/staffIdentity';

async function aggregate(tutorId: string) {
  const page = ts.createSourceFile('StaffAnalytics.tsx', readFileSync(new URL('../pages/StaffAnalytics.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
  let loadData = '';
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(page) === 'loadData') loadData = node.initializer!.getText(page);
    ts.forEachChild(node, visit);
  }
  visit(page);
  const compiled = ts.transpileModule('const loadData = ' + loadData + ';', { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const setTutorStats = vi.fn(), setLoadError = vi.fn();
  const deps = {
    fetchAllResults: vi.fn().mockResolvedValue([
      { mountId: 'mount-1', status: 'PUBLISHED', grade: 'B', courseCode: 'COURSE' },
      { mountId: 'mount-1', status: 'PUBLISHED', grade: 'F', courseCode: 'COURSE' },
      { mountId: 'foreign', status: 'PUBLISHED', grade: 'A', courseCode: 'OTHER' },
      { mountId: 'mount-1', status: 'DRAFT', grade: 'A', courseCode: 'COURSE' },
    ]),
    fetchAllAssessments: vi.fn().mockResolvedValue([
      { tutorId, responses: { rating: 3 }, comments: 'Helpful.' },
      { tutorId, responses: { rating: 5 }, comments: 'Clear.' },
      { tutorId: 'other-tutor', responses: { rating: 1 } },
    ]),
    fetchMountedCourses: vi.fn().mockResolvedValue({ raw: [{ tutorId, mountId: 'mount-1', courseId: 'course-1' }] }),
    fetchStaffUsers: vi.fn().mockResolvedValue([{ id: '7', firebaseUid: 'tutor-login', name: 'Test Tutor' }]),
    ResultStatus: { PUBLISHED: 'PUBLISHED' },
    staffIdentityValues,
    buildStaffIdentityIndex,
    setLoading: vi.fn(), setStaffUsers: vi.fn(), setTutorStats, setCourseStats: vi.fn(), setSummary: vi.fn(), setLoadError,
  };
  await new Function(...Object.keys(deps), compiled + ';return loadData();')(...Object.values(deps));
  expect(setLoadError).not.toHaveBeenCalled();
  return setTutorStats.mock.calls[0][0];
}

describe('WP7e StaffAnalytics real-source staff joins', () => {
  it('aggregates anonymous evaluations keyed by login UID for a numeric profile ID', async () => {
    expect(await aggregate('tutor-login')).toEqual([expect.objectContaining({ totalAssessments: 2, avgRating: 4 })]);
  });
  it('matches login-UID mounts and counts only their published results in pass rates', async () => {
    expect(await aggregate('tutor-login')).toEqual([expect.objectContaining({ totalResults: 2, passRate: 50 })]);
  });
  it('preserves numeric-ID joins', async () => {
    expect(await aggregate('7')).toEqual([{ id:'7', name: 'Tutor', totalAssessments: 2, avgRating: 4, totalResults: 2, passRate: 50 }]);
  });
});

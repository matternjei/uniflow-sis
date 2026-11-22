import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import * as identity from '../utils/staffIdentity';
import type { User } from '../types';

const index = (staff: User[]) => {
  const build = (identity as any).buildStaffIdentityIndex;
  expect(build, 'new-contract export').toBeTypeOf('function');
  return build(staff) as { ownerOf: Map<string, User>; owners: User[] };
};
const person = (data: Record<string, unknown>) => Object.freeze(data) as unknown as User;
const A = person({ id: '7', userId: 12, firebaseUid: 'UID-A', name: 'Tutor Alpha' });
const B = person({ id: '12', userId: 30, firebaseUid: 'UID-B', name: 'Tutor Beta' });
const orders = [[A, B], [B, A]];
const evaluation = (tutorId: string, rating: number, comments: string) => ({ tutorId, semester: '1', responses: { rating }, comments });
const shared = [evaluation('12', 3, 'A first comment'), evaluation('12', 5, 'A second comment'), evaluation('30', 2, 'B control comment')];

function pageBody(file: string, kind: 'loadData' | 'aggregate') {
  const ast = ts.createSourceFile(file, readFileSync(new URL('../pages/' + file, import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
  let body = '';
  function visit(node: ts.Node) {
    if (kind === 'loadData' && ts.isVariableDeclaration(node) && node.name.getText(ast) === 'loadData') body = node.initializer!.getText(ast);
    if (kind === 'aggregate' && ts.isCallExpression(node) && node.expression.getText(ast) === 'useEffect' && node.arguments[0]?.getText(ast).includes('assessments.forEach')) body = node.arguments[0].getText(ast);
    ts.forEachChild(node, visit);
  }
  visit(ast);
  expect(body).not.toBe('');
  return ts.transpileModule(`const execute = ${body};`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
}
const helperDeps = () => ({ staffIdentityValues: identity.staffIdentityValues, buildStaffIdentityIndex: (identity as any).buildStaffIdentityIndex });

async function staffStats(staff: User[], assessments = shared, mountKey = '12', controlKey = '30') {
  const setTutorStats = vi.fn(), setLoadError = vi.fn();
  const deps = {
    ...helperDeps(),
    fetchAllResults: async () => [
      { mountId: 'A-mount', status: 'PUBLISHED', grade: 'B', courseCode: 'A' },
      { mountId: 'A-mount', status: 'PUBLISHED', grade: 'F', courseCode: 'A' },
      { mountId: 'B-mount', status: 'PUBLISHED', grade: 'A', courseCode: 'B' },
      { mountId: 'A-mount', status: 'DRAFT', grade: 'A', courseCode: 'A' },
    ],
    fetchAllAssessments: async () => assessments,
    fetchMountedCourses: async () => ({ raw: [{ tutorId: mountKey, mountId: 'A-mount' }, { tutorId: controlKey, mountId: 'B-mount' }] }),
    fetchStaffUsers: async () => staff,
    ResultStatus: { PUBLISHED: 'PUBLISHED' }, setLoading: vi.fn(), setStaffUsers: vi.fn(), setTutorStats,
    setCourseStats: vi.fn(), setSummary: vi.fn(), setLoadError,
  };
  await new Function(...Object.keys(deps), pageBody('StaffAnalytics.tsx', 'loadData') + ';return execute();')(...Object.values(deps));
  expect(setLoadError).not.toHaveBeenCalled();
  return setTutorStats.mock.calls[0][0];
}

function tutorStats(staff: User[], assessments = shared, self?: User) {
  const setStats = vi.fn();
  const deps = {
    ...helperDeps(), assessments, questions: [{ id: 'rating', type: 'RATING_5_STAR', category: 'Teaching' }],
    isHOD: !self, user: self || A, currentSemester: '1', staffUsers: staff, selectedTutorId: null,
    setStats, setSelectedTutorId: vi.fn(),
  };
  new Function(...Object.keys(deps), pageBody('TutorAnalytics.tsx', 'aggregate') + ';execute();')(...Object.values(deps));
  return setStats.mock.calls[0][0];
}

describe('WP7e2 real-page bug evidence', () => {
  orders.forEach((staff, order) => {
    it(`X2 StaffAnalytics collision, order ${order}`, async () => {
      expect(await staffStats(staff)).toEqual(expect.arrayContaining([
        { id:'7', name: 'Alpha', totalResults: 2, passRate: 50, totalAssessments: 2, avgRating: 4 },
        { id:'12', name: 'Beta', totalResults: 1, passRate: 100, totalAssessments: 1, avgRating: 2 },
      ]));
    });
    it(`X3 TutorAnalytics collision, order ${order}`, () => {
      const stats = tutorStats(staff);
      expect(stats.find((s: any) => s.tutorId === '7')).toMatchObject({ totalResponses: 2, overallAverage: 4, categoryScores: { Teaching: 4 }, rawComments: ['A first comment', 'A second comment'] });
      expect(stats.find((s: any) => s.tutorId === '12')).toMatchObject({ totalResponses: 1, overallAverage: 2, categoryScores: { Teaching: 2 }, rawComments: ['B control comment'] });
    });
  });
});

describe('WP7e2 index new contract', () => {
  orders.forEach((staff, order) => {
    it(`X1 global precedence and frozen inputs, order ${order}`, () => {
      const input = Object.freeze([...staff]) as unknown as User[];
      const result = index(input);
      for (const key of ['12', '7', 'UID-A']) expect(result.ownerOf.get(key)).toBe(A);
      expect(result.ownerOf.get('30')).toBe(B);
      expect(input).toEqual(staff);
    });
  });
  it('X4 numeric exact UID wins over Django id', () => {
    const a = person({ id: '5', firebaseUid: '12' }), b = person({ id: '9', userId: 12 });
    expect(index([b, a]).ownerOf.get('12')).toBe(a);
  });
  [false, true].forEach(reverse => {
    const arrange = (a: User, b: User) => reverse ? [b, a] : [a, b];
    it(`X5 exact UID beats expanded alias, reverse ${reverse}`, () => {
      const a = person({ id: '5', firebaseUid: '12' }), b = person({ id: '9', firebaseUid: 'local:12' });
      const result = index(arrange(a, b));
      expect(result.ownerOf.get('12')).toBe(a);
      expect(result.ownerOf.get('local:12')).toBe(b);
    });
    it(`X7 same-tier numeric profile ordering, reverse ${reverse}`, () => {
      const a = person({ id: '2', userId: 40 }), b = person({ id: '10', userId: 40 });
      expect(index(arrange(a, b)).ownerOf.get('40')).toBe(a);
    });
    it(`X8 local auth bridge uses document ID, reverse ${reverse}`, () => {
      const a = person({ id: 'LEGACY-A', firebaseUid: 'UID-A', authUid: 'local:LEGACY-A' });
      const b = person({ id: '9', firebaseUid: 'LEGACY-A' });
      const result = index(arrange(a, b));
      expect(result.ownerOf.get('LEGACY-A')).toBe(b);
      for (const key of ['UID-A', 'local:LEGACY-A']) expect(result.ownerOf.get(key)).toBe(a);
    });
  });
  it('X9 localAlpha authUid is exact T1', () => {
    const a = person({ id: '5', authUid: 'localAlpha' }), b = person({ id: 'localAlpha', userId: 30 });
    expect(index([b, a]).ownerOf.get('localAlpha')).toBe(a);
  });
  it('X10 Firebase-login local: UID keeps its full exact key', () => {
    const a = person({ id: '5', firebaseUid: 'local:12', authUid: 'local:12' });
    const b = person({ id: '9', firebaseUid: '12' });
    const result = index([b, a]);
    expect(result.ownerOf.get('local:12')).toBe(a);
    expect(result.ownerOf.get('12')).toBe(b);
  });
});

describe('WP7e2 preservation', () => {
  it('N1 works without Array.prototype.toSorted', () => {
    const descriptor = Object.getOwnPropertyDescriptor(Array.prototype, 'toSorted')!;
    Object.defineProperty(Array.prototype, 'toSorted', { ...descriptor, value: undefined });
    try {
      const input = Object.freeze([B, A]) as unknown as User[];
      expect(index(input).ownerOf.get('12')).toBe(A);
      expect(input).toEqual([B, A]);
    } finally {
      Object.defineProperty(Array.prototype, 'toSorted', descriptor);
    }
  });
  it('X6 unmatched raw-key group preserves ratings comments and count', () => {
    const row = tutorStats([A, B], [evaluation('LEGACY-A', 4, 'Legacy comment')]).find((s: any) => s.tutorId === 'LEGACY-A');
    expect(row).toMatchObject({ tutorName: 'LEGACY-A', totalResponses: 1, overallAverage: 4, rawComments: ['Legacy comment'] });
  });
  it.each(['UID-A', '7'])('R1 UID/numeric joins and positive self means: %s', async key => {
    const records = [evaluation(key, 3, 'First comment'), evaluation(key, 5, 'Second comment')];
    expect((await staffStats([A], records, key, 'unknown'))[0]).toMatchObject({ totalResults: 2, passRate: 50, totalAssessments: 2, avgRating: 4 });
    expect(tutorStats([A], records, A)[0]).toMatchObject({ totalResponses: 2, overallAverage: 4, rawComments: ['First comment', 'Second comment'] });
  });
  it('R2 no collisions preserves exact per-person output and semester filtering', async () => {
    const staff = [A, person({ ...B, id: '9' })];
    const records = [evaluation('UID-A', 4, 'A comment'), evaluation('UID-B', 2, 'B comment')];
    expect(await staffStats(staff, records, 'UID-A', 'UID-B')).toEqual([
      { id:'7', name: 'Alpha', totalResults: 2, passRate: 50, totalAssessments: 1, avgRating: 4 },
      { id:'9', name: 'Beta', totalResults: 1, passRate: 100, totalAssessments: 1, avgRating: 2 },
    ]);
    const rows = tutorStats(staff, [...records, { ...evaluation('UID-A', 1, 'Other semester'), semester: '2' }]);
    expect(rows.map((s: any) => [s.tutorName, s.totalResponses, s.overallAverage, s.rawComments])).toEqual([
      ['Tutor Alpha', 1, 4, ['A comment']], ['Tutor Beta', 1, 2, ['B comment']],
    ]);
  });
});

import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as types from '../types';
import { parseSecureCSV, generateSecurityHash } from '../services/csvService';
import { bulkUploadResults } from '../services/api/resultService';
import { setLocalAuthToken } from '../services/api/_shared';

// Run the actual component handlers with state setters and FileReader supplied
// by the harness. Keep the real bulkUploadResults -> apiFetch serialization.
const source = readFileSync(new URL('../pages/ResultsEntry.tsx', import.meta.url), 'utf8');
const tree = ts.createSourceFile('ResultsEntry.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function initializer(name: string) {
  let found = '';
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(tree) === name) found = node.initializer!.getText(tree);
    ts.forEachChild(node, visit);
  }
  visit(tree); return found;
}
function evaluate(code: string, scope: Record<string, any>) {
  return new Function(...Object.keys(scope), ts.transpile(`return (${code});`, { target: ts.ScriptTarget.ES2022 }))(...Object.values(scope));
}
function extractedModule() {
  const path = new URL('../pages/results-entry/resultRowFinalizer.ts', import.meta.url);
  const exports: Record<string, any> = {};
  if (existsSync(path)) new Function('exports', 'require', ts.transpile(readFileSync(path, 'utf8'), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }))(exports, () => types);
  return exports;
}
const config = { quizMax: 15, midsemMax: 25, examMax: 100 };
const components = [
  { id: 'quiz', label: 'Quiz', maxScore: 15, weight: 15, order: 1 },
  { id: 'midsem', label: 'Midsem', maxScore: 25, weight: 25, order: 2 },
  { id: 'exam', label: 'Exam', maxScore: 100, weight: 60, order: 3, isExamOnly: true },
];
const course = { id: '42', course: { code: 'WP101', title: 'WP1' }, semester: '1', year: 2025, semesterType: 'REGULAR' };
const student = (id = 'WP1', registrationType = 'REGULAR', registrationStatus = 'REGISTERED') => ({ id, studentId: id, name: id, registrationType, registrationStatus });
const row = (fields: Record<string, any> = {}) => ({ id: 'saved', studentId: 'WP1', studentName: 'WP1', courseCode: 'WP101', mountId: '42', status: 'DRAFT', quizScore: 15, midsemScore: 25, examScore: 70, score: 82, grade: 'A', ...fields });
async function csv(lines = 'WP1,WP1,15,25,70', key?: string, year = '2025/2026') {
  return `Course Code: WP101\nSecurity Key: ${key ?? await generateSecurityHash('42', '2025/2026')}\nCourse Title: WP1\nAcademic Year: ${year}\n\nIndex Number,Student Name,Quiz,Midsem,Exam\n${lines}`;
}
function harness(options: Record<string, any> = {}) {
  let localResults = options.results ?? [];
  let dirty = options.dirty ?? false;
  let reader: any;
  const requests: any[] = [];
  const scope: Record<string, any> = {
    ...types, ...extractedModule(),
    courseList: [course], selectedBulkCourseId: '42', courseConfig: config,
    assessmentComponents: components, enrolledStudents: [student()], enrolledStudentData: [student()],
    results: localResults, isHODOrAdmin: true, isCaOnlyEntryMode: false, isAssignedTutorMode: false,
    isSelectedResitCourse: false, isVacationPracticum: false, usesSingleScore: false,
    tutorCannotEnterSelectedCourse: false, singleScoreLabel: 'Practical Score / 100',
    isDirty: dirty, caMaxScoresLocked: false, user: { id: 'hod', role: 'HOD' },
    getCourseSemesterId: () => '2025_2026_1', getAcademicYearLabel: () => '2025/2026',
    parseSecureCSV, bulkUploadResults, selectedFile: {}, csvInputRef: { current: { value: 'file' } },
    originalResultsRef: { current: 'original snapshot' },
    FileReader: class { onload: any; constructor() { reader = this; } readAsText() {} },
    showToast: vi.fn(), setUploadErrors: vi.fn(), setShowErrorModal: vi.fn(), setSelectedFile: vi.fn(),
    setIsSaving: vi.fn(), setIsDirty: vi.fn(value => { dirty = value; }),
    setResults: vi.fn(update => { localResults = typeof update === 'function' ? update(localResults) : update; }),
    fetchCourseResults: vi.fn().mockResolvedValue(options.fetched ?? []),
    normalizeAssessmentComponents: (x: any) => x, validateComponentWeights: vi.fn(() => ({ valid: true })),
    setAssessmentComponents: vi.fn(), saveCourseConfig: vi.fn(), logAudit: vi.fn().mockResolvedValue(undefined),
    AuditAction: { RESULT_UPLOAD: 'RESULT_UPLOAD' }, getErrorMessage: (e: Error) => e.message,
    ...options,
  };
  for (const name of ['isResitAttempt', 'resultMatchesCourseMount', 'hasFinalExamScore', 'getScoreForComponent', 'calcComponentTotal', 'getEligibleStudentIds', 'finalizeGridRow', 'refreshUploadedResults']) {
    const code = initializer(name); if (code) scope[name] = evaluate(code, scope);
  }
  vi.stubGlobal('fetch', vi.fn(async (_url: any, init: any) => {
    requests.push(JSON.parse(init.body));
    if (options.uploadError) throw new Error('upload failed');
    return new Response(JSON.stringify(options.response ?? { created: 0, updated: 1, errors: [] }), { status: 200 });
  }));
  return {
    scope, requests, get results() { return localResults; }, get dirty() { return dirty; },
    async upload(text: string) { evaluate(initializer('handleConfirmUpload'), scope)(); await reader.onload({ target: { result: text } }); },
    async save() {
      await evaluate(initializer('handleBatchSave'), scope)(types.ResultStatus.DRAFT);
      // The current grid invokes proceedWithSave without returning its promise.
      for (let n = 0; n < 15; n++) await new Promise(resolve => setTimeout(resolve, 0));
    },
  };
}
beforeEach(() => {
  vi.stubGlobal('sessionStorage', { getItem: () => 'local:test', setItem: vi.fn() });
  setLocalAuthToken('local:test');
});

describe('WP1b serialized handler requests', () => {
  it.each([false, true])('1 FAILING-FIRST CSV and grid send identical serialized rows (CA-only=%s)', async isCaOnlyEntryMode => {
    const grid = harness({ results: [row()], isCaOnlyEntryMode }); await grid.save();
    const upload = harness({ results: [row()], isCaOnlyEntryMode }); await upload.upload(await csv(`WP1,WP1,15,25,${isCaOnlyEntryMode ? '' : '70'}`));
    expect(grid.requests).toHaveLength(1);
    expect(upload.requests[0].records).toEqual(grid.requests[0].records);
    if (isCaOnlyEntryMode) {
      const backend = readFileSync(new URL('../backend/api/tests/test_bulk_upload_csv_payload.py', import.meta.url), 'utf8');
      const payload = JSON.parse(backend.match(/CSV_TUTOR_RECORD = json.loads\(r'''([\s\S]*?)'''\)/)![1]);
      expect(upload.requests[0].records[0]).toEqual(payload);
    }
  });
  it('2 FAILING-FIRST fresh mount sends grid maxima', async () => {
    const h = harness(); await h.upload(await csv());
    expect(h.requests[0].records[0]).toMatchObject({ quiz_max: 15, midsem_max: 25, mount_id: '42', semester_id: '2025_2026_1', registration_type: 'REGULAR' });
  });
  it('3 FAILING-FIRST CA-only omits stored exam', async () => {
    const h = harness({ results: [row()], isCaOnlyEntryMode: true }); await h.upload(await csv('WP1,WP1,15,25,'));
    expect(h.requests[0].records[0]).not.toHaveProperty('exam_score');
  });
  it('4 FAILING-FIRST canonical enrollment spelling', async () => {
    const h = harness(); await h.upload(await csv('wp1,WP1,15,25,70'));
    expect(h.requests[0].records[0].student_id).toBe('WP1');
  });
  it('5a FAILING-FIRST rejects another bound mount as base', async () => {
    const h = harness({ results: [row({ mountId: 'other', id: 'foreign', componentScores: { custom: 9 } })] }); await h.upload(await csv());
    expect(h.requests[0].records[0].id).toBe('WP1_WP101');
    expect(h.requests[0].records[0]).not.toHaveProperty('component_scores');
  });
  it('5b SAFEGUARD legacy unbound base equals grid base', async () => {
    const base = row({ mountId: undefined });
    const grid = harness({ results: [base] }); await grid.save();
    const h = harness({ results: [base] }); await h.upload(await csv());
    expect(h.requests[0].records[0].id).toBe(grid.requests[0].records[0].id);
  });
  it('6a FAILING-FIRST trail CA columns are a row error', async () => {
    const h = harness({ enrolledStudentData: [student('WP1', 'TRAIL')] }); await h.upload(await csv());
    expect(h.requests).toHaveLength(0);
    expect(h.scope.setUploadErrors).toHaveBeenCalledWith(['Row 7: WP1 / WP1 resit scores must be entered in the exam column; quiz and midsem must be blank.']);
  });
  it.each(['TRAIL', 'RESIT'])('6b FAILING-FIRST %s exam column uses grid rules', async registrationType => {
    const h = harness({ enrolledStudentData: [student('WP1', registrationType)] }); await h.upload(await csv('WP1,WP1,,,78'));
    expect(h.requests[0].records[0]).toMatchObject({ registration_type: registrationType, mount_id: '42', exam_score: 78, score: 50, grade: 'D', quiz_max: 100, midsem_max: 100 });
    expect(h.requests[0].records[0]).not.toHaveProperty('quiz_score');
  });
  it('8 SAFEGUARD header errors unchanged, no POST', async () => {
    const h = harness(); await h.upload(await csv(undefined, 'wrong'));
    expect(h.scope.setUploadErrors).toHaveBeenLastCalledWith(['SECURITY TAMPER ALERT: File Security Key mismatch.', 'The provided file was generated for a different course instance or version.', 'Security Signature Ref: wrong']);
    await h.upload(await csv(undefined, undefined, '2024/2025'));
    expect(h.scope.setUploadErrors).toHaveBeenLastCalledWith(["SESSION MISMATCH: You are attempting to upload results for '2024/2025'.", "Context Error: The system is currently locked to session '2025/2026' for this upload action.", 'Cross-year result backfilling is blocked for data integrity.']);
    expect(h.requests).toHaveLength(0);
  });
  it.each(['HOD', 'ADMIN'])('10 FAILING-FIRST %s preserves SUBMITTED and CA visibility', async role => {
    const h = harness({ results: [row({ status: 'SUBMITTED', isCAPublished: true })], user: { role } }); await h.upload(await csv());
    expect(h.requests[0].records[0].status).toBe('SUBMITTED');
    expect(h.requests[0].records[0].is_c_a_published).toBe(true);
  });
  it('12a FAILING-FIRST parser exposes per-cell blank flags and row number', async () => {
    const context = { courseId: '42', courseCode: 'WP101', academicYear: '2025/2026', config, validStudentIds: new Set(['WP1']), existingResults: [], isTutor: false };
    const parsed = await parseSecureCSV(await csv('wp1,WP1,,0,'), context);
    expect(parsed.data[0]).toMatchObject({ studentId: 'WP1', rowNumber: 7, quiz: { value: 0, blank: true }, midsem: { value: 0, blank: false }, exam: { value: 0, blank: true } });
  });
  it('WP1c 4 SAFEGUARD partial blanks zero with assigned-tutor context', async () => {
    const h = harness({ isCaOnlyEntryMode: true, isAssignedTutorMode: true });
    await h.upload(await csv('WP1,WP1,9,,'));
    expect(h.requests).toHaveLength(1);
    expect(h.requests[0]).toMatchObject({ entry_context: 'ASSIGNED_TUTOR', records: [{ quiz_score: 9, midsem_score: 0 }] });
    expect(h.scope.showToast).toHaveBeenLastCalledWith('Import successful. Verified 1 students.', 'success');
    expect(h.scope.validateComponentWeights).not.toHaveBeenCalled();
    expect(h.scope.saveCourseConfig).not.toHaveBeenCalled();
  });
  it.each(['ineligible', 'hidden'])('13 FAILING-FIRST %s blank skipped and explicit zero rejected', async mode => {
    const extra = student('WP2');
    const results = mode === 'hidden' ? [row({ status: 'DEPT_RETURNED' })] : [row({ studentId: 'WP2', status: 'PUBLISHED' })];
    const options = { results, enrolledStudents: [student(), extra], enrolledStudentData: [student(), extra], isCaOnlyEntryMode: mode === 'hidden' };
    const blank = harness(options); await blank.upload(await csv('WP2,WP2,,,\nWP1,WP1,15,25,'));
    expect(blank.requests[0].records.map((r: any) => r.student_id)).toEqual(['WP1']);
    const scored = harness(options); await scored.upload(await csv('WP2,WP2,0,,'));
    expect(scored.requests).toHaveLength(0);
    expect(scored.scope.setUploadErrors).toHaveBeenCalledWith(['Row 7: WP2 / WP2 student is not editable in this view.']);
  });
  it('14 FAILING-FIRST everything skipped succeeds with zero and no POST', async () => {
    const h = harness({ results: [row({ status: 'PUBLISHED' })] }); await h.upload(await csv('WP1,WP1,,,'));
    expect(h.requests).toHaveLength(0);
    expect(h.scope.showToast).toHaveBeenLastCalledWith('Import successful. Verified 0 students.', 'success');
  });
  it.each(['PUBLISHED', 'DEPT_APPROVED', 'PRINCIPAL_APPROVED'])('13 FAILING-FIRST scored %s row rejected', async status => {
    const h = harness({ results: [row({ status })] }); await h.upload(await csv('WP1,WP1,0,,'));
    expect(h.requests).toHaveLength(0);
    expect(h.scope.setUploadErrors).toHaveBeenCalledWith(['Row 7: WP1 / WP1 student is not editable in this view.']);
  });
  it.each([false, true])('decision 3 FAILING-FIRST CA-only trail scored=%s', async scored => {
    const h = harness({ isCaOnlyEntryMode: true, enrolledStudentData: [student('WP1', 'TRAIL')] });
    await h.upload(await csv(`WP1,WP1,${scored ? '0' : ''},,`));
    expect(h.requests).toHaveLength(0);
    if (scored) expect(h.scope.setUploadErrors).toHaveBeenCalledWith(['Row 7: WP1 / WP1 resit scores are entered by the HOD.']);
    else expect(h.scope.showToast).toHaveBeenLastCalledWith('Import successful. Verified 0 students.', 'success');
  });
  it('12 SAFEGUARD existing CA-only exam error verbatim', async () => {
    const h = harness({ isCaOnlyEntryMode: true }); await h.upload(await csv());
    expect(h.requests).toHaveLength(0);
    expect(h.scope.setUploadErrors).toHaveBeenCalledWith(['Row 7: Tutors are restricted from uploading end-of-semester examination scores.']);
  });
  it('18 SAFEGUARD debarred stays in grid save set', async () => {
    const h = harness({ enrolledStudents: [student('WP1', 'REGULAR', 'DEBARRED')] }); await h.upload(await csv());
    expect(h.requests[0].records).toHaveLength(1);
  });
  it('12 SAFEGUARD course-wide single-score template uses column 3', async () => {
    const h = harness({ usesSingleScore: true, isVacationPracticum: true });
    await h.upload(await csv('WP1,WP1,91'));
    expect(h.requests[0].records[0]).toMatchObject({ exam_score: 91, score: 91, grade: 'A' });
  });
  it.each([false, true])('16 SAFEGUARD validation and network errors preserve dirty=%s', async dirty => {
    const validation = harness({ dirty }); await validation.upload(await csv(undefined, 'wrong'));
    expect(validation.dirty).toBe(dirty);
    expect(validation.scope.setIsDirty).not.toHaveBeenCalled();
    const network = harness({ dirty, uploadError: true }); await network.upload(await csv());
    expect(network.dirty).toBe(dirty);
    expect(network.scope.setIsDirty).not.toHaveBeenCalled();
    expect(network.scope.fetchCourseResults).not.toHaveBeenCalled();
  });
});

describe('WP1b refresh and unsaved edits', () => {
  it('17a SAFEGUARD refresh failure keeps existing duplicate-row merge behavior', async () => {
    const h = harness({ results: [row()], fetchCourseResults: vi.fn().mockRejectedValue(new Error('refresh failed')) });
    await h.upload(await csv('WP1,WP1,15,25,70\nWP1,WP1,14,25,70'));
    expect(h.results).toHaveLength(1);
    expect(h.results[0].quizScore).toBe(14);
    expect(h.scope.showToast).toHaveBeenLastCalledWith('Import successful. Verified 2 students.', 'success');
  });
  it.each([false, true])('11/15/16/17c FAILING-FIRST reconciliation (partial=%s)', async partial => {
    const untouched = row({ id: 'unsaved', studentId: 'WP2', quizScore: 13 });
    const persisted = row({ id: 'persisted', quizScore: 4 });
    const h = harness({ results: [row(), untouched], fetched: [persisted, row({ studentId: 'WP2', quizScore: 0 })], response: { created: 0, updated: 1, errors: partial ? ['backend row error'] : [] } });
    await h.upload(await csv());
    expect(h.scope.fetchCourseResults).toHaveBeenCalledWith('WP101', '2025_2026_1', '42');
    expect(h.results).toEqual([untouched, persisted]);
    expect(h.results[0]).toBe(untouched);
    expect(h.dirty).toBe(!partial);
    expect(h.scope.originalResultsRef.current).toBe('original snapshot');
    if (partial) expect(h.scope.setUploadErrors).toHaveBeenCalledWith(['backend row error']);
  });
  it('15 SAFEGUARD refresh ignores other mounts and keeps their local edits', async () => {
    const otherMount = row({ id: 'other', mountId: 'other', quizScore: 3 });
    const persisted = row({ id: 'persisted' });
    const h = harness({ results: [row(), otherMount], fetched: [persisted, row({ id: 'foreign', mountId: 'other' })] });
    await h.upload(await csv());
    expect(h.results).toEqual([otherMount, persisted]);
    expect(h.results[0]).toBe(otherMount);
  });
  it.each([false, true])('17a/17b SAFEGUARD refresh failure separates upload outcome (partial=%s)', async partial => {
    const untouched = row({ id: 'unsaved', studentId: 'WP2', quizScore: 13 });
    const initial = [row({ quizScore: 1 }), untouched];
    const h = harness({ results: initial, dirty: true, fetchCourseResults: vi.fn().mockRejectedValue(new Error('refresh failed')), response: { updated: 1, errors: partial ? ['backend row error'] : [] } });
    await h.upload(await csv());
    expect(h.results.find((r: any) => r.studentId === 'WP2')).toEqual(untouched);
    expect(h.dirty).toBe(true);
    if (partial) {
      expect(h.results).toEqual(initial);
      expect(h.scope.showToast).toHaveBeenLastCalledWith('Bulk upload validation failed.', 'error');
    } else {
      expect(h.results.find((r: any) => r.studentId === 'WP1').quizScore).toBe(15);
      expect(h.scope.showToast).toHaveBeenLastCalledWith('Import successful. Verified 1 students.', 'success');
    }
  });
});

describe('WP1c eligible blank rows', () => {
  it('WP1c 1 FAILING-FIRST tutor sends only the filled row', async () => {
    const students = [student(), student('WP2')];
    const untouched = row({ id: 'untouched', studentId: 'WP2', quizScore: 12, midsemScore: 20 });
    const h = harness({
      enrolledStudents: students,
      enrolledStudentData: students,
      results: [untouched],
      user: { role: 'TUTOR' },
      isHODOrAdmin: false,
      isCaOnlyEntryMode: true,
    });
    await h.upload(await csv('WP1,WP1,15,25,\nWP2,WP2,,,'));
    expect(h.requests).toHaveLength(1);
    expect(h.requests[0].records).toMatchObject([{ student_id: 'WP1', quiz_score: 15, midsem_score: 25 }]);
    expect(h.results.find((result: any) => result.studentId === 'WP2')).toBe(untouched);
  });

  it.each([
    { role: 'HOD', registrationType: 'RESIT', item: 2 },
    { role: 'ADMIN', registrationType: 'REGULAR', item: 3 },
  ])('WP1c $item FAILING-FIRST $role skips eligible blank rows', async ({ role, registrationType }) => {
    const h = harness({ user: { role }, enrolledStudentData: [student('WP1', registrationType)] });
    await h.upload(await csv('WP1,WP1,,,'));
    expect(h.requests).toHaveLength(0);
    expect(h.scope.setUploadErrors).not.toHaveBeenCalled();
    expect(h.scope.showToast).toHaveBeenCalledWith('Import successful. Verified 0 students.', 'success');
  });

  it('WP1c 5 SAFEGUARD an eligible all-blank file follows the empty-batch path', async () => {
    const students = [student(), student('WP2')];
    const h = harness({ enrolledStudents: students, enrolledStudentData: students });
    await h.upload(await csv('WP1,WP1,,,\nWP2,WP2,,,'));
    expect(h.requests).toHaveLength(0);
    expect(h.dirty).toBe(true);
    expect(h.scope.showToast).toHaveBeenCalledWith('Import successful. Verified 0 students.', 'success');
    expect(h.scope.setSelectedFile).toHaveBeenCalledWith(null);
    expect(h.scope.csvInputRef.current.value).toBe('');
  });
});

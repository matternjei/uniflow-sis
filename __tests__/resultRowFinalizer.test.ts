import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, it } from 'vitest';
import * as types from '../types';

// Execute the grid's actual mapping. Snapshots are captured on WP1 HEAD,
// before extraction, then rerun unchanged against the shared finalizer.
const source = readFileSync(new URL('../pages/ResultsEntry.tsx', import.meta.url), 'utf8');
const tree = ts.createSourceFile('ResultsEntry.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function initializer(name: string) {
  let result = '';
  function visit(node: ts.Node) {
    if (!result && ts.isVariableDeclaration(node) && node.name.getText(tree) === name) result = node.initializer!.getText(tree);
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return result;
}
function evaluate(code: string, scope: Record<string, any>) {
  return new Function(...Object.keys(scope), ts.transpile(`return (${code});`, { target: ts.ScriptTarget.ES2022 }))(...Object.values(scope));
}
function grid(fields: Record<string, any> = {}, options: Record<string, any> = {}) {
  const path = new URL('../pages/results-entry/resultRowFinalizer.ts', import.meta.url);
  const extracted: Record<string, any> = {};
  if (existsSync(path)) new Function('exports', 'require', ts.transpile(readFileSync(path, 'utf8'), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }))(extracted, () => types);
  const base = { id: 'saved', studentId: 'WP1', studentName: 'Student', courseCode: 'WP101', mountId: '42', status: 'DRAFT', quizScore: 15, midsemScore: 25, examScore: 70, ...fields };
  const original = structuredClone(base);
  const scope: Record<string, any> = {
    ...types, ...extracted, results: [base], eligibleStudentIds: new Set(['WP1']),
    enrolledStudents: [{ id: 'pk', studentId: 'WP1', name: 'Student' }],
    enrolledStudentData: [{ studentId: 'WP1', registrationType: options.registrationType ?? 'REGULAR' }],
    selectedCourse: { id: '42', course: { code: 'WP101' } }, semesterId: '2025_2026_1',
    getCourseSemesterId: () => '2025_2026_1',
    courseConfig: { quizMax: 15, midsemMax: 25, examMax: 100 },
    assessmentComponents: [
      { id: 'quiz', maxScore: 15, weight: 15 }, { id: 'midsem', maxScore: 25, weight: 25 }, { id: 'exam', maxScore: 100, weight: 60 },
    ],
    isSelectedResitCourse: false, isVacationPracticum: false, usesSingleScore: false,
    isCaOnlyEntryMode: false, isHODOrAdmin: true, targetStatus: types.ResultStatus.DRAFT,
    ...options,
  };
  for (const name of ['isResitAttempt', 'resultMatchesCourseMount', 'hasFinalExamScore', 'getScoreForComponent', 'calcComponentTotal', 'finalizeGridRow']) {
    const code = initializer(name); if (code) scope[name] = evaluate(code, scope);
  }
  const result = evaluate(initializer('batchResults'), scope);
  expect(base).toEqual(original);
  return result;
}

it('7 SAFEGUARD grid outputs captured before extraction', () => {
  expect({
    regular: grid(),
    trail: grid({ examScore: 78 }, { registrationType: 'TRAIL' }),
    singleScore: grid({ examScore: 78 }, { usesSingleScore: true, isVacationPracticum: true }),
    caOnly: grid({}, { isCaOnlyEntryMode: true }),
    submitted: grid({ status: 'SUBMITTED', isCAPublished: true }),
    returned: grid({ status: 'DEPT_RETURNED', returnReason: 'fix', returnedAt: 'then', returnedBy: 'hod' }),
    missingExam: grid({ examScore: undefined }),
    nullExam: grid({ examScore: null }),
    zeroExam: grid({ examScore: 0 }),
    examPresence: grid({ examScore: 70, examEntered: false }),
    trailMissingExam: grid({ examScore: undefined, score: 80 }, { registrationType: 'TRAIL' }),
    custom: grid({ componentScores: { practical: 7.5 }, quizScore: 1 }, { assessmentComponents: [{ id: 'practical', maxScore: 9, weight: 40 }, { id: 'exam', maxScore: 100, weight: 60 }] }),
  }).toMatchInlineSnapshot(`
    {
      "caOnly": [
        {
          "courseCode": "WP101",
          "examMax": 100,
          "examScore": undefined,
          "grade": "A",
          "id": "saved",
          "isCAPublished": false,
          "midsemMax": 25,
          "midsemScore": 25,
          "mountId": "42",
          "quizMax": 15,
          "quizScore": 15,
          "registrationType": "REGULAR",
          "score": 82,
          "semesterId": "2025_2026_1",
          "status": "DRAFT",
          "studentId": "WP1",
          "studentName": "Student",
        },
      ],
      "custom": [
        {
          "componentScores": {
            "practical": 7.5,
          },
          "courseCode": "WP101",
          "examMax": 100,
          "examScore": 70,
          "grade": "B+",
          "id": "saved",
          "isCAPublished": false,
          "midsemMax": 25,
          "midsemScore": 25,
          "mountId": "42",
          "quizMax": 15,
          "quizScore": 1,
          "registrationType": "REGULAR",
          "score": 75,
          "semesterId": "2025_2026_1",
          "status": "DRAFT",
          "studentId": "WP1",
          "studentName": "Student",
        },
      ],
      "examPresence": [
        {
          "courseCode": "WP101",
          "examEntered": false,
          "examMax": 100,
          "examScore": 70,
          "grade": "A",
          "id": "saved",
          "isCAPublished": false,
          "midsemMax": 25,
          "midsemScore": 25,
          "mountId": "42",
          "quizMax": 15,
          "quizScore": 15,
          "registrationType": "REGULAR",
          "score": 82,
          "semesterId": "2025_2026_1",
          "status": "DRAFT",
          "studentId": "WP1",
          "studentName": "Student",
        },
      ],
      "missingExam": [
        {
          "courseCode": "WP101",
          "examMax": 100,
          "examScore": null,
          "grade": "",
          "id": "saved",
          "isCAPublished": false,
          "midsemMax": 25,
          "midsemScore": 25,
          "mountId": "42",
          "quizMax": 15,
          "quizScore": 15,
          "registrationType": "REGULAR",
          "score": null,
          "semesterId": "2025_2026_1",
          "status": "DRAFT",
          "studentId": "WP1",
          "studentName": "Student",
        },
      ],
      "nullExam": [
        {
          "courseCode": "WP101",
          "examMax": 100,
          "examScore": null,
          "grade": "",
          "id": "saved",
          "isCAPublished": false,
          "midsemMax": 25,
          "midsemScore": 25,
          "mountId": "42",
          "quizMax": 15,
          "quizScore": 15,
          "registrationType": "REGULAR",
          "score": null,
          "semesterId": "2025_2026_1",
          "status": "DRAFT",
          "studentId": "WP1",
          "studentName": "Student",
        },
      ],
      "regular": [
        {
          "courseCode": "WP101",
          "examMax": 100,
          "examScore": 70,
          "grade": "A",
          "id": "saved",
          "isCAPublished": false,
          "midsemMax": 25,
          "midsemScore": 25,
          "mountId": "42",
          "quizMax": 15,
          "quizScore": 15,
          "registrationType": "REGULAR",
          "score": 82,
          "semesterId": "2025_2026_1",
          "status": "DRAFT",
          "studentId": "WP1",
          "studentName": "Student",
        },
      ],
      "returned": [
        {
          "courseCode": "WP101",
          "examMax": 100,
          "examScore": 70,
          "grade": "A",
          "id": "saved",
          "isCAPublished": false,
          "midsemMax": 25,
          "midsemScore": 25,
          "mountId": "42",
          "quizMax": 15,
          "quizScore": 15,
          "registrationType": "REGULAR",
          "score": 82,
          "semesterId": "2025_2026_1",
          "status": "DRAFT",
          "studentId": "WP1",
          "studentName": "Student",
        },
      ],
      "singleScore": [
        {
          "courseCode": "WP101",
          "examMax": 100,
          "examScore": 78,
          "grade": "B+",
          "id": "saved",
          "isCAPublished": false,
          "midsemMax": 25,
          "midsemScore": 25,
          "mountId": "42",
          "quizMax": 15,
          "quizScore": 15,
          "registrationType": "REGULAR",
          "score": 78,
          "semesterId": "2025_2026_1",
          "status": "DRAFT",
          "studentId": "WP1",
          "studentName": "Student",
        },
      ],
      "submitted": [
        {
          "courseCode": "WP101",
          "examMax": 100,
          "examScore": 70,
          "grade": "A",
          "id": "saved",
          "isCAPublished": true,
          "midsemMax": 25,
          "midsemScore": 25,
          "mountId": "42",
          "quizMax": 15,
          "quizScore": 15,
          "registrationType": "REGULAR",
          "score": 82,
          "semesterId": "2025_2026_1",
          "status": "SUBMITTED",
          "studentId": "WP1",
          "studentName": "Student",
        },
      ],
      "trail": [
        {
          "courseCode": "WP101",
          "examMax": 100,
          "examScore": 78,
          "grade": "D",
          "id": "saved",
          "isCAPublished": false,
          "midsemMax": 100,
          "midsemScore": undefined,
          "mountId": "42",
          "quizMax": 100,
          "quizScore": undefined,
          "registrationType": "TRAIL",
          "score": 50,
          "semesterId": "2025_2026_1",
          "status": "DRAFT",
          "studentId": "WP1",
          "studentName": "Student",
        },
      ],
      "trailMissingExam": [
        {
          "courseCode": "WP101",
          "examMax": 100,
          "examScore": 80,
          "grade": "",
          "id": "saved",
          "isCAPublished": false,
          "midsemMax": 100,
          "midsemScore": undefined,
          "mountId": "42",
          "quizMax": 100,
          "quizScore": undefined,
          "registrationType": "TRAIL",
          "score": null,
          "semesterId": "2025_2026_1",
          "status": "DRAFT",
          "studentId": "WP1",
          "studentName": "Student",
        },
      ],
      "zeroExam": [
        {
          "courseCode": "WP101",
          "examMax": 100,
          "examScore": 0,
          "grade": "E",
          "id": "saved",
          "isCAPublished": false,
          "midsemMax": 25,
          "midsemScore": 25,
          "mountId": "42",
          "quizMax": 15,
          "quizScore": 15,
          "registrationType": "REGULAR",
          "score": 40,
          "semesterId": "2025_2026_1",
          "status": "DRAFT",
          "studentId": "WP1",
          "studentName": "Student",
        },
      ],
    }
  `);
});

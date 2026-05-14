import { ResultStatus, UserRole, AcademicResult } from '../types';

export const getResultFieldLocks = (role: UserRole | undefined, status: ResultStatus) => {
  const tutorRowLocked = role === UserRole.TUTOR && [
    ResultStatus.SUBMITTED,
    ResultStatus.APPROVED,
    ResultStatus.DEPT_APPROVED,
    ResultStatus.PRINCIPAL_APPROVED,
    ResultStatus.PUBLISHED,
  ].includes(status);
  const published = status === ResultStatus.PUBLISHED;
  return {
    quiz: tutorRowLocked || published,
    midsem: tutorRowLocked || published,
    exam: role === UserRole.TUTOR || published,
  };
};

export const filterResultsByCourse = (results: AcademicResult[], ids: string[], courseCode: string) => {
  const allowed = new Set(ids);
  return results.filter(r => allowed.has(r.id) && r.courseCode === courseCode);
};

export const canEditAssessmentMaxScores = (role: UserRole | undefined) =>
  role === UserRole.TUTOR || role === UserRole.HOD || role === UserRole.ADMIN;

export const releaseDialogCopy = (count: number, hasExamScores: boolean) =>
  hasExamScores
    ? `Submit ${count} final result(s) for approval? Final exam scores, totals, and grades will move into the approval workflow.`
    : `Release CA for ${count} result(s)? Students will see Quiz and Mid-Semester scores while the final exam remains pending.`;

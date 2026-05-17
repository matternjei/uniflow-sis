import type { CorrectStudentResultPayload } from '../services/api/resultService';

export interface ResultCorrectionScoreInput {
  quizScore?: string;
  midsemScore?: string;
  examScore?: string;
  quizMax?: string;
  midsemMax?: string;
  examMax?: string;
}

export type ResultCorrectionValidation =
  | { valid: true; scores: Omit<CorrectStudentResultPayload, 'studentId' | 'offeringId' | 'semesterId'> }
  | { valid: false; error: string };

const toNumber = (value: string | undefined, label: string): number | string => {
  if (value === undefined || value.trim() === '') return `${label} is required.`;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return `${label} must be a number.`;
  return parsed;
};

const assertBounds = (score: number, max: number, label: string): string | null => {
  if (max <= 0 || max > 100) return `${label} max must be between 1 and 100.`;
  if (score < 0 || score > max) return `${label} score must be between 0 and ${max}.`;
  return null;
};

export function validateResultCorrectionScores(
  input: ResultCorrectionScoreInput,
  isResitAttempt: boolean,
): ResultCorrectionValidation {
  const examScore = toNumber(input.examScore, isResitAttempt ? 'Resit score' : 'Exam score');
  if (typeof examScore === 'string') return { valid: false, error: examScore };

  if (isResitAttempt) {
    if (examScore < 0 || examScore > 100) {
      return { valid: false, error: 'Resit score must be between 0 and 100.' };
    }
    return { valid: true, scores: { examScore } };
  }

  const quizScore = toNumber(input.quizScore, 'Quiz score');
  if (typeof quizScore === 'string') return { valid: false, error: quizScore };
  const midsemScore = toNumber(input.midsemScore, 'Midsem score');
  if (typeof midsemScore === 'string') return { valid: false, error: midsemScore };

  const quizMax = input.quizMax?.trim() ? Number(input.quizMax) : 100;
  const midsemMax = input.midsemMax?.trim() ? Number(input.midsemMax) : 100;
  const examMax = input.examMax?.trim() ? Number(input.examMax) : 100;
  for (const [label, max] of [
    ['Quiz', quizMax],
    ['Midsem', midsemMax],
    ['Exam', examMax],
  ] as const) {
    if (!Number.isFinite(max)) return { valid: false, error: `${label} max must be a number.` };
  }

  for (const [label, score, max] of [
    ['Quiz', quizScore, quizMax],
    ['Midsem', midsemScore, midsemMax],
    ['Exam', examScore, examMax],
  ] as const) {
    const error = assertBounds(score, max, label);
    if (error) return { valid: false, error };
  }

  return {
    valid: true,
    scores: { quizScore, midsemScore, examScore, quizMax, midsemMax, examMax },
  };
}

export function areResultCorrectionMaxScoresLocked(existingResult?: { id?: string | number } | null): boolean {
  return !!existingResult?.id;
}

export function semesterIdForOffering(year: number, semester: string | number): string {
  return `${year}_${year + 1}_${semester}`;
}

export function sessionLabelForYear(year: number): string {
  return `${year}/${year + 1}`;
}

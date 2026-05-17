import { describe, expect, it } from 'vitest';
import {
  areResultCorrectionMaxScoresLocked,
  semesterIdForOffering,
  sessionLabelForYear,
  validateResultCorrectionScores,
} from '../utils/resultCorrection';
import { mapResult } from '../services/api/_shared';

describe('result correction helpers', () => {
  it('validates regular component scores and defaults max scores', () => {
    const result = validateResultCorrectionScores({
      quizScore: '12',
      midsemScore: '18',
      examScore: '55',
      quizMax: '',
      midsemMax: '',
      examMax: '',
    }, false);

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.scores).toEqual({
        quizScore: 12,
        midsemScore: 18,
        examScore: 55,
        quizMax: 100,
        midsemMax: 100,
        examMax: 100,
      });
    }
  });

  it('rejects regular scores above their configured max', () => {
    const result = validateResultCorrectionScores({
      quizScore: '16',
      quizMax: '15',
      midsemScore: '18',
      midsemMax: '25',
      examScore: '50',
      examMax: '60',
    }, false);

    expect(result.valid).toBe(false);
    if ('error' in result) expect(result.error).toContain('Quiz score');
  });

  it('validates resit attempts as a single score', () => {
    const result = validateResultCorrectionScores({ examScore: '72' }, true);

    expect(result.valid).toBe(true);
    if (result.valid) expect(result.scores).toEqual({ examScore: 72 });
  });

  it('builds stable session and semester identifiers from offerings', () => {
    expect(sessionLabelForYear(2025)).toBe('2025/2026');
    expect(semesterIdForOffering(2025, '1')).toBe('2025_2026_1');
  });

  it('locks max-score denominators for existing result corrections', () => {
    expect(areResultCorrectionMaxScoresLocked({ id: 631 })).toBe(true);
    expect(areResultCorrectionMaxScoresLocked(null)).toBe(false);
  });

  it('normalizes backend result fields needed to find existing corrections', () => {
    const result = mapResult({
      id: 631,
      student_id_number: 'NTCBGRGN220004',
      student_name: 'Sandra Benkae',
      course_code: 'SUR317',
      semester_id: '2027_2028_1',
      mount_id: 561,
      quiz_score: 45,
      midsem_score: 32,
      exam_score: 35,
      quiz_max: 60,
      midsem_max: 40,
      exam_max: 100,
      status: 'PUBLISHED',
    });

    expect(result).toMatchObject({
      id: '631',
      studentId: 'NTCBGRGN220004',
      studentName: 'Sandra Benkae',
      courseCode: 'SUR317',
      semesterId: '2027_2028_1',
      mountId: '561',
      quizScore: 45,
      midsemScore: 32,
      examScore: 35,
      quizMax: 60,
      midsemMax: 40,
      examMax: 100,
    });
  });
});

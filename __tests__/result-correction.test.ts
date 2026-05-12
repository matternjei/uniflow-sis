import { describe, expect, it } from 'vitest';
import {
  semesterIdForOffering,
  sessionLabelForYear,
  validateResultCorrectionScores,
} from '../utils/resultCorrection';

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
});

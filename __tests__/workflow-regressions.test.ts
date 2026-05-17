import { describe, expect, it } from 'vitest';
import { ResultStatus, UserRole, type AcademicResult } from '../types';
import { mapCourseOffering } from '../services/api/_shared';
import { activeCourseOfferingParams, courseOfferingBelongsToTutor } from '../services/api/systemService';
import { canEditAssessmentMaxScores, filterResultsByCourse, getResultFieldLocks, releaseDialogCopy } from '../utils/workflowGuards';

describe('workflow guard regressions', () => {
  it('keeps tutor final exam read-only while HOD/Admin can edit it before publish', () => {
    expect(getResultFieldLocks(UserRole.TUTOR, ResultStatus.DRAFT)).toEqual({
      quiz: false,
      midsem: false,
      exam: true,
    });
    expect(getResultFieldLocks(UserRole.TUTOR, ResultStatus.SUBMITTED)).toEqual({
      quiz: true,
      midsem: true,
      exam: true,
    });
    expect(getResultFieldLocks(UserRole.HOD, ResultStatus.SUBMITTED).exam).toBe(false);
    expect(getResultFieldLocks(UserRole.ADMIN, ResultStatus.PUBLISHED)).toEqual({
      quiz: true,
      midsem: true,
      exam: true,
    });
  });

  it('scopes course-level approve all to the selected course only', () => {
    const results = [
      { id: 'nur101-a', courseCode: 'NUR101' },
      { id: 'nur101-b', courseCode: 'NUR101' },
      { id: 'nur102-a', courseCode: 'NUR102' },
    ] as AcademicResult[];

    expect(filterResultsByCourse(results, ['nur101-a', 'nur101-b', 'nur102-a'], 'NUR101').map(r => r.id))
      .toEqual(['nur101-a', 'nur101-b']);
  });

  it('uses different release copy for CA-only and final-result releases', () => {
    expect(releaseDialogCopy(2, false)).toContain('Quiz and Mid-Semester');
    expect(releaseDialogCopy(2, false)).toContain('final exam remains pending');
    expect(releaseDialogCopy(2, true)).toContain('Final exam scores, totals, and grades');
  });

  it('allows tutors to configure CA max scores while students cannot', () => {
    expect(canEditAssessmentMaxScores(UserRole.TUTOR)).toBe(true);
    expect(canEditAssessmentMaxScores(UserRole.STUDENT)).toBe(false);
    expect(canEditAssessmentMaxScores(UserRole.HOD)).toBe(true);
    expect(canEditAssessmentMaxScores(UserRole.ADMIN)).toBe(true);
  });

  it('maps snake_case tutor and programme metadata from course-offering API responses', () => {
    const mapped = mapCourseOffering({
      id: 162,
      course: 16,
      course_code: 'NUR101',
      course_title: 'Foundations of Nursing I',
      course_credits: 3,
      tutor: 2,
      tutor_firebase_uid: 'firebase-sarah',
      tutor_name: 'Sarah Smith',
      programme_id: '',
      programme_name: 'Registered General Nursing',
    });

    expect((mapped as any).tutorId).toBe('firebase-sarah');
    expect((mapped as any).tutorFirebaseUid).toBe('firebase-sarah');
    expect((mapped as any).programmeName).toBe('Registered General Nursing');
  });

  it('matches tutor course ownership across Firebase UID and Django FK shapes', () => {
    expect(courseOfferingBelongsToTutor(
      { tutorId: 'firebase-sarah', tutor: 2 },
      ['firebase-sarah'],
    )).toBe(true);
    expect(courseOfferingBelongsToTutor(
      { tutor_firebase_uid: 'firebase-sarah', tutor_id: 2 },
      ['2'],
    )).toBe(true);
    expect(courseOfferingBelongsToTutor(
      { tutorId: 'someone-else', tutor: 3 },
      ['firebase-sarah', '2'],
    )).toBe(false);
  });

  it('builds active academic period filters for tutor course lists', () => {
    expect(activeCourseOfferingParams({ academicYear: '2027/2028', semester: '1' } as any))
      .toEqual({ year: 2027, semester: '1' });
    expect(activeCourseOfferingParams({ academicYear: '', semester: '2' } as any))
      .toEqual({ year: undefined, semester: '2' });
  });
});

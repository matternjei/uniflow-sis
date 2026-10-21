import { AcademicResult, AssessmentComponent, CourseConfig, CourseOffering, RegistrationType, ResultStatus } from '../../types';

export const hasFinalExamScore = (result: AcademicResult): boolean =>
    result.examScore !== undefined && result.examScore !== null;

export const getScoreForComponent = (result: AcademicResult, componentId: string): number | undefined => {
    if (componentId === 'quiz') return result.quizScore;
    if (componentId === 'midsem') return result.midsemScore;
    if (componentId === 'exam') return result.examScore;
    return result.componentScores?.[componentId];
};

export const calculateComponentTotal = (
    result: AcademicResult,
    comps: AssessmentComponent[],
    trail = false,
    vp = false,
    courseConfig: CourseConfig
): { total: number | null; grade: string } => {
    if (!hasFinalExamScore(result)) {
      return { total: null, grade: '' };
    }
    let total = 0;
    if (trail) {
      total = Math.min(Math.round(Math.min(result.examScore ?? result.score ?? 0, 100)), 50);
    } else if (vp) {
      total = Math.round(((result.examScore ?? 0) / (courseConfig.examMax || 100)) * 100);
    } else {
      for (const comp of comps) {
        const raw = getScoreForComponent(result, comp.id) ?? 0;
        total += (raw / (comp.maxScore || 100)) * comp.weight;
      }
      total = Math.round(total);
    }
    let grade = 'F';
    if (total >= 80) grade = 'A';
    else if (total >= 75) grade = 'B+';
    else if (total >= 70) grade = 'B';
    else if (total >= 65) grade = 'C+';
    else if (total >= 60) grade = 'C';
    else if (total >= 55) grade = 'D+';
    else if (total >= 50) grade = 'D';
    else if (total >= 0) grade = 'E';
    return { total, grade };
};

export interface ResultRowContext {
    selectedCourse: CourseOffering;
    semesterId: string;
    registrationType?: RegistrationType;
    assessmentComponents: AssessmentComponent[];
    courseConfig: CourseConfig;
    targetStatus: ResultStatus;
    isSelectedResitCourse: boolean;
    isVacationPracticum: boolean;
    usesSingleScore: boolean;
    isCaOnlyEntryMode: boolean;
    isHODOrAdmin: boolean;
}

/** The grid's row finalization, shared by Save and the direct CSV upload. */
export const finalizeResultRow = (base: AcademicResult, context: ResultRowContext): AcademicResult => {
    const { selectedCourse, semesterId, registrationType, assessmentComponents, courseConfig,
        targetStatus, isSelectedResitCourse, isVacationPracticum, usesSingleScore,
        isCaOnlyEntryMode, isHODOrAdmin } = context;
    const isResitAttempt = (type?: RegistrationType) =>
        type === RegistrationType.TRAIL || type === RegistrationType.RESIT;
    // Strip returnReason fields from the base before spreading to
    // prevent stale return data from contaminating the new record object.
    const { returnReason: _rr, returnedAt: _ra, returnedBy: _rb, ...cleanBase } = base as (typeof base & { returnReason?: string; returnedAt?: string; returnedBy?: string });

    // Apply TRAIL cap: resit scores must not exceed 50 (grade D)
    const regType = registrationType ?? (isSelectedResitCourse ? RegistrationType.TRAIL : RegistrationType.REGULAR);
    const isTrail = isResitAttempt(regType) || isSelectedResitCourse;
    const { total: cappedScore, grade: cappedGrade } = calculateComponentTotal(
        cleanBase as AcademicResult, assessmentComponents, isTrail, isVacationPracticum, courseConfig
    );

    // When admin/HOD saves a SUBMITTED result as "draft", preserve its SUBMITTED status
    const currentStatus = (cleanBase as AcademicResult).status ?? ResultStatus.DRAFT;
    const effectiveStatus = (targetStatus === ResultStatus.DRAFT && currentStatus === ResultStatus.SUBMITTED && isHODOrAdmin)
        ? ResultStatus.SUBMITTED
        : targetStatus;

    const updated: AcademicResult = {
        ...cleanBase,
        score: cappedScore as any,
        grade: cappedGrade || '',
        registrationType: regType,
        status: effectiveStatus,
        semesterId,
        mountId: selectedCourse.id,
        isCAPublished: effectiveStatus === ResultStatus.SUBMITTED
            || effectiveStatus === ResultStatus.APPROVED
            || effectiveStatus === ResultStatus.PUBLISHED,
        // Store the max scores so Approvals can recalculate totals
        // correctly without needing to fetch courseConfig separately.
        quizScore: isTrail ? undefined : (cleanBase as AcademicResult).quizScore,
        midsemScore: isTrail ? undefined : (cleanBase as AcademicResult).midsemScore,
        examScore: isTrail
            ? ((cleanBase as AcademicResult).examScore ?? (cleanBase as AcademicResult).score ?? null)
            : isCaOnlyEntryMode
            ? undefined
            : ((cleanBase as AcademicResult).examScore ?? null),
        quizMax: isTrail ? 100 : courseConfig.quizMax,
        midsemMax: isTrail ? 100 : courseConfig.midsemMax,
        examMax: (isTrail || usesSingleScore) ? 100 : courseConfig.examMax,
    };
    return updated;
};

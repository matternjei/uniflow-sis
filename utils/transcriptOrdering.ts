import type { TranscriptResponse, TranscriptSemester } from '../types';

interface OrderTranscriptOptions {
  normalizeProgrammeYears?: boolean;
}

function sessionStart(label: string): number {
  const match = String(label || '').match(/(\d{4})/);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

function semesterTypeRank(semester: TranscriptSemester): number {
  return semester.semesterType === 'RESIT' ? 1 : 0;
}

function compareSemesters(a: TranscriptSemester, b: TranscriptSemester): number {
  return a.sequence - b.sequence
    || semesterTypeRank(a) - semesterTypeRank(b)
    || a.semesterLabel.localeCompare(b.semesterLabel);
}

export function orderTranscript(
  transcript: TranscriptResponse,
  options: OrderTranscriptOptions = {},
): TranscriptResponse {
  const { normalizeProgrammeYears = true } = options;
  const orderedYears = [...transcript.years].sort((a, b) =>
    sessionStart(a.academicSessionLabel) - sessionStart(b.academicSessionLabel)
    || a.programmeYear - b.programmeYear
    || a.academicSessionLabel.localeCompare(b.academicSessionLabel)
  );

  return {
    ...transcript,
    years: orderedYears.map((year, index) => ({
      ...year,
      programmeYear: normalizeProgrammeYears ? index + 1 : year.programmeYear,
      semesters: [...year.semesters].sort(compareSemesters),
    })),
  };
}

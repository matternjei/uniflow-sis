import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTranscript } from '../hooks/useTranscript';
import { TranscriptView } from '../components/TranscriptView';
import { Button, PageHeader, EmptyState, Card } from '../components/ui';
import { downloadResultSlip } from '../services/pdfService';
import type { TranscriptResponse, TranscriptYear, TranscriptSemester } from '../types';
import { UserRole } from '../types';

// ── Constants ────────────────────────────────────────────────────────────────

const YEAR_LABELS: Record<number, string> = {
  1: 'FIRST YEAR', 2: 'SECOND YEAR', 3: 'THIRD YEAR', 4: 'FOURTH YEAR',
};

const ALL = 'ALL';

const EMPTY_TRANSCRIPT: TranscriptResponse = {
  studentId: '',
  studentName: '',
  programme: '',
  dateOfAdmission: null,
  generatedAt: '',
  years: [],
  finalCgpa: 0,
  totalCreditsEarned: 0,
  gradingScales: [],
  glossary: {},
};

// ── Helpers ──────────────────────────────────────────────────────────────────

function yearKey(year: TranscriptYear): string {
  return `${year.programmeYear}|${year.academicSessionLabel}`;
}

function yearLabel(year: TranscriptYear): string {
  return `${YEAR_LABELS[year.programmeYear] ?? `YEAR ${year.programmeYear}`} — ${year.academicSessionLabel}`;
}

function semesterOptions(year: TranscriptYear): string[] {
  return year.semesters.map((s: TranscriptSemester) => s.semesterLabel);
}

function sessionStart(label: string): number {
  const match = String(label || '').match(/(\d{4})/);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

function compareSemesters(a: TranscriptSemester, b: TranscriptSemester): number {
  const typeRank = (semester: TranscriptSemester) => semester.semesterType === 'RESIT' ? 1 : 0;
  return a.sequence - b.sequence
    || typeRank(a) - typeRank(b)
    || a.semesterLabel.localeCompare(b.semesterLabel);
}

function orderTranscript(transcript: TranscriptResponse): TranscriptResponse {
  const orderedYears = [...transcript.years].sort((a, b) =>
    sessionStart(a.academicSessionLabel) - sessionStart(b.academicSessionLabel)
    || a.programmeYear - b.programmeYear
    || a.academicSessionLabel.localeCompare(b.academicSessionLabel)
  );

  return {
    ...transcript,
    years: orderedYears
      .map((year, index) => ({
        ...year,
        programmeYear: index + 1,
        semesters: [...year.semesters].sort(compareSemesters),
      })),
  };
}

function filterTranscript(
  transcript: TranscriptResponse,
  selectedYearKey: string,
  selectedSemester: string,
): TranscriptResponse {
  if (selectedYearKey === ALL) return orderTranscript(transcript);

  const [yearNum, sessionLabel] = selectedYearKey.split('|');
  let filteredYears: TranscriptYear[] = transcript.years.filter(
    (y) => y.programmeYear === Number(yearNum) && y.academicSessionLabel === sessionLabel,
  );

  if (selectedSemester !== ALL && filteredYears.length > 0) {
    filteredYears = [
      {
        ...filteredYears[0],
        semesters: filteredYears[0].semesters.filter(
          (s: TranscriptSemester) => s.semesterLabel === selectedSemester,
        ),
      },
    ];
  }

  return orderTranscript({ ...transcript, years: filteredYears });
}

// ── Component ────────────────────────────────────────────────────────────────

const ViewResult: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [selectedYearKey, setSelectedYearKey] = useState<string>(ALL);
  const [selectedSemester, setSelectedSemester] = useState<string>(ALL);
  const [proceeded, setProceeded] = useState(false);

  // Only students may access this page
  if (user && user.role !== UserRole.STUDENT) {
    navigate('/dashboard', { replace: true });
    return null;
  }

  const studentId = (user as { id?: string; uid?: string } | null)?.id
    ?? (user as { id?: string; uid?: string } | null)?.uid
    ?? '';

  const { data: transcript, isLoading, isError } = useTranscript(studentId || undefined);
  const orderedTranscript = useMemo(
    () => transcript ? orderTranscript(transcript) : null,
    [transcript],
  );

  const handleYearChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectedYearKey(e.target.value);
    setSelectedSemester(ALL);
    setProceeded(false);
  };

  const handleSemesterChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectedSemester(e.target.value);
    setProceeded(false);
  };

  const availableSemesters = useMemo<string[]>(() => {
    if (!orderedTranscript || selectedYearKey === ALL) return [];
    const [yearNum, sessionLabel] = selectedYearKey.split('|');
    const year = orderedTranscript.years.find(
      (y) => y.programmeYear === Number(yearNum) && y.academicSessionLabel === sessionLabel,
    );
    return year ? semesterOptions(year) : [];
  }, [orderedTranscript, selectedYearKey]);

  const filteredTranscript = useMemo<TranscriptResponse | null>(() => {
    if (!orderedTranscript || !proceeded) return null;
    return filterTranscript(orderedTranscript, selectedYearKey, selectedSemester);
  }, [orderedTranscript, selectedYearKey, selectedSemester, proceeded]);

  const hasResults = !!(filteredTranscript && filteredTranscript.years.length > 0);

  const handleSaveCopy = async () => {
    if (!orderedTranscript) return;
    const [yearNum] = selectedYearKey !== ALL ? selectedYearKey.split('|') : [];
    await downloadResultSlip(
      orderedTranscript,
      orderedTranscript.studentName,
      yearNum ? Number(yearNum) : undefined,
      selectedSemester !== ALL ? selectedSemester : undefined,
    );
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-20">
      <PageHeader
        title="My Results"
        subtitle="View published results by year and semester."
        icon="fa-solid fa-file-lines"
      />

      {/* Filter bar */}
      <Card variant="panel">
        <div className="flex flex-wrap gap-4 items-end">
          {/* Year dropdown */}
          <div className="flex flex-col gap-1 min-w-[220px]">
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-widest">
              Programme Year
            </label>
            <select
              className="w-full rounded-xl border border-[#bec9c5] bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              value={selectedYearKey}
              onChange={handleYearChange}
              disabled={isLoading || !orderedTranscript}
              aria-label="Programme Year"
            >
              <option value={ALL}>ALL</option>
              {(orderedTranscript?.years ?? []).map((year) => (
                <option key={yearKey(year)} value={yearKey(year)}>
                  {yearLabel(year)}
                </option>
              ))}
            </select>
          </div>

          {/* Semester dropdown — only shown when a specific year is selected */}
          {selectedYearKey !== ALL && (
            <div className="flex flex-col gap-1 min-w-[200px]">
              <label className="text-xs font-semibold text-slate-500 uppercase tracking-widest">
                Semester
              </label>
              <select
                className="w-full rounded-xl border border-[#bec9c5] bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                value={selectedSemester}
                onChange={handleSemesterChange}
                disabled={isLoading}
                aria-label="Semester"
              >
                <option value={ALL}>ALL</option>
                {availableSemesters.map((sem) => (
                  <option key={sem} value={sem}>
                    {sem}
                  </option>
                ))}
              </select>
            </div>
          )}

          <Button
            onClick={() => setProceeded(true)}
            disabled={isLoading || !orderedTranscript}
            className="self-end"
          >
            Proceed
          </Button>

          {hasResults && (
            <Button
              variant="secondary"
              onClick={handleSaveCopy}
              className="self-end"
            >
              <i className="fa-solid fa-download mr-2" />
              Save Copy
            </Button>
          )}
        </div>
      </Card>

      {/* Results panel */}
      {isLoading && <TranscriptView transcript={EMPTY_TRANSCRIPT} isLoading />}

      {isError && !isLoading && (
        <EmptyState
          icon="fa-solid fa-triangle-exclamation"
          title="Could not load results"
          description="There was a problem fetching your academic record. Please try again later."
        />
      )}

      {!isLoading && !isError && !proceeded && orderedTranscript && orderedTranscript.years.length === 0 && (
        <EmptyState
          icon="fa-solid fa-file-invoice"
          title="No published results yet"
          description="Your results will appear here once they have been approved and published."
        />
      )}

      {proceeded && filteredTranscript && (
        filteredTranscript.years.length === 0 ? (
          <EmptyState
            icon="fa-solid fa-filter-circle-xmark"
            title="No results for this selection"
            description="Try selecting a different year or semester."
          />
        ) : (
          <TranscriptView transcript={filteredTranscript} />
        )
      )}
    </div>
  );
};

export default ViewResult;

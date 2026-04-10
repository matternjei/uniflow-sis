import React from 'react';
import type { TranscriptResponse, TranscriptYear, TranscriptSemester, TranscriptResult } from '../types';

interface TranscriptViewProps {
  transcript: TranscriptResponse;
  isLoading?: boolean;
}

/**
 * Reusable component for rendering a student's structured academic transcript.
 * Features:
 * - Grouped by programme year and academic session.
 * - Displays GPA, CGPA, and Cumulative Credits (CC).
 * - Premium Saas-style aesthetics with glassmorphism and Tailwind.
 */
export const TranscriptView: React.FC<TranscriptViewProps> = ({ transcript, isLoading }) => {
  if (isLoading) {
    return (
      <div className="space-y-8 animate-pulse">
        {[1, 2].map((i) => (
          <div key={i} className="ui-surface p-6 space-y-4">
            <div className="h-8 bg-gray-200 dark:bg-slate-800 rounded w-1/4"></div>
            <div className="space-y-2">
              <div className="h-4 bg-gray-100 dark:bg-slate-800 rounded w-full"></div>
              <div className="h-4 bg-gray-100 dark:bg-slate-800 rounded w-full"></div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-12 pb-12 animate-page-in">
      {/* Header Summary Card */}
      <div className="ui-surface p-8 card-gradient-blue text-white overflow-hidden relative group">
        <div className="absolute -right-8 -top-8 w-48 h-48 bg-white/10 blob-shape rotate-12 group-hover:scale-110 transition-transform duration-700"></div>
        <div className="absolute -left-4 -bottom-4 w-32 h-32 bg-black/10 blob-shape-alt group-hover:rotate-45 transition-transform duration-700"></div>
        
        <div className="relative z-10 flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
          <div>
            <p className="text-blue-100 text-sm font-medium tracking-wider uppercase mb-1">Official Academic Record</p>
            <h2 className="text-3xl font-bold tracking-tight">{transcript.studentName}</h2>
            <p className="text-blue-50 text-lg opacity-90">{transcript.studentId}</p>
          </div>
          
          <div className="flex gap-4 md:gap-8">
            <div className="text-center">
              <p className="text-blue-100 text-xs font-semibold uppercase tracking-widest mb-1">Final CGPA</p>
              <div className="text-3xl font-black">{Number(transcript.finalCgpa).toFixed(2)}</div>
            </div>
            <div className="w-px h-12 bg-white/20 self-center"></div>
            <div className="text-center">
              <p className="text-blue-100 text-xs font-semibold uppercase tracking-widest mb-1">Total Credits</p>
              <div className="text-3xl font-black">{transcript.totalCreditsEarned}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Transcript Years */}
      {transcript.years.length === 0 ? (
        <div className="ui-surface p-12 text-center">
          <div className="w-20 h-20 bg-gray-100 dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto mb-4">
             <i className="fa-solid fa-file-invoice text-gray-400 text-3xl"></i>
          </div>
          <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100">No Academic History Found</h3>
          <p className="text-slate-500 dark:text-slate-400 mt-2">This student has no published results yet.</p>
        </div>
      ) : (
        transcript.years.map((year: TranscriptYear, yearIdx: number) => (
          <div key={`${year.programmeYear}-${yearIdx}`} className="space-y-6">
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-xl bg-brand-600 text-white flex items-center justify-center font-bold text-lg shadow-lg shadow-brand-200 dark:shadow-none">
                {year.programmeYear}
              </div>
              <h3 className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 tracking-tight">
                Programme Year {year.programmeYear}
              </h3>
              <div className="h-px flex-1 bg-gradient-to-r from-slate-200 to-transparent dark:from-slate-800"></div>
            </div>

            <div className="grid grid-cols-1 gap-8">
              {year.semesters.map((semester, semIdx) => (
              <div key={`${semester.semesterLabel}-${semIdx}`} className="ui-surface overflow-hidden hover-lift border-t-4 border-brand-500">
                {/* Semester Header */}
                <div className="px-6 py-4 bg-slate-50 dark:bg-slate-900/50 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h3 className="text-lg font-black text-slate-800 dark:text-slate-100 uppercase tracking-tight">
                      {semester.semesterLabel}
                    </h3>
                    <p className="text-slate-500 dark:text-slate-400 text-sm font-medium">Session: {year.academicSessionLabel}</p>
                  </div>
                  
                  <div className="flex gap-6">
                    <div className="text-center">
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">GPA</p>
                      <p className="text-lg font-black text-brand-600 dark:text-brand-400 leading-none mt-1">{Number(semester.semesterGpa).toFixed(2)}</p>
                    </div>
                    <div className="text-center">
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Credits</p>
                      <p className="text-lg font-black text-slate-700 dark:text-slate-300 leading-none mt-1">{semester.semesterCreditCount}</p>
                    </div>
                  </div>
                </div>

                {/* Results Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="text-[10px] font-black text-slate-400 uppercase tracking-widest bg-slate-50/30 dark:bg-slate-900/10">
                        <th className="px-6 py-4">Code</th>
                        <th className="px-6 py-4">Course Title</th>
                        <th className="px-6 py-4 text-center">Units</th>
                        <th className="px-6 py-4 text-center">Grade</th>
                        <th className="px-6 py-4 text-center">Points</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {semester.results.map((result: TranscriptResult, resIdx: number) => (
                        <tr key={`${result.courseCode}-${resIdx}`} className="ui-table-row">
                          <td className="px-6 py-4 font-bold text-slate-900 dark:text-white tabular-nums">{result.attemptNumber > 1 ? `*${result.courseCode}` : result.courseCode}</td>
                          <td className="px-6 py-4 font-medium text-slate-700 dark:text-slate-300">{result.courseTitle || 'N/A'}</td>
                          <td className="px-6 py-4 text-center text-slate-600 dark:text-slate-400">{result.creditUnits}</td>
                          <td className="px-6 py-4 text-center">
                            <span className={`inline-block px-2.5 py-1 rounded text-xs font-black min-w-[32px] text-center ${
                              (result.gradeLetter || '').startsWith('F') || (result.gradeLetter === 'E')
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400'
                                : 'bg-brand-100 text-brand-700 dark:bg-brand-900/30 dark:text-brand-400'
                            }`}>
                              {result.gradeLetter}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-center font-bold text-slate-700 dark:text-slate-300">{result.gradePoint != null ? Number(result.gradePoint).toFixed(2) : '0.00'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Semester Summary Footer */}
                <div className="px-6 py-3 bg-slate-50/50 dark:bg-slate-900/30 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-8">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Cumulative Credits</span>
                    <span className="text-sm font-black text-slate-700 dark:text-slate-300">{semester.cumulativeCreditCount}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Cumulative GPA</span>
                    <span className="text-sm font-black text-brand-600 dark:text-brand-400">{Number(semester.cumulativeGpa).toFixed(2)}</span>
                  </div>
                </div>
              </div>
            ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
};

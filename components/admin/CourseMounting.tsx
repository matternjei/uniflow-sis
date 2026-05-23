
import React, { useMemo } from 'react';
import { generateAcademicYears } from '../../utils/dateUtils';
import { Programme } from '../../types';

interface CourseMountingProps {
  targetYear: string;
  setTargetYear: (year: string) => void;
  targetSemester: string;
  setTargetSemester: (sem: string) => void;
  targetLevel: string;
  setTargetLevel: (level: string) => void;
  targetProgrammeId: string;
  setTargetProgrammeId: (id: string) => void;
  programmes: Programme[];
  onMount: () => void;
  processing: boolean;
  checklistCount: number;
}

const CourseMounting: React.FC<CourseMountingProps> = ({
  targetYear,
  setTargetYear,
  targetSemester,
  setTargetSemester,
  targetLevel,
  setTargetLevel,
  targetProgrammeId,
  setTargetProgrammeId,
  programmes,
  onMount,
  processing,
  checklistCount
}) => {
  const academicYearOptions = useMemo(() => generateAcademicYears(2023, 10), []);

  return (
    <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-sm border border-slate-50 dark:border-slate-700 h-full flex flex-col">
      <div className="flex flex-col gap-4 flex-1">
        <div>
          <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2">
            1. Target Session Setup
          </label>
          <div className="space-y-3">
            <select
              value={targetYear}
              onChange={(e) => setTargetYear(e.target.value)}
              className="w-full p-3 rounded-xl border-2 border-transparent bg-slate-50 dark:bg-slate-900 text-sm font-bold focus:ring-2 focus:ring-brand-500 text-slate-900 dark:text-white transition-all"
            >
              <option value="">-- Academic Year --</option>
              {academicYearOptions.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>

            <select
              value={targetSemester}
              onChange={(e) => setTargetSemester(e.target.value)}
              className="w-full p-3 rounded-xl border-2 border-transparent bg-slate-50 dark:bg-slate-900 text-sm font-bold focus:ring-2 focus:ring-brand-500 text-slate-900 dark:text-white transition-all"
            >
              <option value="1">First Semester</option>
              <option value="2">Second Semester</option>
            </select>

            <select
              value={targetLevel}
              onChange={(e) => setTargetLevel(e.target.value)}
              className="w-full p-3 rounded-xl border-2 border-transparent bg-slate-50 dark:bg-slate-900 text-sm font-bold focus:ring-2 focus:ring-brand-500 text-slate-900 dark:text-white transition-all"
            >
              <option value="100">Level 100 (First Year)</option>
              <option value="200">Level 200 (Second Year)</option>
              <option value="300">Level 300 (Third Year)</option>
              <option value="400">Level 400 (Fourth Year)</option>
            </select>

            <select
              value={targetProgrammeId}
              onChange={(e) => setTargetProgrammeId(e.target.value)}
              className="w-full p-3 rounded-xl border-2 border-transparent bg-slate-50 dark:bg-slate-900 text-sm font-bold focus:ring-2 focus:ring-brand-500 text-slate-900 dark:text-white transition-all"
            >
              <option value="">-- Programme (optional) --</option>
              {programmes.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-auto pt-4">
            <p className="text-[9px] text-slate-400 font-bold uppercase mb-2 text-center">
                Select courses below to mount
            </p>
            <button
              onClick={() => onMount()}
              disabled={checklistCount === 0 || processing || !targetYear}
              className="w-full px-6 py-4 bg-brand-600 text-white rounded-xl font-black uppercase tracking-widest shadow-soft hover:bg-brand-700 transition-all disabled:opacity-50 disabled:grayscale flex items-center justify-center gap-3 active:scale-[0.99]"
            >
              {processing ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-cloud-arrow-up"></i>}
              Mount {checklistCount} Courses
            </button>

            {!targetYear && checklistCount > 0 && (
              <div className="mt-3 flex items-center justify-center gap-2 text-[9px] text-amber-600 font-bold uppercase animate-pulse">
                <i className="fa-solid fa-triangle-exclamation"></i>
                <span>Choose session to mount</span>
              </div>
            )}
        </div>
      </div>
    </div>
  );
};

export default CourseMounting;

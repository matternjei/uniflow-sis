import React, { RefObject } from 'react';
import { CourseOffering } from '../../types';
import { Card } from '../../components/ui';

export interface CourseSelectorProps {
  courseSearchTerm: string;
  setCourseSearchTerm: (term: string) => void;
  isDropdownOpen: boolean;
  setIsDropdownOpen: (open: boolean) => void;
  filteredCourses: CourseOffering[];
  selectedBulkCourseId: string;
  handleCourseSelect: (course: CourseOffering) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  dropdownRef: RefObject<HTMLDivElement | null>;
}

export const CourseSelector: React.FC<CourseSelectorProps> = ({
  courseSearchTerm,
  setCourseSearchTerm,
  isDropdownOpen,
  setIsDropdownOpen,
  filteredCourses,
  selectedBulkCourseId,
  handleCourseSelect,
  searchInputRef,
  dropdownRef,
}) => {
  return (
    <div className="w-full lg:w-1/3 relative">
      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Target Course</label>
      <div className="relative">
        <div className="flex items-center w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 focus-within:ring-2 focus-within:ring-brand-500" onClick={() => { searchInputRef.current?.focus(); setIsDropdownOpen(true); }}>
          <i className="fa-solid fa-magnifying-glass text-slate-400 mr-2 text-sm"></i>
          <input ref={searchInputRef} type="text" value={courseSearchTerm} onChange={(e) => { setCourseSearchTerm(e.target.value); setIsDropdownOpen(true); }} onFocus={() => setIsDropdownOpen(true)} className="w-full bg-transparent outline-none text-sm text-slate-900 dark:text-white" placeholder="Search course code..." />
          <i className={`fa-solid fa-chevron-down text-slate-400 text-xs ml-2 transition-transform ${isDropdownOpen ? 'rotate-180' : ''}`}></i>
        </div>
        {isDropdownOpen && (
          <div ref={dropdownRef} className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl max-h-60 overflow-y-auto z-50">
            {filteredCourses.length === 0 ? <div className="p-3 text-center text-sm text-slate-500">No active matches.</div> : filteredCourses.map(c => (
              <button key={c.id} onClick={() => handleCourseSelect(c)} className={`w-full text-left px-4 py-3 text-sm hover:bg-slate-50 dark:hover:bg-slate-800 transition flex items-center justify-between group ${selectedBulkCourseId === c.id ? 'bg-brand-50 dark:bg-brand-900/20' : ''}`}>
                <div><span className="font-bold text-slate-900 dark:text-white block group-hover:text-brand-600">{c.course.code}</span><span className="text-xs text-slate-500">{c.course.title}</span></div>
                {selectedBulkCourseId === c.id && <i className="fa-solid fa-check text-brand-600"></i>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

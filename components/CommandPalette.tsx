import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { UserRole, Student } from '../types';
import { fetchStudents } from '../services/dataService';
import { useFeatures } from '../context/FeatureContext';

interface CommandItem {
  id: string;
  label: string;
  icon: string;
  category: string;
  action: () => void;
  keywords?: string;
}

const CommandPalette: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [studentResults, setStudentResults] = useState<Student[]>([]);
  const [studentsLoaded, setStudentsLoaded] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { flags } = useFeatures();

  const isAdmin = user?.role === UserRole.ADMIN;
  const isHOD = user?.role === UserRole.HOD;
  const isPrincipal = user?.role === UserRole.PRINCIPAL;
  const isTutor = user?.role === UserRole.TUTOR;
  const isStudent = user?.role === UserRole.STUDENT;
  const isStaff = isAdmin || isHOD || isTutor;

  // Keyboard shortcut
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      }
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  useEffect(() => {
    const openPalette = () => setIsOpen(true);
    window.addEventListener('uniflow:open-command-palette', openPalette);
    return () => window.removeEventListener('uniflow:open-command-palette', openPalette);
  }, []);

  // Focus input when opened
  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setStudentResults([]);
      setStudentsLoaded(false);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  // Debounced student search
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (!isOpen || !isStaff || query.length < 2) {
      setStudentResults([]);
      return;
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      if (!studentsLoaded) {
        try {
          const all = await fetchStudents();
          const q = query.toLowerCase();
          setStudentResults(
            all.filter(
              (s) =>
                s.name.toLowerCase().includes(q) ||
                (s.studentId && s.studentId.toLowerCase().includes(q))
            ).slice(0, 5)
          );
          setStudentsLoaded(true);
        } catch {
          setStudentResults([]);
        }
      }
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query, isOpen, isStaff, studentsLoaded]);

  const go = useCallback(
    (path: string) => {
      navigate(path);
      setIsOpen(false);
    },
    [navigate]
  );

  // Build command items
  const items: CommandItem[] = [];

  // Pages — universal
  items.push(
    { id: 'dashboard', label: 'Dashboard', icon: 'fa-solid fa-gauge-high', category: 'Pages', action: () => go('/'), keywords: 'home' },
    { id: 'profile', label: 'Profile & Settings', icon: 'fa-solid fa-user-gear', category: 'Pages', action: () => go('/profile'), keywords: 'account settings' },
    { id: 'announcements', label: 'Notice Board', icon: 'fa-solid fa-bullhorn', category: 'Pages', action: () => go('/announcements'), keywords: 'notices announcements' },
  );

  // Student pages
  if (isStudent) {
    items.push(
      { id: 'courses', label: 'My Courses', icon: 'fa-solid fa-book-open', category: 'Pages', action: () => go('/courses') },
      { id: 'results', label: 'My Results', icon: 'fa-solid fa-chart-bar', category: 'Pages', action: () => go('/results') },
      { id: 'payments', label: 'Payments', icon: 'fa-solid fa-credit-card', category: 'Pages', action: () => go('/payments') },
      { id: 'evaluation', label: 'Rate My Tutors', icon: 'fa-solid fa-star', category: 'Pages', action: () => go('/evaluation') },
      { id: 'clinical-portal', label: 'Clinical Portal', icon: 'fa-solid fa-hospital', category: 'Pages', action: () => go('/clinical/portal') },
      { id: 'timetable', label: 'Timetable', icon: 'fa-solid fa-calendar-week', category: 'Pages', action: () => go('/timetable') },
      { id: 'exam-timetable', label: 'Exam Schedule', icon: 'fa-solid fa-calendar-check', category: 'Pages', action: () => go('/exam-timetable') },
      { id: 'gpa-predictor', label: 'GPA Predictor', icon: 'fa-solid fa-calculator', category: 'Pages', action: () => go('/gpa-predictor'), keywords: 'grade predict' },
      { id: 'degree-audit', label: 'Degree Audit', icon: 'fa-solid fa-list-check', category: 'Pages', action: () => go('/degree-audit'), keywords: 'progress tracker' },
    );
    if (flags.clinical_skills_logbook) {
      items.push(
        { id: 'skills-logbook', label: 'Skills Logbook', icon: 'fa-solid fa-stethoscope', category: 'Pages', action: () => go('/clinical/skills') },
        { id: 'skills-progress', label: 'Skills Progress', icon: 'fa-solid fa-chart-area', category: 'Pages', action: () => go('/clinical/dashboard') },
      );
    }
  }

  // Tutor pages
  if (isTutor) {
    items.push(
      { id: 'my-courses', label: 'My Courses', icon: 'fa-solid fa-chalkboard-user', category: 'Pages', action: () => go('/courses') },
      { id: 'result-entry', label: 'Result Entry', icon: 'fa-solid fa-pen-to-square', category: 'Pages', action: () => go('/results-entry') },
      { id: 'attendance', label: 'Attendance', icon: 'fa-solid fa-clipboard-user', category: 'Pages', action: () => go('/attendance') },
      { id: 'clinical-attendance', label: 'Clinical Attendance', icon: 'fa-solid fa-hospital-user', category: 'Pages', action: () => go('/clinical/attendance') },
      { id: 'osce-entry', label: 'OSCE Entry', icon: 'fa-solid fa-notes-medical', category: 'Pages', action: () => go('/clinical/osce') },
      { id: 'tutor-analytics', label: 'My Performance', icon: 'fa-solid fa-chart-pie', category: 'Pages', action: () => go('/tutor-analytics') },
      { id: 'returned-results', label: 'Returned Results', icon: 'fa-solid fa-rotate-left', category: 'Pages', action: () => go('/returned-results') },
    );
  }

  // Admin/HOD pages
  if (isAdmin || isHOD) {
    items.push(
      { id: 'academic-setup', label: 'Academic Setup', icon: 'fa-solid fa-screwdriver-wrench', category: 'Pages', action: () => go('/academic-setup') },
      { id: 'course-manager', label: 'Course Manager', icon: 'fa-solid fa-chalkboard-user', category: 'Pages', action: () => go('/course-manager') },
      { id: 'result-entry', label: 'Result Entry', icon: 'fa-solid fa-pen-to-square', category: 'Pages', action: () => go('/results-entry') },
      { id: 'attendance-mgr', label: 'Attendance', icon: 'fa-solid fa-clipboard-user', category: 'Pages', action: () => go('/attendance') },
      { id: 'approvals', label: 'Approvals', icon: 'fa-solid fa-check-double', category: 'Pages', action: () => go('/approvals'), keywords: 'approve results' },
      { id: 'published-results', label: 'Published Results', icon: 'fa-solid fa-file-circle-check', category: 'Pages', action: () => go('/published-results'), keywords: 'released published register' },
      { id: 'student-dir', label: 'Student Directory', icon: 'fa-solid fa-address-book', category: 'Pages', action: () => go('/student-directory'), keywords: 'search students' },
      { id: 'transcript', label: 'Transcript Lookup', icon: 'fa-solid fa-file-invoice', category: 'Pages', action: () => go('/results') },
      { id: 'promotions', label: 'Promotions', icon: 'fa-solid fa-arrow-up-right-dots', category: 'Pages', action: () => go('/promotions') },
      { id: 'clearance', label: 'Clearance', icon: 'fa-solid fa-clipboard-check', category: 'Pages', action: () => go('/clearance') },
      { id: 'graduation', label: 'Graduation List', icon: 'fa-solid fa-graduation-cap', category: 'Pages', action: () => go('/graduation') },
      { id: 'nmc', label: 'NMC Records', icon: 'fa-solid fa-id-badge', category: 'Pages', action: () => go('/nmc-management') },
      { id: 'clinical-postings', label: 'Clinical Postings', icon: 'fa-solid fa-clipboard-list', category: 'Pages', action: () => go('/clinical') },
      { id: 'clinical-facilities', label: 'Clinical Facilities', icon: 'fa-solid fa-building-columns', category: 'Pages', action: () => go('/clinical/facilities') },
      { id: 'fee-mgmt', label: 'Fee Management', icon: 'fa-solid fa-tags', category: 'Pages', action: () => go('/admin/fees') },
      { id: 'holds-mgmt', label: 'Holds Management', icon: 'fa-solid fa-lock', category: 'Pages', action: () => go('/admin/holds') },
      { id: 'payment-records', label: 'Payment Records', icon: 'fa-solid fa-money-bill-wave', category: 'Pages', action: () => go('/admin/payments') },
      { id: 'finance-report', label: 'Finance Report', icon: 'fa-solid fa-chart-pie', category: 'Pages', action: () => go('/finance/report') },
      { id: 'result-reports', label: 'Result Reports', icon: 'fa-solid fa-file-contract', category: 'Pages', action: () => go('/reports/results') },
      { id: 'board-report', label: 'Board Report', icon: 'fa-solid fa-landmark', category: 'Pages', action: () => go('/reports/academic-board') },
      { id: 'cohort', label: 'Cohort Analytics', icon: 'fa-solid fa-chart-column', category: 'Pages', action: () => go('/cohort-analytics') },
      { id: 'early-warning', label: 'Early Warning', icon: 'fa-solid fa-triangle-exclamation', category: 'Pages', action: () => go('/early-warning'), keywords: 'at risk students' },
    );
    if (isAdmin) {
      items.push(
        { id: 'user-mgmt', label: 'User Management', icon: 'fa-solid fa-users-gear', category: 'Pages', action: () => go('/admin/users') },
        { id: 'departments', label: 'Departments', icon: 'fa-solid fa-building-user', category: 'Pages', action: () => go('/admin/departments') },
        { id: 'curriculum', label: 'Curriculum Map', icon: 'fa-solid fa-list-check', category: 'Pages', action: () => go('/curriculum-map') },
        { id: 'catalog', label: 'Course Catalog', icon: 'fa-solid fa-book', category: 'Pages', action: () => go('/admin/course-catalog') },
        { id: 'features', label: 'Feature Flags', icon: 'fa-solid fa-toggle-on', category: 'Pages', action: () => go('/admin/features') },
        { id: 'audit', label: 'Audit Log', icon: 'fa-solid fa-scroll', category: 'Pages', action: () => go('/admin/audit') },
        { id: 'notif-log', label: 'Notification Log', icon: 'fa-solid fa-envelope-open-text', category: 'Pages', action: () => go('/admin/notifications') },
        { id: 'settings', label: 'System Settings', icon: 'fa-solid fa-gears', category: 'Pages', action: () => go('/admin/settings') },
      );
    }
  }

  if (isPrincipal) {
    items.push(
      { id: 'approvals', label: 'Approvals', icon: 'fa-solid fa-check-double', category: 'Pages', action: () => go('/approvals'), keywords: 'approve results' },
      { id: 'published-results', label: 'Published Results', icon: 'fa-solid fa-file-circle-check', category: 'Pages', action: () => go('/published-results'), keywords: 'released published register' },
      { id: 'result-reports', label: 'Result Reports', icon: 'fa-solid fa-file-contract', category: 'Pages', action: () => go('/reports/results') },
      { id: 'board-report', label: 'Board Report', icon: 'fa-solid fa-landmark', category: 'Pages', action: () => go('/reports/academic-board') },
    );
  }

  // Filter
  const q = query.toLowerCase();
  const filtered = q
    ? items.filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          (item.keywords && item.keywords.toLowerCase().includes(q))
      )
    : items;

  // Group by category
  const grouped: Record<string, CommandItem[]> = {};
  filtered.forEach((item) => {
    if (!grouped[item.category]) grouped[item.category] = [];
    grouped[item.category].push(item);
  });

  // Flat list for keyboard nav
  const flatItems = Object.values(grouped).flat();

  // Add student search results
  const studentItems: CommandItem[] = studentResults.map((s) => ({
    id: `student-${s.id}`,
    label: `${s.name} (${s.studentId || s.id})`,
    icon: 'fa-solid fa-user',
    category: 'Students',
    action: () => {
      navigate(`/student-directory`);
      setIsOpen(false);
    },
    keywords: '',
  }));

  const allFlat = [...flatItems, ...studentItems];

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(i + 1, allFlat.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && allFlat[selectedIndex]) {
      e.preventDefault();
      allFlat[selectedIndex].action();
    }
  };

  // Scroll selected into view
  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-index="${selectedIndex}"]`);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  if (!isOpen) return null;

  let itemIndex = -1;

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[60] flex items-start justify-center pt-[15vh] p-4 animate-fade-in"
      onClick={() => setIsOpen(false)}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden animate-zoom-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100 dark:border-slate-700">
          <i className="fa-solid fa-magnifying-glass text-slate-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search pages, actions, students..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none"
          />
          <kbd className="hidden sm:inline-flex items-center px-2 py-0.5 text-[10px] font-mono text-slate-400 bg-slate-100 dark:bg-slate-800 rounded">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div ref={listRef} className="max-h-[50vh] overflow-y-auto py-2">
          {allFlat.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-400">
              No results found
            </div>
          ) : (
            <>
              {Object.entries(grouped).map(([category, catItems]) => (
                <div key={category}>
                  <div className="px-4 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    {category}
                  </div>
                  {catItems.map((item) => {
                    itemIndex++;
                    const idx = itemIndex;
                    return (
                      <button
                        key={item.id}
                        data-index={idx}
                        onClick={item.action}
                        className={`w-full flex items-center gap-3 px-4 py-2.5 text-sm transition-colors ${
                          idx === selectedIndex
                            ? 'bg-brand-50 dark:bg-brand-900/20 text-brand-700 dark:text-brand-400'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                        onMouseEnter={() => setSelectedIndex(idx)}
                      >
                        <i className={`${item.icon} w-5 text-center text-sm`} />
                        <span className="flex-1 text-left">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
              {studentItems.length > 0 && (
                <div>
                  <div className="px-4 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    Students
                  </div>
                  {studentItems.map((item) => {
                    itemIndex++;
                    const idx = itemIndex;
                    return (
                      <button
                        key={item.id}
                        data-index={idx}
                        onClick={item.action}
                        className={`w-full flex items-center gap-3 px-4 py-2.5 text-sm transition-colors ${
                          idx === selectedIndex
                            ? 'bg-brand-50 dark:bg-brand-900/20 text-brand-700 dark:text-brand-400'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                        onMouseEnter={() => setSelectedIndex(idx)}
                      >
                        <i className={`${item.icon} w-5 text-center text-sm`} />
                        <span className="flex-1 text-left">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-700 flex items-center gap-4 text-[10px] text-slate-400">
          <span><kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded font-mono">↑↓</kbd> Navigate</span>
          <span><kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded font-mono">↵</kbd> Open</span>
          <span><kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded font-mono">Esc</kbd> Close</span>
        </div>
      </div>
    </div>
  );
};

export default CommandPalette;

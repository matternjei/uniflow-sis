import React from 'react';
import { Link, useLocation } from 'react-router-dom';

const routeLabels: Record<string, string> = {
  '': 'Dashboard',
  'results': 'Results',
  'courses': 'My Courses',
  'results-entry': 'Result Entry',
  'attendance': 'Attendance',
  'requests': 'Document Requests',
  'approvals': 'Approvals',
  'promotions': 'Promotions',
  'staff-analytics': 'Staff Analytics',
  'tutor-analytics': 'Assessment Reports',
  'payments': 'Payments',
  'student-directory': 'Student Directory',
  'profile': 'Profile & Settings',
  'announcements': 'Notice Board',
  'returned-results': 'Returned Results',
  'clinical': 'Clinical Postings',
  'evaluation': 'Rate My Tutors',
  'timetable': 'Timetable',
  'exam-timetable': 'Exam Schedule',
  'curriculum-map': 'Curriculum Map',
  'clearance': 'Clearance',
  'graduation': 'Graduation List',
  'nmc-management': 'NMC Records',
  'alumni': 'Alumni Portal',
  'academic-setup': 'Academic Setup',
  'cohort-analytics': 'Cohort Analytics',
  'gpa-predictor': 'GPA Predictor',
  'degree-audit': 'Degree Audit',
  'early-warning': 'Early Warning',
  // Nested admin routes
  'admin': 'Administration',
  'departments': 'Departments',
  'users': 'User Management',
  'features': 'Feature Flags',
  'settings': 'System Settings',
  'audit': 'Audit Log',
  'fees': 'Fee Management',
  'holds': 'Holds Management',
  'notifications': 'Notification Log',
  'course-catalog': 'Course Catalog',
  // Nested clinical routes
  'facilities': 'Facilities',
  'portal': 'Clinical Portal',
  'skills': 'Skills Logbook',
  'osce': 'OSCE Scores',
  // Nested report routes
  'reports': 'Reports',
  'academic-board': 'Academic Board Report',
  // Finance
  'finance': 'Finance',
  'report': 'Finance Report',
  // Privacy
  'privacy': 'Privacy & Data',
};

interface BreadcrumbsProps {
  className?: string;
}

const Breadcrumbs: React.FC<BreadcrumbsProps> = ({ className = '' }) => {
  const location = useLocation();

  // Don't show on dashboard
  if (location.pathname === '/' || location.pathname === '') return null;

  const segments = location.pathname.split('/').filter(Boolean);
  if (segments.length === 0) return null;

  const crumbs: { label: string; path: string }[] = [
    { label: 'Dashboard', path: '/' },
  ];

  let buildPath = '';
  segments.forEach((seg) => {
    buildPath += `/${seg}`;
    const label = routeLabels[seg] || seg.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    crumbs.push({ label, path: buildPath });
  });

  return (
    <nav className={`flex items-center text-sm ${className}`} aria-label="Breadcrumb">
      {crumbs.map((crumb, i) => (
        <React.Fragment key={crumb.path}>
          {i > 0 && (
            <i className="fa-solid fa-chevron-right text-[10px] text-slate-300 dark:text-slate-600 mx-2" />
          )}
          {i < crumbs.length - 1 ? (
            <Link
              to={crumb.path}
              className="text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-brand-400 transition-colors"
            >
              {crumb.label}
            </Link>
          ) : (
            <span className="text-slate-900 dark:text-white font-medium">
              {crumb.label}
            </span>
          )}
        </React.Fragment>
      ))}
    </nav>
  );
};

export default Breadcrumbs;

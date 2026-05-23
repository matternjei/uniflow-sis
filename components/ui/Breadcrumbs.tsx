import React from 'react';
import { Link, useLocation } from 'react-router-dom';

/** Full-path → human label. Covers every route in App.tsx. */
const pathLabels: Record<string, string> = {
  '/': 'Dashboard',
  // Top-level pages
  '/results': 'Results',
  '/view-result': 'View Result',
  '/courses': 'My Courses',
  '/results-entry': 'Result Entry',
  '/resit-management': 'Resit Management',
  '/attendance': 'Attendance',
  '/requests': 'Document Requests',
  '/approvals': 'Approvals',
  '/published-results': 'Published Results',
  '/promotions': 'Promotions',
  '/staff-analytics': 'Staff Analytics',
  '/tutor-analytics': 'Assessment Reports',
  '/payments': 'Payments',
  '/student-directory': 'Student Directory',
  '/profile': 'Profile & Settings',
  '/announcements': 'Notice Board',
  '/returned-results': 'Returned Results',
  '/evaluation': 'Rate My Tutors',
  '/timetable': 'Timetable',
  '/exam-timetable': 'Exam Schedule',
  '/curriculum-map': 'Curriculum Map',
  '/clearance': 'Clearance',
  '/graduation': 'Graduation List',
  '/nmc-management': 'NMC Records',
  '/alumni': 'Alumni Portal',
  '/academic-setup': 'Academic Setup',
  '/cohort-analytics': 'Cohort Analytics',
  '/gpa-predictor': 'GPA Predictor',
  '/degree-audit': 'Degree Audit',
  '/early-warning': 'Early Warning',
  '/calendar': 'Academic Calendar',
  '/exports': 'Export Center',
  '/past-records': 'Past Records Import',
  '/onboarding': 'Student Onboarding',
  '/guardian': 'Guardian Dashboard',
  '/hostels': 'Hostel Management',
  '/privacy': 'Privacy & Data',
  '/course-manager': 'Course Manager',
  '/late-registration-clearance': 'Late Registration',
  // Admin namespace + children
  '/admin': 'Administration',
  '/admin/departments': 'Departments',
  '/admin/requests': 'Request Management',
  '/admin/users': 'User Management',
  '/admin/features': 'Feature Flags',
  '/admin/privileges': 'Privileges',
  '/admin/settings': 'System Settings',
  '/settings': 'Settings',
  '/settings/promotion-rules': 'Promotion Rules',
  '/admin/transcript': 'Transcripts',
  '/admin/transcript/generate': 'Generate Transcript',
  '/admin/audit': 'Audit Log',
  '/admin/course-catalog': 'Course Catalog',
  '/admin/fees': 'Fee Management',
  '/admin/holds': 'Holds Management',
  '/admin/payments': 'Payment Management',
  '/admin/notifications': 'Notification Log',
  // Clinical namespace + children
  '/clinical': 'Clinical Postings',
  '/clinical/facilities': 'Facilities',
  '/clinical/portal': 'Clinical Portal',
  '/clinical/attendance': 'Attendance',
  '/clinical/skills': 'Skills Logbook',
  '/clinical/osce': 'OSCE Scores',
  '/clinical/dashboard': 'Clinical Dashboard',
  // Reports namespace + children
  '/reports': 'Reports',
  '/reports/results': 'Result Reports',
  '/reports/academic-board': 'Academic Board Report',
  // Finance namespace + children
  '/finance': 'Finance',
  '/finance/report': 'Finance Report',
};

/** Intermediate paths that group child routes but have no page of their own. */
const nonNavigable = new Set(['/admin', '/reports', '/finance', '/admin/transcript', '/settings']);

interface BreadcrumbsProps {
  className?: string;
}

const Breadcrumbs: React.FC<BreadcrumbsProps> = ({ className = '' }) => {
  const location = useLocation();

  // Don't show on dashboard
  if (location.pathname === '/' || location.pathname === '') return null;

  const segments = location.pathname.split('/').filter(Boolean);
  if (segments.length === 0) return null;

  const crumbs: { label: string; path: string; navigable: boolean }[] = [
    { label: 'Dashboard', path: '/', navigable: true },
  ];

  let buildPath = '';
  segments.forEach((seg) => {
    buildPath += `/${seg}`;
    // Full-path label takes priority; fall back to formatted segment name.
    // Dynamic segments containing digits (e.g. student IDs) are kept as-is.
    const label =
      pathLabels[buildPath] ||
      (/\d/.test(seg)
        ? seg
        : seg
            .replace(/-/g, ' ')
            .replace(/\b\w/g, (c) => c.toUpperCase()));
    crumbs.push({ label, path: buildPath, navigable: !nonNavigable.has(buildPath) });
  });

  return (
    <nav
      className={`flex flex-wrap items-center gap-y-1 text-sm ${className}`}
      aria-label="Breadcrumb"
    >
      {crumbs.map((crumb, i) => (
        <React.Fragment key={crumb.path}>
          {i > 0 && (
            <i className="fa-solid fa-chevron-right text-[10px] text-slate-300 dark:text-slate-600 mx-2 shrink-0" />
          )}
          {i < crumbs.length - 1 ? (
            crumb.navigable ? (
              <Link
                to={crumb.path}
                className="text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-brand-400 transition-colors whitespace-nowrap"
              >
                {crumb.label}
              </Link>
            ) : (
              <span className="text-slate-400 dark:text-slate-500 whitespace-nowrap">
                {crumb.label}
              </span>
            )
          ) : (
            <span className="text-slate-900 dark:text-white font-medium truncate">
              {crumb.label}
            </span>
          )}
        </React.Fragment>
      ))}
    </nav>
  );
};

export default Breadcrumbs;

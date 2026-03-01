import React, { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { UserRole, Student } from '../types';
import { useAuth } from '../context/AuthContext';
import { SCHOOL_ASSETS } from '../services/mockData';
import { subscribeToUnreadResultsCount } from '../services/firebaseService';
import FeatureGuard from './FeatureGuard';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

interface NavItemProps {
  to: string;
  icon: string;
  label: string;
  isActive: boolean;
  onClose: () => void;
  onClick?: () => void;
  badge?: number;
}

const NavItem: React.FC<NavItemProps> = ({ to, icon, label, isActive, onClose, onClick, badge }) => (
  <Link
    to={to}
    onClick={() => {
      if (onClick) onClick();
      onClose();
    }}
    className={`flex items-center space-x-3 px-4 py-2.5 rounded-lg transition-colors text-sm font-medium ${
      isActive
        ? 'bg-brand-50 text-brand-700 dark:bg-brand-900/20 dark:text-brand-400'
        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
    }`}
  >
    <i className={`${icon} w-5 text-center`}></i>
    <span className="flex-1">{label}</span>
    {badge !== undefined && badge > 0 && (
      <span className="bg-red-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full shadow-sm">
        {badge > 9 ? '9+' : badge}
      </span>
    )}
  </Link>
);

interface NavGroupProps {
  title: string;
  icon: string;
  isExpanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

const NavGroup: React.FC<NavGroupProps> = ({ title, icon, isExpanded, onToggle, children }) => {
  return (
    <div className="mb-1">
      <button 
        onClick={onToggle}
        className={`w-full flex items-center justify-between px-4 py-2.5 rounded-lg transition-colors text-sm font-medium ${
          isExpanded 
            ? 'text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-800' 
            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <div className="flex items-center space-x-3">
           <i className={`${icon} w-5 text-center`}></i>
           <span>{title}</span>
        </div>
        <i className={`fa-solid fa-chevron-down text-[10px] transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}></i>
      </button>
      
      <div 
        className={`space-y-1 overflow-hidden transition-all duration-300 ease-in-out ${
          isExpanded ? 'max-h-[800px] opacity-100 mt-1' : 'max-h-0 opacity-0'
        }`}
      >
         <div className="pl-4 border-l border-slate-200 dark:border-slate-800 ml-4 space-y-1 py-1">
           {children}
         </div>
      </div>
    </div>
  );
};

// Fixed type definition to correctly include props for Sidebar to fix IntrinsicAttributes error in Layout.tsx
const Sidebar: React.FC<SidebarProps> = ({ isOpen, onClose }) => {
  const { user, logout } = useAuth();
  const location = useLocation();

  // State to manage expanded groups
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    academics: false,
    students: false,
    admin: false,
    comm: false,
    clinical: false,
    finance: false,
  });

  // Badge States
  const [unreadResults, setUnreadResults] = useState(0);

  // Subscribe to Notification Badges
  useEffect(() => {
      let unsubscribe: () => void;
      
      if (user?.role === UserRole.STUDENT) {
          unsubscribe = subscribeToUnreadResultsCount(user.id, (count) => {
              setUnreadResults(count);
          });
      }

      return () => {
          if (unsubscribe) unsubscribe();
      };
  }, [user]);

  // Auto-expand groups based on active route
  useEffect(() => {
    const path = location.pathname;
    const newExpanded = { ...expandedGroups };
    let changed = false;

    if (['/courses', '/results-entry', '/attendance', '/academic-setup', '/tutor-analytics', '/approvals', '/returned-results', '/timetable', '/exam-timetable'].some(p => path.startsWith(p))) {
       if (!newExpanded.academics) { newExpanded.academics = true; changed = true; }
    }
    if (['/student-directory', '/results', '/promotions', '/admin/requests'].some(p => path.startsWith(p))) {
       if (!newExpanded.students) { newExpanded.students = true; changed = true; }
    }
    if (['/clinical'].some(p => path.startsWith(p))) {
       if (!newExpanded.clinical) { newExpanded.clinical = true; changed = true; }
    }
    if (['/staff-analytics', '/admin/users', '/admin/departments', '/admin/features', '/admin/settings', '/admin/audit', '/curriculum-map', '/admin/course-catalog', '/admin/notifications'].some(p => path.startsWith(p))) {
       if (!newExpanded.admin) { newExpanded.admin = true; changed = true; }
    }
    if (['/reports/', '/cohort-analytics'].some(p => path.startsWith(p))) {
       if (!newExpanded.admin) { newExpanded.admin = true; changed = true; }
    }
    if (['/admin/fees', '/admin/holds', '/admin/payments', '/finance/report'].some(p => path.startsWith(p))) {
       if (!newExpanded.finance) { newExpanded.finance = true; changed = true; }
    }
    if (['/clearance', '/graduation', '/nmc-management'].some(p => path.startsWith(p))) {
       if (!newExpanded.students) { newExpanded.students = true; changed = true; }
    }
    if (['/announcements'].some(p => path.startsWith(p))) {
       if (!newExpanded.comm) { newExpanded.comm = true; changed = true; }
    }
    
    if (changed) {
      setExpandedGroups(newExpanded);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  const toggleGroup = (key: string) => {
    setExpandedGroups(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const isActive = (path: string) => {
      if (path === '/' || path === '/dashboard') return location.pathname === path;
      return location.pathname.startsWith(path);
  };
  
  const isAdmin = user?.role === UserRole.ADMIN;
  const isHOD = user?.role === UserRole.HOD;
  const isTutor = user?.role === UserRole.TUTOR;
  const isStudent = user?.role === UserRole.STUDENT;

  const studentUser = isStudent ? (user as Student) : null;
  const isAlumni = isStudent && studentUser?.status === 'Alumni';
  const isGraduating = isAlumni; // kept for backward compat with existing code

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div 
          className="fixed inset-0 bg-black/50 z-40 lg:hidden print:hidden"
          onClick={onClose}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed top-0 left-0 z-50 h-screen w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 transform transition-transform duration-300 ease-in-out lg:translate-x-0 print:hidden ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex flex-col h-full">
          {/* Logo Area */}
          <div className="p-6 border-b border-slate-200 dark:border-slate-800 flex items-center space-x-3">
             <img 
               src={SCHOOL_ASSETS.logoUrl} 
               onError={(e) => { e.currentTarget.src = SCHOOL_ASSETS.logoFallback }}
               alt="School Logo"
               className="w-10 h-10 object-contain"
             />
            <span className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              {SCHOOL_ASSETS.name}
            </span>
          </div>

          {/* Navigation Links */}
          <nav className="flex-1 px-3 py-6 space-y-1 overflow-y-auto">
            <NavItem to="/" icon="fa-solid fa-gauge-high" label="Dashboard" isActive={isActive('/')} onClose={onClose} />
            <NavItem to="/announcements" icon="fa-solid fa-bullhorn" label="Notice Board" isActive={isActive('/announcements')} onClose={onClose} />
            
            {/* STUDENT MENU */}
            {isStudent && !isAlumni && (
              <>
                <div className="px-4 py-2 mt-4 text-xs font-bold text-slate-400 uppercase tracking-wider">
                  Student Portal
                </div>
                <FeatureGuard feature="student_course_registration">
                  <NavItem to="/courses" icon="fa-solid fa-book-open" label="My Courses" isActive={isActive('/courses')} onClose={onClose} />
                </FeatureGuard>
                <FeatureGuard feature="student_results_viewing">
                  <NavItem to="/results" icon="fa-solid fa-chart-bar" label="Results" isActive={isActive('/results')} onClose={onClose} badge={unreadResults} />
                </FeatureGuard>
                <FeatureGuard feature="student_lecturer_assessment">
                  <NavItem to="/evaluation" icon="fa-solid fa-star" label="Rate My Tutors" isActive={isActive('/evaluation')} onClose={onClose} />
                </FeatureGuard>
                <NavItem to="/payments" icon="fa-solid fa-credit-card" label="Payments" isActive={isActive('/payments')} onClose={onClose} />
                <NavItem to="/clinical/portal" icon="fa-solid fa-hospital" label="Clinical Portal" isActive={isActive('/clinical/portal')} onClose={onClose} />
                <NavItem to="/clinical/skills" icon="fa-solid fa-stethoscope" label="Skills Logbook" isActive={isActive('/clinical/skills')} onClose={onClose} />
                <NavItem to="/timetable" icon="fa-solid fa-calendar-week" label="Timetable" isActive={isActive('/timetable')} onClose={onClose} />
                <NavItem to="/exam-timetable" icon="fa-solid fa-calendar-check" label="Exam Schedule" isActive={isActive('/exam-timetable')} onClose={onClose} />
              </>
            )}

            {/* ALUMNI MENU */}
            {isAlumni && (
              <>
                <div className="px-4 py-2 mt-4 text-xs font-bold text-slate-400 uppercase tracking-wider">
                  Alumni Portal
                </div>
                <NavItem to="/alumni" icon="fa-solid fa-user-graduate" label="My Alumni Portal" isActive={isActive('/alumni')} onClose={onClose} />
                <NavItem to="/requests" icon="fa-solid fa-file-signature" label="Document Requests" isActive={isActive('/requests')} onClose={onClose} />
              </>
            )}

            {/* TUTOR MENU */}
            {isTutor && (
              <>
                 <div className="px-4 py-2 mt-4 text-xs font-bold text-slate-400 uppercase tracking-wider">
                  Tutor Portal
                </div>
                <NavItem to="/courses" icon="fa-solid fa-chalkboard-user" label="My Courses" isActive={isActive('/courses')} onClose={onClose} />
                <FeatureGuard feature="staff_result_entry">
                  <NavItem to="/results-entry" icon="fa-solid fa-pen-to-square" label="Result Entry" isActive={isActive('/results-entry')} onClose={onClose} />
                </FeatureGuard>
                <NavItem to="/attendance" icon="fa-solid fa-clipboard-user" label="Attendance" isActive={isActive('/attendance')} onClose={onClose} />
                <NavItem to="/clinical/attendance" icon="fa-solid fa-hospital-user" label="Clinical Attendance" isActive={isActive('/clinical/attendance')} onClose={onClose} />
                <NavItem to="/clinical/osce" icon="fa-solid fa-notes-medical" label="OSCE Entry" isActive={isActive('/clinical/osce')} onClose={onClose} />
                <NavItem to="/timetable" icon="fa-solid fa-calendar-week" label="Timetable" isActive={isActive('/timetable')} onClose={onClose} />
                <NavItem to="/exam-timetable" icon="fa-solid fa-calendar-check" label="Exam Schedule" isActive={isActive('/exam-timetable')} onClose={onClose} />
                <NavItem to="/returned-results" icon="fa-solid fa-rotate-left" label="Returned Results" isActive={isActive('/returned-results')} onClose={onClose} />
                <NavItem to="/tutor-analytics" icon="fa-solid fa-chart-pie" label="My Performance" isActive={isActive('/tutor-analytics')} onClose={onClose} />
              </>
            )}

            {/* MANAGEMENT MENU */}
            {(isHOD || isAdmin) && (
              <>
                <div className="my-4 border-t border-slate-100 dark:border-slate-800 mx-4"></div>
                
                <NavGroup title="Academics" icon="fa-solid fa-school" isExpanded={expandedGroups.academics} onToggle={() => toggleGroup('academics')}>
                    <NavItem to="/academic-setup" icon="fa-solid fa-screwdriver-wrench" label="Academic Setup" isActive={isActive('/academic-setup')} onClose={onClose} />
                    <FeatureGuard feature="staff_course_mounting">
                      <NavItem to="/courses" icon="fa-solid fa-chalkboard-user" label="Course Manager" isActive={isActive('/courses')} onClose={onClose} />
                    </FeatureGuard>
                    <NavItem to="/timetable" icon="fa-solid fa-calendar-week" label="Timetable" isActive={isActive('/timetable')} onClose={onClose} />
                    <NavItem to="/exam-timetable" icon="fa-solid fa-calendar-check" label="Exam Timetable" isActive={isActive('/exam-timetable')} onClose={onClose} />
                    <FeatureGuard feature="staff_result_entry">
                      <NavItem to="/results-entry" icon="fa-solid fa-pen-to-square" label="Result Entry" isActive={isActive('/results-entry')} onClose={onClose} />
                    </FeatureGuard>
                    <NavItem to="/attendance" icon="fa-solid fa-clipboard-user" label="Attendance" isActive={isActive('/attendance')} onClose={onClose} />
                    <NavItem to="/approvals" icon="fa-solid fa-check-double" label="Approvals" isActive={isActive('/approvals')} onClose={onClose} />
                    <NavItem to="/tutor-analytics" icon="fa-solid fa-chart-pie" label="Assessment Reports" isActive={isActive('/tutor-analytics')} onClose={onClose} />
                    <NavItem to="/reports/results" icon="fa-solid fa-file-contract" label="Result Reports" isActive={isActive('/reports/results')} onClose={onClose} />
                    <NavItem to="/cohort-analytics" icon="fa-solid fa-chart-column" label="Cohort Analytics" isActive={isActive('/cohort-analytics')} onClose={onClose} />
                    <NavItem to="/reports/academic-board" icon="fa-solid fa-landmark" label="Board Report" isActive={isActive('/reports/academic-board')} onClose={onClose} />
                </NavGroup>

                <NavGroup title="Student Affairs" icon="fa-solid fa-user-graduate" isExpanded={expandedGroups.students} onToggle={() => toggleGroup('students')}>
                    <NavItem to="/student-directory" icon="fa-solid fa-address-book" label="Student Directory" isActive={isActive('/student-directory')} onClose={onClose} />
                    <NavItem to="/results" icon="fa-solid fa-file-invoice" label="Transcript Lookup" isActive={isActive('/results')} onClose={onClose} />
                    <NavItem to="/promotions" icon="fa-solid fa-arrow-up-right-dots" label="Promotions" isActive={isActive('/promotions')} onClose={onClose} />
                    <NavItem to="/clearance" icon="fa-solid fa-clipboard-check" label="Clearance" isActive={isActive('/clearance')} onClose={onClose} />
                    <NavItem to="/graduation" icon="fa-solid fa-graduation-cap" label="Graduation List" isActive={isActive('/graduation')} onClose={onClose} />
                    <NavItem to="/nmc-management" icon="fa-solid fa-id-badge" label="NMC Records" isActive={isActive('/nmc-management')} onClose={onClose} />
                    <NavItem to="/admin/requests" icon="fa-solid fa-inbox" label="Service Requests" isActive={isActive('/admin/requests')} onClose={onClose} />
                </NavGroup>

                <NavGroup title="Clinical" icon="fa-solid fa-hospital-user" isExpanded={expandedGroups.clinical} onToggle={() => toggleGroup('clinical')}>
                    <NavItem to="/clinical" icon="fa-solid fa-clipboard-list" label="Postings" isActive={location.pathname === '/clinical'} onClose={onClose} />
                    <NavItem to="/clinical/facilities" icon="fa-solid fa-building-columns" label="Facilities" isActive={isActive('/clinical/facilities')} onClose={onClose} />
                    <NavItem to="/clinical/attendance" icon="fa-solid fa-clipboard-user" label="Clin. Attendance" isActive={isActive('/clinical/attendance')} onClose={onClose} />
                    <NavItem to="/clinical/skills" icon="fa-solid fa-stethoscope" label="Skills Logbook" isActive={isActive('/clinical/skills')} onClose={onClose} />
                    <NavItem to="/clinical/osce" icon="fa-solid fa-notes-medical" label="OSCE Scores" isActive={isActive('/clinical/osce')} onClose={onClose} />
                </NavGroup>

                <NavGroup title="Finance" icon="fa-solid fa-sack-dollar" isExpanded={expandedGroups.finance} onToggle={() => toggleGroup('finance')}>
                    <NavItem to="/admin/fees" icon="fa-solid fa-tags" label="Fee Management" isActive={isActive('/admin/fees')} onClose={onClose} />
                    <NavItem to="/admin/holds" icon="fa-solid fa-lock" label="Holds Management" isActive={isActive('/admin/holds')} onClose={onClose} />
                    <NavItem to="/admin/payments" icon="fa-solid fa-money-bill-wave" label="Payment Records" isActive={isActive('/admin/payments')} onClose={onClose} />
                    <NavItem to="/finance/report" icon="fa-solid fa-chart-pie" label="Finance Report" isActive={isActive('/finance/report')} onClose={onClose} />
                </NavGroup>

                <NavGroup title="Administration" icon="fa-solid fa-shield-halved" isExpanded={expandedGroups.admin} onToggle={() => toggleGroup('admin')}>
                    <NavItem to="/staff-analytics" icon="fa-solid fa-chart-line" label="Staff Analytics" isActive={isActive('/staff-analytics')} onClose={onClose} />
                    {isAdmin && (
                      <>
                        <NavItem to="/admin/users" icon="fa-solid fa-users-gear" label="User Management" isActive={isActive('/admin/users')} onClose={onClose} />
                        <NavItem to="/admin/departments" icon="fa-solid fa-building-user" label="Departments" isActive={isActive('/admin/departments')} onClose={onClose} />
                        <NavItem to="/curriculum-map" icon="fa-solid fa-list-check" label="Curriculum Map" isActive={isActive('/curriculum-map')} onClose={onClose} />
                        <NavItem to="/admin/course-catalog" icon="fa-solid fa-book" label="Course Catalog" isActive={isActive('/admin/course-catalog')} onClose={onClose} />
                        <NavItem to="/admin/features" icon="fa-solid fa-toggle-on" label="Feature Flags" isActive={isActive('/admin/features')} onClose={onClose} />
                        <NavItem to="/admin/audit" icon="fa-solid fa-scroll" label="Audit Log" isActive={isActive('/admin/audit')} onClose={onClose} />
                        <NavItem to="/admin/notifications" icon="fa-solid fa-envelope-open-text" label="Notification Log" isActive={isActive('/admin/notifications')} onClose={onClose} />
                        <NavItem to="/admin/settings" icon="fa-solid fa-gears" label="System Settings" isActive={isActive('/admin/settings')} onClose={onClose} />
                      </>
                    )}
                </NavGroup>
              </>
            )}

            <div className="my-4 border-t border-slate-100 dark:border-slate-800 mx-4"></div>
            <NavItem to="/profile" icon="fa-solid fa-user-gear" label="Profile & Settings" isActive={isActive('/profile')} onClose={onClose} />
          </nav>

          {/* User Footer */}
          <div className="p-4 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center p-3 space-x-3 rounded-lg bg-slate-50 dark:bg-slate-800 mb-3">
              <img 
                src={user?.avatarUrl || `https://ui-avatars.com/api/?name=${user?.name}`} 
                alt="User" 
                className="w-10 h-10 rounded-full bg-slate-200 object-cover border border-slate-200 dark:border-slate-700"
              />
              <div className="overflow-hidden">
                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {user?.name}
                </p>
                <p className="text-sm uppercase font-bold text-slate-500 dark:text-slate-400 truncate tracking-wider">
                  {user?.role}
                </p>
              </div>
            </div>
            <button
              onClick={logout}
              className="w-full flex items-center justify-center space-x-2 p-2.5 text-sm font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20 rounded-lg transition-colors"
            >
              <i className="fa-solid fa-right-from-bracket"></i>
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
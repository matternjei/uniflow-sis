import { useInstitution } from '../services/api/institutionService';
import InitialsAvatar from './ui/InitialsAvatar';
import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { UserRole, Student } from '../types';
import { useAuth } from '../context/AuthContext';
import { SCHOOL_ASSETS } from '../services/schoolBranding';
import { fetchActiveCoursesForEntry, formatActiveSession, subscribeToUnreadResultsCount } from '../services/dataService';
import { Badge, HelpHint } from './ui';
import FeatureGuard from './FeatureGuard';
import { useActiveSession } from '../hooks/useActiveSession';
import { canAccessRoleOrPermission } from '../utils/accessControl';

interface SidebarProps {
  isOpen: boolean;
  isDesktopCollapsed: boolean;
  onClose: () => void;
  onDesktopCollapse: () => void;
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
    aria-current={isActive ? 'page' : undefined}
    className={`flex items-center space-x-3 px-4 py-2.5 rounded-2xl transition-all duration-200 text-sm font-medium ${
      isActive
        ? 'bg-brand-700 text-white dark:bg-brand-500/20 dark:text-brand-100 font-semibold shadow-sm shadow-brand-700/10'
        : 'text-slate-600 dark:text-slate-400 hover:bg-brand-50 dark:hover:bg-slate-800 hover:text-brand-800 dark:hover:text-brand-300 hover:translate-x-0.5'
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
        aria-expanded={isExpanded}
        className={`w-full flex items-center justify-between px-4 py-2.5 rounded-2xl transition-all duration-200 text-sm font-medium ${
          isExpanded
            ? 'text-brand-900 dark:text-white bg-brand-50 dark:bg-slate-800'
            : 'text-slate-600 dark:text-slate-400 hover:bg-brand-50 dark:hover:bg-slate-800 hover:text-brand-800 dark:hover:text-brand-300'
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
         <div className="pl-4 border-l border-[#bec9c5]/70 dark:border-slate-700 ml-4 space-y-1 py-1">
           {children}
         </div>
      </div>
    </div>
  );
};

const Sidebar: React.FC<SidebarProps> = ({ isOpen, isDesktopCollapsed, onClose, onDesktopCollapse }) => {
  const branding = useInstitution();
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  // Accordion: only one group open at a time
  const [openGroup, setOpenGroup] = useState<string | null>(null);

  // Badge States
  const [unreadResults, setUnreadResults] = useState(0);
  const [hodHasAssignedCourses, setHodHasAssignedCourses] = useState(false);
  const { activeConfig: currentConfig } = useActiveSession();

  const isAdmin = user?.role === UserRole.ADMIN;
  const isHOD = user?.role === UserRole.HOD;
  const isPrincipal = user?.role === UserRole.PRINCIPAL;
  const isTutor = user?.role === UserRole.TUTOR;
  const isStudent = user?.role === UserRole.STUDENT;
  const isGuardian = user?.role === UserRole.GUARDIAN;
  const canRoute = (roles: UserRole[], permissions: string[]) => canAccessRoleOrPermission(user, roles, permissions);
  const canResultEntry = canRoute([UserRole.ADMIN, UserRole.HOD, UserRole.TUTOR], ['results.enter_ca', 'results.enter_exam']);
  const canAttendance = canRoute([UserRole.ADMIN, UserRole.HOD, UserRole.TUTOR], ['attendance.record', 'attendance.view_summary', 'attendance.debarment_check', 'attendance.manage_corrections']);
  const canApprovals = canRoute([UserRole.ADMIN, UserRole.HOD, UserRole.PRINCIPAL], ['results.approve_dept', 'results.approve_principal', 'results.publish']);
  const canPromotions = canRoute([UserRole.ADMIN, UserRole.HOD], ['students.promote', 'students.graduate', 'students.demote', 'students.update_standing']);
  const canClearance = canRoute([UserRole.ADMIN, UserRole.HOD], ['students.manage_clearance']);
  const canGraduation = canRoute([UserRole.ADMIN, UserRole.HOD, UserRole.PRINCIPAL], ['students.graduate']);
  const canNmcManagement = canRoute([UserRole.ADMIN, UserRole.HOD], ['students.manage_nmc']);
  const canCourseManager = canRoute([UserRole.ADMIN, UserRole.HOD], ['academics.manage_courses', 'academics.manage_programmes', 'academics.manage_mounting', 'academics.manage_semesters']);
  const canLateRegistrationClearance = canRoute([UserRole.ADMIN, UserRole.HOD], ['registrations.manage_clearances']);
  const canClinicalPostings = canRoute([UserRole.ADMIN, UserRole.HOD], ['clinical.manage_postings']);
  const canClinicalFacilities = canRoute([UserRole.ADMIN, UserRole.HOD], ['clinical.manage_facilities']);
  const canClinicalAttendance = canRoute([UserRole.ADMIN, UserRole.HOD, UserRole.TUTOR], ['clinical.record_attendance']);
  const canClinicalSkills = canRoute([UserRole.ADMIN, UserRole.HOD, UserRole.TUTOR], ['clinical.log_skills', 'clinical.manage_skills']);
  const canClinicalOsce = canRoute([UserRole.ADMIN, UserRole.HOD, UserRole.TUTOR], ['clinical.score_osce', 'clinical.manage_osce_stations']);
  const canFinance = canRoute([UserRole.ADMIN, UserRole.HOD], ['fees.manage_catalog', 'fees.manage_bills', 'fees.manage_bill_items', 'fees.record_payment', 'students.manage_holds']);
  const canFeeManagement = canRoute([UserRole.ADMIN, UserRole.HOD], ['fees.manage_catalog', 'fees.manage_bills', 'fees.manage_bill_items']);
  const canHoldsManagement = canRoute([UserRole.ADMIN, UserRole.HOD], ['students.manage_holds']);
  const canPaymentManagement = canRoute([UserRole.ADMIN, UserRole.HOD], ['fees.record_payment']);
  const canStudentGovernance = canRoute([UserRole.ADMIN, UserRole.HOD], ['students.manage_holds', 'students.manage_clearance', 'students.manage_nmc']);
  const canEarlyWarning = canRoute([UserRole.ADMIN, UserRole.HOD, UserRole.TUTOR], ['early_warning.manage_config', 'early_warning.manage_interventions']);
  const canAcademicSetup = canRoute([UserRole.ADMIN], ['academics.manage_sessions', 'academics.manage_config']);
  const canPromotionRules = canRoute([UserRole.ADMIN], ['academics.promotion_rules']);
  const canAuditLog = canRoute([UserRole.ADMIN], ['reports.audit_log']);
  const canNotifications = canRoute([UserRole.ADMIN, UserRole.HOD], ['communications.view_sms_logs']);
  const canSystemSettings = canRoute([UserRole.ADMIN], ['system.settings']);
  const canAccommodation = canRoute([UserRole.ADMIN], ['accommodation.manage_hostels', 'accommodation.manage_rooms', 'accommodation.manage_allocations']);
  const showManagementMenu = !isTutor && (
    isAdmin || isHOD || canApprovals || canPromotions || canCourseManager || canLateRegistrationClearance
    || canAttendance || canClinicalPostings || canClinicalFacilities || canClinicalAttendance
    || canClinicalSkills || canClinicalOsce || canFinance || canStudentGovernance
    || canEarlyWarning || canAcademicSetup || canPromotionRules || canAuditLog
    || canNotifications || canSystemSettings
  );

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

  // Auto-open the group matching the current route
  useEffect(() => {
    const path = location.pathname;
    const getRouteGroup = (): string | null => {
      if (['/courses', '/results-entry', '/resit-management', '/attendance', '/academic-setup', '/course-manager', '/late-registration-clearance', '/tutor-analytics', '/approvals', '/published-results', '/returned-results', '/timetable', '/exam-timetable', '/calendar'].some(p => path.startsWith(p))) return 'academics';
      if (['/results', '/admin/requests', '/past-records', '/admin/transcript/generate'].some(p => path.startsWith(p))) return 'records';
      if (['/student-directory', '/student-analytics', '/promotions', '/clearance', '/graduation', '/nmc-management'].some(p => path.startsWith(p))) return 'students';
      if (['/clinical'].some(p => path.startsWith(p))) return 'clinical';
      if (['/admin/fees', '/admin/holds', '/admin/payments', '/finance/report'].some(p => path.startsWith(p))) return 'finance';
      if (['/staff-analytics', '/admin/users', '/admin/departments', '/admin/features', '/admin/privileges', '/admin/settings', '/settings/promotion-rules', '/admin/audit', '/curriculum-map', '/admin/course-catalog', '/admin/notifications', '/early-warning', '/exports', '/reports/', '/cohort-analytics'].some(p => path.startsWith(p))) return 'admin';
      
      return null;
    };
    const group = getRouteGroup();
    if (group) setOpenGroup(group);
  }, [location.pathname, isAdmin, isHOD]);

  // Accordion toggle: clicking the open group closes it, clicking another opens it (closing the current)
  const toggleGroup = (key: string) => {
    setOpenGroup(prev => prev === key ? null : key);
  };

  const isActive = (path: string) => {
      if (path === '/' || path === '/dashboard') return location.pathname === path;
      return location.pathname.startsWith(path);
  };
  const resultEntryMode = new URLSearchParams(location.search).get('mode');
  const isAssignedCoursesRoute = location.pathname.startsWith('/results-entry') && resultEntryMode === 'assigned';
  const isResultEntryRoute = location.pathname.startsWith('/results-entry') && resultEntryMode !== 'assigned';
  
  const studentUser = isStudent ? (user as Student) : null;
  const isAlumni = isStudent && studentUser?.status === 'Alumni';
  const isGraduating = isAlumni; // kept for backward compat with existing code

  useEffect(() => {
    let cancelled = false;
    const loadAssignedCourses = async () => {
      if (!isHOD || !user) {
        setHodHasAssignedCourses(false);
        return;
      }
      try {
        const assignedCourses = await fetchActiveCoursesForEntry(user.role, user.id, {
          resultEntry: true,
          assignedToMe: true,
        });
        if (!cancelled) setHodHasAssignedCourses(assignedCourses.length > 0);
      } catch {
        if (!cancelled) setHodHasAssignedCourses(false);
      }
    };
    loadAssignedCourses();
    return () => { cancelled = true; };
  }, [isHOD, user?.id, user?.role, currentConfig?.academicYear, currentConfig?.semester]);

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div 
          className="fixed inset-0 bg-brand-950/45 backdrop-blur-sm z-40 lg:hidden print:hidden"
          onClick={onClose}
        />
      )}

      {/* Sidebar */}
      <aside
        role="navigation"
        aria-label="Main navigation"
        className={`fixed top-0 left-0 z-50 h-screen w-64 bg-[#f4fbfa]/95 dark:bg-slate-900 border-r border-[#bec9c5]/50 dark:border-slate-800 shadow-[12px_0_35px_-28px_rgba(0,77,64,0.45)] transform transition-[transform,width,box-shadow,border-color] duration-300 ease-in-out print:hidden ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        } ${
          isDesktopCollapsed
            ? 'lg:w-0 lg:-translate-x-full lg:overflow-hidden lg:border-r-0 lg:shadow-none'
            : 'lg:w-64 lg:translate-x-0'
        }`}
      >
        <div className="flex flex-col h-full">
          {/* Logo Area */}
          <div className="px-5 pb-3 pt-5 flex items-center gap-3 bg-transparent">
             <img 
               src={SCHOOL_ASSETS.logoUrl} 
               onError={(e) => { e.currentTarget.src = SCHOOL_ASSETS.logoFallback }}
               alt="School Logo"
               className="w-11 h-11 object-contain"
             />
            <span className="text-2xl font-black leading-none tracking-tight text-brand-900 dark:text-white">
              {branding.shortName}
            </span>
            <button
              type="button"
              onClick={onDesktopCollapse}
              aria-label="Hide sidebar"
              title="Hide sidebar"
              className="ml-auto hidden h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-brand-800 transition-colors hover:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 dark:text-slate-300 dark:hover:bg-slate-800 lg:flex"
            >
              <i className="fa-solid fa-angles-left" aria-hidden="true"></i>
            </button>
          </div>

          {/* P3 — Active-session pill, visible to every role. Mirrors the
              ActiveSessionBanner on each role's dashboard so the two surfaces
              never disagree about what is "current". */}
          {!isAlumni && (() => {
            const { year, semester, isOpen } = formatActiveSession(currentConfig);
            const hasConfig = !!currentConfig?.academicYear;
            return (
              <div className="px-3 pb-3">
                <div className="rounded-2xl border border-[#bec9c5]/45 bg-white/80 px-3 py-3 shadow-[0_10px_26px_rgba(0,77,64,0.05)] dark:border-slate-800 dark:bg-slate-900/70">
                <div className="flex items-start gap-2">
                  <i
                    className={`fa-solid fa-calendar-day mt-0.5 text-sm ${hasConfig ? 'text-brand-500' : 'text-slate-400'}`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-brand-600 dark:text-brand-300/80">
                      Active Session
                    </p>
                    <p className="text-xs font-bold text-brand-900 dark:text-slate-200 leading-tight">
                      {year}
                      {hasConfig && <span className="text-slate-400 font-medium"> · {semester}</span>}
                    </p>
                  </div>
                  <Badge variant={hasConfig ? (isOpen ? 'success' : 'warning') : 'warning'} dot size="sm">
                    {hasConfig ? (isOpen ? 'Open' : 'Closed') : 'None'}
                  </Badge>
                  <HelpHint
                    content={hasConfig
                      ? "The currently active academic session and semester. Set by Admin in Course Manager → Academic Period."
                      : "No active academic session yet. An admin must create one in Course Manager → Academic Period."}
                    side="bottom"
                  />
                </div>
                </div>
              </div>
            );
          })()}

          {/* Navigation Links */}
          <nav className="flex-1 px-3 py-2 space-y-1 overflow-y-auto">
            <NavItem to="/" icon="fa-solid fa-gauge-high" label="Dashboard" isActive={isActive('/')} onClose={onClose} />
            <NavItem to="/announcements" icon="fa-solid fa-bullhorn" label="Notice Board" isActive={isActive('/announcements')} onClose={onClose} />
            
            {/* STUDENT MENU */}
            {isStudent && !isAlumni && (
              <>
                <div className="px-4 py-2 mt-4 text-[10px] font-bold text-brand-400/70 uppercase tracking-widest">
                  Student Portal
                </div>
                <FeatureGuard feature="student_course_registration">
                  <NavItem to="/courses" icon="fa-solid fa-book-open" label="My Courses" isActive={isActive('/courses')} onClose={onClose} />
                </FeatureGuard>
                <FeatureGuard feature="student_results_viewing">
                  <NavItem to="/results" icon="fa-solid fa-chart-bar" label="Results" isActive={isActive('/results')} onClose={onClose} badge={unreadResults} />
                </FeatureGuard>
                <NavItem to="/view-result" icon="fa-solid fa-scroll" label="My Transcript" isActive={isActive('/view-result')} onClose={onClose} />
                <NavItem to="/payments" icon="fa-solid fa-credit-card" label="Payments" isActive={isActive('/payments')} onClose={onClose} />
                <NavItem to="/clinical/portal" icon="fa-solid fa-hospital" label="Clinical Portal" isActive={isActive('/clinical/portal')} onClose={onClose} />
                <FeatureGuard feature="clinical_skills_logbook">
                  <NavItem to="/clinical/skills" icon="fa-solid fa-stethoscope" label="Skills Logbook" isActive={isActive('/clinical/skills')} onClose={onClose} />
                </FeatureGuard>
                <FeatureGuard feature="clinical_skills_logbook">
                  <NavItem to="/clinical/dashboard" icon="fa-solid fa-chart-area" label="Skills Progress" isActive={isActive('/clinical/dashboard')} onClose={onClose} />
                </FeatureGuard>
                <NavItem to="/timetable" icon="fa-solid fa-calendar-week" label="Timetable" isActive={isActive('/timetable')} onClose={onClose} />
                <NavItem to="/exam-timetable" icon="fa-solid fa-calendar-check" label="Exam Schedule" isActive={isActive('/exam-timetable')} onClose={onClose} />
                <NavItem to="/calendar" icon="fa-solid fa-calendar-days" label="Calendar" isActive={isActive('/calendar')} onClose={onClose} />
                <NavItem to="/gpa-predictor" icon="fa-solid fa-calculator" label="GPA Predictor" isActive={isActive('/gpa-predictor')} onClose={onClose} />
                <NavItem to="/degree-audit" icon="fa-solid fa-list-check" label="Degree Audit" isActive={isActive('/degree-audit')} onClose={onClose} />
              </>
            )}

            {/* ALUMNI MENU */}
            {isAlumni && (
              <>
                <div className="px-4 py-2 mt-4 text-[10px] font-bold text-brand-400/70 uppercase tracking-widest">
                  Alumni Portal
                </div>
                <NavItem to="/alumni" icon="fa-solid fa-user-graduate" label="My Alumni Portal" isActive={isActive('/alumni')} onClose={onClose} />
                <NavItem to="/requests" icon="fa-solid fa-file-signature" label="Document Requests" isActive={isActive('/requests')} onClose={onClose} />
              </>
            )}

            {user?.role === UserRole.REGISTRAR && (
              <NavItem to="/registration-status" icon="fa-solid fa-list-check" label="Registration Status" isActive={isActive('/registration-status')} onClose={onClose} />
            )}

            {/* GUARDIAN MENU */}
            {isGuardian && (
              <>
                <div className="px-4 py-2 mt-4 text-[10px] font-bold text-brand-400/70 uppercase tracking-widest">
                  Guardian Portal
                </div>
                <NavItem to="/guardian" icon="fa-solid fa-user-shield" label="My Wards" isActive={isActive('/guardian')} onClose={onClose} />
                <NavItem to="/announcements" icon="fa-solid fa-bullhorn" label="Notice Board" isActive={isActive('/announcements')} onClose={onClose} />
              </>
            )}

            {/* PRINCIPAL MENU */}
            {isPrincipal && (
              <>
                <div className="px-4 py-2 mt-4 text-[10px] font-bold text-brand-400/70 uppercase tracking-widest">
                  Principal Portal
                </div>
                <NavItem to="/approvals" icon="fa-solid fa-gavel" label="Principal Approvals" isActive={isActive('/approvals')} onClose={onClose} />
                <NavItem to="/published-results" icon="fa-solid fa-file-circle-check" label="Published Results" isActive={isActive('/published-results')} onClose={onClose} />
                <NavItem to="/reports/results" icon="fa-solid fa-file-contract" label="Result Reports" isActive={isActive('/reports/results')} onClose={onClose} />
                <NavItem to="/reports/academic-board" icon="fa-solid fa-landmark" label="Board Report" isActive={isActive('/reports/academic-board')} onClose={onClose} />
                <NavItem to="/calendar" icon="fa-solid fa-calendar-days" label="Calendar" isActive={isActive('/calendar')} onClose={onClose} />
              </>
            )}

            {/* TUTOR MENU */}
            {isTutor && (
              <>
                 <div className="px-4 py-2 mt-4 text-[10px] font-bold text-brand-400/70 uppercase tracking-widest">
                  Tutor Portal
                </div>
                <NavItem to="/courses" icon="fa-solid fa-chalkboard-user" label="My Courses" isActive={isActive('/courses')} onClose={onClose} />
                {canResultEntry && <FeatureGuard feature="staff_result_entry">
                  <NavItem to="/results-entry" icon="fa-solid fa-pen-to-square" label="Result Entry" isActive={isActive('/results-entry')} onClose={onClose} />
                </FeatureGuard>}
                {canAttendance && <NavItem to="/attendance" icon="fa-solid fa-clipboard-user" label="Attendance" isActive={isActive('/attendance')} onClose={onClose} />}
                {canClinicalAttendance && <NavItem to="/clinical/attendance" icon="fa-solid fa-hospital-user" label="Clinical Attendance" isActive={isActive('/clinical/attendance')} onClose={onClose} />}
                {canClinicalSkills && <NavItem to="/clinical/skills" icon="fa-solid fa-stethoscope" label="Skills Logbook" isActive={isActive('/clinical/skills')} onClose={onClose} />}
                {canClinicalSkills && <NavItem to="/clinical/dashboard" icon="fa-solid fa-chart-area" label="Skills Dashboard" isActive={isActive('/clinical/dashboard')} onClose={onClose} />}
                {canClinicalOsce && <NavItem to="/clinical/osce" icon="fa-solid fa-notes-medical" label="OSCE Entry" isActive={isActive('/clinical/osce')} onClose={onClose} />}
                <NavItem to="/timetable" icon="fa-solid fa-calendar-week" label="Timetable" isActive={isActive('/timetable')} onClose={onClose} />
                <NavItem to="/exam-timetable" icon="fa-solid fa-calendar-check" label="Exam Schedule" isActive={isActive('/exam-timetable')} onClose={onClose} />
                <NavItem to="/calendar" icon="fa-solid fa-calendar-days" label="Calendar" isActive={isActive('/calendar')} onClose={onClose} />
                <NavItem to="/returned-results" icon="fa-solid fa-rotate-left" label="Returned Results" isActive={isActive('/returned-results')} onClose={onClose} />
                <NavItem to="/tutor-analytics" icon="fa-solid fa-chart-pie" label="My Performance" isActive={isActive('/tutor-analytics')} onClose={onClose} />
              </>
            )}

            {/* MANAGEMENT MENU */}
            {showManagementMenu && (
              <>
                <div className="my-4 border-t border-[#bec9c5]/60 dark:border-slate-800 mx-4"></div>
                
                {(isAdmin || isHOD || canAcademicSetup || canCourseManager || canLateRegistrationClearance || canResultEntry || canAttendance || canApprovals) && (
                  <NavGroup title="Academics" icon="fa-solid fa-school" isExpanded={openGroup === 'academics'} onToggle={() => toggleGroup('academics')}>
                    {canAcademicSetup && (
                      <NavItem to="/academic-setup" icon="fa-solid fa-screwdriver-wrench" label="Academic Setup" isActive={isActive('/academic-setup')} onClose={onClose} />
                    )}
                    {canCourseManager && <FeatureGuard feature="staff_course_mounting">
                      <NavItem to="/course-manager" icon="fa-solid fa-chalkboard-user" label="Course Manager" isActive={isActive('/course-manager')} onClose={onClose} />
                    </FeatureGuard>}
                    {canLateRegistrationClearance && (
                      <NavItem to="/late-registration-clearance" icon="fa-solid fa-user-clock" label="Late Registration" isActive={isActive('/late-registration-clearance')} onClose={onClose} />
                    )}
                    {(isAdmin || isHOD) && <NavItem to="/registration-status" icon="fa-solid fa-list-check" label="Registration Status" isActive={isActive('/registration-status')} onClose={onClose} />}
                    {(isAdmin || isHOD) && <NavItem to="/exam-register" icon="fa-solid fa-file-signature" label="Exam Register" isActive={isActive('/exam-register')} onClose={onClose} />}
                    <NavItem to="/timetable" icon="fa-solid fa-calendar-week" label="Timetable" isActive={isActive('/timetable')} onClose={onClose} />
                    <NavItem to="/exam-timetable" icon="fa-solid fa-calendar-check" label="Exam Timetable" isActive={isActive('/exam-timetable')} onClose={onClose} />
                    <NavItem to="/calendar" icon="fa-solid fa-calendar-days" label="Calendar" isActive={isActive('/calendar')} onClose={onClose} />
                    {canResultEntry && <FeatureGuard feature="staff_result_entry">
                      <NavItem to="/results-entry" icon="fa-solid fa-pen-to-square" label="Result Entry" isActive={isResultEntryRoute} onClose={onClose} />
                    </FeatureGuard>}
                    {isHOD && hodHasAssignedCourses && (
                      <FeatureGuard feature="staff_result_entry">
                        <NavItem to="/results-entry?mode=assigned" icon="fa-solid fa-chalkboard-user" label="Assigned Courses" isActive={isAssignedCoursesRoute} onClose={onClose} />
                      </FeatureGuard>
                    )}
                    {canAcademicSetup && <NavItem to="/resit-management" icon="fa-solid fa-rotate" label="Resit Management" isActive={isActive('/resit-management')} onClose={onClose} />}
                    {canAttendance && <NavItem to="/attendance" icon="fa-solid fa-clipboard-user" label="Attendance" isActive={isActive('/attendance')} onClose={onClose} />}
                    {canApprovals && <NavItem to="/approvals" icon="fa-solid fa-check-double" label="Approvals" isActive={isActive('/approvals')} onClose={onClose} />}
                    {(isAdmin || isHOD || isPrincipal) && <NavItem to="/published-results" icon="fa-solid fa-file-circle-check" label="Published Results" isActive={isActive('/published-results')} onClose={onClose} />}
                    {(isAdmin || isHOD || isTutor) && <NavItem to="/tutor-analytics" icon="fa-solid fa-chart-pie" label="Assessment Reports" isActive={isActive('/tutor-analytics')} onClose={onClose} />}
                    {(isAdmin || isHOD || isPrincipal) && <NavItem to="/reports/results" icon="fa-solid fa-file-contract" label="Result Reports" isActive={isActive('/reports/results')} onClose={onClose} />}
                    {(isAdmin || isHOD || isPrincipal) && <NavItem to="/cohort-analytics" icon="fa-solid fa-chart-column" label="Cohort Analytics" isActive={isActive('/cohort-analytics')} onClose={onClose} />}
                    {(isAdmin || isHOD || isPrincipal) && <NavItem to="/reports/academic-board" icon="fa-solid fa-landmark" label="Board Report" isActive={isActive('/reports/academic-board')} onClose={onClose} />}
                  </NavGroup>
                )}

                {(isAdmin || isHOD || canPromotions || canStudentGovernance || canAccommodation) && (
                  <NavGroup title="Student Affairs" icon="fa-solid fa-user-graduate" isExpanded={openGroup === 'students'} onToggle={() => toggleGroup('students')}>
                    {(isAdmin || isHOD) && <NavItem to="/student-directory" icon="fa-solid fa-address-book" label="Student Directory" isActive={isActive('/student-directory')} onClose={onClose} />}
                    {(isAdmin || isHOD) && <NavItem to="/student-analytics" icon="fa-solid fa-chart-column" label="Student Analytics" isActive={isActive('/student-analytics')} onClose={onClose} />}
                    {canPromotions && <NavItem to="/promotions" icon="fa-solid fa-arrow-up-right-dots" label="Promotions" isActive={isActive('/promotions')} onClose={onClose} />}
                    {canClearance && <NavItem to="/clearance" icon="fa-solid fa-clipboard-check" label="Clearance" isActive={isActive('/clearance')} onClose={onClose} />}
                    {canGraduation && <NavItem to="/graduation" icon="fa-solid fa-graduation-cap" label="Graduation List" isActive={isActive('/graduation')} onClose={onClose} />}
                    {canNmcManagement && <NavItem to="/nmc-management" icon="fa-solid fa-id-badge" label="NMC Records" isActive={isActive('/nmc-management')} onClose={onClose} />}
                    {canAccommodation && <NavItem to="/hostels" icon="fa-solid fa-building" label="Hostels" isActive={isActive('/hostels')} onClose={onClose} />}
                  </NavGroup>
                )}

                {(isAdmin || isHOD) && <NavGroup title="Records & Documents" icon="fa-solid fa-folder-open" isExpanded={openGroup === 'records'} onToggle={() => toggleGroup('records')}>
                    <NavItem to="/admin/transcript/generate" icon="fa-solid fa-file-invoice" label="Transcript Lookup" isActive={isActive('/admin/transcript/generate')} onClose={onClose} />
                    <NavItem to="/admin/requests" icon="fa-solid fa-inbox" label="Service Requests" isActive={isActive('/admin/requests')} onClose={onClose} />
                    {isAdmin && (
                      <NavItem to="/past-records" icon="fa-solid fa-clock-rotate-left" label="Past Records Import" isActive={isActive('/past-records')} onClose={onClose} />
                    )}
                </NavGroup>}

                {(canClinicalPostings || canClinicalFacilities || canClinicalAttendance || canClinicalSkills || canClinicalOsce) && (
                  <NavGroup title="Clinical" icon="fa-solid fa-hospital-user" isExpanded={openGroup === 'clinical'} onToggle={() => toggleGroup('clinical')}>
                    {canClinicalSkills && <NavItem to="/clinical/dashboard" icon="fa-solid fa-chart-area" label="Skills Dashboard" isActive={isActive('/clinical/dashboard')} onClose={onClose} />}
                    {canClinicalPostings && <NavItem to="/clinical" icon="fa-solid fa-clipboard-list" label="Postings" isActive={location.pathname === '/clinical'} onClose={onClose} />}
                    {canClinicalFacilities && <NavItem to="/clinical/facilities" icon="fa-solid fa-building-columns" label="Facilities" isActive={isActive('/clinical/facilities')} onClose={onClose} />}
                    {canClinicalAttendance && <NavItem to="/clinical/attendance" icon="fa-solid fa-clipboard-user" label="Clin. Attendance" isActive={isActive('/clinical/attendance')} onClose={onClose} />}
                    {canClinicalSkills && <NavItem to="/clinical/skills" icon="fa-solid fa-stethoscope" label="Skills Logbook" isActive={isActive('/clinical/skills')} onClose={onClose} />}
                    {canClinicalOsce && <NavItem to="/clinical/osce" icon="fa-solid fa-notes-medical" label="OSCE Scores" isActive={isActive('/clinical/osce')} onClose={onClose} />}
                  </NavGroup>
                )}

                {canFinance && (
                  <NavGroup title="Finance" icon="fa-solid fa-sack-dollar" isExpanded={openGroup === 'finance'} onToggle={() => toggleGroup('finance')}>
                      {canFeeManagement && <NavItem to="/admin/fees" icon="fa-solid fa-tags" label="Fee Management" isActive={isActive('/admin/fees')} onClose={onClose} />}
                      {canHoldsManagement && <NavItem to="/admin/holds" icon="fa-solid fa-lock" label="Holds Management" isActive={isActive('/admin/holds')} onClose={onClose} />}
                      {canPaymentManagement && <NavItem to="/admin/payments" icon="fa-solid fa-money-bill-wave" label="Payment Records" isActive={isActive('/admin/payments')} onClose={onClose} />}
                      {isAdmin && <NavItem to="/finance/report" icon="fa-solid fa-chart-pie" label="Finance Report" isActive={isActive('/finance/report')} onClose={onClose} />}
                  </NavGroup>
                )}

                {(isAdmin || isHOD || isPrincipal || canEarlyWarning || canAuditLog || canNotifications || canSystemSettings || canPromotionRules) && (
                  <NavGroup title="Administration" icon="fa-solid fa-shield-halved" isExpanded={openGroup === 'admin'} onToggle={() => toggleGroup('admin')}>
                    {canEarlyWarning && <NavItem to="/early-warning" icon="fa-solid fa-triangle-exclamation" label="Early Warning" isActive={isActive('/early-warning')} onClose={onClose} />}
                    {(isAdmin || isHOD || isPrincipal) && <NavItem to="/staff-analytics" icon="fa-solid fa-chart-line" label="Staff Analytics" isActive={isActive('/staff-analytics')} onClose={onClose} />}
                    {isAdmin && (
                      <>
                        <NavItem to="/admin/users" icon="fa-solid fa-users-gear" label="User Management" isActive={isActive('/admin/users')} onClose={onClose} />
                        <NavItem to="/admin/departments" icon="fa-solid fa-building-user" label="Departments" isActive={isActive('/admin/departments')} onClose={onClose} />
                        <NavItem to="/curriculum-map" icon="fa-solid fa-list-check" label="Curriculum Map" isActive={isActive('/curriculum-map')} onClose={onClose} />
                        <NavItem to="/admin/course-catalog" icon="fa-solid fa-book" label="Course Catalog" isActive={isActive('/admin/course-catalog')} onClose={onClose} />
                        <NavItem to="/admin/privileges" icon="fa-solid fa-shield-halved" label="Privileges" isActive={isActive('/admin/privileges')} onClose={onClose} />
                        <NavItem to="/admin/features" icon="fa-solid fa-toggle-on" label="Feature Flags" isActive={isActive('/admin/features')} onClose={onClose} />
                        <NavItem to="/exports" icon="fa-solid fa-file-export" label="Export Center" isActive={isActive('/exports')} onClose={onClose} />
                      </>
                    )}
                    {canPromotionRules && <NavItem to="/settings/promotion-rules" icon="fa-solid fa-sliders" label="Promotion Rules" isActive={isActive('/settings/promotion-rules')} onClose={onClose} />}
                    {canAuditLog && <NavItem to="/admin/audit" icon="fa-solid fa-scroll" label="Audit Log" isActive={isActive('/admin/audit')} onClose={onClose} />}
                    {canNotifications && <NavItem to="/admin/notifications" icon="fa-solid fa-envelope-open-text" label="Notification Log" isActive={isActive('/admin/notifications')} onClose={onClose} />}
                    {canSystemSettings && <NavItem to="/admin/settings" icon="fa-solid fa-gears" label="System Settings" isActive={isActive('/admin/settings')} onClose={onClose} />}
                  </NavGroup>
                )}
              </>
            )}

          </nav>

          {/* Pinned bottom section — Profile & User Footer */}
          <div className="border-t border-[#bec9c5]/60 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80">
            <div className="px-3 py-2">
              <NavItem to="/profile" icon="fa-solid fa-user-gear" label="Profile & Settings" isActive={isActive('/profile')} onClose={onClose} />
              <NavItem to="/privacy" icon="fa-solid fa-shield-halved" label="Privacy & Data" isActive={isActive('/privacy')} onClose={onClose} />
            </div>
          </div>
          <div className="p-4 border-t border-[#bec9c5]/60 dark:border-slate-800 bg-[#f1f8f7] dark:bg-slate-900">
            <div className="flex items-center p-3 space-x-3 rounded-2xl bg-white dark:bg-slate-800 mb-3 border border-[#bec9c5]/70 dark:border-slate-700 shadow-sm">
              <InitialsAvatar src={user?.avatarUrl} name={user?.name} className="w-10 h-10 rounded-2xl bg-slate-200 object-cover border border-[#bec9c5]/70 dark:border-slate-700" />
              <div className="overflow-hidden">
                <p className="text-sm font-bold text-brand-900 dark:text-white truncate">
                  {user?.name}
                </p>
                <p className="text-sm uppercase font-bold text-slate-500 dark:text-slate-400 truncate tracking-wider">
                  {isAlumni ? 'ALUMNI' : user?.role}
                </p>
              </div>
            </div>
            <button
              onClick={async () => {
                await logout();
                onClose();
                navigate('/login', { replace: true });
              }}
              aria-label="Sign out"
              className="w-full flex items-center justify-center space-x-2 p-2.5 text-sm font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20 rounded-2xl transition-colors"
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

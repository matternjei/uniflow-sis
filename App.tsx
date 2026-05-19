import React, { ReactNode, Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Student, UserRole } from './types';
import { FeatureProvider, useFeatures } from './context/FeatureContext';
import ErrorBoundary from './components/ErrorBoundary';
import { ToastProvider } from './components/Toast';
import Layout from './Layout';
import { PageLoader as BrandedPageLoader } from './components/ui';
import { canAccessClinicalSkills } from './utils/clinicalFeatureGate';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,      // 5 minutes
      gcTime: 10 * 60 * 1000,         // 10 minutes (formerly cacheTime)
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

// Lazy-load all page components so each route gets its own chunk
const Login               = lazy(() => import('./pages/Login'));
const ForgotPassword      = lazy(() => import('./pages/ForgotPassword'));
const GenerateTranscript  = lazy(() => import('./pages/GenerateTranscript'));
const Dashboard           = lazy(() => import('./pages/Dashboard'));
const ResultsEntry        = lazy(() => import('./pages/results-entry'));
const ResitManagement     = lazy(() => import('./pages/resit-management'));
const CourseRegistration  = lazy(() => import('./pages/course-registration'));
const TranscriptRequests  = lazy(() => import('./pages/TranscriptRequests'));
const Attendance          = lazy(() => import('./pages/Attendance'));
const Approvals           = lazy(() => import('./pages/Approvals'));
const StaffAnalytics      = lazy(() => import('./pages/StaffAnalytics'));
const StudentResults      = lazy(() => import('./pages/StudentResults'));
const ViewResult          = lazy(() => import('./pages/ViewResult'));
const Payments            = lazy(() => import('./pages/Payments'));
const AdminDepartments    = lazy(() => import('./pages/AdminDepartments'));
const RequestManagement   = lazy(() => import('./pages/RequestManagement'));
const Profile             = lazy(() => import('./pages/Profile'));
const UserManagement      = lazy(() => import('./pages/user-management'));
const StudentPromotions   = lazy(() => import('./pages/StudentPromotions'));
const StudentDirectory    = lazy(() => import('./pages/StudentDirectory'));
const StudentAnalytics    = lazy(() => import('./pages/StudentAnalytics'));
const Announcements       = lazy(() => import('./pages/Announcements'));
const AcademicSetup       = lazy(() => import('./pages/AcademicSetup'));
const RegistrationStatus  = lazy(() => import('./pages/RegistrationStatus'));
const ExamRegister        = lazy(() => import('./pages/ExamRegister'));
const TutorAnalytics      = lazy(() => import('./pages/TutorAnalytics'));
const AdminFeatureControl = lazy(() => import('./pages/AdminFeatureControl'));
const AdminPrivileges    = lazy(() => import('./pages/AdminPrivileges'));
const AdminSettings       = lazy(() => import('./pages/AdminSettings'));
const PromotionRulesSettings = lazy(() => import('./pages/PromotionRulesSettings'));
const ReturnedResults     = lazy(() => import('./pages/ReturnedResults'));
const ClinicalPostings    = lazy(() => import('./pages/ClinicalPostings'));
const ClinicalFacilities  = lazy(() => import('./pages/ClinicalFacilities'));
const ClinicalPortal      = lazy(() => import('./pages/ClinicalPortal'));
const ClinicalAttendance  = lazy(() => import('./pages/ClinicalAttendance'));
const SkillsLogbook       = lazy(() => import('./pages/SkillsLogbook'));
const OsceEntry           = lazy(() => import('./pages/OsceEntry'));
const TutorEvaluation     = lazy(() => import('./pages/TutorEvaluation'));
const Timetable           = lazy(() => import('./pages/Timetable'));
const AdminAuditLog       = lazy(() => import('./pages/AdminAuditLog'));
const CurriculumMap       = lazy(() => import('./pages/CurriculumMap'));
const CourseCatalog       = lazy(() => import('./pages/CourseCatalog'));
const ExamTimetable       = lazy(() => import('./pages/ExamTimetable'));
const CourseManager       = lazy(() => import('./pages/CourseManager'));
const FeeManagement       = lazy(() => import('./pages/FeeManagement'));
const HoldsManagement     = lazy(() => import('./pages/HoldsManagement'));
const PaymentManagement   = lazy(() => import('./pages/PaymentManagement'));
const ClearanceManagement = lazy(() => import('./pages/ClearanceManagement'));
const GraduationList      = lazy(() => import('./pages/GraduationList'));
const NmcManagement       = lazy(() => import('./pages/NmcManagement'));
const AlumniPortal        = lazy(() => import('./pages/AlumniPortal'));
const NotificationLog     = lazy(() => import('./pages/notification-log'));
const ResultReports       = lazy(() => import('./pages/ResultReports'));
const PublishedResults    = lazy(() => import('./pages/PublishedResults'));
const AcademicBoardReport = lazy(() => import('./pages/AcademicBoardReport'));
const CohortAnalytics     = lazy(() => import('./pages/CohortAnalytics'));
const FinanceReport       = lazy(() => import('./pages/FinanceReport'));
const EarlyWarning        = lazy(() => import('./pages/early-warning'));
const GpaPredictor        = lazy(() => import('./pages/GpaPredictor'));
const DegreeAudit         = lazy(() => import('./pages/DegreeAudit'));
const ClinicalDashboard   = lazy(() => import('./pages/ClinicalDashboard'));
const AcademicCalendar    = lazy(() => import('./pages/AcademicCalendar'));
const ExportCenter        = lazy(() => import('./pages/ExportCenter'));
const PastRecordsImport   = lazy(() => import('./pages/PastRecordsImport'));
const StudentProfile      = lazy(() => import('./pages/StudentProfile'));
const StudentOnboarding   = lazy(() => import('./pages/StudentOnboarding'));
const GuardianDashboard   = lazy(() => import('./pages/GuardianDashboard'));
const HostelManagement    = lazy(() => import('./pages/HostelManagement'));
const PrivacySettings     = lazy(() => import('./pages/PrivacySettings'));

const PageLoader = () => <BrandedPageLoader />;

// Protected Route Component
const ProtectedRoute = ({ children }: { children?: ReactNode }) => {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) return <PageLoader />;
  if (!isAuthenticated) return <Navigate to="/login" replace />;

  return <>{children}</>;
};

/** Redirects alumni students away from the main dashboard to their Alumni Portal. */
const DashboardOrAlumni = () => {
  const { user } = useAuth();
  const student = user as Student | null;
  if (student?.status === 'Alumni') return <Navigate to="/alumni" replace />;
  return <Dashboard />;
};

/** Guard: only accessible to alumni students. */
const AlumniRoute = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const student = user as Student | null;
  if (!student || student.status !== 'Alumni') return <Navigate to="/" replace />;
  return <>{children}</>;
};

/** Guard: alumni keep access to alumni/document/profile routes, not active-student workflows. */
const CurrentStudentRoute = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const student = user as Student | null;
  if (student?.role === UserRole.STUDENT && student.status === 'Alumni') {
    return <Navigate to="/alumni" replace />;
  }
  return <>{children}</>;
};

const RoleRoute = ({ allowed, children }: { allowed: UserRole[]; children: ReactNode }) => {
  const { user } = useAuth();
  if (!user || !allowed.includes(user.role as UserRole)) return <Navigate to="/" replace />;
  return <>{children}</>;
};

const ClinicalSkillsRoute = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const { flags, isLoading } = useFeatures();

  if (isLoading) return <PageLoader />;
  if (!canAccessClinicalSkills(user?.role, flags)) {
    return <Navigate to="/clinical/portal" replace />;
  }

  return <>{children}</>;
};

const AppRoutes = () => {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />

          <Route path="/" element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }>
          <Route index element={<DashboardOrAlumni />} />
          <Route path="results" element={<CurrentStudentRoute><StudentResults /></CurrentStudentRoute>} />
          <Route path="view-result" element={<RoleRoute allowed={[UserRole.STUDENT]}><CurrentStudentRoute><ViewResult /></CurrentStudentRoute></RoleRoute>} />
          <Route path="courses" element={<CurrentStudentRoute><CourseRegistration /></CurrentStudentRoute>} />
          <Route path="results-entry" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD, UserRole.TUTOR]}><ResultsEntry /></RoleRoute>} />
          <Route path="resit-management" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD]}><ResitManagement /></RoleRoute>} />
          <Route path="attendance" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD, UserRole.TUTOR]}><Attendance /></RoleRoute>} />
          <Route path="requests" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD]}><TranscriptRequests /></RoleRoute>} />
          <Route path="approvals" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD, UserRole.PRINCIPAL]}><Approvals /></RoleRoute>} />
          <Route path="promotions" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD]}><StudentPromotions /></RoleRoute>} />
          <Route path="staff-analytics" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD, UserRole.PRINCIPAL]}><StaffAnalytics /></RoleRoute>} />
          <Route path="tutor-analytics" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD, UserRole.TUTOR]}><TutorAnalytics /></RoleRoute>} />
          <Route path="payments" element={<CurrentStudentRoute><Payments /></CurrentStudentRoute>} />
          <Route path="admin/departments" element={<RoleRoute allowed={[UserRole.ADMIN]}><AdminDepartments /></RoleRoute>} />
          <Route path="admin/requests" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD]}><RequestManagement /></RoleRoute>} />
          <Route path="admin/users" element={<RoleRoute allowed={[UserRole.ADMIN]}><UserManagement /></RoleRoute>} />
          <Route path="admin/features" element={<RoleRoute allowed={[UserRole.ADMIN]}><AdminFeatureControl /></RoleRoute>} />
          <Route path="admin/privileges" element={<RoleRoute allowed={[UserRole.ADMIN]}><AdminPrivileges /></RoleRoute>} />
          <Route path="admin/settings" element={<RoleRoute allowed={[UserRole.ADMIN]}><AdminSettings /></RoleRoute>} />
          <Route path="settings/promotion-rules" element={<RoleRoute allowed={[UserRole.ADMIN]}><PromotionRulesSettings /></RoleRoute>} />
          <Route path="admin/transcript/generate" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD]}><GenerateTranscript /></RoleRoute>} />
          <Route path="academic-setup" element={<RoleRoute allowed={[UserRole.ADMIN]}><AcademicSetup /></RoleRoute>} />
          <Route path="registration-status" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD]}><RegistrationStatus /></RoleRoute>} />
          <Route path="exam-register" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD]}><ExamRegister /></RoleRoute>} />
          <Route path="student-directory" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD]}><StudentDirectory /></RoleRoute>} />
          <Route path="student-analytics" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD]}><StudentAnalytics /></RoleRoute>} />
          <Route path="student-directory/:studentId" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD]}><StudentProfile /></RoleRoute>} />
          <Route path="profile" element={<Profile />} />
          <Route path="announcements" element={<Announcements />} />
          <Route path="returned-results" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD, UserRole.TUTOR]}><ReturnedResults /></RoleRoute>} />
          <Route path="clinical" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD, UserRole.TUTOR]}><ClinicalPostings /></RoleRoute>} />
          <Route path="clinical/facilities" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD]}><ClinicalFacilities /></RoleRoute>} />
          <Route path="clinical/portal" element={<CurrentStudentRoute><ClinicalPortal /></CurrentStudentRoute>} />
          <Route path="clinical/attendance" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD, UserRole.TUTOR]}><ClinicalAttendance /></RoleRoute>} />
          <Route path="clinical/skills" element={<ClinicalSkillsRoute><SkillsLogbook /></ClinicalSkillsRoute>} />
          <Route path="clinical/osce" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD]}><OsceEntry /></RoleRoute>} />
          <Route path="evaluation" element={<CurrentStudentRoute><TutorEvaluation /></CurrentStudentRoute>} />
          <Route path="timetable" element={<CurrentStudentRoute><Timetable /></CurrentStudentRoute>} />
          <Route path="admin/audit" element={<RoleRoute allowed={[UserRole.ADMIN]}><AdminAuditLog /></RoleRoute>} />
          <Route path="curriculum-map" element={<RoleRoute allowed={[UserRole.ADMIN]}><CurriculumMap /></RoleRoute>} />
          <Route path="admin/course-catalog" element={<RoleRoute allowed={[UserRole.ADMIN]}><CourseCatalog /></RoleRoute>} />
          <Route path="course-manager" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD]}><CourseManager /></RoleRoute>} />
          <Route path="exam-timetable" element={<CurrentStudentRoute><ExamTimetable /></CurrentStudentRoute>} />
          <Route path="admin/fees" element={<RoleRoute allowed={[UserRole.ADMIN]}><FeeManagement /></RoleRoute>} />
          <Route path="admin/holds" element={<RoleRoute allowed={[UserRole.ADMIN]}><HoldsManagement /></RoleRoute>} />
          <Route path="admin/payments" element={<RoleRoute allowed={[UserRole.ADMIN]}><PaymentManagement /></RoleRoute>} />
          <Route path="clearance" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD]}><ClearanceManagement /></RoleRoute>} />
          <Route path="graduation" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD, UserRole.PRINCIPAL]}><GraduationList /></RoleRoute>} />
          <Route path="nmc-management" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD]}><NmcManagement /></RoleRoute>} />
          <Route path="alumni" element={<AlumniRoute><AlumniPortal /></AlumniRoute>} />
          {/* Phase 7 — Reports and Analytics */}
          <Route path="admin/notifications" element={<RoleRoute allowed={[UserRole.ADMIN]}><NotificationLog /></RoleRoute>} />
          <Route path="reports/results" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD, UserRole.PRINCIPAL]}><ResultReports /></RoleRoute>} />
          <Route path="published-results" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD, UserRole.PRINCIPAL]}><PublishedResults /></RoleRoute>} />
          <Route path="reports/academic-board" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD, UserRole.PRINCIPAL]}><AcademicBoardReport /></RoleRoute>} />
          <Route path="cohort-analytics" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD, UserRole.PRINCIPAL]}><CohortAnalytics /></RoleRoute>} />
          <Route path="finance/report" element={<RoleRoute allowed={[UserRole.ADMIN]}><FinanceReport /></RoleRoute>} />
          <Route path="early-warning" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD, UserRole.TUTOR]}><EarlyWarning /></RoleRoute>} />
          <Route path="gpa-predictor" element={<CurrentStudentRoute><GpaPredictor /></CurrentStudentRoute>} />
          <Route path="degree-audit" element={<CurrentStudentRoute><DegreeAudit /></CurrentStudentRoute>} />
          <Route path="clinical/dashboard" element={<ClinicalSkillsRoute><ClinicalDashboard /></ClinicalSkillsRoute>} />
          {/* Phase 11-12 — Academic Calendar + Export Center */}
          <Route path="calendar" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD, UserRole.TUTOR]}><AcademicCalendar /></RoleRoute>} />
          <Route path="exports" element={<RoleRoute allowed={[UserRole.ADMIN]}><ExportCenter /></RoleRoute>} />
          <Route path="past-records" element={<RoleRoute allowed={[UserRole.ADMIN]}><PastRecordsImport /></RoleRoute>} />
          {/* Phase 4 — Onboarding, Guardian, Hostel */}
          <Route path="onboarding" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD]}><StudentOnboarding /></RoleRoute>} />
          <Route path="guardian" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD]}><GuardianDashboard /></RoleRoute>} />
          <Route path="hostels" element={<RoleRoute allowed={[UserRole.ADMIN, UserRole.HOD]}><HostelManagement /></RoleRoute>} />
          {/* Phase 5 — GDPR Privacy */}
          <Route path="privacy" element={<PrivacySettings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  );
};

const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthProvider>
            <FeatureProvider>
              <BrowserRouter>
                <AppRoutes />
              </BrowserRouter>
            </FeatureProvider>
          </AuthProvider>
        </ToastProvider>
        {import.meta.env.DEV && <ReactQueryDevtools initialIsOpen={false} />}
      </QueryClientProvider>
    </ErrorBoundary>
  );
};

export default App;

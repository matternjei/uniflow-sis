import {useRegistrationWindow} from '../hooks/useRegistrationWindow';
import {getStudentRegistrationConfig} from '../services/api/academicService';
import {isScheduleForTutor} from '../utils/staffIdentity';
import InitialsAvatar from '../components/ui/InitialsAvatar';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useFeatures } from '../context/FeatureContext';
import {
  AcademicResult,
  Announcement,
  AnnouncementPriority,
  ClassSchedule,
  CourseOffering,
  ExamSlot,
  ResultStatus,
  Student,
  UserRole,
} from '../types';
import { Button, ProgressRing } from '../components/ui';
import {
  fetchAcademicConfig,
  fetchActiveCoursesForEntry,
  fetchAnnouncements,
  fetchAssessmentConfig,
  fetchFullSchedule,
  fetchMountedCourses,
  fetchPendingResults,
  fetchPrincipalPendingResults,
  fetchReturnedResultsForTutor,
  fetchSchedulesForCourses,
  fetchSessionConfig,
  fetchStudentAssessments,
  fetchStudentRegisteredCourseIds,
  fetchStudentResitRegistrations,
  fetchStudentRegistrations,
  fetchStudentResults,
  fetchStudents,
  getStudentExamTimetable,
  subscribeToAllRequests,
  checkDjangoBackendHealth,
} from '../services/dataService';
import RegistrationStatus from '../components/dashboard/RegistrationStatus';
import SystemHealth from '../components/SystemHealth';
import EarlyWarningWidget from '../components/dashboard/EarlyWarningWidget';
import PassRateTrendWidget from '../components/dashboard/PassRateTrendWidget';
import RevenueWidget from '../components/dashboard/RevenueWidget';
import RegistrationStatsWidget from '../components/dashboard/RegistrationStatsWidget';
import GenderDemographicsWidget from '../components/dashboard/GenderDemographicsWidget';
import StudentLevelWidget from '../components/dashboard/StudentLevelWidget';
import ExamResultsWidget from '../components/dashboard/ExamResultsWidget';
import StudentAnalyticsSummary from '../components/dashboard/StudentAnalyticsSummary';

type PortalTone = 'teal' | 'amber' | 'red' | 'green' | 'indigo';

const academicYearStart = (value?: string | number | null) => String(value || '').split('/')[0];
const normalizeStatus = (value?: string | null) => String(value || '').replace(/\s+/g, '_').toUpperCase();

const roleLabels: Record<string, string> = {
  [UserRole.ADMIN]: 'System Administrator',
  [UserRole.HOD]: 'Head of Department',
  [UserRole.PRINCIPAL]: 'Principal',
  [UserRole.TUTOR]: 'Tutor',
  [UserRole.STUDENT]: 'Student',
};

const Panel: React.FC<{ className?: string; children: React.ReactNode }> = ({ className = '', children }) => (
  <section className={`rounded-[24px] border border-[#bec9c5]/60 bg-white shadow-[0_10px_30px_rgba(0,77,64,0.05)] dark:border-slate-700 dark:bg-slate-900 ${className}`}>
    {children}
  </section>
);

const IconBubble: React.FC<{ icon: string; tone?: PortalTone }> = ({ icon, tone = 'teal' }) => {
  const tones: Record<PortalTone, string> = {
    teal: 'bg-[#a0f2e1] text-[#005046]',
    amber: 'bg-[#ffddba] text-[#663d00]',
    red: 'bg-[#ffdad6] text-[#93000a]',
    green: 'bg-emerald-100 text-emerald-700',
    indigo: 'bg-indigo-100 text-indigo-700',
  };
  return (
    <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${tones[tone]}`}>
      <i className={`${icon} text-lg`} />
    </span>
  );
};

const KpiCard: React.FC<{
  label: string;
  value: React.ReactNode;
  icon: string;
  tone?: PortalTone;
  footer?: React.ReactNode;
  progress?: number;
}> = ({ label, value, icon, tone = 'teal', footer, progress }) => (
  <Panel className="min-h-[124px] p-4">
    <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#3e4946] dark:text-slate-400">{label}</p>
    <div className="mt-2.5 flex items-center justify-between gap-3">
      <div className="min-w-0 truncate text-[26px] font-semibold leading-tight text-[#004f45] dark:text-teal-100 sm:text-[28px]">
        {value}
      </div>
      <IconBubble icon={icon} tone={tone} />
    </div>
    {progress !== undefined && (
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#e3e2e2]">
        <div className="h-full rounded-full bg-[#004f45]" style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} />
      </div>
    )}
    {footer && <div className="mt-2.5 text-xs text-[#3e4946] dark:text-slate-400">{footer}</div>}
  </Panel>
);

const MiniCalendar: React.FC = () => {
  const now = new Date();
  const firstDay = new Date(now.getFullYear(), now.getMonth(), 1).getDay();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const cells: React.ReactNode[] = [];
  for (let i = 0; i < firstDay; i += 1) cells.push(<span key={`blank-${i}`} />);
  for (let day = 1; day <= daysInMonth; day += 1) {
    const isToday = day === now.getDate();
    cells.push(
      <span key={day} className={`flex h-9 w-9 items-center justify-center rounded-full text-sm ${isToday ? 'bg-[#00695c] font-bold text-white shadow-md' : 'text-[#1b1c1c] dark:text-slate-200'}`}>
        {day}
      </span>,
    );
  }
  return (
    <div>
      <div className="mb-5 flex items-center justify-between">
        <h3 className="text-2xl font-semibold text-[#004f45] dark:text-teal-100">
          {now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
        </h3>
        <i className="fa-solid fa-calendar-days text-[#004f45]" />
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-[#3e4946] dark:text-slate-400">
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(day => <span key={day}>{day}</span>)}
      </div>
      <div className="mt-3 grid grid-cols-7 gap-1 text-center">{cells}</div>
    </div>
  );
};

const getDayNumber = (day: string) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].indexOf(day);
const getDayName = (num: number) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][num];

const offeringMatchesStudentProgramme = (offering: any, student: any): boolean => {
  const offeringProgrammeId = String(offering.programmeId || offering.programme_id || '').trim().toLowerCase();
  const offeringProgrammeName = String(offering.programmeName || offering.programme_name || '').trim().toLowerCase();
  const studentProgrammeId = String(student?.programmeId || student?.programme_id || '').trim().toLowerCase();
  const studentProgrammeName = String(student?.program || '').trim().toLowerCase();

  if (!offeringProgrammeId && !offeringProgrammeName) return true;
  if (!studentProgrammeId && !studentProgrammeName) return true;

  return (
    (!!studentProgrammeId && offeringProgrammeId === studentProgrammeId) ||
    (!!studentProgrammeName && offeringProgrammeName === studentProgrammeName) ||
    (!!studentProgrammeName && offeringProgrammeId === studentProgrammeName)
  );
};

const Dashboard: React.FC = () => {
  const { user } = useAuth();
  const { flags: featureFlags } = useFeatures();
  const navigate = useNavigate();
  const [upcomingClasses, setUpcomingClasses] = useState<ClassSchedule[]>([]);
  const [nextClassLabel, setNextClassLabel] = useState('Today');
  const [notices, setNotices] = useState<Announcement[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<any[]>([]);
  const [academicConfig, setAcademicConfig] = useState<any>(null);
  const [sessionConfig, setSessionConfig] = useState<any>(null);
  const [isRegistered, setIsRegistered] = useState(false);
  const [showRegistrationNotice, setShowRegistrationNotice] = useState(false);
  const [unassignedCount, setUnassignedCount] = useState(0);
  const [returnedResults, setReturnedResults] = useState<AcademicResult[]>([]);
  const [upcomingExams, setUpcomingExams] = useState<ExamSlot[]>([]);
  const [tutorCourses, setTutorCourses] = useState<CourseOffering[]>([]);
  const [studentProfile, setStudentProfile] = useState<Student | null>(null);
  const [pendingEvalCount, setPendingEvalCount] = useState(0);
  const [evalGateActive, setEvalGateActive] = useState(false);
  const [resitRegistrationCount, setResitRegistrationCount] = useState(0);
  const [connectionStatus, setConnectionStatus] = useState<{
    db: 'CHECKING' | 'ONLINE' | 'OFFLINE';
    api: 'CHECKING' | 'ONLINE' | 'OFFLINE';
    ai: 'CHECKING' | 'ONLINE' | 'OFFLINE';
    apiLatency?: number;
  }>({ db: 'CHECKING', api: 'CHECKING', ai: 'CHECKING' });
  const [metrics, setMetrics] = useState({
    gpa: '0.00',
    attendance: '--',
    feeBalance: 0,
    creditsEarned: 0,
    totalStudents: 0,
    totalCourses: 0,
  });

  const roleName = String(user?.role || '');
  const isAdmin = user?.role === UserRole.ADMIN;
  const isHOD = user?.role === UserRole.HOD;
  const isTutor = user?.role === UserRole.TUTOR;
  const isStudent = user?.role === UserRole.STUDENT;
  const registrationWindow = useRegistrationWindow({id:academicConfig?.id,isOpen:Boolean(sessionConfig?.isOpen ?? academicConfig?.isOpen),
    closeAt:(sessionConfig?.registrationCloseAt ?? sessionConfig?.registration_close_at ?? academicConfig?.registrationCloseAt),
    lateMode:academicConfig?.lateRegistrationMode,enabled:isStudent});
  const isPrincipal = roleName === 'PRINCIPAL';

  const processScheduleQueue = (schedules: ClassSchedule[]) => {
    const now = new Date();
    const currentDayNum = now.getDay();
    const currentTimeVal = now.getHours() * 60 + now.getMinutes();
    const getMinutes = (timeStr: string) => {
      const [h, m] = timeStr.split(':').map(Number);
      return (h || 0) * 60 + (m || 0);
    };

    let sortedQueue: ClassSchedule[] = [];
    let label = 'Today';
    const todaySchedules = schedules
      .filter(s => getDayNumber(s.dayOfWeek) === currentDayNum && getMinutes(s.startTime) > currentTimeVal)
      .sort((a, b) => getMinutes(a.startTime) - getMinutes(b.startTime));

    if (todaySchedules.length > 0) {
      sortedQueue = todaySchedules;
    } else {
      for (let i = 1; i <= 7; i += 1) {
        const nextDayName = getDayName((currentDayNum + i) % 7);
        const nextDaySchedules = schedules
          .filter(s => s.dayOfWeek === nextDayName)
          .sort((a, b) => getMinutes(a.startTime) - getMinutes(b.startTime));
        if (nextDaySchedules.length > 0) {
          sortedQueue = nextDaySchedules;
          label = nextDayName;
          break;
        }
      }
    }

    setUpcomingClasses(sortedQueue.slice(0, 3));
    setNextClassLabel(label);
  };

  const runDiagnostics = async () => {
    setConnectionStatus(prev => ({ ...prev, db: 'CHECKING', api: 'CHECKING', ai: 'CHECKING' }));
    const apiHealth = await checkDjangoBackendHealth();
    let dbStatus: 'ONLINE' | 'OFFLINE' = 'OFFLINE';
    try {
      await fetchAnnouncements();
      dbStatus = 'ONLINE';
    } catch {
      dbStatus = 'OFFLINE';
    }
    setConnectionStatus({ api: apiHealth.status, apiLatency: apiHealth.latency, db: dbStatus, ai: 'ONLINE' });
  };

  useEffect(() => {
    if (!user) return;
    if (isAdmin) runDiagnostics();

    const loadConfigs = async () => {
      try {
        const config = await (isStudent ? getStudentRegistrationConfig() : fetchAcademicConfig());
        setAcademicConfig(config);
        if (!config) return;
        const sConf = await fetchSessionConfig(config.academicYear, config.semester);
        setSessionConfig(isStudent ? {...sConf,isOpen:config.isOpen,registrationCloseAt:config.registrationCloseAt} : sConf);

        if (isAdmin || isHOD || isPrincipal) {
          const [mountedData, students] = await Promise.all([fetchMountedCourses(), fetchStudents()]);
          const activeUnassigned = mountedData.raw.filter(m =>
            m.academicYear === config.academicYear && m.semester === config.semester && !m.tutorId,
          ).length;
          const scopedStudents = isHOD && user.department
            ? students.filter((student: any) => student.department === user.department)
            : students;
          const avgAbsent = scopedStudents.reduce((sum: number, st: any) => sum + (st.attendanceDaysMissed || 0), 0) / (scopedStudents.length || 1);
          setUnassignedCount(activeUnassigned);
          setMetrics(prev => ({
            ...prev,
            totalStudents: scopedStudents.length,
            totalCourses: mountedData.raw.length,
            attendance: String(Math.max(0, Math.round(100 - (avgAbsent / 30) * 100))),
          }));
        }
      } catch (error) {
        console.error('Failed to load dashboard config', error);
      }
    };

    const initScheduleMonitoring = async () => {
      if (isStudent) {
        try {
          let profile: Student | undefined;
          try {
            const students = await fetchStudents();
            profile = students.find(student => {
              const raw = student as Student & { firebaseUid?: string };
              return raw.id === user.id
                || raw.studentId === user.id
                || raw.firebaseUid === user.id
                || raw.email === user.email;
            });
            setStudentProfile(profile || null);
          } catch (profileError) {
            console.error('Failed to load student profile for dashboard', profileError);
            setStudentProfile(null);
          }

          const config = await getStudentRegistrationConfig();
          if (!config) {
            setIsRegistered(false);
            setShowRegistrationNotice(false);
            setResitRegistrationCount(0);
            setUpcomingExams([]);
            processScheduleQueue([]);
            return;
          }
          const studentForRegistration = profile || user;
          const studentLevel = Number((studentForRegistration as any)?.level || 0);
          const studentIdentifier = profile?.studentId || user.id;
          const [regIds, mountedData, resitRegistrations] = await Promise.all([
            fetchStudentRegisteredCourseIds(user.id, config.academicYear, config.semester, studentLevel || undefined),
            fetchMountedCourses().catch(() => ({
              ids: [] as string[],
              types: {} as Record<string, string>,
              assignments: {} as Record<string, string>,
              raw: [],
              instances: [] as CourseOffering[],
            })),
            fetchStudentResitRegistrations(studentIdentifier, config.academicYear, config.semester).catch(() => []),
          ]);
          setResitRegistrationCount(resitRegistrations.length);
          const currentLevelOfferings = (mountedData.instances || []).filter((offering: any) =>
            offering.academicYear === config.academicYear &&
            String(offering.semester) === String(config.semester) &&
            (!studentLevel || Number(offering.level) === studentLevel) &&
            offeringMatchesStudentProgramme(offering, studentForRegistration)
          );
          const registeredForCurrentLevel = regIds.length > 0;
          setIsRegistered(registeredForCurrentLevel);
          setShowRegistrationNotice(!registeredForCurrentLevel && currentLevelOfferings.length > 0);
          processScheduleQueue(registeredForCurrentLevel ? await fetchSchedulesForCourses(regIds) : []);
          const today = new Date().toISOString().slice(0, 10);
          const exams = await getStudentExamTimetable(user.id);
          setUpcomingExams(exams.filter(e => e.date >= today).sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)).slice(0, 5));

          if (featureFlags.student_lecturer_assessment) {
            const [assessConfig, mounted, registrations, submitted] = await Promise.all([
              fetchAssessmentConfig(),
              fetchMountedCourses(),
              fetchStudentRegistrations(studentIdentifier),
              fetchStudentAssessments(studentIdentifier),
            ]);
            if (assessConfig?.isActive) {
              const registeredMountIds = new Set(
                registrations
                  .filter(r => {
                    const status = (r as any).status || (r as any).registrationStatus;
                    return !status || status === 'REGISTERED' || status === 'PAID';
                  })
                  .map(r => String((r as any).mountId || (r as any).courseId))
              );
              const submittedCourseIds = new Set(submitted.map(a => String(a.courseId)));
              const activeRegisteredMountIds = mounted.raw
                .filter(m =>
                  registeredMountIds.has(String(m.mountId || '')) &&
                  academicYearStart(m.academicYear) === academicYearStart(config.academicYear) &&
                  String(m.semester) === String(config.semester)
                )
                .map(m => String(m.mountId));
              setEvalGateActive(true);
              setPendingEvalCount(activeRegisteredMountIds.filter(id => !submittedCourseIds.has(id)).length);
            } else {
              setEvalGateActive(false);
              setPendingEvalCount(0);
            }
          } else {
            setEvalGateActive(false);
            setPendingEvalCount(0);
          }
        } catch (error) {
          console.error('Failed to check registration status', error);
          setShowRegistrationNotice(false);
          setResitRegistrationCount(0);
          processScheduleQueue([]);
        }
      } else {
        try {
          const schedules = isTutor
            ? (await fetchFullSchedule()).filter(s => isScheduleForTutor(s.tutorId, user))
            : await fetchFullSchedule();
          processScheduleQueue(schedules);
        } catch (error) {
          console.error('Failed to load schedule', error);
          processScheduleQueue([]);
        }
      }
    };

    const loadNotices = async () => {
      try {
        setNotices(await fetchAnnouncements());
      } catch (error) {
        console.error('Failed to load notices on dashboard', error);
      }
    };

    const loadStudentMetrics = async () => {
      if (!isStudent) return;
      try {
        const [myResults, activeCourses] = await Promise.all([
          fetchStudentResults(user.id).catch(() => []),
          fetchActiveCoursesForEntry(user.role, user.id).catch(() => []),
        ]);
        const pointsMap: Record<string, number> = { A: 4, 'B+': 3.5, B: 3, 'C+': 2.5, C: 2, 'D+': 1.5, D: 1, E: 0, F: 0 };
        let totalPoints = 0;
        let totalCreditsAttempted = 0;
        let earned = 0;
        myResults.forEach(r => {
          if (r.status === ResultStatus.PUBLISHED || r.status === ResultStatus.APPROVED) {
            const course = activeCourses.find(c => c.course.code === r.courseCode);
            const credits = course?.course.credits ?? 3;
            const gp = pointsMap[r.grade] || 0;
            totalPoints += gp * credits;
            totalCreditsAttempted += credits;
            if (r.grade !== 'F' && r.grade !== 'E') earned += credits;
          }
        });
        setMetrics(prev => ({
          ...prev,
          gpa: totalCreditsAttempted > 0 ? (totalPoints / totalCreditsAttempted).toFixed(2) : '0.00',
          creditsEarned: earned,
        }));
      } catch (error) {
        console.error('Failed to calculate student dashboard metrics', error);
      }
    };

    const loadTutorData = async () => {
      if (!isTutor) return;
      try {
        const [returned, courses] = await Promise.all([
          fetchReturnedResultsForTutor(user.id),
          fetchActiveCoursesForEntry(UserRole.TUTOR, user.id),
        ]);
        setReturnedResults(returned);
        setTutorCourses(courses);
      } catch (error) {
        console.error('Failed to load tutor data', error);
      }
    };

    loadConfigs();
    initScheduleMonitoring();
    loadNotices();
    loadStudentMetrics();
    loadTutorData();
  }, [user, isAdmin, isHOD, isPrincipal, isStudent, isTutor, featureFlags.student_lecturer_assessment]);

  useEffect(() => {
    if (!user || isStudent || isTutor) return;
    if (!isAdmin && !isHOD && !isPrincipal) {
      setPendingApprovals([]);
      return;
    }

    let unsubscribeReqs: undefined | (() => void);
    const loadApprovals = async () => {
      let resultsItems: any[] = [];
      try {
        const results = isPrincipal
          ? (await fetchPrincipalPendingResults()).filter(r => normalizeStatus(r.status) === ResultStatus.DEPT_APPROVED)
          : isAdmin
          ? [
              ...(await fetchPendingResults()),
              ...(await fetchPrincipalPendingResults()),
            ]
          : await fetchPendingResults();
        resultsItems = results.map(r => ({
          id: r.id,
          type: 'RESULT',
          title: 'Result Approval',
          subtitle: `${r.courseCode} - ${r.studentName}`,
          link: '/approvals',
        }));
      } catch (error) {
        console.error('Error loading pending results', error);
      }
      setPendingApprovals(resultsItems);

      unsubscribeReqs = subscribeToAllRequests(reqs => {
        const pendingReqs = reqs.filter(r => r.status === 'PENDING').map(r => ({
          id: r.id,
          type: 'REQUEST',
          title: String(r.type).replace('_', ' '),
          subtitle: `${r.studentName || 'Student'} (${r.studentId})`,
          link: '/admin/requests',
        }));
        setPendingApprovals([...pendingReqs, ...resultsItems]);
      });
    };

    loadApprovals();
    return () => { if (unsubscribeReqs) unsubscribeReqs(); };
  }, [user, isAdmin, isHOD, isPrincipal, isStudent, isTutor]);

  const firstName = useMemo(() => {
    const titles = ['Mr.', 'Mrs.', 'Ms.', 'Dr.', 'Prof.'];
    const parts = user?.name?.split(' ') ?? [];
    const first = parts[0] ?? 'User';
    return titles.includes(first) ? (parts[1] ?? first) : first;
  }, [user?.name]);

  if (!user) return null;

  const go = (path: string) => navigate(path);
  const openDashboardSearch = () => {
    window.dispatchEvent(new Event('uniflow:open-command-palette'));
  };
  const getGreeting = () => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  };

  const studentUser = isStudent ? (studentProfile || user as Student) : null;
  const displayRole = roleLabels[roleName] || roleName || 'User';
  const sessionOpen = isStudent ? registrationWindow.allowed : Boolean(sessionConfig?.isOpen ?? academicConfig?.isOpen);
  const studentLevel = studentUser?.level ? `Level ${studentUser.level}` : 'Level not set';
  const studentProgramme = studentUser?.program || user.program || 'Programme not set';
  const creditsTarget = Math.max(120, metrics.creditsEarned || 0);
  const creditProgress = creditsTarget > 0 ? (metrics.creditsEarned / creditsTarget) * 100 : 0;
  const gpaProgress = Math.min(100, (Number(metrics.gpa) / 4) * 100);
  const attendanceValue = metrics.attendance === '--' ? '--' : `${metrics.attendance}%`;
  const resultApprovalsCount = pendingApprovals.filter(item => item.type === 'RESULT').length;
  const serviceRequestCount = pendingApprovals.filter(item => item.type === 'REQUEST').length;
  const healthLabel = connectionStatus.api === 'ONLINE' ? 'Online' : connectionStatus.api === 'OFFLINE' ? 'Offline' : 'Checking';
  const todayItems = [
    ...upcomingClasses.map(item => ({
      id: `class-${item.id}`,
      time: item.startTime,
      title: item.courseTitle || item.courseCode,
      detail: item.venue || item.courseCode,
      tone: 'teal' as const,
      badge: 'Class',
      path: '/timetable',
    })),
    ...upcomingExams.map(item => ({
      id: `exam-${item.id}`,
      time: item.startTime || new Date(item.date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
      title: item.courseTitle || item.courseCode,
      detail: item.venue || item.date,
      tone: 'amber' as const,
      badge: 'Exam',
      path: '/exam-timetable',
    })),
  ].slice(0, 4);

  return (
    <div className="w-full space-y-4 pb-2 font-sans">
      <div className="rounded-[28px] border border-white/70 bg-white p-4 shadow-[0_28px_70px_rgba(0,77,64,0.09)] dark:border-slate-800 dark:bg-slate-950 sm:p-5">
        <header className="mb-6 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#004f45] text-white">
              <i className="fa-solid fa-user-nurse text-2xl" />
            </div>
            <div>
              <h1 className="text-[28px] font-bold leading-tight text-[#004f45] dark:text-teal-100 sm:text-[34px]">
                {getGreeting()}, {firstName}
              </h1>
              <p className="mt-1 text-base text-[#3e4946] dark:text-slate-400">
                {isStudent ? `${studentProgramme} - ${studentLevel}` : displayRole}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={openDashboardSearch}
              className="flex items-center gap-2 rounded-full bg-[#efeded] px-4 py-3 text-sm font-medium text-[#3e4946] transition hover:bg-[#e0f2f1] dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <i className="fa-solid fa-magnifying-glass text-[#004f45]" />
              <span>Search dashboard</span>
            </button>
            <Button variant="primary" icon={isStudent ? 'fa-solid fa-file-lines' : 'fa-solid fa-check-double'} onClick={() => go(isStudent ? '/view-result' : '/approvals')} className="!rounded-2xl !bg-[#004f45]">
              {isStudent ? 'View My Transcript' : 'Review Queue'}
            </Button>
          </div>
        </header>

        <div className="grid grid-cols-1 gap-4 2xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 space-y-4">
        <section>
          <div className="mb-5 flex justify-end">
            {(!isStudent || registrationWindow.settled) && <div className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ${sessionOpen ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
              <span className={`h-2 w-2 rounded-full ${sessionOpen ? 'bg-emerald-600' : 'bg-amber-600'}`} />
              {academicConfig ? (sessionOpen ? 'Registration open' : 'Registration closed') : 'No active session'}
            </div>}
          </div>

          {isStudent ? (
            <>
              {academicConfig && sessionConfig && showRegistrationNotice && (
                <div className="mb-6">
                  <RegistrationStatus
                    academicYear={academicConfig.academicYear}
                    semester={academicConfig.semester}
                    closeDate={sessionConfig.registrationCloseAt ?? sessionConfig.registration_close_at}
                    window={registrationWindow}
                    now={registrationWindow.now}
                    isOpenManual={sessionConfig.isOpen}
                    isRegistered={isRegistered}
                  />
                </div>
              )}
              {resitRegistrationCount > 0 && (
                <Panel className="mb-6 border-indigo-200 bg-indigo-50 p-5 dark:border-indigo-800 dark:bg-indigo-900/20">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                    <IconBubble icon="fa-solid fa-rotate-right" tone="indigo" />
                    <div className="flex-1">
                      <h3 className="font-semibold text-indigo-900 dark:text-indigo-200">
                        {resitRegistrationCount} resit course{resitRegistrationCount === 1 ? '' : 's'} registered
                      </h3>
                      <p className="text-sm text-indigo-800 dark:text-indigo-300">Your resit registration is available.</p>
                    </div>
                    <Button variant="primary" size="sm" onClick={() => go('/courses')} className="!rounded-xl !bg-[#004f45]">View Registration</Button>
                  </div>
                </Panel>
              )}
              {featureFlags.student_lecturer_assessment && evalGateActive && pendingEvalCount > 0 && (
                <Panel className="mb-6 border-amber-200 bg-amber-50 p-5 dark:border-amber-800 dark:bg-amber-900/20">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                    <IconBubble icon="fa-solid fa-clipboard-check" tone="amber" />
                    <div className="flex-1">
                      <h3 className="font-semibold text-amber-900 dark:text-amber-200">
                        {pendingEvalCount} pending tutor evaluation{pendingEvalCount > 1 ? 's' : ''}
                      </h3>
                      <p className="text-sm text-amber-800 dark:text-amber-300">Complete evaluations to unlock your academic results.</p>
                    </div>
                    <Button variant="primary" size="sm" onClick={() => go('/results')} className="!rounded-xl !bg-[#004f45]">Complete Now</Button>
                  </div>
                </Panel>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-4">
                <KpiCard label="Current GPA" value={metrics.gpa} icon="fa-regular fa-star" progress={gpaProgress} footer="Calculated from published results" />
                <KpiCard label="Attendance" value={attendanceValue} icon="fa-regular fa-calendar" tone="amber" footer="Based on recorded attendance" />
                <KpiCard label="Fee Balance" value={`GHS ${metrics.feeBalance.toLocaleString()}`} icon="fa-regular fa-credit-card" tone={metrics.feeBalance > 0 ? 'red' : 'green'} footer={metrics.feeBalance > 0 ? <button onClick={() => go('/payments')} className="font-semibold underline">Pay now</button> : 'Cleared'} />
                <KpiCard label="Credits Earned" value={`${metrics.creditsEarned}/120`} icon="fa-solid fa-graduation-cap" tone="indigo" progress={(metrics.creditsEarned / 120) * 100} footer={`${Math.round((metrics.creditsEarned / 120) * 100)}% completed`} />
              </div>
            </>
          ) : isTutor ? (
            <>
              {returnedResults.length > 0 && (
                <Panel className="mb-6 border-red-200 bg-red-50 p-5 dark:border-red-800 dark:bg-red-900/20">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex gap-4">
                      <IconBubble icon="fa-solid fa-triangle-exclamation" tone="red" />
                      <div>
                        <h4 className="font-semibold text-red-900 dark:text-red-100">
                          {returnedResults.length} result{returnedResults.length > 1 ? 's' : ''} returned for correction
                        </h4>
                        <p className="mt-1 text-sm text-red-800 dark:text-red-300">Review the returned results and resubmit them.</p>
                      </div>
                    </div>
                    <Button variant="primary" size="sm" onClick={() => go('/results-entry')} className="!rounded-xl !bg-red-700">Fix Results</Button>
                  </div>
                </Panel>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-4">
                <KpiCard label="My Courses" value={tutorCourses.length} icon="fa-solid fa-chalkboard-user" />
                <KpiCard label="Returned Results" value={returnedResults.length} icon="fa-solid fa-rotate-left" tone={returnedResults.length ? 'red' : 'green'} />
                <KpiCard label="Next Classes" value={upcomingClasses.length} icon="fa-solid fa-calendar-day" tone="amber" />
                <KpiCard label="Result Entry" value="Open" icon="fa-solid fa-pen-to-square" tone="indigo" footer={<button onClick={() => go('/results-entry')} className="font-semibold underline">Enter results</button>} />
              </div>
            </>
          ) : (
            <>
              {unassignedCount > 0 && (
                <Panel className="mb-6 border-amber-200 bg-amber-50 p-5 dark:border-amber-800 dark:bg-amber-900/20">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex gap-4">
                      <IconBubble icon="fa-solid fa-user-xmark" tone="amber" />
                      <div>
                        <h4 className="font-semibold text-amber-900 dark:text-amber-100">Staffing gaps detected</h4>
                        <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">
                          {unassignedCount} mounted course{unassignedCount === 1 ? '' : 's'} need lecturer assignment for the current session.
                        </p>
                      </div>
                    </div>
                    <Button variant="primary" size="sm" onClick={() => go('/course-manager')} className="!rounded-xl !bg-[#004f45]">Fix Assignments</Button>
                  </div>
                </Panel>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-4">
                <KpiCard label="Students" value={metrics.totalStudents > 0 ? String(metrics.totalStudents) : '--'} icon="fa-solid fa-graduation-cap" />
                <KpiCard label="Courses" value={metrics.totalCourses > 0 ? String(metrics.totalCourses) : '--'} icon="fa-solid fa-chalkboard-user" tone="indigo" />
                <KpiCard label="Approvals" value={resultApprovalsCount} icon="fa-solid fa-user-group" tone={resultApprovalsCount ? 'amber' : 'green'} footer={`${serviceRequestCount} service request${serviceRequestCount === 1 ? '' : 's'}`} />
                <KpiCard label="System Health" value={healthLabel} icon="fa-solid fa-heart-pulse" tone={connectionStatus.api === 'OFFLINE' ? 'red' : 'green'} footer={connectionStatus.apiLatency ? `${connectionStatus.apiLatency}ms API latency` : 'Backend status'} />
              </div>
            </>
          )}
        </section>

        <section className="grid grid-cols-1 gap-4 2xl:grid-cols-3">
          <Panel className="p-5 2xl:col-span-2">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-xl font-semibold text-[#004f45] dark:text-teal-100">
                <i className="fa-solid fa-calendar-day mr-2 text-[#004f45]" />
                {isStudent ? 'Upcoming Classes' : 'Teaching Schedule'}
              </h3>
              <span className="rounded-full bg-[#e0f2f1] px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-[#004f45]">
                {nextClassLabel}
              </span>
            </div>
            <div className="space-y-3">
              {upcomingClasses.map((item, index) => (
                <button key={item.id} onClick={() => go('/timetable')} className={`flex w-full items-center rounded-2xl border p-3.5 text-left transition hover:-translate-y-0.5 ${index === 0 ? 'border-[#84d5c5] bg-[#e0f2f1]' : 'border-[#bec9c5]/60 bg-white dark:bg-slate-900'}`}>
                  <div className={`flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl text-xs font-bold ${index === 0 ? 'bg-[#004f45] text-white' : 'bg-[#f1f8f7] text-[#004f45]'}`}>
                    <span>{item.startTime}</span>
                  </div>
                  <div className="ml-4 min-w-0 flex-1">
                    <h4 className="truncate text-sm font-bold text-[#1b1c1c] dark:text-white">{item.courseCode}</h4>
                    <p className="truncate text-xs text-[#3e4946] dark:text-slate-400">{item.courseTitle}</p>
                  </div>
                  <span className="rounded-lg bg-[#f5f3f3] px-2 py-1 font-mono text-[10px] text-[#3e4946] dark:bg-slate-800 dark:text-slate-300">{item.venue}</span>
                </button>
              ))}
              {upcomingClasses.length === 0 && (
                <div className="py-12 text-center">
                  <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#f1f8f7]">
                    <i className="fa-regular fa-calendar-xmark text-2xl text-[#6e7976]" />
                  </div>
                  <p className="text-sm text-[#3e4946] dark:text-slate-400">No classes scheduled</p>
                </div>
              )}
            </div>
          </Panel>

          <Panel className="p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-xl font-semibold text-[#004f45] dark:text-teal-100">Notices</h3>
              <button onClick={() => go('/announcements')} className="text-sm font-semibold text-[#004f45]">View all</button>
            </div>
            <div className="space-y-4">
              {notices.slice(0, 4).map(notice => {
                const color = notice.priority === AnnouncementPriority.URGENT ? 'bg-red-600' : notice.priority === AnnouncementPriority.HIGH ? 'bg-amber-600' : 'bg-[#00695c]';
                return (
                  <button key={notice.id} onClick={() => go('/announcements')} className="group flex w-full gap-4 text-left">
                    <span className={`mt-1 h-14 w-1.5 rounded-full ${color}`} />
                    <span className="min-w-0">
                      <span className="block font-semibold text-[#004f45] group-hover:underline dark:text-teal-100">{notice.title}</span>
                      <span className="mt-1 line-clamp-2 block text-sm text-[#3e4946] dark:text-slate-400">{notice.content}</span>
                    </span>
                  </button>
                );
              })}
              {notices.length === 0 && (
                <p className="rounded-2xl bg-[#f1f8f7] p-5 text-sm text-[#3e4946] dark:bg-slate-800 dark:text-slate-400">No announcements yet.</p>
              )}
            </div>
          </Panel>
        </section>

        {isStudent && (
          <Panel className="mt-4 p-5">
            <div className="grid gap-4 lg:grid-cols-[1fr_190px] lg:items-center">
              <div>
                <h3 className="text-xl font-semibold text-[#004f45] dark:text-teal-100">Academic Progress</h3>
                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-2xl bg-[#e0f2f1] p-4">
                    <p className="text-sm font-semibold text-[#004f45]">GPA Progress</p>
                    <p className="mt-1 text-2xl font-semibold text-[#004f45]">{metrics.gpa}/4.00</p>
                  </div>
                  <div className="rounded-2xl bg-amber-50 p-4">
                    <p className="text-sm font-semibold text-amber-900">Credits</p>
                    <p className="mt-1 text-2xl font-semibold text-amber-900">{metrics.creditsEarned}/120</p>
                  </div>
                </div>
              </div>
              <div className="mx-auto">
                <ProgressRing value={creditProgress} size={160} strokeWidth={12} color="#004f45" label={`${Math.round(creditProgress)}%`} sublabel="Completed" />
              </div>
            </div>
          </Panel>
        )}

        {isTutor && tutorCourses.length > 0 && (
          <Panel className="mt-4 p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-xl font-semibold text-[#004f45] dark:text-teal-100">Assigned Courses</h3>
              <button onClick={() => go('/results-entry')} className="text-sm font-semibold text-[#004f45]">Enter results</button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {tutorCourses.map(course => (
                <button key={course.id} onClick={() => go('/results-entry')} className="flex items-center gap-3 rounded-2xl border border-[#bec9c5]/50 bg-[#f7fbfa] p-3 text-left dark:border-slate-700 dark:bg-slate-800">
                  <IconBubble icon={course.type === 'CLINICAL' ? 'fa-solid fa-stethoscope' : 'fa-solid fa-book-open'} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-[#1b1c1c] dark:text-white">{course.course.code}</span>
                    <span className="block truncate text-xs text-[#3e4946] dark:text-slate-400">{course.course.title}</span>
                  </span>
                </button>
              ))}
            </div>
          </Panel>
        )}

        {(isAdmin || isHOD || isPrincipal) && (
          <div className="mt-4 space-y-4">
            {(isAdmin || isHOD) ? (
              <StudentAnalyticsSummary />
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <div className="lg:col-span-2"><StudentLevelWidget /></div>
                <GenderDemographicsWidget />
              </div>
            )}
            <ExamResultsWidget />
            {(isAdmin || isHOD) && <EarlyWarningWidget />}
            {(isAdmin || isHOD) && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <SystemHealth />
                <PassRateTrendWidget />
                <RevenueWidget />
                <RegistrationStatsWidget />
              </div>
            )}
          </div>
        )}
          </div>

      <aside className="w-full shrink-0 space-y-4 rounded-[24px] border border-[#bec9c5]/50 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="flex items-center justify-between gap-4">
          <button className="h-12 w-12 rounded-2xl bg-[#efeded] text-[#004f45] dark:bg-slate-800" aria-label="Messages">
            <i className="fa-regular fa-envelope" />
          </button>
          <button className="relative h-12 w-12 rounded-2xl bg-[#efeded] text-[#004f45] dark:bg-slate-800" aria-label="Notifications" onClick={() => go('/announcements')}>
            <i className="fa-regular fa-bell" />
            {notices.length > 0 && <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-red-600" />}
          </button>
          <button onClick={() => go('/profile')} className="ml-auto flex items-center gap-3 text-right">
            <span>
              <span className="block text-base font-semibold text-[#1b1c1c] dark:text-white">{user.name}</span>
              <span className="block text-sm text-[#3e4946] dark:text-slate-400">{isStudent ? `${studentLevel} ${studentProgramme}` : displayRole}</span>
            </span>
            <InitialsAvatar src={user?.avatarUrl} name={user?.name} className="h-14 w-14 rounded-full object-cover ring-2 ring-[#00695c]" />
          </button>
        </div>

        <Panel className="p-4"><MiniCalendar /></Panel>

        <Panel className="p-4">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-xl font-semibold text-[#004f45] dark:text-teal-100">My Today</h3>
            <span className="rounded-full bg-[#e0f2f1] px-3 py-1 text-xs font-semibold text-[#004f45]">{nextClassLabel}</span>
          </div>
          <div className="space-y-3">
            {todayItems.map(item => (
              <button
                key={item.id}
                onClick={() => go(item.path)}
                className={`w-full rounded-2xl border p-3.5 text-left transition hover:-translate-y-0.5 ${
                  item.tone === 'amber'
                    ? 'border-amber-200 bg-amber-50 text-amber-950'
                    : 'border-[#bec9c5]/50 bg-[#f7fbfa] text-[#1b1c1c] dark:bg-slate-800 dark:text-slate-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-[#004f45] dark:text-teal-100">{item.time}</p>
                  <span className="rounded-full bg-white/70 px-2 py-1 text-[10px] font-semibold uppercase text-[#3e4946]">{item.badge}</span>
                </div>
                <p className="mt-2 font-semibold">{item.title}</p>
                <p className="mt-1 text-sm text-[#3e4946] dark:text-slate-400">{item.detail}</p>
              </button>
            ))}
            {todayItems.length === 0 && (
              <div className="rounded-2xl border border-dashed border-[#bec9c5] p-5 text-center text-sm text-[#3e4946] dark:text-slate-400">
                No classes or exams scheduled.
              </div>
            )}
          </div>
        </Panel>
      </aside>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;

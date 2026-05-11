
import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole, CourseOffering, Announcement, AnnouncementPriority, AcademicResult, ResultStatus, ClassSchedule, ExamSlot } from '../types';
import StatCard from '../components/StatCard';
import ActiveSessionBanner from '../components/ActiveSessionBanner';
import { Button, Card, ProgressRing } from '../components/ui';
import {
    fetchStudentResults,
    fetchAnnouncements,
    fetchStudentRegisteredCourseIds,
    fetchSchedulesForCourses,
    fetchPendingResults,
    fetchFullSchedule,
    fetchAcademicConfig,
    fetchMountedCourses,
    fetchReturnedResultsForTutor,
    fetchStudents,
    getStudentExamTimetable,
    subscribeToAllRequests,
    fetchSessionConfig,
    fetchActiveCoursesForEntry,
    fetchAssessmentConfig,
    fetchStudentAssessments,
} from '../services/dataService';
import { checkBackendHealth } from '../services/apiService';
import { useNavigate } from 'react-router-dom';
import { useFeatures } from '../context/FeatureContext';
import RegistrationProgressWidget from '../components/RegistrationProgressWidget';
import RegistrationStatus from '../components/dashboard/RegistrationStatus';
import SystemHealth from '../components/SystemHealth';
import EarlyWarningWidget from '../components/dashboard/EarlyWarningWidget';
import PassRateTrendWidget from '../components/dashboard/PassRateTrendWidget';
import RevenueWidget from '../components/dashboard/RevenueWidget';
import RegistrationStatsWidget from '../components/dashboard/RegistrationStatsWidget';
import RecentActivityWidget from '../components/dashboard/RecentActivityWidget';
import GenderDemographicsWidget from '../components/dashboard/GenderDemographicsWidget';
import StudentLevelWidget from '../components/dashboard/StudentLevelWidget';
import ExamResultsWidget from '../components/dashboard/ExamResultsWidget';

const Dashboard: React.FC = () => {
  const { user } = useAuth();
  const { flags: featureFlags } = useFeatures();
  const navigate = useNavigate();
  const [upcomingClasses, setUpcomingClasses] = useState<ClassSchedule[]>([]);
  const [nextClassLabel, setNextClassLabel] = useState<string>('Upcoming');
  const [notices, setNotices] = useState<Announcement[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<any[]>([]);
  const [academicConfig, setAcademicConfig] = useState<any>(null);
  const [sessionConfig, setSessionConfig] = useState<any>(null);
  const [isRegistered, setIsRegistered] = useState<boolean>(false);
  const [unassignedCount, setUnassignedCount] = useState<number>(0);
  const [returnedResults, setReturnedResults] = useState<AcademicResult[]>([]);
  const [upcomingExams, setUpcomingExams] = useState<ExamSlot[]>([]);
  const [tutorCourses, setTutorCourses] = useState<CourseOffering[]>([]);
  
  // Connectivity State
  const [connectionStatus, setConnectionStatus] = useState<{
      db: 'CHECKING' | 'ONLINE' | 'OFFLINE',
      api: 'CHECKING' | 'ONLINE' | 'OFFLINE',
      ai: 'CHECKING' | 'ONLINE' | 'OFFLINE',
      apiLatency?: number
  }>({
      db: 'CHECKING',
      api: 'CHECKING',
      ai: 'CHECKING'
  });

  // Metrics State
  const [metrics, setMetrics] = useState({
      gpa: '0.00',
      attendance: '--',
      feeBalance: 0,
      creditsEarned: 0,
      pendingGrading: 0,
      totalStudents: 0
  });

  const isAdmin = user?.role === UserRole.ADMIN;
  const isHOD = user?.role === UserRole.HOD;
  const isTutor = user?.role === UserRole.TUTOR;
  const isStudent = user?.role === UserRole.STUDENT;

  // Evaluation gate state
  const [pendingEvalCount, setPendingEvalCount] = useState(0);
  const [evalGateActive, setEvalGateActive] = useState(false);

  // Helper to convert day name to number (0=Sunday)
  const getDayNumber = (day: string) => {
      const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      return days.indexOf(day);
  };

  const getDayName = (num: number) => {
      const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      return days[num];
  };

  // Connectivity Test
  const runDiagnostics = async () => {
    setConnectionStatus(prev => ({ ...prev, db: 'CHECKING', api: 'CHECKING', ai: 'CHECKING' }));

    const apiHealth = await checkBackendHealth();
    
    let dbStatus: 'ONLINE' | 'OFFLINE' = 'OFFLINE';
    try {
        await fetchAnnouncements(); 
        dbStatus = 'ONLINE';
    } catch (e) { dbStatus = 'OFFLINE'; }

    // AI is now server-side via Cloud Function — always report ONLINE at the client
    const aiStatus: 'ONLINE' | 'OFFLINE' = 'ONLINE';

    setConnectionStatus({
        api: apiHealth.status,
        apiLatency: apiHealth.latency,
        db: dbStatus,
        ai: aiStatus
      });
  };

  // Load Dynamic Data
  useEffect(() => {
    if (!user) return;
    
    if (user.role === UserRole.ADMIN) {
        runDiagnostics();
    }

    const loadConfigs = async () => {
        try {
            const config = await fetchAcademicConfig();
            setAcademicConfig(config);

            if (!config) return;

            // Fetch session specific config for the master session
            const sConf = await fetchSessionConfig(config.academicYear, config.semester);
            setSessionConfig(sConf);

            if (user.role === UserRole.ADMIN || user.role === UserRole.HOD) {
                const [mountedData, students] = await Promise.all([
                    fetchMountedCourses(),
                    fetchStudents(),
                ]);
                const activeUnassigned = mountedData.raw.filter(m =>
                    m.academicYear === config.academicYear &&
                    m.semester === config.semester &&
                    !m.tutorId
                ).length;
                setUnassignedCount(activeUnassigned);

                const avgAbsent = students.reduce((s: number, st: any) => s + (st.attendanceDaysMissed || 0), 0) / (students.length || 1);
                const attendancePct = Math.max(0, Math.round(100 - (avgAbsent / 30) * 100));
                setMetrics(prev => ({
                    ...prev,
                    totalStudents: students.length,
                    attendance: String(attendancePct),
                }));
            }
        } catch (e) {
            console.error("Failed to load configs", e);
        }
    };
    loadConfigs();

    let unsubscribeReg: () => void;

    const initScheduleMonitoring = async () => {
        if (user.role === UserRole.STUDENT) {
            try {
                const config = await fetchAcademicConfig();
                const regIds = await fetchStudentRegisteredCourseIds(user.id, config.academicYear, config.semester);
                const registered = regIds.length > 0;
                setIsRegistered(registered);

                let schedules: ClassSchedule[] = [];
                if (registered) {
                    try {
                        schedules = await fetchSchedulesForCourses(regIds);
                    } catch (e) { console.error(e); }
                }
                processScheduleQueue(schedules);

                // Load upcoming exams for student
                try {
                    const today = new Date().toISOString().slice(0, 10);
                    const exams = await getStudentExamTimetable(user.id);
                    const upcoming = exams
                        .filter(e => e.date >= today)
                        .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime))
                        .slice(0, 5);
                    setUpcomingExams(upcoming);
                } catch (e) { console.error('Exam timetable fetch failed:', e); }

                // Check for pending tutor evaluations — but only if the admin
                // feature flag is enabled. Otherwise skip entirely.
                try {
                    if (!featureFlags.student_lecturer_assessment) {
                        setEvalGateActive(false);
                        setPendingEvalCount(0);
                    } else {
                        const assessConfig = await fetchAssessmentConfig();
                        if (assessConfig?.isActive) {
                            setEvalGateActive(true);
                            const submitted = await fetchStudentAssessments(user.id);
                            const submittedCourseIds = new Set(submitted.map(a => a.courseId));
                            const pendingCount = regIds.filter(id => !submittedCourseIds.has(id)).length;
                            setPendingEvalCount(pendingCount);
                        } else {
                            setEvalGateActive(false);
                            setPendingEvalCount(0);
                        }
                    }
                } catch (e) { console.error('Evaluation check failed:', e); }
            } catch (e) {
                console.error("Failed to check registration status", e);
                processScheduleQueue([]);
            }
        } else {
            let schedules: ClassSchedule[] = [];
            try {
                if (user.role === UserRole.TUTOR) {
                    const allSch = await fetchFullSchedule();
                    schedules = allSch.filter(s => s.tutorId === user.id);
                } else {
                    schedules = await fetchFullSchedule();
                }
            } catch (e) { console.error(e); }
            processScheduleQueue(schedules);
        }
    };

    const processScheduleQueue = (schedules: ClassSchedule[]) => {
        const now = new Date();
        const currentDayNum = now.getDay();
        const currentHour = now.getHours();
        const currentMinute = now.getMinutes();
        const currentTimeVal = currentHour * 60 + currentMinute;

        const getMinutes = (timeStr: string) => {
            const [h, m] = timeStr.split(':').map(Number);
            return h * 60 + m;
        };

        let sortedQueue: ClassSchedule[] = [];
        let label = 'Today';

        const todaySchedules = schedules.filter(s => 
            getDayNumber(s.dayOfWeek) === currentDayNum && 
            getMinutes(s.startTime) > currentTimeVal
        ).sort((a, b) => getMinutes(a.startTime) - getMinutes(b.startTime));

        if (todaySchedules.length > 0) {
            sortedQueue = todaySchedules;
        } else {
            for (let i = 1; i <= 7; i++) {
                const nextDayNum = (currentDayNum + i) % 7;
                const nextDayName = getDayName(nextDayNum);
                
                const nextDaySchedules = schedules.filter(s => s.dayOfWeek === nextDayName)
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

    initScheduleMonitoring();

    const loadNotices = async () => {
        try {
            const data = await fetchAnnouncements();
            setNotices(data);
        } catch (error) {
            console.error("Failed to load notices on dashboard", error);
        }
    };
    loadNotices();

    if (user.role === UserRole.TUTOR) {
        const loadTutorData = async () => {
            try {
                const [returned, courses] = await Promise.all([
                    fetchReturnedResultsForTutor(user.id),
                    fetchActiveCoursesForEntry(UserRole.TUTOR, user.id),
                ]);
                setReturnedResults(returned);
                setTutorCourses(courses);
            } catch (e) {
                console.error("Failed to load tutor data", e);
            }
        };
        loadTutorData();
    }

    if (user.role === UserRole.STUDENT) {
        const calculateStudentMetrics = async () => {
            let myResults: AcademicResult[] = [];
            let activeCourses: CourseOffering[] = [];
            try {
                myResults = await fetchStudentResults(user.id);
            } catch (e) {
                console.error("Failed to fetch results from database", e);
            }
            try {
                activeCourses = await fetchActiveCoursesForEntry(user.role, user.id);
            } catch (e) {
                // Non-critical: credits will default to 3
            }

            const pointsMap: Record<string, number> = { 'A': 4.0, 'B+': 3.5, 'B': 3.0, 'C+': 2.5, 'C': 2.0, 'D+': 1.5, 'D': 1.0, 'E': 0.0, 'F': 0.0 };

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
                    if (r.grade !== 'F' && r.grade !== 'E') {
                        earned += credits;
                    }
                }
            });

            const calculatedGpa = totalCreditsAttempted > 0 ? (totalPoints / totalCreditsAttempted).toFixed(2) : '0.00';
            setMetrics(prev => ({
                ...prev,
                gpa: calculatedGpa,
                creditsEarned: earned
            }));
        };
        calculateStudentMetrics();
    }

    return () => {};
  }, [user, featureFlags.student_lecturer_assessment]);

  useEffect(() => {
    if (!user || user.role === UserRole.STUDENT) return;

    if (user.role !== UserRole.HOD && user.role !== UserRole.ADMIN) {
        setPendingApprovals([]);
        return;
    }

    let unsubscribeReqs: () => void;

    const loadApprovals = async () => {
        let resultsItems: any[] = [];
        try {
            const results = await fetchPendingResults();
            resultsItems = results.map(r => ({
                id: r.id,
                type: 'RESULT',
                title: 'Result Approval',
                subtitle: `${r.courseCode} - ${r.studentName}`,
                initial: r.studentName?.[0] || 'S',
                link: '/approvals'
            }));
        } catch (e) { console.error("Error loading pending results", e); }

        unsubscribeReqs = subscribeToAllRequests((reqs) => {
            const pendingReqs = reqs.filter(r => r.status === 'PENDING').map(r => ({
                id: r.id,
                type: 'REQUEST',
                title: `${r.type.replace('_', ' ')}`,
                subtitle: `${r.studentName || 'Student'} (${r.studentId})`,
                initial: (r.studentName?.[0] || 'S'),
                link: '/admin/requests'
            }));
            setPendingApprovals([...pendingReqs, ...resultsItems].slice(0, 6));
        });
    };

    loadApprovals();
    return () => { if (unsubscribeReqs) unsubscribeReqs(); }
  }, [user]);

  const getPriorityStyles = (priority: AnnouncementPriority) => {
      switch (priority) {
          case AnnouncementPriority.URGENT: return 'bg-red-50 dark:bg-red-900/10 border-red-500 text-red-700 dark:text-red-500';
          case AnnouncementPriority.HIGH: return 'bg-amber-50 dark:bg-amber-900/10 border-amber-500 text-amber-700 dark:text-amber-500';
          default: return 'bg-brand-50 dark:bg-brand-900/10 border-brand-500 text-brand-700 dark:text-brand-400';
      }
  };

  const getGreeting = () => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  };

  const firstName = useMemo(() => {
    const titles = ['Mr.','Mrs.','Ms.','Dr.','Prof.'];
    const parts = user?.name?.split(' ') ?? [];
    const first = parts[0] ?? 'User';
    return titles.includes(first) ? (parts[1] ?? first) : first;
  }, [user?.name]);

  const roleSubtitle: Record<string, string> = {
    [UserRole.ADMIN]: 'System Administrator',
    [UserRole.HOD]: 'Head of Department',
    [UserRole.TUTOR]: 'Tutor',
    [UserRole.STUDENT]: 'Student',
  };

  return (
    <div className="space-y-6">
      {/* P3 — active-session strip, visible to every role above the welcome card */}
      <ActiveSessionBanner />

      {/* Welcome Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-brand-600 to-brand-500 dark:from-brand-800 dark:to-brand-700 px-6 py-5 shadow-soft">
        {/* Decorative background circles */}
        <div className="absolute -top-6 -right-6 w-36 h-36 rounded-full bg-white/10 pointer-events-none" />
        <div className="absolute -bottom-8 -right-2 w-24 h-24 rounded-full bg-white/5 pointer-events-none" />
        <div className="relative flex items-center justify-between gap-4">
          <div>
            <p className="text-brand-200 text-xs font-semibold uppercase tracking-widest mb-1">{roleSubtitle[user?.role || ''] || 'User'}</p>
            <h1 className="text-xl lg:text-2xl font-extrabold text-white tracking-tight">
              {getGreeting()}, {firstName}
            </h1>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            {isStudent && (
              <>
                <Button variant="ghost" size="sm" icon="fa-solid fa-book-open" onClick={() => navigate('/courses')} className="!rounded-full !text-xs !bg-white/15 !text-white hover:!bg-white/25 !border-0">Courses</Button>
                <Button variant="ghost" size="sm" icon="fa-solid fa-chart-bar" onClick={() => navigate('/results')} className="!rounded-full !text-xs !bg-white/15 !text-white hover:!bg-white/25 !border-0">Results</Button>
              </>
            )}
            {isTutor && (
              <Button variant="ghost" size="sm" icon="fa-solid fa-pen-to-square" onClick={() => navigate('/results-entry')} className="!rounded-full !text-xs !bg-white/15 !text-white hover:!bg-white/25 !border-0">Enter Results</Button>
            )}
            {(isAdmin || isHOD) && (
              <>
                <Button variant="ghost" size="sm" icon="fa-solid fa-check-double" onClick={() => navigate('/approvals')} className="!rounded-full !text-xs !bg-white/15 !text-white hover:!bg-white/25 !border-0">Approvals</Button>
                <Button variant="ghost" size="sm" icon="fa-solid fa-address-book" onClick={() => navigate('/student-directory')} className="!rounded-full !text-xs !bg-white/15 !text-white hover:!bg-white/25 !border-0">Students</Button>
              </>
            )}
          </div>
        </div>
      </div>

      {(user?.role === UserRole.ADMIN || user?.role === UserRole.HOD) && (
        <div className="w-full">
          <SystemHealth />
        </div>
      )}
      
      {user?.role === UserRole.STUDENT ? (
          <>
            {academicConfig && sessionConfig && (
                <RegistrationStatus 
                    academicYear={academicConfig.academicYear}
                    semester={academicConfig.semester}
                    closeDate={sessionConfig.registrationCloseDate} 
                    isOpenManual={sessionConfig.isOpen} 
                    isRegistered={isRegistered}
                />
            )}
            {featureFlags.student_lecturer_assessment && evalGateActive && pendingEvalCount > 0 && (
                <Card className="border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 mb-6">
                    <div className="flex items-center gap-4">
                        <div className="w-12 h-12 rounded-full bg-amber-100 dark:bg-amber-900/50 flex items-center justify-center shrink-0">
                            <i className="fa-solid fa-clipboard-check text-xl text-amber-600 dark:text-amber-400" />
                        </div>
                        <div className="flex-1 min-w-0">
                            <h3 className="font-semibold text-amber-800 dark:text-amber-300">
                                You have {pendingEvalCount} pending tutor evaluation{pendingEvalCount > 1 ? 's' : ''}
                            </h3>
                            <p className="text-sm text-amber-700 dark:text-amber-400">
                                Complete all evaluations to unlock your academic results.
                            </p>
                        </div>
                        <Button variant="primary" size="sm" onClick={() => navigate('/results')}>
                            Complete Now
                        </Button>
                    </div>
                </Card>
            )}

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
                <StatCard title="Current GPA" value={metrics.gpa} icon="fa-solid fa-star" color="amber" />
                <StatCard title="Attendance" value={metrics.attendance === '--' ? '--' : `${metrics.attendance}%`} icon="fa-solid fa-calendar-check" color="green" />
                <StatCard title="Fee Balance" value={`GH₵${metrics.feeBalance.toLocaleString()}`} icon="fa-solid fa-file-invoice-dollar" color="purple" />
                <StatCard title="Credits Earned" value={`${metrics.creditsEarned}/120`} icon="fa-solid fa-graduation-cap" color="blue" />
            </div>

            {/* Progress Rings — semester & degree completion */}
            <Card className="p-5 mb-6">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-4">Academic Progress</p>
              <div className="flex items-center justify-around flex-wrap gap-4">
                <div className="flex flex-col items-center gap-1.5">
                  <ProgressRing
                    value={Math.min(100, (Number(metrics.gpa) / 4.0) * 100)}
                    size={72}
                    strokeWidth={7}
                    color="#f97316"
                    label={metrics.gpa}
                    sublabel="GPA"
                  />
                  <span className="text-[10px] text-slate-500 font-medium">GPA / 4.0</span>
                </div>
                <div className="flex flex-col items-center gap-1.5">
                  <ProgressRing
                    value={Math.min(100, (metrics.creditsEarned / 120) * 100)}
                    size={72}
                    strokeWidth={7}
                    color="#7c6cc4"
                    label={`${metrics.creditsEarned}`}
                    sublabel="/ 120"
                  />
                  <span className="text-[10px] text-slate-500 font-medium">Credits</span>
                </div>
                <div className="flex flex-col items-center gap-1.5">
                  <ProgressRing
                    value={metrics.attendance === '--' ? 0 : Number(metrics.attendance)}
                    size={72}
                    strokeWidth={7}
                    color="#10b981"
                    label={metrics.attendance === '--' ? '--' : `${metrics.attendance}%`}
                  />
                  <span className="text-[10px] text-slate-500 font-medium">Attendance</span>
                </div>
                <div className="flex flex-col items-center gap-1.5">
                  <ProgressRing
                    value={metrics.feeBalance === 0 ? 100 : 0}
                    size={72}
                    strokeWidth={7}
                    color={metrics.feeBalance === 0 ? '#10b981' : '#f97316'}
                    label={metrics.feeBalance === 0 ? '✓' : '!'}
                  />
                  <span className="text-[10px] text-slate-500 font-medium">Fees</span>
                </div>
              </div>
            </Card>

            {/* Upcoming Exams Widget */}
            {upcomingExams.length > 0 && (
                <Card className="p-5 mb-6">
                    <div className="flex items-center justify-between mb-4">
                        <h3 className="text-base font-bold text-slate-900 dark:text-white">
                            <i className="fa-solid fa-calendar-check text-brand-600 mr-2"></i>Upcoming Exams
                        </h3>
                        <a href="#/exam-timetable" className="text-xs text-brand-600 hover:underline font-medium">View all</a>
                    </div>
                    <div className="space-y-2">
                        {upcomingExams.map(exam => {
                            const daysUntil = Math.ceil((new Date(exam.date + 'T00:00:00').getTime() - new Date().setHours(0,0,0,0)) / 86400000);
                            const urgency = daysUntil <= 3 ? 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800' : daysUntil <= 7 ? 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800' : 'bg-slate-50 dark:bg-slate-900/40 border-slate-200 dark:border-slate-700';
                            const badge = daysUntil === 0 ? 'Today' : daysUntil === 1 ? 'Tomorrow' : `In ${daysUntil}d`;
                            const badgeColor = daysUntil <= 3 ? 'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-400' : daysUntil <= 7 ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300';
                            return (
                                <div key={exam.id} className={`flex items-center gap-3 p-3 rounded-lg border ${urgency}`}>
                                    <div className="shrink-0 text-center min-w-[44px]">
                                        <p className="text-xs font-bold text-brand-600">{exam.startTime}</p>
                                        <p className="text-[10px] text-slate-400">{new Date(exam.date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</p>
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="font-bold text-sm text-slate-900 dark:text-white truncate">{exam.courseCode} {exam.courseTitle && `— ${exam.courseTitle}`}</p>
                                        <p className="text-xs text-slate-500"><i className="fa-solid fa-location-dot mr-1"></i>{exam.venue}</p>
                                    </div>
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${badgeColor}`}>{badge}</span>
                                </div>
                            );
                        })}
                    </div>
                </Card>
            )}
          </>
      ) : (
          <>
            {/* Returned Results Alert — shown only to tutors who have results sent back */}
            {user?.role === UserRole.TUTOR && returnedResults.length > 0 && (
                <div className="bg-red-50 dark:bg-red-900/20 border-l-4 border-red-500 p-4 rounded-r-lg mb-6 animate-slide-up shadow-sm">
                    <div className="flex items-start justify-between gap-4">
                        <div className="flex items-start gap-4">
                            <div className="bg-red-100 dark:bg-red-900/50 p-2 rounded-full text-red-600 dark:text-red-400 shrink-0">
                                <i className="fa-solid fa-triangle-exclamation text-lg"></i>
                            </div>
                            <div>
                                <h4 className="font-bold text-red-900 dark:text-red-100">
                                    {returnedResults.length} Result{returnedResults.length > 1 ? 's' : ''} Returned for Correction
                                </h4>
                                <p className="text-sm text-red-800 dark:text-red-300 mt-1">
                                    The HOD has returned the following results. Please review the reasons and resubmit.
                                </p>
                                <ul className="mt-3 space-y-2">
                                    {returnedResults.map(r => (
                                        <li key={r.id} className="flex items-start gap-2 text-sm">
                                            <i className="fa-solid fa-circle-dot text-red-400 mt-1 shrink-0 text-[10px]"></i>
                                            <span>
                                                <span className="font-bold text-red-900 dark:text-red-100">{r.courseCode}</span>
                                                <span className="text-red-700 dark:text-red-300"> — {r.studentName}: </span>
                                                <span className="italic text-red-600 dark:text-red-400">"{r.returnReason}"</span>
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </div>
                        <button
                            onClick={() => navigate('/results-entry')}
                            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-black uppercase tracking-widest transition-all shadow-md whitespace-nowrap shrink-0"
                        >
                            Fix Results
                        </button>
                    </div>
                </div>
            )}

            {unassignedCount > 0 && (
                <div className="bg-amber-50 dark:bg-amber-900/20 border-l-4 border-amber-500 p-4 rounded-r-lg mb-6 flex items-start justify-between gap-4 animate-slide-up shadow-sm">
                    <div className="flex items-start gap-4">
                        <div className="bg-amber-100 dark:bg-amber-900/50 p-2 rounded-full text-amber-600 dark:text-amber-400 shrink-0">
                            <i className="fa-solid fa-user-xmark text-lg"></i>
                        </div>
                        <div>
                            <h4 className="font-bold text-amber-900 dark:text-amber-100">Staffing Gaps Detected</h4>
                            <p className="text-sm text-amber-800 dark:text-amber-300 mt-1">
                                There are <strong>{unassignedCount}</strong> mounted courses without an assigned lecturer for the current session.
                            </p>
                        </div>
                    </div>
                    <button 
                        onClick={() => navigate('/courses')}
                        className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-black uppercase tracking-widest transition-all shadow-md whitespace-nowrap"
                    >
                        Fix Assignments
                    </button>
                </div>
            )}
            {isTutor ? (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                    <StatCard title="My Courses" value={tutorCourses.length} icon="fa-solid fa-chalkboard-user" color="blue" />
                    <StatCard title="Pending Results" value={returnedResults.length} icon="fa-solid fa-pen-to-square" color="amber" />
                    <StatCard title="Next Classes" value={upcomingClasses.length} icon="fa-solid fa-calendar-day" color="green" />
                    <StatCard title="Approvals" value={pendingApprovals.length} icon="fa-solid fa-check-double" color="purple" />
                </div>

                {/* My Courses Widget */}
                {tutorCourses.length > 0 && (
                  <Card className="p-5 mb-6">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">
                        <i className="fa-solid fa-book text-brand-500 mr-2"></i>My Courses
                      </h3>
                      <button onClick={() => navigate('/results-entry')} className="text-[10px] text-brand-600 hover:underline font-bold uppercase tracking-wider">Enter Results</button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {tutorCourses.map(c => (
                        <div key={c.id} className="flex items-center gap-3 p-3 rounded-xl border border-slate-100 dark:border-slate-700 hover:border-brand-200 dark:hover:border-brand-700 transition-all hover:shadow-sm cursor-pointer" onClick={() => navigate('/results-entry', { state: { courseId: c.id } })}>
                          <div className="w-10 h-10 rounded-lg bg-brand-50 dark:bg-brand-900/30 flex items-center justify-center shrink-0">
                            <i className={`fa-solid ${c.type === 'CLINICAL' ? 'fa-stethoscope' : 'fa-book-open'} text-brand-600 dark:text-brand-400 text-sm`}></i>
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{c.course.code}</p>
                            <p className="text-xs text-slate-500 truncate">{c.course.title}</p>
                          </div>
                          <span className="text-[10px] font-bold uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-500 px-2 py-1 rounded-full shrink-0">{c.type || 'Core'}</span>
                        </div>
                      ))}
                    </div>
                  </Card>
                )}
              </>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                  <StatCard title="Students" value={metrics.totalStudents > 0 ? String(metrics.totalStudents) : '—'} icon="fa-solid fa-graduation-cap" color="purple" />
                  <StatCard title="Courses" value={upcomingClasses.length} icon="fa-solid fa-chalkboard-user" color="blue" />
                  <StatCard title="Approvals" value={pendingApprovals.length} icon="fa-solid fa-user-group" color="amber" />
                  <StatCard title="Attendance" value={metrics.totalStudents > 0 ? `${metrics.attendance}%` : '—'} icon="fa-solid fa-money-bill-wave" color="green" />
              </div>
            )}
          </>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Schedule Card */}
        <Card className="lg:col-span-2 p-6">
           <div className="flex justify-between items-center mb-5">
               <h3 className="text-lg font-black text-slate-900 dark:text-white">
                 <i className="fa-solid fa-calendar-day text-brand-500 mr-2"></i>
                 {user?.role === UserRole.STUDENT ? 'Upcoming Classes' : 'Teaching Schedule'}
               </h3>
               <span className="text-[10px] font-bold uppercase tracking-widest bg-brand-50 text-brand-600 px-3 py-1.5 rounded-full dark:bg-brand-900/30 dark:text-brand-300">
                   {nextClassLabel}
               </span>
           </div>
           <div className="space-y-3">
                {upcomingClasses.map((item, index) => (
                    <div key={item.id} className={`flex items-center p-3.5 rounded-2xl border transition-all hover:shadow-sm ${index === 0 ? 'bg-brand-50 border-brand-200 dark:bg-brand-900/10' : 'border-slate-100 dark:border-slate-700 hover:border-brand-200'}`}>
                        <div className={`w-12 h-12 rounded-xl flex flex-col items-center justify-center text-xs font-bold shrink-0 ${index === 0 ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'}`}>
                            <span>{item.startTime}</span>
                        </div>
                        <div className="ml-4 flex-1">
                            <h4 className="text-sm font-bold text-slate-900 dark:text-white">{item.courseCode}</h4>
                            <p className="text-xs text-slate-500">{item.courseTitle}</p>
                        </div>
                        <span className="text-[10px] text-slate-400 font-mono bg-slate-50 dark:bg-slate-800 px-2 py-1 rounded-lg">{item.venue}</span>
                    </div>
                ))}
                {upcomingClasses.length === 0 && (
                    <div className="text-center py-12">
                        <div className="w-16 h-16 bg-slate-100 dark:bg-slate-800 rounded-2xl flex items-center justify-center mx-auto mb-3">
                          <i className="fa-regular fa-calendar-xmark text-2xl text-slate-300"></i>
                        </div>
                        <p className="text-slate-400 text-sm">No classes scheduled</p>
                    </div>
                )}
           </div>
        </Card>

        {/* Right sidebar: Calendar + What's New */}
        <div className="space-y-6">
          {/* Mini Calendar Widget */}
          <div className="bg-white dark:bg-slate-800 rounded-3xl p-5 shadow-sm border border-slate-100 dark:border-slate-700 relative overflow-hidden">
            <div className="absolute -bottom-6 -right-6 w-28 h-28 bg-teal-50 dark:bg-teal-900/20 rounded-full" />
            <div className="relative z-10">
              <div className="flex items-center justify-between mb-4">
                <h4 className="font-black text-sm tracking-wide text-teal-600 dark:text-teal-400">
                  <i className="fa-solid fa-calendar mr-2"></i>
                  {new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                </h4>
              </div>
              <div className="grid grid-cols-7 gap-0.5 text-center text-[10px] font-bold mb-2">
                {['S','M','T','W','T','F','S'].map((d, i) => (
                  <span key={i} className="text-slate-400 dark:text-slate-500 py-1">{d}</span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-0.5 text-center">
                {(() => {
                  const now = new Date();
                  const firstDay = new Date(now.getFullYear(), now.getMonth(), 1).getDay();
                  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
                  const cells: React.ReactNode[] = [];
                  for (let i = 0; i < firstDay; i++) cells.push(<span key={`e${i}`} />);
                  for (let d = 1; d <= daysInMonth; d++) {
                    const isToday = d === now.getDate();
                    cells.push(
                      <span key={d} className={`w-8 h-8 flex items-center justify-center rounded-full text-[11px] transition-all ${isToday ? 'bg-teal-500 text-white font-black shadow-md shadow-teal-500/30 scale-110' : 'text-slate-600 dark:text-slate-300 hover:bg-teal-50 dark:hover:bg-teal-900/30 font-medium'}`}>
                        {d}
                      </span>
                    );
                  }
                  return cells;
                })()}
              </div>
            </div>
          </div>

          {/* What's New — Event-style notice cards */}
          <Card className="p-5">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                <i className="fa-solid fa-sparkles text-accent-500 mr-2"></i>What's New
              </h3>
              <button onClick={() => navigate('/announcements')} className="text-[10px] text-brand-600 hover:underline font-bold uppercase tracking-wider">View all</button>
            </div>
            <div className="space-y-4">
              {notices.slice(0, 4).map(notice => {
                const badgeConfig = notice.priority === AnnouncementPriority.URGENT
                  ? { bg: 'bg-red-500', label: 'Urgent' }
                  : notice.priority === AnnouncementPriority.HIGH
                  ? { bg: 'bg-amber-500', label: 'Important' }
                  : { bg: 'bg-brand-500', label: 'Notice' };
                return (
                  <div key={notice.id} className="group cursor-pointer pb-4 border-b border-slate-100 dark:border-slate-800 last:border-0 last:pb-0" onClick={() => navigate('/announcements')}>
                    <span className={`${badgeConfig.bg} text-white text-[9px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full inline-block mb-2`}>
                      {badgeConfig.label}
                    </span>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-brand-600 transition-colors line-clamp-1">{notice.title}</h4>
                    <p className="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">{notice.content}</p>
                    <p className="text-[10px] text-slate-400 mt-2 flex items-center gap-1">
                      <i className="fa-regular fa-clock"></i>
                      {notice.createdAt ? new Date(notice.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'Recent'}
                    </p>
                  </div>
                );
              })}
              {notices.length === 0 && (
                <div className="text-center py-8">
                  <div className="w-14 h-14 bg-slate-100 dark:bg-slate-800 rounded-2xl flex items-center justify-center mx-auto mb-3">
                    <i className="fa-regular fa-bell text-xl text-slate-300 dark:text-slate-600"></i>
                  </div>
                  <p className="text-sm text-slate-400">No announcements yet</p>
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* Student Demographics & Exam Results — Admin/HOD only */}
      {(isAdmin || isHOD) && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2"><StudentLevelWidget /></div>
          <GenderDemographicsWidget />
        </div>
      )}

      {/* Exam Results Chart — Admin/HOD only */}
      {(isAdmin || isHOD) && (
        <ExamResultsWidget />
      )}

      {/* Early Warning Widget — Admin/HOD only */}
      {(isAdmin || isHOD) && (
        <EarlyWarningWidget />
      )}

      {/* Analytics Widgets — Admin/HOD only */}
      {(isAdmin || isHOD) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="card-enter-1"><PassRateTrendWidget /></div>
          <div className="card-enter-2"><RevenueWidget /></div>
          <div className="card-enter-3"><RegistrationStatsWidget /></div>
          <div className="card-enter-4"><RecentActivityWidget /></div>
        </div>
      )}
    </div>
  );
};

export default Dashboard;

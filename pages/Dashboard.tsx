
import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole, CourseOffering, Announcement, AnnouncementPriority, AcademicResult, ResultStatus, ClassSchedule, ExamSlot } from '../types';
import { COURSE_CATALOG_MOCK } from '../services/mockData';
import StatCard from '../components/StatCard';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import {
    fetchStudentResults,
    fetchAnnouncements,
    fetchStudentRegisteredCourseIds,
    fetchSchedulesForCourses,
    fetchPendingResults,
    subscribeToAllRequests,
    fetchFullSchedule,
    fetchAcademicConfig,
    fetchSessionConfig,
    fetchMountedCourses,
    fetchReturnedResultsForTutor,
    fetchStudents,
    getStudentExamTimetable
} from '../services/firebaseService';
import { checkBackendHealth } from '../services/apiService';
import { useNavigate } from 'react-router-dom';
import RegistrationProgressWidget from '../components/RegistrationProgressWidget';
import RegistrationStatus from '../components/dashboard/RegistrationStatus';
import SystemHealth from '../components/SystemHealth';

const Dashboard: React.FC = () => {
  const { user } = useAuth();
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
      attendance: '100',
      feeBalance: 0,
      creditsEarned: 0,
      pendingGrading: 0,
      totalStudents: 0
  });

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
        const loadReturnedResults = async () => {
            try {
                const returned = await fetchReturnedResultsForTutor(user.id);
                setReturnedResults(returned);
            } catch (e) {
                console.error("Failed to load returned results", e);
            }
        };
        loadReturnedResults();
    }

    if (user.role === UserRole.STUDENT) {
        const calculateStudentMetrics = async () => {
            let myResults: AcademicResult[] = [];
            try {
                myResults = await fetchStudentResults(user.id);
            } catch (e) {
                console.error("Failed to fetch results from database", e);
            }

            const pointsMap: Record<string, number> = { 'A': 4.0, 'B+': 3.5, 'B': 3.0, 'C+': 2.5, 'C': 2.0, 'D+': 1.5, 'D': 1.0, 'E': 0.0, 'F': 0.0 };
            
            let totalPoints = 0;
            let totalCreditsAttempted = 0;
            let earned = 0;

            myResults.forEach(r => {
                if (r.status === ResultStatus.PUBLISHED || r.status === ResultStatus.APPROVED) {
                    const course = COURSE_CATALOG_MOCK.find(c => c.course.code === r.courseCode);
                    if (course) {
                        const credits = course.course.credits;
                        const gp = pointsMap[r.grade] || 0;
                        totalPoints += gp * credits;
                        totalCreditsAttempted += credits;
                        if (r.grade !== 'F' && r.grade !== 'E') {
                            earned += credits;
                        }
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
  }, [user]);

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
          default: return 'bg-blue-50 dark:bg-blue-900/10 border-blue-500 text-blue-700 dark:text-blue-500';
      }
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Welcome, {(() => { const titles = ['Mr.','Mrs.','Ms.','Dr.','Prof.']; const parts = user?.name?.split(' ') ?? []; const first = parts[0] ?? 'User'; return titles.includes(first) ? (parts[1] ?? first) : first; })()} 👋
            </h1>
            <p className="text-slate-500 dark:text-slate-400">System Dashboard Overview.</p>
        </div>
        {(user?.role === UserRole.ADMIN || user?.role === UserRole.HOD) && (
            <div className="hidden lg:block w-96">
                <SystemHealth />
            </div>
        )}
      </div>

      <div className="lg:hidden mb-4">
          {(user?.role === UserRole.ADMIN || user?.role === UserRole.HOD) && <SystemHealth />}
      </div>
      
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
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
                <StatCard title="Current GPA" value={metrics.gpa} icon="fa-solid fa-star" color="amber" />
                <StatCard title="Attendance" value={`${metrics.attendance}%`} icon="fa-solid fa-calendar-check" color="green" />
                <StatCard title="Fee Balance" value={`GH₵${metrics.feeBalance.toLocaleString()}`} icon="fa-solid fa-file-invoice-dollar" color="purple" />
                <StatCard title="Credits Earned" value={`${metrics.creditsEarned}/120`} icon="fa-solid fa-graduation-cap" color="blue" />
            </div>

            {/* Upcoming Exams Widget */}
            {upcomingExams.length > 0 && (
                <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-100 dark:border-slate-700 mb-6">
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
                </div>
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
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
                <StatCard title="My Courses" value={upcomingClasses.length} icon="fa-solid fa-book" color="blue" />
                <StatCard title="Staffing Gaps" value={unassignedCount} icon="fa-solid fa-user-slash" color="amber" />
                <StatCard title="Total Students" value={metrics.totalStudents > 0 ? String(metrics.totalStudents) : '—'} icon="fa-solid fa-users" color="purple" />
                <StatCard title="Avg Attendance" value={metrics.totalStudents > 0 ? `${metrics.attendance}%` : '—'} icon="fa-solid fa-clipboard-check" color="green" />
            </div>
          </>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white dark:bg-slate-800 rounded-xl p-6 shadow-sm border border-slate-100 dark:border-slate-700">
           <div className="flex justify-between items-center mb-4">
               <h3 className="text-lg font-bold text-slate-900 dark:text-white">{user?.role === UserRole.STUDENT ? 'Upcoming Classes' : 'Teaching Schedule'}</h3>
               <span className="text-xs font-bold uppercase tracking-wider bg-brand-100 text-brand-700 px-2 py-1 rounded dark:bg-brand-900/30 dark:text-brand-300">
                   {nextClassLabel}
               </span>
           </div>
           <div className="space-y-4">
                {upcomingClasses.map((item, index) => (
                    <div key={item.id} className={`flex items-center p-3 rounded-lg border ${index === 0 ? 'bg-brand-50 border-brand-200 dark:bg-brand-900/10' : 'border-slate-100 dark:border-slate-700'}`}>
                        <div className={`w-12 h-12 rounded-lg flex flex-col items-center justify-center text-xs font-bold shrink-0 ${index === 0 ? 'bg-brand-100 text-brand-700' : 'bg-slate-100 text-slate-500'}`}>
                            <span>{item.startTime}</span>
                        </div>
                        <div className="ml-4 flex-1">
                            <h4 className="text-sm font-bold text-slate-900 dark:text-white">{item.courseCode}</h4>
                            <p className="text-xs text-slate-500">{item.courseTitle}</p>
                        </div>
                        <span className="text-[10px] text-slate-400 font-mono">{item.venue}</span>
                    </div>
                ))}
                {upcomingClasses.length === 0 && <p className="text-center py-10 text-slate-400">No classes scheduled.</p>}
           </div>
        </div>
        
        <div className="bg-white dark:bg-slate-800 rounded-xl p-6 shadow-sm border border-slate-100 dark:border-slate-700">
          <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-4">Notices</h3>
          <div className="space-y-4">
            {notices.slice(0, 3).map(notice => (
                <div key={notice.id} className={`p-3 border-l-4 rounded-r ${getPriorityStyles(notice.priority)}`}>
                   <p className="text-xs font-bold uppercase truncate">{notice.title}</p>
                   <p className="text-sm line-clamp-2 mt-1">{notice.content}</p>
                </div>
            ))}
            {notices.length === 0 && <p className="text-sm text-slate-500 text-center py-2">No new notices.</p>}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;

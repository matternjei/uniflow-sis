import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  collection, doc, getDocs, getDoc, setDoc, addDoc, query, where, orderBy, serverTimestamp,
} from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { useAuth } from '../context/AuthContext';
import {
  fetchStudents, fetchGpaHistory, fetchStudentResults, fetchDepartments,
  fetchAcademicConfig, getStudentBill, getActiveHolds,
  placeHold, liftHold,
} from '../services/firebaseService';
import { queueEmail } from '../services/notificationService';
import {
  Student, AcademicStanding, UserRole, GpaSnapshot, AcademicResult,
  StudentBill, Hold, HoldType, HoldBlockedAction, Department, ResultStatus,
} from '../types';
import {
  PageHeader, DataTable, Badge, Card, Tabs, Button, Modal, Select,
  Textarea, Input, AnimatedNumber, ProgressBar, Timeline,
} from '../components/ui';
import type { TimelineEvent } from '../components/ui/Timeline';
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip as RechartsTooltip, ResponsiveContainer, Legend, PieChart, Pie, Cell,
} from 'recharts';

// ============================================================================
// TYPES
// ============================================================================

type RiskSeverity = 'critical' | 'warning' | 'watch';
type RiskCategory = 'academic' | 'attendance' | 'financial' | 'progression';
type InterventionType = 'counseling' | 'academic_advising' | 'financial_aid_referral' | 'parent_notification' | 'dept_head_referral' | 'other';

interface RiskFactor {
  category: RiskCategory;
  label: string;
  detail: string;
  icon: string;
}

interface AtRiskStudent {
  id: string;
  name: string;
  email?: string;
  studentId: string;
  programme?: string;
  department?: string;
  level: number;
  cgpa: number;
  gpa: number;
  attendancePct: number;
  attendanceDaysMissed: number;
  academicStanding: string;
  failedCoursesCount: number;
  outstandingBalance: number;
  totalFees: number;
  repeatCount: number;
  riskFactors: RiskFactor[];
  severity: RiskSeverity;
  riskScore: number; // 0-100
  lastInterventionDate?: string;
  activeHolds: Hold[];
}

interface Intervention {
  id: string;
  studentId: string;
  studentName: string;
  type: InterventionType;
  notes: string;
  date: string;
  recordedBy: string;
  recordedByName: string;
  createdAt: any;
}

interface RiskThresholds {
  cgpaCritical: number;
  cgpaWarning: number;
  attendanceCritical: number;
  attendanceWarning: number;
  financialCriticalPct: number;
  failedCoursesCritical: number;
}

const DEFAULT_THRESHOLDS: RiskThresholds = {
  cgpaCritical: 2.0,
  cgpaWarning: 2.5,
  attendanceCritical: 75,
  attendanceWarning: 80,
  financialCriticalPct: 50,
  failedCoursesCritical: 2,
};

const INTERVENTION_LABELS: Record<InterventionType, string> = {
  counseling: 'Counseling Session',
  academic_advising: 'Academic Advising',
  financial_aid_referral: 'Financial Aid Referral',
  parent_notification: 'Parent/Guardian Notification',
  dept_head_referral: 'Department Head Referral',
  other: 'Other',
};

const INTERVENTION_ICONS: Record<InterventionType, string> = {
  counseling: 'fa-solid fa-comments',
  academic_advising: 'fa-solid fa-chalkboard-teacher',
  financial_aid_referral: 'fa-solid fa-hand-holding-dollar',
  parent_notification: 'fa-solid fa-phone',
  dept_head_referral: 'fa-solid fa-user-tie',
  other: 'fa-solid fa-clipboard',
};

const SEVERITY_CONFIG: Record<RiskSeverity, { label: string; variant: 'danger' | 'warning' | 'info'; color: string; bgClass: string }> = {
  critical: { label: 'Critical', variant: 'danger', color: '#ef4444', bgClass: 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800/50' },
  warning: { label: 'Warning', variant: 'warning', color: '#f59e0b', bgClass: 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800/50' },
  watch: { label: 'Watch', variant: 'info', color: '#3b82f6', bgClass: 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800/50' },
};

const PIE_COLORS = ['#ef4444', '#f59e0b', '#3b82f6'];

// ============================================================================
// HELPER — compute risk for one student
// ============================================================================

function computeRisk(
  s: Student,
  bill: StudentBill | null,
  holds: Hold[],
  thresholds: RiskThresholds,
): AtRiskStudent | null {
  const factors: RiskFactor[] = [];
  let maxSeverity: RiskSeverity = 'watch';
  let riskScore = 0;

  const cgpa = s.cgpa ?? 0;
  const gpa = s.gpa ?? 0;
  const attendDays = s.attendanceDaysMissed ?? 0;
  const attendPct = Math.max(0, Math.round(100 - (attendDays / 30) * 100));
  const failed = s.failedCoursesCount ?? 0;
  const repeatCount = s.repeatCount ?? 0;

  const outstanding = bill?.outstandingAmount ?? 0;
  const totalFees = bill?.totalAmount ?? 0;
  const financialPct = totalFees > 0 ? (outstanding / totalFees) * 100 : 0;

  // Academic risk
  if (cgpa < thresholds.cgpaCritical) {
    factors.push({ category: 'academic', label: 'Low CGPA', detail: `CGPA ${cgpa.toFixed(2)} (below ${thresholds.cgpaCritical})`, icon: 'fa-solid fa-chart-line' });
    maxSeverity = 'critical';
    riskScore += 30;
  } else if (cgpa < thresholds.cgpaWarning && cgpa > 0) {
    factors.push({ category: 'academic', label: 'CGPA Warning', detail: `CGPA ${cgpa.toFixed(2)} (below ${thresholds.cgpaWarning})`, icon: 'fa-solid fa-chart-line' });
    if (maxSeverity === 'watch') maxSeverity = 'warning';
    riskScore += 15;
  }

  if (failed >= thresholds.failedCoursesCritical) {
    factors.push({ category: 'academic', label: `${failed} Failed Courses`, detail: `Failing ${failed} course(s)`, icon: 'fa-solid fa-xmark-circle' });
    if (failed >= 3) { maxSeverity = 'critical'; riskScore += 25; }
    else { if (maxSeverity === 'watch') maxSeverity = 'warning'; riskScore += 15; }
  }

  // Attendance risk
  if (attendPct < thresholds.attendanceCritical) {
    factors.push({ category: 'attendance', label: 'Low Attendance', detail: `${attendPct}% (below ${thresholds.attendanceCritical}%)`, icon: 'fa-solid fa-calendar-xmark' });
    maxSeverity = 'critical';
    riskScore += 25;
  } else if (attendPct < thresholds.attendanceWarning) {
    factors.push({ category: 'attendance', label: 'Attendance Warning', detail: `${attendPct}% (below ${thresholds.attendanceWarning}%)`, icon: 'fa-solid fa-calendar-xmark' });
    if (maxSeverity === 'watch') maxSeverity = 'warning';
    riskScore += 10;
  }

  // Financial risk
  if (financialPct > thresholds.financialCriticalPct) {
    factors.push({ category: 'financial', label: 'Financial Hold Risk', detail: `${financialPct.toFixed(0)}% outstanding (GHS ${outstanding.toFixed(2)})`, icon: 'fa-solid fa-coins' });
    if (financialPct > 75) { maxSeverity = 'critical'; riskScore += 20; }
    else { if (maxSeverity === 'watch') maxSeverity = 'warning'; riskScore += 10; }
  }

  // Finance holds
  const finHolds = holds.filter(h => h.type === 'FINANCE');
  if (finHolds.length > 0) {
    factors.push({ category: 'financial', label: 'Active Finance Hold', detail: finHolds[0].reason, icon: 'fa-solid fa-lock' });
    if (maxSeverity === 'watch') maxSeverity = 'warning';
    riskScore += 10;
  }

  // Progression risk
  if (s.academicStanding === AcademicStanding.PROBATION) {
    factors.push({ category: 'progression', label: 'Academic Probation', detail: 'Currently on academic probation', icon: 'fa-solid fa-triangle-exclamation' });
    maxSeverity = 'critical';
    riskScore += 25;
  }
  if (s.academicStanding === AcademicStanding.REPEAT) {
    factors.push({ category: 'progression', label: 'Repeat Year', detail: `Demoted to repeat (count: ${repeatCount})`, icon: 'fa-solid fa-rotate-left' });
    maxSeverity = 'critical';
    riskScore += 30;
  }
  if (s.academicStanding === AcademicStanding.BARRED_EXAM) {
    factors.push({ category: 'progression', label: 'Barred from Exam', detail: 'Attendance debarment', icon: 'fa-solid fa-ban' });
    maxSeverity = 'critical';
    riskScore += 20;
  }
  if (repeatCount >= 1) {
    factors.push({ category: 'progression', label: 'Prior Repeat', detail: `Has repeated ${repeatCount} time(s) — next repeat triggers withdrawal`, icon: 'fa-solid fa-arrow-rotate-left' });
    riskScore += 10;
  }

  if (factors.length === 0) return null;

  riskScore = Math.min(100, riskScore);

  return {
    id: s.id,
    name: s.name,
    email: s.email,
    studentId: s.studentId,
    programme: s.programme || s.program,
    department: s.department,
    level: s.level ?? 100,
    cgpa,
    gpa,
    attendancePct,
    attendanceDaysMissed: attendDays,
    academicStanding: s.academicStanding ?? AcademicStanding.GOOD_STANDING,
    failedCoursesCount: failed,
    outstandingBalance: outstanding,
    totalFees,
    repeatCount,
    riskFactors: factors,
    severity: maxSeverity,
    riskScore,
    activeHolds: holds,
  };
}

// ============================================================================
// MAIN COMPONENT
// ============================================================================

const EarlyWarning: React.FC = () => {
  const { user } = useAuth();

  // Role guard
  const canAccess = user?.role === UserRole.ADMIN || user?.role === UserRole.HOD;
  const isAdmin = user?.role === UserRole.ADMIN;

  // Data state
  const [students, setStudents] = useState<AtRiskStudent[]>([]);
  const [allStudentCount, setAllStudentCount] = useState(0);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Thresholds
  const [thresholds, setThresholds] = useState<RiskThresholds>(DEFAULT_THRESHOLDS);
  const [editThresholds, setEditThresholds] = useState<RiskThresholds>(DEFAULT_THRESHOLDS);
  const [showConfig, setShowConfig] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);

  // Filters
  const [activeTab, setActiveTab] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDept, setFilterDept] = useState('all');
  const [filterLevel, setFilterLevel] = useState('all');
  const [filterRiskType, setFilterRiskType] = useState<RiskCategory | 'all'>('all');

  // Detail panel
  const [selectedStudent, setSelectedStudent] = useState<AtRiskStudent | null>(null);
  const [studentGpaHistory, setStudentGpaHistory] = useState<GpaSnapshot[]>([]);
  const [studentResults, setStudentResults] = useState<AcademicResult[]>([]);
  const [interventions, setInterventions] = useState<Intervention[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Intervention modal
  const [showInterventionModal, setShowInterventionModal] = useState(false);
  const [interventionType, setInterventionType] = useState<InterventionType>('counseling');
  const [interventionNotes, setInterventionNotes] = useState('');
  const [savingIntervention, setSavingIntervention] = useState(false);

  // Alert notification modal
  const [showAlertModal, setShowAlertModal] = useState(false);
  const [alertSubject, setAlertSubject] = useState('');
  const [alertMessage, setAlertMessage] = useState('');
  const [sendingAlert, setSendingAlert] = useState(false);

  // Hold modal
  const [showHoldModal, setShowHoldModal] = useState(false);
  const [holdReason, setHoldReason] = useState('');
  const [savingHold, setSavingHold] = useState(false);

  // ============================================================================
  // LOAD THRESHOLDS
  // ============================================================================

  const loadThresholds = useCallback(async () => {
    try {
      const snap = await getDoc(doc(db, 'system_settings', 'early_warning_config'));
      if (snap.exists()) {
        const data = snap.data() as Partial<RiskThresholds>;
        const merged = { ...DEFAULT_THRESHOLDS, ...data };
        setThresholds(merged);
        setEditThresholds(merged);
      }
    } catch {
      // Use defaults silently
    }
  }, []);

  // ============================================================================
  // LOAD ALL DATA
  // ============================================================================

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [allStudents, depts, config] = await Promise.all([
        fetchStudents(),
        fetchDepartments(),
        fetchAcademicConfig(),
      ]);

      setDepartments(depts);
      setAllStudentCount(allStudents.length);

      const academicYear = (config as any)?.academicYear || '2024/2025';
      const semester = (config as any)?.semester || '1';
      const semesterId = `${academicYear.replace('/', '_')}_${semester}`;

      // Batch fetch bills and holds for all students
      const billPromises = allStudents.map(s => getStudentBill(s.id, semesterId).catch(() => null));
      const holdPromises = allStudents.map(s => getActiveHolds(s.id).catch(() => []));
      const [bills, holdsArr] = await Promise.all([
        Promise.all(billPromises),
        Promise.all(holdPromises),
      ]);

      const flagged: AtRiskStudent[] = [];
      allStudents.forEach((s, i) => {
        const risk = computeRisk(s, bills[i], holdsArr[i], thresholds);
        if (risk) flagged.push(risk);
      });

      // Sort by risk score descending
      flagged.sort((a, b) => b.riskScore - a.riskScore);

      setStudents(flagged);
    } catch (e) {
      console.error('Failed to load early warning data:', e);
      setError('Failed to load data. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [thresholds]);

  useEffect(() => {
    loadThresholds();
  }, [loadThresholds]);

  useEffect(() => {
    if (canAccess) loadData();
  }, [canAccess, loadData]);

  // ============================================================================
  // LOAD STUDENT DETAIL
  // ============================================================================

  const openStudentDetail = useCallback(async (student: AtRiskStudent) => {
    setSelectedStudent(student);
    setLoadingDetail(true);
    try {
      const [gpaHistory, results, interventionSnap] = await Promise.all([
        fetchGpaHistory(student.id),
        fetchStudentResults(student.id),
        getDocs(query(
          collection(db, 'early_warning_interventions'),
          where('studentId', '==', student.id),
          orderBy('createdAt', 'desc'),
        )).catch(() => ({ docs: [] })),
      ]);
      setStudentGpaHistory(gpaHistory);
      setStudentResults(results);
      setInterventions(
        (interventionSnap as any).docs.map((d: any) => ({ id: d.id, ...d.data() } as Intervention))
      );
    } catch (e) {
      console.error('Failed to load student detail:', e);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  // ============================================================================
  // INTERVENTIONS
  // ============================================================================

  const saveIntervention = async () => {
    if (!selectedStudent || !user || !interventionNotes.trim()) return;
    setSavingIntervention(true);
    try {
      await addDoc(collection(db, 'early_warning_interventions'), {
        studentId: selectedStudent.id,
        studentName: selectedStudent.name,
        type: interventionType,
        notes: interventionNotes.trim(),
        date: new Date().toISOString().split('T')[0],
        recordedBy: user.id,
        recordedByName: user.name,
        createdAt: serverTimestamp(),
      });
      // Refresh interventions
      const snap = await getDocs(query(
        collection(db, 'early_warning_interventions'),
        where('studentId', '==', selectedStudent.id),
        orderBy('createdAt', 'desc'),
      ));
      setInterventions(snap.docs.map(d => ({ id: d.id, ...d.data() } as Intervention)));
      setShowInterventionModal(false);
      setInterventionNotes('');
      setInterventionType('counseling');
    } catch (e) {
      console.error('Failed to save intervention:', e);
    } finally {
      setSavingIntervention(false);
    }
  };

  // ============================================================================
  // SEND ALERT EMAIL
  // ============================================================================

  const sendAlert = async () => {
    if (!selectedStudent || !alertSubject.trim() || !alertMessage.trim()) return;
    setSendingAlert(true);
    try {
      const email = selectedStudent.email || '';
      if (email) {
        await queueEmail(
          email,
          alertSubject.trim(),
          `<p>Dear ${selectedStudent.name},</p>${alertMessage.trim().split('\n').map(l => `<p>${l}</p>`).join('')}<p>Regards,<br/>UniFlow Academic Office</p>`,
        );
      }
      // Log as intervention too
      await addDoc(collection(db, 'early_warning_interventions'), {
        studentId: selectedStudent.id,
        studentName: selectedStudent.name,
        type: 'other' as InterventionType,
        notes: `Alert email sent: "${alertSubject.trim()}"`,
        date: new Date().toISOString().split('T')[0],
        recordedBy: user?.id || '',
        recordedByName: user?.name || '',
        createdAt: serverTimestamp(),
      });
      setShowAlertModal(false);
      setAlertSubject('');
      setAlertMessage('');
      // Refresh interventions
      if (selectedStudent) {
        const snap = await getDocs(query(
          collection(db, 'early_warning_interventions'),
          where('studentId', '==', selectedStudent.id),
          orderBy('createdAt', 'desc'),
        ));
        setInterventions(snap.docs.map(d => ({ id: d.id, ...d.data() } as Intervention)));
      }
    } catch (e) {
      console.error('Failed to send alert:', e);
    } finally {
      setSendingAlert(false);
    }
  };

  // ============================================================================
  // PLACE / REMOVE HOLD
  // ============================================================================

  const handlePlaceHold = async () => {
    if (!selectedStudent || !user || !holdReason.trim()) return;
    setSavingHold(true);
    try {
      await placeHold(
        selectedStudent.id,
        'ACADEMIC' as HoldType,
        holdReason.trim(),
        ['REGISTRATION', 'RESULT'] as HoldBlockedAction[],
        user.id,
        user.name,
        selectedStudent.name,
      );
      // Log as intervention
      await addDoc(collection(db, 'early_warning_interventions'), {
        studentId: selectedStudent.id,
        studentName: selectedStudent.name,
        type: 'other' as InterventionType,
        notes: `Academic hold placed: "${holdReason.trim()}"`,
        date: new Date().toISOString().split('T')[0],
        recordedBy: user.id,
        recordedByName: user.name,
        createdAt: serverTimestamp(),
      });
      // Refresh holds
      const holds = await getActiveHolds(selectedStudent.id);
      setSelectedStudent({ ...selectedStudent, activeHolds: holds });
      setShowHoldModal(false);
      setHoldReason('');
      // Refresh interventions
      const snap = await getDocs(query(
        collection(db, 'early_warning_interventions'),
        where('studentId', '==', selectedStudent.id),
        orderBy('createdAt', 'desc'),
      ));
      setInterventions(snap.docs.map(d => ({ id: d.id, ...d.data() } as Intervention)));
    } catch (e) {
      console.error('Failed to place hold:', e);
    } finally {
      setSavingHold(false);
    }
  };

  const handleLiftHold = async (holdId: string) => {
    if (!selectedStudent || !user) return;
    try {
      await liftHold(holdId, user.id, user.name);
      const holds = await getActiveHolds(selectedStudent.id);
      setSelectedStudent({ ...selectedStudent, activeHolds: holds });
    } catch (e) {
      console.error('Failed to lift hold:', e);
    }
  };

  // ============================================================================
  // SAVE THRESHOLDS (admin only)
  // ============================================================================

  const saveThresholds = async () => {
    setSavingConfig(true);
    try {
      await setDoc(doc(db, 'system_settings', 'early_warning_config'), editThresholds, { merge: true });
      setThresholds(editThresholds);
      setShowConfig(false);
    } catch (e) {
      console.error('Failed to save thresholds:', e);
    } finally {
      setSavingConfig(false);
    }
  };

  // ============================================================================
  // FILTERED & DERIVED DATA
  // ============================================================================

  const filtered = useMemo(() => {
    let list = students;

    // Severity tab
    if (activeTab === 'critical') list = list.filter(s => s.severity === 'critical');
    else if (activeTab === 'warning') list = list.filter(s => s.severity === 'warning');
    else if (activeTab === 'watch') list = list.filter(s => s.severity === 'watch');

    // Search
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(s =>
        s.name.toLowerCase().includes(q) ||
        s.studentId.toLowerCase().includes(q) ||
        (s.programme || '').toLowerCase().includes(q)
      );
    }

    // Filters
    if (filterDept !== 'all') list = list.filter(s => s.department === filterDept);
    if (filterLevel !== 'all') list = list.filter(s => s.level === Number(filterLevel));
    if (filterRiskType !== 'all') list = list.filter(s => s.riskFactors.some(f => f.category === filterRiskType));

    return list;
  }, [students, activeTab, searchQuery, filterDept, filterLevel, filterRiskType]);

  const criticalCount = students.filter(s => s.severity === 'critical').length;
  const warningCount = students.filter(s => s.severity === 'warning').length;
  const watchCount = students.filter(s => s.severity === 'watch').length;
  const academicCount = students.filter(s => s.riskFactors.some(f => f.category === 'academic')).length;
  const attendanceCount = students.filter(s => s.riskFactors.some(f => f.category === 'attendance')).length;
  const financialCount = students.filter(s => s.riskFactors.some(f => f.category === 'financial')).length;
  const progressionCount = students.filter(s => s.riskFactors.some(f => f.category === 'progression')).length;

  // Pie chart data
  const severityPieData = [
    { name: 'Critical', value: criticalCount },
    { name: 'Warning', value: warningCount },
    { name: 'Watch', value: watchCount },
  ].filter(d => d.value > 0);

  // Category bar chart data
  const categoryBarData = [
    { name: 'Academic', count: academicCount, fill: '#ef4444' },
    { name: 'Attendance', count: attendanceCount, fill: '#f59e0b' },
    { name: 'Financial', count: financialCount, fill: '#8b5cf6' },
    { name: 'Progression', count: progressionCount, fill: '#3b82f6' },
  ];

  // GPA chart data for selected student
  const gpaChartData = useMemo(() => {
    return studentGpaHistory
      .sort((a, b) => a.semesterId.localeCompare(b.semesterId))
      .map(g => ({
        semester: `${g.academicYear} S${g.semester}`,
        semesterGpa: g.semesterGpa,
        cgpa: g.cgpa,
      }));
  }, [studentGpaHistory]);

  // Course performance for selected student
  const coursePerformance = useMemo(() => {
    return studentResults
      .filter(r => r.status === ResultStatus.PUBLISHED)
      .map(r => ({
        course: r.courseCode,
        score: r.score,
        grade: r.grade,
      }))
      .sort((a, b) => a.course.localeCompare(b.course));
  }, [studentResults]);

  // Intervention timeline
  const interventionTimeline: TimelineEvent[] = useMemo(() => {
    return interventions.map(i => ({
      id: i.id,
      date: i.date,
      title: INTERVENTION_LABELS[i.type] || i.type,
      description: `${i.notes} — by ${i.recordedByName}`,
      icon: INTERVENTION_ICONS[i.type] || 'fa-solid fa-clipboard',
      variant: 'info' as const,
    }));
  }, [interventions]);

  // Unique department options
  const deptOptions = useMemo(() => {
    const deptSet = new Set(students.map(s => s.department).filter(Boolean));
    return [{ value: 'all', label: 'All Departments' }, ...Array.from(deptSet).sort().map(d => ({ value: d!, label: d! }))];
  }, [students]);

  const levelOptions = [
    { value: 'all', label: 'All Levels' },
    { value: '100', label: 'Level 100' },
    { value: '200', label: 'Level 200' },
    { value: '300', label: 'Level 300' },
    { value: '400', label: 'Level 400' },
  ];

  const riskTypeOptions = [
    { value: 'all', label: 'All Risk Types' },
    { value: 'academic', label: 'Academic Risk' },
    { value: 'attendance', label: 'Attendance Risk' },
    { value: 'financial', label: 'Financial Risk' },
    { value: 'progression', label: 'Progression Risk' },
  ];

  // ============================================================================
  // TABLE COLUMNS
  // ============================================================================

  const columns = [
    {
      key: 'name',
      header: 'Student',
      sortable: true,
      render: (row: AtRiskStudent) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-white">{row.name}</p>
          <p className="text-xs text-slate-400">{row.studentId}</p>
        </div>
      ),
    },
    {
      key: 'programme',
      header: 'Programme',
      sortable: true,
      render: (row: AtRiskStudent) => (
        <span className="text-sm">{row.programme || '\u2014'}</span>
      ),
    },
    {
      key: 'level',
      header: 'Level',
      sortable: true,
      render: (row: AtRiskStudent) => (
        <span className="text-sm">L{row.level}</span>
      ),
    },
    {
      key: 'riskScore',
      header: 'Risk Score',
      sortable: true,
      render: (row: AtRiskStudent) => (
        <div className="flex items-center gap-2">
          <ProgressBar
            value={row.riskScore}
            variant={row.severity === 'critical' ? 'danger' : row.severity === 'warning' ? 'warning' : 'info'}
            size="sm"
            className="w-16"
          />
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{row.riskScore}</span>
        </div>
      ),
    },
    {
      key: 'severity',
      header: 'Severity',
      sortable: true,
      render: (row: AtRiskStudent) => (
        <Badge variant={SEVERITY_CONFIG[row.severity].variant} dot>
          {SEVERITY_CONFIG[row.severity].label}
        </Badge>
      ),
    },
    {
      key: 'cgpa',
      header: 'CGPA',
      sortable: true,
      render: (row: AtRiskStudent) => (
        <Badge variant={row.cgpa < thresholds.cgpaCritical ? 'danger' : row.cgpa < thresholds.cgpaWarning ? 'warning' : 'success'}>
          {row.cgpa > 0 ? row.cgpa.toFixed(2) : '\u2014'}
        </Badge>
      ),
    },
    {
      key: 'attendancePct',
      header: 'Attendance',
      sortable: true,
      render: (row: AtRiskStudent) => (
        <Badge variant={row.attendancePct < thresholds.attendanceCritical ? 'danger' : row.attendancePct < thresholds.attendanceWarning ? 'warning' : 'success'}>
          {row.attendancePct}%
        </Badge>
      ),
    },
    {
      key: 'outstandingBalance',
      header: 'Outstanding',
      sortable: true,
      render: (row: AtRiskStudent) => (
        <span className={`text-sm font-medium ${row.outstandingBalance > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-400'}`}>
          {row.outstandingBalance > 0 ? `GHS ${row.outstandingBalance.toFixed(0)}` : '\u2014'}
        </span>
      ),
    },
    {
      key: 'riskFactors',
      header: 'Risk Factors',
      render: (row: AtRiskStudent) => (
        <div className="flex flex-wrap gap-1">
          {row.riskFactors.slice(0, 3).map((f, i) => (
            <span
              key={i}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
              title={f.detail}
            >
              <i className={`${f.icon} text-[8px]`} />
              {f.label}
            </span>
          ))}
          {row.riskFactors.length > 3 && (
            <Badge variant="neutral" size="sm">+{row.riskFactors.length - 3}</Badge>
          )}
        </div>
      ),
    },
  ];

  // ============================================================================
  // ROLE GUARD
  // ============================================================================

  if (!canAccess) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <i className="fa-solid fa-lock text-4xl text-slate-300 dark:text-slate-600 mb-4" />
        <h2 className="text-xl font-bold text-slate-700 dark:text-slate-300">Access Restricted</h2>
        <p className="text-sm text-slate-500 mt-2">Only Administrators and Heads of Department can access the Early Warning System.</p>
      </div>
    );
  }

  // ============================================================================
  // RENDER
  // ============================================================================

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <PageHeader
        title="Early Warning System"
        subtitle={`${students.length} of ${allStudentCount} students flagged for intervention`}
        icon="fa-solid fa-triangle-exclamation"
        actions={
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={loadData} disabled={loading}>
              <i className="fa-solid fa-arrows-rotate mr-1.5" />
              Refresh
            </Button>
            {isAdmin && (
              <Button variant="secondary" size="sm" onClick={() => { setEditThresholds(thresholds); setShowConfig(!showConfig); }}>
                <i className="fa-solid fa-gear mr-1.5" />
                Thresholds
              </Button>
            )}
          </div>
        }
      />

      {/* Error State */}
      {error && (
        <Card className="border-red-200 dark:border-red-800/50 bg-red-50 dark:bg-red-900/10">
          <div className="flex items-center gap-3">
            <i className="fa-solid fa-circle-exclamation text-red-500" />
            <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
            <Button variant="ghost" size="sm" onClick={loadData}>Retry</Button>
          </div>
        </Card>
      )}

      {/* ================================================================ */}
      {/* SECTION 1: Alert Summary Dashboard */}
      {/* ================================================================ */}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Summary Cards */}
        <div className="lg:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-4">
          {/* Total Flagged */}
          <Card className="text-center">
            <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto mb-2">
              <i className="fa-solid fa-users text-slate-600 dark:text-slate-300" />
            </div>
            <p className="text-2xl font-bold text-slate-900 dark:text-white">
              <AnimatedNumber value={students.length} />
            </p>
            <p className="text-xs text-slate-500 mt-1">Total Flagged</p>
            {allStudentCount > 0 && (
              <p className="text-[10px] text-slate-400 mt-0.5">{((students.length / allStudentCount) * 100).toFixed(1)}% of students</p>
            )}
          </Card>

          {/* Critical */}
          <Card className={`text-center border ${SEVERITY_CONFIG.critical.bgClass}`}>
            <div className="w-10 h-10 rounded-xl bg-red-100 dark:bg-red-900/30 flex items-center justify-center mx-auto mb-2">
              <i className="fa-solid fa-circle-exclamation text-red-600 dark:text-red-400" />
            </div>
            <p className="text-2xl font-bold text-red-600 dark:text-red-400">
              <AnimatedNumber value={criticalCount} />
            </p>
            <p className="text-xs text-slate-500 mt-1">Critical</p>
          </Card>

          {/* Warning */}
          <Card className={`text-center border ${SEVERITY_CONFIG.warning.bgClass}`}>
            <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center mx-auto mb-2">
              <i className="fa-solid fa-triangle-exclamation text-amber-600 dark:text-amber-400" />
            </div>
            <p className="text-2xl font-bold text-amber-600 dark:text-amber-400">
              <AnimatedNumber value={warningCount} />
            </p>
            <p className="text-xs text-slate-500 mt-1">Warning</p>
          </Card>

          {/* Watch */}
          <Card className={`text-center border ${SEVERITY_CONFIG.watch.bgClass}`}>
            <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center mx-auto mb-2">
              <i className="fa-solid fa-eye text-blue-600 dark:text-blue-400" />
            </div>
            <p className="text-2xl font-bold text-blue-600 dark:text-blue-400">
              <AnimatedNumber value={watchCount} />
            </p>
            <p className="text-xs text-slate-500 mt-1">Watch</p>
          </Card>

          {/* Category breakdown cards */}
          <Card className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-red-50 dark:bg-red-900/20 flex items-center justify-center flex-shrink-0">
              <i className="fa-solid fa-chart-line text-red-500 text-sm" />
            </div>
            <div>
              <p className="text-lg font-bold text-slate-900 dark:text-white">{academicCount}</p>
              <p className="text-[10px] text-slate-500">Low GPA</p>
            </div>
          </Card>
          <Card className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-900/20 flex items-center justify-center flex-shrink-0">
              <i className="fa-solid fa-calendar-xmark text-amber-500 text-sm" />
            </div>
            <div>
              <p className="text-lg font-bold text-slate-900 dark:text-white">{attendanceCount}</p>
              <p className="text-[10px] text-slate-500">Attendance Risk</p>
            </div>
          </Card>
          <Card className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-purple-50 dark:bg-purple-900/20 flex items-center justify-center flex-shrink-0">
              <i className="fa-solid fa-coins text-purple-500 text-sm" />
            </div>
            <div>
              <p className="text-lg font-bold text-slate-900 dark:text-white">{financialCount}</p>
              <p className="text-[10px] text-slate-500">Financial Risk</p>
            </div>
          </Card>
          <Card className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-900/20 flex items-center justify-center flex-shrink-0">
              <i className="fa-solid fa-triangle-exclamation text-blue-500 text-sm" />
            </div>
            <div>
              <p className="text-lg font-bold text-slate-900 dark:text-white">{progressionCount}</p>
              <p className="text-[10px] text-slate-500">Progression Risk</p>
            </div>
          </Card>
        </div>

        {/* Charts */}
        <div className="space-y-4">
          {/* Severity Distribution Pie */}
          <Card>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Severity Distribution</h3>
            {severityPieData.length > 0 ? (
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={severityPieData}
                      cx="50%"
                      cy="50%"
                      innerRadius={40}
                      outerRadius={70}
                      paddingAngle={3}
                      dataKey="value"
                    >
                      {severityPieData.map((entry, idx) => (
                        <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <RechartsTooltip />
                    <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: '11px' }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="text-sm text-slate-400 text-center py-8">No flagged students</p>
            )}
          </Card>

          {/* Category Bar Chart */}
          <Card>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Risk by Category</h3>
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryBarData} layout="vertical" margin={{ left: 0, right: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                  <YAxis dataKey="name" type="category" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={80} />
                  <RechartsTooltip />
                  <Bar dataKey="count" radius={[0, 4, 4, 0]} barSize={16}>
                    {categoryBarData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </div>
      </div>

      {/* ================================================================ */}
      {/* SECTION 2: Filters + Tabs */}
      {/* ================================================================ */}

      <Tabs
        variant="pills"
        tabs={[
          { key: 'all', label: 'All At-Risk', count: students.length },
          { key: 'critical', label: 'Critical', count: criticalCount, icon: 'fa-solid fa-circle-exclamation' },
          { key: 'warning', label: 'Warning', count: warningCount, icon: 'fa-solid fa-triangle-exclamation' },
          { key: 'watch', label: 'Watch', count: watchCount, icon: 'fa-solid fa-eye' },
        ]}
        activeKey={activeTab}
        onChange={setActiveTab}
      />

      {/* Filter Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="lg:col-span-2">
          <div className="relative">
            <i className="fa-solid fa-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
            <input
              type="text"
              placeholder="Search by name or student ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/40 focus:border-brand-500"
            />
          </div>
        </div>
        <Select
          options={deptOptions}
          value={filterDept}
          onChange={(e) => setFilterDept(e.target.value)}
        />
        <Select
          options={levelOptions}
          value={filterLevel}
          onChange={(e) => setFilterLevel(e.target.value)}
        />
        <Select
          options={riskTypeOptions}
          value={filterRiskType}
          onChange={(e) => setFilterRiskType(e.target.value as RiskCategory | 'all')}
        />
      </div>

      {/* ================================================================ */}
      {/* SECTION 3: Flagged Students Table */}
      {/* ================================================================ */}

      <DataTable
        columns={columns}
        data={filtered}
        loading={loading}
        pageSize={15}
        emptyIcon="fa-solid fa-shield-check"
        emptyTitle="No at-risk students"
        emptyDescription="All students are in good standing based on current thresholds."
        rowKey={(row) => row.id}
        onRowClick={(row) => openStudentDetail(row)}
        compact
      />

      {/* ================================================================ */}
      {/* SECTION 4: Student Detail Panel (Side Sheet) */}
      {/* ================================================================ */}

      {selectedStudent && (
        <Modal
          isOpen={!!selectedStudent}
          onClose={() => { setSelectedStudent(null); setStudentGpaHistory([]); setStudentResults([]); setInterventions([]); }}
          title={`${selectedStudent.name} — Risk Assessment`}
          size="full"
        >
          <div className="space-y-6">
            {/* Student Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center ${
                  selectedStudent.severity === 'critical' ? 'bg-red-100 dark:bg-red-900/30' :
                  selectedStudent.severity === 'warning' ? 'bg-amber-100 dark:bg-amber-900/30' :
                  'bg-blue-100 dark:bg-blue-900/30'
                }`}>
                  <i className={`fa-solid fa-user-graduate text-xl ${
                    selectedStudent.severity === 'critical' ? 'text-red-600 dark:text-red-400' :
                    selectedStudent.severity === 'warning' ? 'text-amber-600 dark:text-amber-400' :
                    'text-blue-600 dark:text-blue-400'
                  }`} />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">{selectedStudent.name}</h3>
                  <p className="text-sm text-slate-500">{selectedStudent.studentId} | {selectedStudent.programme || 'N/A'} | Level {selectedStudent.level}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={SEVERITY_CONFIG[selectedStudent.severity].variant} dot>
                  {SEVERITY_CONFIG[selectedStudent.severity].label} &mdash; Score: {selectedStudent.riskScore}
                </Badge>
              </div>
            </div>

            {/* Risk Factor Summary */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                <p className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">CGPA</p>
                <p className={`text-xl font-bold ${selectedStudent.cgpa < thresholds.cgpaCritical ? 'text-red-600' : selectedStudent.cgpa < thresholds.cgpaWarning ? 'text-amber-600' : 'text-emerald-600'}`}>
                  {selectedStudent.cgpa > 0 ? selectedStudent.cgpa.toFixed(2) : '\u2014'}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                <p className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">Attendance</p>
                <p className={`text-xl font-bold ${selectedStudent.attendancePct < thresholds.attendanceCritical ? 'text-red-600' : selectedStudent.attendancePct < thresholds.attendanceWarning ? 'text-amber-600' : 'text-emerald-600'}`}>
                  {selectedStudent.attendancePct}%
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                <p className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">Outstanding Balance</p>
                <p className={`text-xl font-bold ${selectedStudent.outstandingBalance > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                  {selectedStudent.outstandingBalance > 0 ? `GHS ${selectedStudent.outstandingBalance.toFixed(0)}` : '\u2014'}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                <p className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">Standing</p>
                <p className="text-xl font-bold text-slate-900 dark:text-white">{selectedStudent.academicStanding.replace(/_/g, ' ')}</p>
              </div>
            </div>

            {/* Risk Factors */}
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-2">Risk Factors</h4>
              <div className="flex flex-wrap gap-2">
                {selectedStudent.riskFactors.map((f, i) => (
                  <div
                    key={i}
                    className={`flex items-center gap-2 px-3 py-2 rounded-xl text-sm border ${
                      f.category === 'academic' ? 'bg-red-50 border-red-200 text-red-700 dark:bg-red-900/20 dark:border-red-800/50 dark:text-red-400' :
                      f.category === 'attendance' ? 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-900/20 dark:border-amber-800/50 dark:text-amber-400' :
                      f.category === 'financial' ? 'bg-purple-50 border-purple-200 text-purple-700 dark:bg-purple-900/20 dark:border-purple-800/50 dark:text-purple-400' :
                      'bg-blue-50 border-blue-200 text-blue-700 dark:bg-blue-900/20 dark:border-blue-800/50 dark:text-blue-400'
                    }`}
                    title={f.detail}
                  >
                    <i className={f.icon} />
                    <span className="font-medium">{f.label}</span>
                    <span className="text-xs opacity-75">{f.detail}</span>
                  </div>
                ))}
              </div>
            </div>

            {loadingDetail ? (
              <div className="flex items-center justify-center py-10">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-600" />
              </div>
            ) : (
              <>
                {/* GPA Trend Chart */}
                {gpaChartData.length > 0 && (
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-2">GPA Trend</h4>
                    <Card>
                      <div className="h-56">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={gpaChartData} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                            <XAxis dataKey="semester" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                            <YAxis domain={[0, 4]} ticks={[0, 1, 2, 3, 4]} tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                            <RechartsTooltip />
                            <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: '11px' }} />
                            <Line type="monotone" dataKey="semesterGpa" name="Semester GPA" stroke="#3b82f6" strokeWidth={2} dot={{ r: 3 }} />
                            <Line type="monotone" dataKey="cgpa" name="CGPA" stroke="#ef4444" strokeWidth={2} dot={{ r: 3 }} />
                            {/* Threshold reference line */}
                            <Line type="monotone" dataKey={() => thresholds.cgpaCritical} name={`Threshold (${thresholds.cgpaCritical})`} stroke="#e2e8f0" strokeDasharray="5 5" strokeWidth={1} dot={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </Card>
                  </div>
                )}

                {/* Course Performance */}
                {coursePerformance.length > 0 && (
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-2">Course Performance</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                      {coursePerformance.map((c, i) => (
                        <div key={i} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between">
                          <div>
                            <p className="text-xs font-bold text-slate-900 dark:text-white">{c.course}</p>
                            <p className="text-[10px] text-slate-400">{c.score}%</p>
                          </div>
                          <Badge
                            variant={
                              c.grade === 'F' || c.grade === 'E' ? 'danger' :
                              c.grade === 'D' || c.grade === 'D+' ? 'warning' :
                              'success'
                            }
                            size="sm"
                          >
                            {c.grade}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Active Holds */}
                {selectedStudent.activeHolds.length > 0 && (
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-2">Active Holds</h4>
                    <div className="space-y-2">
                      {selectedStudent.activeHolds.map(h => (
                        <div key={h.id} className="flex items-center justify-between p-3 rounded-xl bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-800/50">
                          <div className="flex items-center gap-2">
                            <i className="fa-solid fa-lock text-red-500" />
                            <div>
                              <p className="text-sm font-medium text-red-700 dark:text-red-400">{h.type} Hold</p>
                              <p className="text-xs text-red-500/70">{h.reason}</p>
                            </div>
                          </div>
                          <Button variant="ghost" size="sm" onClick={() => handleLiftHold(h.id)}>
                            <i className="fa-solid fa-unlock mr-1" /> Lift
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Intervention History */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">Intervention History</h4>
                    <span className="text-xs text-slate-400">{interventions.length} record(s)</span>
                  </div>
                  <Timeline events={interventionTimeline} />
                </div>
              </>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <Button variant="primary" size="sm" onClick={() => { setShowInterventionModal(true); }}>
                <i className="fa-solid fa-clipboard-check mr-1.5" /> Log Intervention
              </Button>
              <Button variant="secondary" size="sm" onClick={() => {
                setAlertSubject(`Early Warning: Academic Performance — ${selectedStudent.name}`);
                setAlertMessage(`This is to notify you that you have been identified under the Early Warning System due to ${selectedStudent.riskFactors.map(f => f.label.toLowerCase()).join(', ')}.\n\nPlease visit the Academic Office for guidance and support.`);
                setShowAlertModal(true);
              }}>
                <i className="fa-solid fa-envelope mr-1.5" /> Send Alert
              </Button>
              <Button variant="secondary" size="sm" onClick={() => { setShowHoldModal(true); }}>
                <i className="fa-solid fa-lock mr-1.5" /> Place Hold
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* ================================================================ */}
      {/* MODALS */}
      {/* ================================================================ */}

      {/* Intervention Modal */}
      <Modal
        isOpen={showInterventionModal}
        onClose={() => setShowInterventionModal(false)}
        title="Log Intervention"
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setShowInterventionModal(false)}>Cancel</Button>
            <Button variant="primary" onClick={saveIntervention} disabled={savingIntervention || !interventionNotes.trim()}>
              {savingIntervention ? 'Saving...' : 'Save Intervention'}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-500">Recording intervention for <strong>{selectedStudent?.name}</strong></p>
          <Select
            label="Intervention Type"
            options={Object.entries(INTERVENTION_LABELS).map(([value, label]) => ({ value, label }))}
            value={interventionType}
            onChange={(e) => setInterventionType(e.target.value as InterventionType)}
          />
          <Textarea
            label="Notes"
            placeholder="Describe the intervention, outcomes, and any follow-up actions..."
            value={interventionNotes}
            onChange={(e) => setInterventionNotes(e.target.value)}
            rows={4}
          />
        </div>
      </Modal>

      {/* Alert Email Modal */}
      <Modal
        isOpen={showAlertModal}
        onClose={() => setShowAlertModal(false)}
        title="Send Alert Notification"
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setShowAlertModal(false)}>Cancel</Button>
            <Button variant="primary" onClick={sendAlert} disabled={sendingAlert || !alertSubject.trim() || !alertMessage.trim()}>
              {sendingAlert ? 'Sending...' : 'Send Alert'}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-500">
            Sending alert to <strong>{selectedStudent?.name}</strong>
            {selectedStudent?.email ? ` (${selectedStudent.email})` : ' — no email on file'}
          </p>
          <Input
            label="Subject"
            value={alertSubject}
            onChange={(e) => setAlertSubject(e.target.value)}
          />
          <Textarea
            label="Message"
            value={alertMessage}
            onChange={(e) => setAlertMessage(e.target.value)}
            rows={5}
          />
        </div>
      </Modal>

      {/* Hold Modal */}
      <Modal
        isOpen={showHoldModal}
        onClose={() => setShowHoldModal(false)}
        title="Place Academic Hold"
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setShowHoldModal(false)}>Cancel</Button>
            <Button variant="danger" onClick={handlePlaceHold} disabled={savingHold || !holdReason.trim()}>
              {savingHold ? 'Placing...' : 'Place Hold'}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-500">
            Place an academic hold on <strong>{selectedStudent?.name}</strong>. This will block registration and result access.
          </p>
          <Textarea
            label="Reason"
            placeholder="Reason for placing the academic hold..."
            value={holdReason}
            onChange={(e) => setHoldReason(e.target.value)}
            rows={3}
          />
        </div>
      </Modal>

      {/* ================================================================ */}
      {/* SECTION 6: Risk Configuration Panel (Admin only) */}
      {/* ================================================================ */}

      {showConfig && isAdmin && (
        <Card className="border border-slate-200 dark:border-slate-700">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <i className="fa-solid fa-sliders text-brand-600" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Risk Thresholds Configuration</h3>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setShowConfig(false)}>
              <i className="fa-solid fa-xmark" />
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <Input
              label="CGPA Critical Threshold"
              type="number"
              step="0.1"
              value={String(editThresholds.cgpaCritical)}
              onChange={(e) => setEditThresholds({ ...editThresholds, cgpaCritical: parseFloat(e.target.value) || 0 })}
            />
            <Input
              label="CGPA Warning Threshold"
              type="number"
              step="0.1"
              value={String(editThresholds.cgpaWarning)}
              onChange={(e) => setEditThresholds({ ...editThresholds, cgpaWarning: parseFloat(e.target.value) || 0 })}
            />
            <Input
              label="Attendance Critical (%)"
              type="number"
              value={String(editThresholds.attendanceCritical)}
              onChange={(e) => setEditThresholds({ ...editThresholds, attendanceCritical: parseInt(e.target.value) || 0 })}
            />
            <Input
              label="Attendance Warning (%)"
              type="number"
              value={String(editThresholds.attendanceWarning)}
              onChange={(e) => setEditThresholds({ ...editThresholds, attendanceWarning: parseInt(e.target.value) || 0 })}
            />
            <Input
              label="Financial Critical (% Outstanding)"
              type="number"
              value={String(editThresholds.financialCriticalPct)}
              onChange={(e) => setEditThresholds({ ...editThresholds, financialCriticalPct: parseInt(e.target.value) || 0 })}
            />
            <Input
              label="Failed Courses Critical (#)"
              type="number"
              value={String(editThresholds.failedCoursesCritical)}
              onChange={(e) => setEditThresholds({ ...editThresholds, failedCoursesCritical: parseInt(e.target.value) || 0 })}
            />
          </div>

          <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">
            <Button variant="ghost" onClick={() => { setEditThresholds(DEFAULT_THRESHOLDS); }}>
              Reset to Defaults
            </Button>
            <Button variant="primary" onClick={saveThresholds} disabled={savingConfig}>
              {savingConfig ? 'Saving...' : 'Save Thresholds'}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
};

export default EarlyWarning;

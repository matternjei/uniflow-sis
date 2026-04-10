import { Student, AcademicStanding } from '../../types';
import type { StudentBill, Hold } from '../../types';
import type { AtRiskStudent, RiskFactor, RiskSeverity, RiskThresholds } from './types';

export function computeRisk(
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

  if (factors.length === 0) return null;

  riskScore = Math.min(100, riskScore);

  return {
    id: s.id,
    name: s.name,
    email: s.email,
    studentId: s.studentId || s.id,
    programme: (s as any).programme || s.program,
    department: s.department,
    level: s.level || 100,
    cgpa,
    gpa,
    attendancePct: attendPct,
    attendanceDaysMissed: attendDays,
    academicStanding: s.academicStanding || 'GOOD_STANDING',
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

import type { Hold } from '../../types';
import type { TimelineEvent } from '../../components/ui/Timeline';

// ============================================================================
// TYPES
// ============================================================================

export type RiskSeverity = 'critical' | 'warning' | 'watch';
export type RiskCategory = 'academic' | 'attendance' | 'financial' | 'progression';
export type InterventionType = 'counseling' | 'academic_advising' | 'financial_aid_referral' | 'parent_notification' | 'dept_head_referral' | 'other';

export interface RiskFactor {
  category: RiskCategory;
  label: string;
  detail: string;
  icon: string;
}

export interface AtRiskStudent {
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

export interface Intervention {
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

export interface RiskThresholds {
  cgpaCritical: number;
  cgpaWarning: number;
  attendanceCritical: number;
  attendanceWarning: number;
  financialCriticalPct: number;
  failedCoursesCritical: number;
}

export const DEFAULT_THRESHOLDS: RiskThresholds = {
  cgpaCritical: 2.0,
  cgpaWarning: 2.5,
  attendanceCritical: 75,
  attendanceWarning: 80,
  financialCriticalPct: 50,
  failedCoursesCritical: 2,
};

export const INTERVENTION_LABELS: Record<InterventionType, string> = {
  counseling: 'Counseling Session',
  academic_advising: 'Academic Advising',
  financial_aid_referral: 'Financial Aid Referral',
  parent_notification: 'Parent/Guardian Notification',
  dept_head_referral: 'Department Head Referral',
  other: 'Other',
};

export const INTERVENTION_ICONS: Record<InterventionType, string> = {
  counseling: 'fa-solid fa-comments',
  academic_advising: 'fa-solid fa-chalkboard-teacher',
  financial_aid_referral: 'fa-solid fa-hand-holding-dollar',
  parent_notification: 'fa-solid fa-phone',
  dept_head_referral: 'fa-solid fa-user-tie',
  other: 'fa-solid fa-clipboard',
};

export const SEVERITY_CONFIG: Record<RiskSeverity, { label: string; variant: 'danger' | 'warning' | 'info'; color: string; bgClass: string }> = {
  critical: { label: 'Critical', variant: 'danger', color: '#ef4444', bgClass: 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800/50' },
  warning: { label: 'Warning', variant: 'warning', color: '#f59e0b', bgClass: 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800/50' },
  watch: { label: 'Watch', variant: 'info', color: '#3b82f6', bgClass: 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800/50' },
};

export const PIE_COLORS = ['#ef4444', '#f59e0b', '#3b82f6'];

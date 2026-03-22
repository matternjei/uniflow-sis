import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { PageHeader, Card, Badge, Button, Tabs, Select, EmptyState } from '../components/ui';
import {
  UserRole, Student, AcademicResult, AuditLog, PaymentRecord,
  ClinicalPosting, GraduationRecord, ClearanceRecord,
  Department, Programme, AcademicStanding, ResultStatus,
} from '../types';
import {
  fetchStudents, fetchAllResults, fetchAuditLogs,
  fetchDepartments, fetchProgrammes, fetchClinicalPostings,
  fetchMountedCourses, fetchAcademicConfig,
  getOutstandingBalancesReport, getPaymentCollectionSummary,
  getGraduationList, getStudentsClearanceStatus,
  fetchRegisteredStudentIds,
} from '../services/firebaseService';
import { db } from '../firebaseConfig';
import { collection, getDocs, query, where, limit, orderBy } from 'firebase/firestore';

// ============================================================================
// CSV UTILITY
// ============================================================================

/** Escape a CSV field value: wrap in quotes if it contains comma, quote, or newline */
function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** Build a CSV string from headers + rows. Includes BOM for Excel compatibility. */
function buildCsv(headers: string[], rows: string[][]): string {
  const BOM = '\uFEFF';
  const headerLine = headers.map(csvEscape).join(',');
  const dataLines = rows.map(row => row.map(csvEscape).join(','));
  return BOM + [headerLine, ...dataLines].join('\r\n');
}

/** Trigger a CSV file download in the browser */
function downloadCsv(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ============================================================================
// REPORT DEFINITIONS
// ============================================================================

type ReportCategory = 'students' | 'academic' | 'financial' | 'admin';

interface ReportDef {
  id: string;
  name: string;
  description: string;
  category: ReportCategory;
  icon: string;
  needsSemester?: boolean;
  needsDepartment?: boolean;
}

const REPORT_DEFS: ReportDef[] = [
  // Student Reports
  { id: 'student-directory', name: 'Student Directory', description: 'Full list of all students with personal details, contact info, and programme.', category: 'students', icon: 'fa-solid fa-address-book' },
  { id: 'enrollment-stats', name: 'Enrollment Statistics', description: 'Student counts by level, status, department and programme.', category: 'students', icon: 'fa-solid fa-chart-pie' },
  { id: 'student-demographics', name: 'Student Demographics', description: 'Demographics breakdown: sex, sponsor type, admission year, and programme.', category: 'students', icon: 'fa-solid fa-users' },
  { id: 'registration-summary', name: 'Registration Summary', description: 'List of all registered students for the current academic session.', category: 'students', icon: 'fa-solid fa-clipboard-list' },

  // Academic Reports
  { id: 'results-summary', name: 'Results Summary by Course', description: 'Published results per course with scores, grades and pass/fail tallies.', category: 'academic', icon: 'fa-solid fa-ranking-star', needsSemester: true },
  { id: 'gpa-distribution', name: 'GPA Distribution', description: 'Student GPA and CGPA distribution across all levels and programmes.', category: 'academic', icon: 'fa-solid fa-chart-bar' },
  { id: 'pass-fail-rates', name: 'Pass/Fail Rates', description: 'Pass and fail rates per course for published results.', category: 'academic', icon: 'fa-solid fa-percent', needsSemester: true },
  { id: 'academic-standing', name: 'Academic Standing Summary', description: 'Students grouped by academic standing: good, probation, repeat, withdrawn.', category: 'academic', icon: 'fa-solid fa-flag' },

  // Financial Reports
  { id: 'fee-collection', name: 'Fee Collection Summary', description: 'Total billed, collected and outstanding amounts per semester.', category: 'financial', icon: 'fa-solid fa-money-bill-trend-up', needsSemester: true },
  { id: 'outstanding-balances', name: 'Outstanding Balances', description: 'Students with unpaid fee balances, sorted by amount owed.', category: 'financial', icon: 'fa-solid fa-file-invoice-dollar', needsSemester: true },
  { id: 'payment-transactions', name: 'Payment Transactions', description: 'All recorded payment transactions with student, amount, channel and date.', category: 'financial', icon: 'fa-solid fa-receipt' },

  // Administrative
  { id: 'audit-log-export', name: 'Audit Log Export', description: 'Full audit trail of system actions, user changes and admin operations.', category: 'admin', icon: 'fa-solid fa-shield-halved' },
  { id: 'clinical-postings', name: 'Clinical Postings Summary', description: 'All clinical postings with hospital, ward, dates and assigned students.', category: 'admin', icon: 'fa-solid fa-hospital' },
  { id: 'graduation-list', name: 'Graduation Records', description: 'Graduated students with CGPA, award classification and programme.', category: 'admin', icon: 'fa-solid fa-graduation-cap' },
];

const CATEGORY_TABS = [
  { key: 'students', label: 'Student Reports', icon: 'fa-solid fa-user-graduate' },
  { key: 'academic', label: 'Academic Reports', icon: 'fa-solid fa-book-open' },
  { key: 'financial', label: 'Financial Reports', icon: 'fa-solid fa-coins' },
  { key: 'admin', label: 'Administrative', icon: 'fa-solid fa-gear' },
];

// ============================================================================
// SEMESTER UTILITY — build semester IDs from academic years
// ============================================================================

function buildSemesterOptions(): { value: string; label: string }[] {
  const now = new Date();
  const currentYear = now.getFullYear();
  const options: { value: string; label: string }[] = [];
  // Generate last 5 academic years x 2 semesters
  for (let startYear = currentYear; startYear >= currentYear - 4; startYear--) {
    const endYear = startYear + 1;
    for (const sem of ['1', '2']) {
      const semId = `${startYear}_${endYear}_${sem}`;
      const label = `${startYear}/${endYear} Semester ${sem}`;
      options.push({ value: semId, label });
    }
  }
  return options;
}

// ============================================================================
// REPORT GENERATORS
// ============================================================================

type GeneratorFn = (opts: { semesterId?: string; departmentId?: string }) => Promise<{ headers: string[]; rows: string[][]; filename: string }>;

const reportGenerators: Record<string, GeneratorFn> = {

  // --- STUDENT REPORTS ---

  'student-directory': async () => {
    const students = await fetchStudents();
    const headers = ['Student ID', 'Name', 'Email', 'Level', 'Programme', 'Department', 'Status', 'Sex', 'Admission Year', 'Sponsor Type', 'Phone (NOK)', 'Academic Standing'];
    const rows = students
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(s => [
        s.studentId || s.id, s.name, s.email, String(s.level ?? ''),
        s.program ?? '', s.department ?? '', s.status ?? '',
        s.sex ?? '', String(s.admissionYear ?? ''), s.sponsorType ?? '',
        s.nextOfKinPhone ?? '', s.academicStanding ?? '',
      ]);
    return { headers, rows, filename: `student_directory_${new Date().toISOString().slice(0, 10)}.csv` };
  },

  'enrollment-stats': async () => {
    const students = await fetchStudents();
    // Build aggregated stats by level + status
    const map = new Map<string, number>();
    students.forEach(s => {
      const key = `${s.level ?? 'N/A'}|${s.status ?? 'N/A'}|${s.department ?? 'N/A'}|${s.program ?? 'N/A'}`;
      map.set(key, (map.get(key) || 0) + 1);
    });
    const headers = ['Level', 'Status', 'Department', 'Programme', 'Count'];
    const rows = Array.from(map.entries())
      .map(([key, count]) => [...key.split('|'), String(count)])
      .sort((a, b) => a[0].localeCompare(b[0]));
    return { headers, rows, filename: `enrollment_statistics_${new Date().toISOString().slice(0, 10)}.csv` };
  },

  'student-demographics': async () => {
    const students = await fetchStudents();
    const headers = ['Student ID', 'Name', 'Sex', 'Date of Birth', 'Programme', 'Department', 'Level', 'Sponsor Type', 'Admission Year', 'National ID'];
    const rows = students
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(s => [
        s.studentId || s.id, s.name, s.sex ?? '', s.dateOfBirth ?? '',
        s.program ?? '', s.department ?? '', String(s.level ?? ''),
        s.sponsorType ?? '', String(s.admissionYear ?? ''), s.nationalId ?? '',
      ]);
    return { headers, rows, filename: `student_demographics_${new Date().toISOString().slice(0, 10)}.csv` };
  },

  'registration-summary': async () => {
    const [registeredIds, students] = await Promise.all([
      fetchRegisteredStudentIds(),
      fetchStudents(),
    ]);
    const studentMap = new Map(students.map(s => [s.id, s]));
    const headers = ['Student ID', 'Name', 'Email', 'Level', 'Programme', 'Department', 'Status'];
    const rows = registeredIds
      .map(id => {
        const s = studentMap.get(id);
        if (!s) return [id, 'Unknown', '', '', '', '', ''];
        return [s.studentId || s.id, s.name, s.email, String(s.level ?? ''), s.program ?? '', s.department ?? '', s.status ?? ''];
      })
      .sort((a, b) => a[1].localeCompare(b[1]));
    return { headers, rows, filename: `registration_summary_${new Date().toISOString().slice(0, 10)}.csv` };
  },

  // --- ACADEMIC REPORTS ---

  'results-summary': async ({ semesterId }) => {
    const results = await fetchAllResults();
    const filtered = semesterId
      ? results.filter(r => r.semesterId === semesterId && r.status === ResultStatus.PUBLISHED)
      : results.filter(r => r.status === ResultStatus.PUBLISHED);
    const headers = ['Student ID', 'Student Name', 'Course Code', 'Quiz', 'Midsem', 'Exam', 'Total Score', 'Grade', 'Registration Type', 'Semester'];
    const rows = filtered
      .sort((a, b) => a.courseCode.localeCompare(b.courseCode) || a.studentName.localeCompare(b.studentName))
      .map(r => [
        r.studentId, r.studentName, r.courseCode,
        String(r.quizScore ?? ''), String(r.midsemScore ?? ''), String(r.examScore ?? ''),
        String(r.score ?? ''), r.grade ?? '', r.registrationType ?? 'REGULAR', r.semesterId ?? '',
      ]);
    const suffix = semesterId ? `_${semesterId}` : '';
    return { headers, rows, filename: `results_summary${suffix}_${new Date().toISOString().slice(0, 10)}.csv` };
  },

  'gpa-distribution': async () => {
    const students = await fetchStudents();
    const active = students.filter(s => s.status === 'Active');
    const headers = ['Student ID', 'Name', 'Level', 'Programme', 'Department', 'GPA', 'CGPA', 'Credits Earned', 'Academic Standing'];
    const rows = active
      .sort((a, b) => (b.cgpa ?? 0) - (a.cgpa ?? 0))
      .map(s => [
        s.studentId || s.id, s.name, String(s.level ?? ''), s.program ?? '', s.department ?? '',
        (s.gpa ?? 0).toFixed(2), (s.cgpa ?? 0).toFixed(2), String(s.creditsEarned ?? 0), s.academicStanding ?? '',
      ]);
    return { headers, rows, filename: `gpa_distribution_${new Date().toISOString().slice(0, 10)}.csv` };
  },

  'pass-fail-rates': async ({ semesterId }) => {
    const results = await fetchAllResults();
    const filtered = semesterId
      ? results.filter(r => r.semesterId === semesterId && r.status === ResultStatus.PUBLISHED)
      : results.filter(r => r.status === ResultStatus.PUBLISHED);

    const passingGrades = new Set(['A', 'B+', 'B', 'C+', 'C', 'D+', 'D']);
    const byCourse = new Map<string, { total: number; pass: number; fail: number; totalScore: number }>();
    filtered.forEach(r => {
      const existing = byCourse.get(r.courseCode) || { total: 0, pass: 0, fail: 0, totalScore: 0 };
      existing.total++;
      existing.totalScore += r.score ?? 0;
      if (passingGrades.has(r.grade)) existing.pass++;
      else existing.fail++;
      byCourse.set(r.courseCode, existing);
    });

    const headers = ['Course Code', 'Total Results', 'Pass', 'Fail', 'Pass Rate (%)', 'Average Score'];
    const rows = Array.from(byCourse.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([code, data]) => [
        code, String(data.total), String(data.pass), String(data.fail),
        data.total > 0 ? ((data.pass / data.total) * 100).toFixed(1) : '0.0',
        data.total > 0 ? (data.totalScore / data.total).toFixed(1) : '0.0',
      ]);
    const suffix = semesterId ? `_${semesterId}` : '';
    return { headers, rows, filename: `pass_fail_rates${suffix}_${new Date().toISOString().slice(0, 10)}.csv` };
  },

  'academic-standing': async () => {
    const students = await fetchStudents();
    const headers = ['Student ID', 'Name', 'Level', 'Programme', 'CGPA', 'Academic Standing', 'Status', 'Failed Courses', 'Attendance Days Missed', 'Repeat Count'];
    const rows = students
      .sort((a, b) => (a.academicStanding ?? '').localeCompare(b.academicStanding ?? ''))
      .map(s => [
        s.studentId || s.id, s.name, String(s.level ?? ''), s.program ?? '',
        (s.cgpa ?? 0).toFixed(2), s.academicStanding ?? AcademicStanding.GOOD_STANDING,
        s.status ?? '', String(s.failedCoursesCount ?? 0),
        String(s.attendanceDaysMissed ?? 0), String(s.repeatCount ?? 0),
      ]);
    return { headers, rows, filename: `academic_standing_${new Date().toISOString().slice(0, 10)}.csv` };
  },

  // --- FINANCIAL REPORTS ---

  'fee-collection': async ({ semesterId }) => {
    if (!semesterId) {
      return { headers: ['Error'], rows: [['Please select a semester']], filename: 'error.csv' };
    }
    const summary = await getPaymentCollectionSummary(semesterId);
    const headers = ['Metric', 'Value'];
    const rows = [
      ['Semester', summary.semesterId],
      ['Total Billed (GHS)', summary.totalBilled.toFixed(2)],
      ['Total Collected (GHS)', summary.totalCollected.toFixed(2)],
      ['Total Outstanding (GHS)', summary.totalOutstanding.toFixed(2)],
      ['Total Bills', String(summary.billCount)],
      ['Fully Paid', String(summary.paidCount)],
      ['Partially Paid', String(summary.partialCount)],
      ['Unpaid', String(summary.unpaidCount)],
      ['Collection Rate (%)', summary.collectionRate.toFixed(1)],
    ];
    return { headers, rows, filename: `fee_collection_${semesterId}_${new Date().toISOString().slice(0, 10)}.csv` };
  },

  'outstanding-balances': async ({ semesterId }) => {
    const balances = await getOutstandingBalancesReport(semesterId);
    const headers = ['Student ID', 'Student Name', 'Semester', 'Total Amount (GHS)', 'Paid (GHS)', 'Outstanding (GHS)', 'Status'];
    const rows = balances.map(b => [
      b.studentId, b.studentName, b.semesterId,
      b.totalAmount.toFixed(2), b.paidAmount.toFixed(2), b.outstandingAmount.toFixed(2), b.status,
    ]);
    const suffix = semesterId ? `_${semesterId}` : '';
    return { headers, rows, filename: `outstanding_balances${suffix}_${new Date().toISOString().slice(0, 10)}.csv` };
  },

  'payment-transactions': async () => {
    // Fetch all payments from the payments collection directly
    const snap = await getDocs(query(collection(db, 'payments'), orderBy('timestamp', 'desc'), limit(1000)));
    const payments = snap.docs.map(d => ({ id: d.id, ...d.data() } as PaymentRecord));
    const headers = ['Reference', 'Student ID', 'Student Name', 'Amount (GHS)', 'Currency', 'Channel', 'Description', 'Semester', 'Date'];
    const rows = payments.map(p => {
      let dateStr = '';
      try {
        const ts = p.timestamp;
        dateStr = ts?.toDate ? ts.toDate().toISOString().slice(0, 19).replace('T', ' ') : (ts || '');
      } catch { dateStr = ''; }
      return [
        p.reference, p.studentId, p.studentName ?? '', p.amount.toFixed(2), p.currency ?? 'GHS',
        p.channel ?? 'PAYSTACK', p.description ?? '', p.semesterId ?? '', dateStr,
      ];
    });
    return { headers, rows, filename: `payment_transactions_${new Date().toISOString().slice(0, 10)}.csv` };
  },

  // --- ADMINISTRATIVE ---

  'audit-log-export': async () => {
    const logs = await fetchAuditLogs(500);
    const headers = ['Timestamp', 'User ID', 'Action', 'Entity', 'Entity ID', 'Details'];
    const rows = logs.map(l => [
      l.timestamp, l.userId, l.action, l.entityName, l.entityId, l.details ?? '',
    ]);
    return { headers, rows, filename: `audit_log_${new Date().toISOString().slice(0, 10)}.csv` };
  },

  'clinical-postings': async () => {
    const postings = await fetchClinicalPostings();
    const headers = ['Cohort', 'Hospital', 'Ward', 'Supervisor', 'Start Date', 'End Date', 'Status', 'Student Count', 'Notes'];
    const rows = postings
      .sort((a, b) => b.startDate.localeCompare(a.startDate))
      .map(p => [
        p.cohortLabel, p.hospitalName, p.wardName, p.supervisorName,
        p.startDate, p.endDate, p.status, String(p.studentIds?.length ?? 0), p.notes ?? '',
      ]);
    return { headers, rows, filename: `clinical_postings_${new Date().toISOString().slice(0, 10)}.csv` };
  },

  'graduation-list': async () => {
    const records = await getGraduationList();
    const headers = ['Student ID', 'Student Name', 'CGPA', 'Award', 'Programme', 'Graduation Year', 'Credits Earned'];
    const rows = records
      .sort((a, b) => b.cgpa - a.cgpa)
      .map(r => [
        r.studentId, r.studentName, r.cgpa.toFixed(2), r.award, r.programName ?? '',
        String(r.graduationYear ?? ''), String(r.creditsEarned ?? ''),
      ]);
    return { headers, rows, filename: `graduation_records_${new Date().toISOString().slice(0, 10)}.csv` };
  },
};

// ============================================================================
// PREVIEW TABLE COMPONENT
// ============================================================================

const PreviewTable: React.FC<{ headers: string[]; rows: string[][]; maxRows?: number }> = ({ headers, rows, maxRows = 20 }) => {
  const displayed = rows.slice(0, maxRows);
  return (
    <div className="overflow-auto max-h-[60vh] border border-slate-200 dark:border-slate-700 rounded-xl">
      <table className="w-full text-xs">
        <thead className="bg-slate-50 dark:bg-slate-800 sticky top-0">
          <tr>
            {headers.map((h, i) => (
              <th key={i} className="px-3 py-2 text-left font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
          {displayed.map((row, ri) => (
            <tr key={ri} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
              {row.map((cell, ci) => (
                <td key={ci} className="px-3 py-1.5 text-slate-700 dark:text-slate-300 whitespace-nowrap max-w-[200px] truncate">
                  {cell || '\u2014'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > maxRows && (
        <div className="px-3 py-2 text-xs text-slate-400 dark:text-slate-500 text-center bg-slate-50 dark:bg-slate-800 border-t border-slate-200 dark:border-slate-700">
          Showing {maxRows} of {rows.length} rows. Download the full CSV to view all data.
        </div>
      )}
    </div>
  );
};

// ============================================================================
// REPORT CARD COMPONENT
// ============================================================================

const CATEGORY_COLORS: Record<ReportCategory, { bg: string; text: string }> = {
  students: { bg: 'bg-blue-50 dark:bg-blue-900/20', text: 'text-blue-600 dark:text-blue-400' },
  academic: { bg: 'bg-purple-50 dark:bg-purple-900/20', text: 'text-purple-600 dark:text-purple-400' },
  financial: { bg: 'bg-emerald-50 dark:bg-emerald-900/20', text: 'text-emerald-600 dark:text-emerald-400' },
  admin: { bg: 'bg-amber-50 dark:bg-amber-900/20', text: 'text-amber-600 dark:text-amber-400' },
};

interface ReportCardProps {
  report: ReportDef;
  semesterId: string;
  departmentId: string;
  onGenerate: (reportId: string, action: 'download' | 'preview') => void;
  loading: string | null;
  preview: { reportId: string; headers: string[]; rows: string[][] } | null;
  lastGenerated: Record<string, string>;
}

const ReportCard: React.FC<ReportCardProps> = ({
  report, semesterId, departmentId, onGenerate, loading, preview, lastGenerated,
}) => {
  const colors = CATEGORY_COLORS[report.category];
  const isLoading = loading === report.id;
  const isPreviewOpen = preview?.reportId === report.id;
  const lastGen = lastGenerated[report.id];

  return (
    <Card className="p-0 overflow-hidden flex flex-col">
      <div className="p-5 flex-1 flex flex-col gap-3">
        {/* Header */}
        <div className="flex items-start gap-3">
          <div className={`w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 ${colors.bg} ${colors.text}`}>
            <i className={`${report.icon} text-lg`} />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100 leading-snug">
              {report.name}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              {report.description}
            </p>
          </div>
        </div>

        {/* Tags */}
        <div className="flex flex-wrap gap-1.5">
          <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
            CSV
          </span>
          {report.needsSemester && (
            <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400">
              {semesterId ? semesterId.replace(/_/g, '/') : 'All semesters'}
            </span>
          )}
        </div>

        {/* Last generated */}
        {lastGen && (
          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            <i className="fa-solid fa-clock mr-1" />
            Last generated: {lastGen}
          </p>
        )}
      </div>

      {/* Preview area */}
      {isPreviewOpen && preview && (
        <div className="px-5 pb-3">
          <PreviewTable headers={preview.headers} rows={preview.rows} />
        </div>
      )}

      {/* Actions */}
      <div className="px-5 pb-4 flex items-center gap-2 mt-auto">
        <Button
          variant="primary"
          size="sm"
          loading={isLoading && !isPreviewOpen}
          disabled={isLoading}
          onClick={() => onGenerate(report.id, 'download')}
        >
          <i className="fa-solid fa-download mr-1.5" />
          Download
        </Button>
        <Button
          variant="outline"
          size="sm"
          loading={isLoading && !!isPreviewOpen}
          disabled={isLoading}
          onClick={() => onGenerate(report.id, 'preview')}
        >
          <i className="fa-solid fa-eye mr-1.5" />
          {isPreviewOpen ? 'Refresh' : 'Preview'}
        </Button>
      </div>
    </Card>
  );
};

// ============================================================================
// MAIN EXPORT CENTER COMPONENT
// ============================================================================

const ExportCenter: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();

  // Role guard
  const canAccess = user?.role === UserRole.ADMIN || user?.role === UserRole.HOD;

  // State
  const [activeTab, setActiveTab] = useState<string>('students');
  const [semesterId, setSemesterId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [loading, setLoading] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ reportId: string; headers: string[]; rows: string[][] } | null>(null);
  const [lastGenerated, setLastGenerated] = useState<Record<string, string>>({});
  const [departments, setDepartments] = useState<Department[]>([]);

  // Semester options
  const semesterOptions = useMemo(() => buildSemesterOptions(), []);

  // Load departments + current academic config for default semester
  useEffect(() => {
    if (!canAccess) return;
    const init = async () => {
      try {
        const [depts, config] = await Promise.all([
          fetchDepartments(),
          fetchAcademicConfig(),
        ]);
        setDepartments(depts);
        // Set default semester from current academic config
        if (config?.academicYear && config?.semester) {
          const year = (config.academicYear as string).replace(/[\/\s\-]/g, '_');
          const defaultSem = `${year}_${config.semester}`;
          setSemesterId(defaultSem);
        }
      } catch (e) {
        console.error('Failed to load initial data:', e);
      }
    };
    init();
  }, [canAccess]);

  // Filter reports by active tab
  const visibleReports = useMemo(
    () => REPORT_DEFS.filter(r => r.category === activeTab),
    [activeTab]
  );

  // Count reports per category
  const tabsWithCounts = useMemo(
    () => CATEGORY_TABS.map(t => ({ ...t, count: REPORT_DEFS.filter(r => r.category === t.key).length })),
    []
  );

  // Generate report handler
  const handleGenerate = useCallback(async (reportId: string, action: 'download' | 'preview') => {
    const generator = reportGenerators[reportId];
    if (!generator) {
      showToast('Report generator not available.', 'error');
      return;
    }

    // Check if semester is needed but not selected
    const reportDef = REPORT_DEFS.find(r => r.id === reportId);
    if (reportDef?.needsSemester && !semesterId && reportId === 'fee-collection') {
      showToast('Please select a semester first.', 'warning');
      return;
    }

    setLoading(reportId);
    if (action === 'preview') {
      setPreview(null); // Clear existing preview while loading
    }

    try {
      const result = await generator({ semesterId: semesterId || undefined, departmentId: departmentId || undefined });

      if (action === 'download') {
        if (result.rows.length === 0) {
          showToast('No data found for this report.', 'warning');
          setLoading(null);
          return;
        }
        const csv = buildCsv(result.headers, result.rows);
        downloadCsv(result.filename, csv);
        showToast(`Downloaded ${result.filename} (${result.rows.length} rows)`, 'success');
      } else {
        // Preview
        setPreview({ reportId, headers: result.headers, rows: result.rows });
        if (result.rows.length === 0) {
          showToast('No data found for this report.', 'warning');
        }
      }

      // Record last generated timestamp
      setLastGenerated(prev => ({
        ...prev,
        [reportId]: new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
      }));
    } catch (e) {
      console.error(`Report generation failed for ${reportId}:`, e);
      showToast(`Failed to generate report: ${e instanceof Error ? e.message : 'Unknown error'}`, 'error');
    } finally {
      setLoading(null);
    }
  }, [semesterId, departmentId, showToast]);

  // Role guard redirect
  if (!canAccess) {
    return <Navigate to="/" replace />;
  }

  // Department options for filter
  const deptOptions = [
    { value: '', label: 'All Departments' },
    ...departments.map(d => ({ value: d.id, label: d.name })),
  ];

  return (
    <div className="p-4 md:p-6 space-y-6 pb-20">
      <PageHeader
        title="Export Center"
        subtitle="Generate and download reports from live Firestore data in CSV format."
        actions={
          <div className="flex items-center gap-2">
            <Badge variant="success">
              <i className="fa-solid fa-database mr-1.5" />
              Live Data
            </Badge>
            <Badge variant="neutral">
              {REPORT_DEFS.length} Reports
            </Badge>
          </div>
        }
      />

      {/* Global Filters */}
      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-4">
          <div className="w-full sm:w-64">
            <Select
              label="Semester"
              options={[{ value: '', label: 'All Semesters' }, ...semesterOptions]}
              value={semesterId}
              onChange={e => { setSemesterId(e.target.value); setPreview(null); }}
              placeholder="Select semester"
            />
          </div>
          <div className="w-full sm:w-64">
            <Select
              label="Department"
              options={deptOptions}
              value={departmentId}
              onChange={e => { setDepartmentId(e.target.value); setPreview(null); }}
              placeholder="All Departments"
            />
          </div>
          <div className="flex-1 flex items-center justify-end">
            <p className="text-xs text-slate-400 dark:text-slate-500">
              <i className="fa-solid fa-circle-info mr-1" />
              Filters apply to reports that support them. Results are fetched in real time from Firestore.
            </p>
          </div>
        </div>
      </Card>

      {/* Category Tabs */}
      <Tabs
        tabs={tabsWithCounts}
        activeKey={activeTab}
        onChange={key => { setActiveTab(key); setPreview(null); }}
        variant="pills"
      />

      {/* Report Cards Grid */}
      {visibleReports.length === 0 ? (
        <EmptyState
          icon="fa-solid fa-file-export"
          title="No reports in this category"
          description="Select a different tab to browse available reports."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {visibleReports.map(report => (
            <ReportCard
              key={report.id}
              report={report}
              semesterId={semesterId}
              departmentId={departmentId}
              onGenerate={handleGenerate}
              loading={loading}
              preview={preview}
              lastGenerated={lastGenerated}
            />
          ))}
        </div>
      )}

      {/* Summary Footer */}
      <div className="flex items-center justify-between text-xs text-slate-400 dark:text-slate-500 pt-4 border-t border-slate-200 dark:border-slate-700">
        <span>
          <i className="fa-solid fa-shield-halved mr-1" />
          Export access restricted to Admin and HOD roles
        </span>
        <span>
          {Object.keys(lastGenerated).length > 0
            ? `${Object.keys(lastGenerated).length} report(s) generated this session`
            : 'No reports generated yet'}
        </span>
      </div>
    </div>
  );
};

export default ExportCenter;

import React from 'react';
import { PageHeader, Card, Badge, Button } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types';
import { useToast } from '../components/Toast';

interface ReportDefinition {
  id: string;
  name: string;
  description: string;
  format: 'PDF' | 'CSV';
  icon: string;
  roles: UserRole[];
}

const REPORTS: ReportDefinition[] = [
  {
    id: 'transcript',
    name: 'Student Transcript',
    description: 'Full academic transcript for a student including grades, GPA, and course history.',
    format: 'PDF',
    icon: 'fa-solid fa-file-pdf',
    roles: [UserRole.ADMIN, UserRole.HOD, UserRole.STUDENT],
  },
  {
    id: 'academic-board',
    name: 'Academic Board Report',
    description: 'Consolidated semester results report for Academic Board review.',
    format: 'PDF',
    icon: 'fa-solid fa-file-pdf',
    roles: [UserRole.ADMIN, UserRole.HOD],
  },
  {
    id: 'graduation-list',
    name: 'Graduation List',
    description: 'List of students eligible for graduation with final academic standing.',
    format: 'PDF',
    icon: 'fa-solid fa-file-pdf',
    roles: [UserRole.ADMIN, UserRole.HOD],
  },
  {
    id: 'finance-report',
    name: 'Finance Report',
    description: 'Summary of fee collection, outstanding balances, and payment status by cohort.',
    format: 'PDF',
    icon: 'fa-solid fa-file-pdf',
    roles: [UserRole.ADMIN, UserRole.HOD],
  },
  {
    id: 'payment-receipt',
    name: 'Payment Receipt',
    description: 'Printable payment receipt for a student transaction.',
    format: 'PDF',
    icon: 'fa-solid fa-file-pdf',
    roles: [UserRole.ADMIN, UserRole.HOD],
  },
  {
    id: 'audit-log',
    name: 'Audit Log Export',
    description: 'Full audit trail of system actions — user changes, result approvals, and admin operations.',
    format: 'CSV',
    icon: 'fa-solid fa-file-csv',
    roles: [UserRole.ADMIN],
  },
  {
    id: 'course-pass-rates',
    name: 'Course Pass Rates',
    description: 'Pass/fail rates per course for the selected semester.',
    format: 'CSV',
    icon: 'fa-solid fa-file-csv',
    roles: [UserRole.ADMIN, UserRole.HOD],
  },
  {
    id: 'outstanding-balances',
    name: 'Outstanding Balances',
    description: 'List of students with unpaid balances, including amounts and hold status.',
    format: 'CSV',
    icon: 'fa-solid fa-file-csv',
    roles: [UserRole.ADMIN, UserRole.HOD],
  },
];

const FORMAT_BADGE: Record<'PDF' | 'CSV', string> = {
  PDF: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300',
  CSV: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
};

const ExportCenter: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();

  const visibleReports = REPORTS.filter(r =>
    user?.role && r.roles.includes(user.role as UserRole)
  );

  const handleGenerate = (report: ReportDefinition) => {
    showToast(`Report generation coming soon`, 'info');
  };

  return (
    <div className="p-4 md:p-6 space-y-6">
      <PageHeader
        title="Export Center"
        subtitle="Generate and download reports in PDF or CSV format."
      />

      {visibleReports.length === 0 ? (
        <Card className="p-8 text-center">
          <i className="fa-solid fa-file-export text-3xl text-slate-300 dark:text-slate-600 mb-3" />
          <p className="text-slate-500 dark:text-slate-400">No reports available for your role.</p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {visibleReports.map(report => (
            <Card key={report.id} className="p-5 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 ${
                    report.format === 'PDF'
                      ? 'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400'
                      : 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400'
                  }`}>
                    <i className={`${report.icon} text-lg`} />
                  </div>
                  <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100 leading-snug">
                    {report.name}
                  </h3>
                </div>
                <span className={`mt-0.5 px-2 py-0.5 rounded text-[11px] font-bold flex-shrink-0 ${FORMAT_BADGE[report.format]}`}>
                  {report.format}
                </span>
              </div>

              <p className="text-sm text-slate-500 dark:text-slate-400 flex-1 leading-relaxed">
                {report.description}
              </p>

              <Button
                variant="outline"
                size="sm"
                className="self-start"
                onClick={() => handleGenerate(report)}
              >
                <i className="fa-solid fa-download mr-1.5" />
                Generate
              </Button>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

export default ExportCenter;

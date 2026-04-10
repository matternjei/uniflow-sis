import React from 'react';
import { DataTable, Badge, ProgressBar } from '../../components/ui';
import { SEVERITY_CONFIG } from './types';
import type { AtRiskStudent, RiskThresholds } from './types';

export interface StudentTableProps {
  filtered: AtRiskStudent[];
  loading: boolean;
  thresholds: RiskThresholds;
  onRowClick: (row: AtRiskStudent) => void;
}

export const StudentTable: React.FC<StudentTableProps> = ({
  filtered,
  loading,
  thresholds,
  onRowClick,
}) => {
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

  return (
    <DataTable
      columns={columns}
      data={filtered}
      loading={loading}
      pageSize={15}
      emptyIcon="fa-solid fa-shield-check"
      emptyTitle="No at-risk students"
      emptyDescription="All students are in good standing based on current thresholds."
      rowKey={(row) => row.id}
      onRowClick={onRowClick}
      compact
    />
  );
};

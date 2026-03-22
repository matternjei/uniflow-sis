import React, { useState, useEffect } from 'react';
import { fetchStudents } from '../services/firebaseService';
import { Student, AcademicStanding } from '../types';
import { PageHeader, DataTable, Badge, Card, Tabs, Button } from '../components/ui';

interface AtRiskStudent {
  id: string;
  name: string;
  studentId?: string;
  programme?: string;
  level?: number;
  cgpa?: number;
  attendancePct: number;
  academicStanding?: string;
  failedCoursesCount?: number;
  reasons: string[];
  severity: 'high' | 'medium';
}

const EarlyWarning: React.FC = () => {
  const [students, setStudents] = useState<AtRiskStudent[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('all');

  useEffect(() => {
    const load = async () => {
      try {
        const all = await fetchStudents();
        const flagged: AtRiskStudent[] = [];

        all.forEach((s: Student) => {
          const reasons: string[] = [];
          let severity: 'high' | 'medium' = 'medium';

          const attendDays = s.attendanceDaysMissed || 0;
          const attendPct = Math.max(0, Math.round(100 - (attendDays / 30) * 100));

          if (s.cgpa !== undefined && s.cgpa < 1.5) {
            reasons.push('Low CGPA');
            if (s.cgpa <= 1.0) severity = 'high';
          }
          if (attendPct < 75) {
            reasons.push('Low Attendance');
            if (attendPct < 60) severity = 'high';
          }
          if (s.academicStanding === AcademicStanding.PROBATION || s.academicStanding === AcademicStanding.REPEAT) {
            reasons.push(s.academicStanding);
            severity = 'high';
          }
          if (s.failedCoursesCount !== undefined && s.failedCoursesCount > 2) {
            reasons.push(`${s.failedCoursesCount} Failed Courses`);
          }

          if (reasons.length > 0) {
            flagged.push({
              id: s.id,
              name: s.name,
              studentId: s.studentId,
              programme: s.programme,
              level: s.level,
              cgpa: s.cgpa,
              attendancePct: attendPct,
              academicStanding: s.academicStanding,
              failedCoursesCount: s.failedCoursesCount,
              reasons,
              severity,
            });
          }
        });

        flagged.sort((a, b) => {
          if (a.severity !== b.severity) return a.severity === 'high' ? -1 : 1;
          return a.name.localeCompare(b.name);
        });

        setStudents(flagged);
      } catch (e) {
        console.error('Failed to load early warning data:', e);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const filtered = activeTab === 'all'
    ? students
    : activeTab === 'high'
      ? students.filter((s) => s.severity === 'high')
      : students.filter((s) => s.severity === 'medium');

  const highCount = students.filter((s) => s.severity === 'high').length;
  const medCount = students.filter((s) => s.severity === 'medium').length;

  const columns = [
    {
      key: 'name',
      header: 'Student',
      sortable: true,
      render: (row: AtRiskStudent) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-white">{row.name}</p>
          <p className="text-xs text-slate-400">{row.studentId || row.id}</p>
        </div>
      ),
    },
    {
      key: 'programme',
      header: 'Programme',
      sortable: true,
      render: (row: AtRiskStudent) => (
        <span className="text-sm">{row.programme || '—'}</span>
      ),
    },
    {
      key: 'level',
      header: 'Level',
      sortable: true,
      render: (row: AtRiskStudent) => (
        <span className="text-sm">{row.level ? `L${row.level}00` : '—'}</span>
      ),
    },
    {
      key: 'cgpa',
      header: 'CGPA',
      sortable: true,
      render: (row: AtRiskStudent) => (
        <Badge variant={row.cgpa !== undefined && row.cgpa < 1.0 ? 'danger' : row.cgpa !== undefined && row.cgpa < 1.5 ? 'warning' : 'success'}>
          {row.cgpa !== undefined ? row.cgpa.toFixed(2) : '—'}
        </Badge>
      ),
    },
    {
      key: 'attendancePct',
      header: 'Attendance',
      sortable: true,
      render: (row: AtRiskStudent) => (
        <Badge variant={row.attendancePct < 60 ? 'danger' : row.attendancePct < 75 ? 'warning' : 'success'}>
          {row.attendancePct}%
        </Badge>
      ),
    },
    {
      key: 'academicStanding',
      header: 'Standing',
      render: (row: AtRiskStudent) => {
        if (!row.academicStanding) return <span className="text-slate-400">—</span>;
        const variant = row.academicStanding === AcademicStanding.PROBATION || row.academicStanding === AcademicStanding.REPEAT
          ? 'danger'
          : 'success';
        return <Badge variant={variant}>{row.academicStanding}</Badge>;
      },
    },
    {
      key: 'severity',
      header: 'Risk',
      render: (row: AtRiskStudent) => (
        <Badge variant={row.severity === 'high' ? 'danger' : 'warning'} dot>
          {row.severity === 'high' ? 'High' : 'Medium'}
        </Badge>
      ),
    },
    {
      key: 'reasons',
      header: 'Flags',
      render: (row: AtRiskStudent) => (
        <div className="flex flex-wrap gap-1">
          {row.reasons.map((r) => (
            <Badge key={r} variant="neutral" size="sm">{r}</Badge>
          ))}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Early Warning System"
        subtitle={`${students.length} at-risk students identified`}
        icon="fa-solid fa-triangle-exclamation"
      />

      <Tabs
        variant="pills"
        tabs={[
          { key: 'all', label: 'All At-Risk', count: students.length },
          { key: 'high', label: 'High Risk', count: highCount, icon: 'fa-solid fa-circle-exclamation' },
          { key: 'medium', label: 'Medium Risk', count: medCount, icon: 'fa-solid fa-circle-info' },
        ]}
        activeKey={activeTab}
        onChange={setActiveTab}
      />

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <Card className="text-center">
          <p className="text-3xl font-bold text-slate-900 dark:text-white">{students.length}</p>
          <p className="text-xs text-slate-500 mt-1">Total Flagged</p>
        </Card>
        <Card className="text-center">
          <p className="text-3xl font-bold text-red-600">{highCount}</p>
          <p className="text-xs text-slate-500 mt-1">High Risk</p>
        </Card>
        <Card className="text-center">
          <p className="text-3xl font-bold text-amber-600">{medCount}</p>
          <p className="text-xs text-slate-500 mt-1">Medium Risk</p>
        </Card>
        <Card className="text-center">
          <p className="text-3xl font-bold text-slate-400">
            {students.filter((s) => s.reasons.includes('Low CGPA')).length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Low CGPA</p>
        </Card>
      </div>

      <DataTable
        columns={columns}
        data={filtered}
        loading={loading}
        pageSize={15}
        emptyIcon="fa-solid fa-shield-check"
        emptyTitle="No at-risk students"
        emptyDescription="All students are in good standing."
        rowKey={(row) => row.id}
      />
    </div>
  );
};

export default EarlyWarning;

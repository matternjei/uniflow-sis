import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  exportStudentAnalyticsCsv,
  fetchAcademicSessions,
  fetchDepartments,
  fetchProgrammes,
  getDashboardLevelCounts,
  getStudentAnalytics,
} from '../services/dataService';
import type { AcademicSession, StudentAnalyticsFilters } from '../types';

const PAGE_SIZE = 50;

const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = (props) => (
  <select
    {...props}
    className="h-11 rounded-2xl border border-[#bec9c5] bg-white px-3 text-sm font-semibold text-slate-700 outline-none focus:border-[#00695c] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
  />
);

const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = (props) => (
  <input
    {...props}
    className="h-11 rounded-2xl border border-[#bec9c5] bg-white px-3 text-sm font-semibold text-slate-700 outline-none focus:border-[#00695c] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
  />
);

const sessionYearOptions = (sessions?: AcademicSession[]) => {
  const years = new Set<number>();
  (sessions ?? []).forEach(session => {
    years.add(Number(session.startYear));
    years.add(Number(session.startYear) + 1);
  });
  return Array.from(years).sort((a, b) => b - a);
};

const StudentAnalytics: React.FC = () => {
  const [filters, setFilters] = useState<StudentAnalyticsFilters>({ page: 1, pageSize: PAGE_SIZE });
  const [compareSessionId, setCompareSessionId] = useState('');

  const sessionsQ = useQuery({ queryKey: ['student-analytics-sessions'], queryFn: fetchAcademicSessions });
  const departmentsQ = useQuery({ queryKey: ['student-analytics-departments'], queryFn: fetchDepartments });
  const programmesQ = useQuery({ queryKey: ['student-analytics-programmes'], queryFn: fetchProgrammes });

  const selectedSession = filters.academicSessionId || sessionsQ.data?.[0]?.id;
  const effectiveFilters = useMemo(
    () => ({ ...filters, academicSessionId: selectedSession, pageSize: PAGE_SIZE }),
    [filters, selectedSession],
  );

  const analyticsQ = useQuery({
    queryKey: ['student-analytics', effectiveFilters],
    queryFn: () => getStudentAnalytics(effectiveFilters),
    enabled: Boolean(selectedSession),
  });

  const currentLevelsQ = useQuery({
    queryKey: ['student-analytics-current-levels', selectedSession],
    queryFn: () => getDashboardLevelCounts({ academicSessionId: selectedSession }),
    enabled: Boolean(selectedSession && compareSessionId),
  });
  const compareLevelsQ = useQuery({
    queryKey: ['student-analytics-compare-levels', compareSessionId],
    queryFn: () => getDashboardLevelCounts({ academicSessionId: compareSessionId }),
    enabled: Boolean(compareSessionId),
  });

  const setFilter = (key: keyof StudentAnalyticsFilters, value: string | number | undefined) => {
    setFilters(prev => ({ ...prev, [key]: value || undefined, page: key === 'page' ? Number(value) : 1 }));
  };

  const exportCsv = async () => {
    const csv = await exportStudentAnalyticsCsv(effectiveFilters);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'student-analytics.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const yearOptions = sessionYearOptions(sessionsQ.data);
  const rows = analyticsQ.data?.results ?? [];
  const selectedProgrammes = (programmesQ.data ?? []).filter(programme => {
    if (filters.programme && programme.name !== filters.programme) return false;
    const department = (departmentsQ.data ?? []).find(dept => dept.id === programme.departmentId)?.name;
    if (filters.department && department && department !== filters.department) return false;
    return true;
  });
  const maxProgrammeYears = Math.max(0, ...selectedProgrammes.map(programme => Number(programme.durationYears || 0)));
  const levelOptions = Array.from(
    new Set([
      ...Array.from({ length: maxProgrammeYears || 4 }, (_, index) => (index + 1) * 100),
      ...(analyticsQ.data?.results ?? []).map(row => row.level),
      ...(currentLevelsQ.data?.levels ?? []).map(row => row.level),
    ]),
  )
    .filter(level => level > 0 && level <= Math.max((maxProgrammeYears || 4) * 100, 400))
    .sort((a, b) => a - b);
  const currentByLevel = new Map((currentLevelsQ.data?.levels ?? []).map(row => [row.level, row.total]));
  const compareByLevel = new Map((compareLevelsQ.data?.levels ?? []).map(row => [row.level, row.total]));
  const compareRows = Array.from(new Set([...currentByLevel.keys(), ...compareByLevel.keys()])).sort((a, b) => a - b);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-[#003d35] dark:text-white">Student Analytics</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Population, graduation readiness, completion timing, and session comparison.</p>
        </div>
        <button
          onClick={exportCsv}
          disabled={!analyticsQ.data?.count}
          className="inline-flex h-11 items-center gap-2 rounded-2xl bg-[#004f45] px-4 text-sm font-bold text-white shadow-sm hover:bg-[#00695c] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <i className="fa-solid fa-file-csv" />
          Export CSV
        </button>
      </div>

      <section className="rounded-[24px] border border-[#bec9c5]/60 bg-white p-4 shadow-[0_10px_30px_rgba(0,77,64,0.05)] dark:border-slate-700 dark:bg-slate-900">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Select value={String(selectedSession ?? '')} onChange={event => setFilter('academicSessionId', event.target.value)}>
            {(sessionsQ.data ?? []).map(session => <option key={session.id} value={session.id}>{session.label}</option>)}
          </Select>
          <Select value={filters.department ?? ''} onChange={event => setFilter('department', event.target.value)}>
            <option value="">All departments</option>
            {(departmentsQ.data ?? []).map(dept => <option key={dept.id} value={dept.name}>{dept.name}</option>)}
          </Select>
          <Select value={filters.programme ?? ''} onChange={event => setFilter('programme', event.target.value)}>
            <option value="">All programmes</option>
            {(programmesQ.data ?? []).map(programme => <option key={programme.id} value={programme.name}>{programme.name}</option>)}
          </Select>
          <Select value={filters.level ?? ''} onChange={event => setFilter('level', event.target.value)}>
            <option value="">All levels</option>
            {levelOptions.map(level => <option key={level} value={level}>Level {level}</option>)}
          </Select>
          <Select value={filters.gender ?? ''} onChange={event => setFilter('gender', event.target.value)}>
            <option value="">All genders</option>
            <option value="MALE">Male</option>
            <option value="FEMALE">Female</option>
          </Select>
          <Select value={filters.completionYear ?? ''} onChange={event => setFilter('completionYear', event.target.value)}>
            <option value="">Any completion year</option>
            {yearOptions.map(year => <option key={year} value={year}>{year}</option>)}
          </Select>
          <Select value={filters.graduationYear ?? ''} onChange={event => setFilter('graduationYear', event.target.value)}>
            <option value="">Any graduation year</option>
            {yearOptions.map(year => <option key={year} value={year}>{year}</option>)}
          </Select>
          <Input value={filters.search ?? ''} onChange={event => setFilter('search', event.target.value)} placeholder="Search student or name" />
        </div>
      </section>

      <section className="rounded-[24px] border border-[#bec9c5]/60 bg-white p-4 shadow-[0_10px_30px_rgba(0,77,64,0.05)] dark:border-slate-700 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#004f45] dark:text-teal-100">Compare with Session</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">Deltas load after a comparison session is selected.</p>
          </div>
          <Select value={compareSessionId} onChange={event => setCompareSessionId(event.target.value)}>
            <option value="">Select comparison</option>
            {(sessionsQ.data ?? []).filter(session => String(session.id) !== String(selectedSession ?? '')).map(session => (
              <option key={session.id} value={session.id}>{session.label}</option>
            ))}
          </Select>
        </div>
        {compareSessionId ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            {compareRows.map(level => {
              const current = currentByLevel.get(level) ?? 0;
              const previous = compareByLevel.get(level) ?? 0;
              const delta = current - previous;
              return (
                <div key={level} className="rounded-2xl border border-[#bec9c5]/60 bg-[#f7fbfa] p-3 dark:border-slate-700 dark:bg-slate-800">
                  <p className="text-xs font-bold uppercase tracking-widest text-slate-500">Level {level}</p>
                  <p className="mt-1 text-xl font-black text-[#003d35] dark:text-white">
                    {current} students, {delta >= 0 ? '+' : ''}{delta} from {compareLevelsQ.data?.academicSessionLabel ?? 'selected session'}
                  </p>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-slate-500 dark:text-slate-400">Select a session to compare level counts.</p>
        )}
      </section>

      <section className="overflow-hidden rounded-[24px] border border-[#bec9c5]/60 bg-white shadow-[0_10px_30px_rgba(0,77,64,0.05)] dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#bec9c5]/50 p-4 dark:border-slate-800">
          <h2 className="text-lg font-bold text-[#004f45] dark:text-teal-100">Students</h2>
          <p className="text-sm font-semibold text-slate-500">{analyticsQ.data?.count ?? 0} result(s)</p>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-[#bec9c5]/50 text-sm dark:divide-slate-800">
            <thead className="bg-[#f7fbfa] text-left text-xs font-bold uppercase tracking-widest text-slate-500 dark:bg-slate-800">
              <tr>
                <th className="px-4 py-3">Student</th>
                <th className="px-4 py-3">Department</th>
                <th className="px-4 py-3">Programme</th>
                <th className="px-4 py-3">Level</th>
                <th className="px-4 py-3">Gender</th>
                <th className="px-4 py-3">Completion</th>
                <th className="px-4 py-3">Graduation</th>
                <th className="px-4 py-3">Eligible</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#bec9c5]/40 dark:divide-slate-800">
              {analyticsQ.isLoading ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-500">Loading student analytics...</td></tr>
              ) : rows.length ? rows.map(row => (
                <tr key={row.studentId} className="hover:bg-[#f7fbfa] dark:hover:bg-slate-800/80">
                  <td className="px-4 py-3">
                    <p className="font-bold text-[#1b1c1c] dark:text-white">{row.name}</p>
                    <p className="text-xs text-slate-500">{row.studentId}</p>
                  </td>
                  <td className="px-4 py-3">{row.department}</td>
                  <td className="px-4 py-3">{row.programme}</td>
                  <td className="px-4 py-3">Level {row.level}</td>
                  <td className="px-4 py-3">{row.gender}</td>
                  <td className="px-4 py-3">{row.completionSession || 'Not complete'}</td>
                  <td className="px-4 py-3">{row.graduationYear || 'Not assigned'}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-1 text-xs font-bold ${row.graduationEligible ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                      {row.graduationEligible ? 'Eligible' : 'Pending'}
                    </span>
                  </td>
                </tr>
              )) : (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-500">No students match the selected filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#bec9c5]/50 p-4 dark:border-slate-800">
          <button
            onClick={() => setFilter('page', Math.max(1, Number(filters.page ?? 1) - 1))}
            disabled={(analyticsQ.data?.page ?? 1) <= 1}
            className="rounded-2xl border border-[#bec9c5] px-4 py-2 text-sm font-bold text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200"
          >
            Previous
          </button>
          <span className="text-sm font-semibold text-slate-500">Page {analyticsQ.data?.page ?? 1} of {analyticsQ.data?.numPages ?? 1}</span>
          <button
            onClick={() => setFilter('page', Math.min(analyticsQ.data?.numPages ?? 1, Number(filters.page ?? 1) + 1))}
            disabled={(analyticsQ.data?.page ?? 1) >= (analyticsQ.data?.numPages ?? 1)}
            className="rounded-2xl border border-[#bec9c5] px-4 py-2 text-sm font-bold text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200"
          >
            Next
          </button>
        </div>
      </section>
    </div>
  );
};

export default StudentAnalytics;

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  fetchAcademicSessions,
  getDashboardEarlierCompletion,
  getDashboardGraduationEligible,
  getDashboardLevelCounts,
  getDashboardProgrammeCounts,
} from '../../services/dataService';
import type { DashboardLevelCountsResponse, DashboardProgrammeCountsResponse } from '../../types';

const Card: React.FC<{
  title: string;
  icon: string;
  loading: boolean;
  total?: number;
  children: React.ReactNode;
  expandable?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
}> = ({ title, icon, loading, total, children, expandable = false, expanded = false, onToggle }) => (
  <section className="rounded-[20px] border border-[#bec9c5]/60 bg-white p-4 shadow-[0_10px_30px_rgba(0,77,64,0.05)] dark:border-slate-700 dark:bg-slate-900">
    <div className="flex items-start justify-between gap-3">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-[#00695c] dark:text-teal-300">{title}</p>
        <p className="mt-2 text-3xl font-black text-[#003d35] dark:text-white">{loading ? '...' : total ?? 0}</p>
      </div>
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#dff7f2] text-[#005046] dark:bg-teal-900/30 dark:text-teal-200">
        <i className={`${icon} text-lg`} />
      </span>
    </div>
    <div className="mt-4 min-h-[72px]">{loading ? <Skeleton /> : children}</div>
    {expandable && !loading && (
      <button
        type="button"
        onClick={onToggle}
        className="mt-3 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-[#00695c] hover:text-[#004f45] dark:text-teal-300"
      >
        {expanded ? 'Collapse' : 'Expand'}
        <i className={`fa-solid fa-chevron-${expanded ? 'up' : 'down'}`} />
      </button>
    )}
  </section>
);

const Skeleton = () => (
  <div className="space-y-2">
    <div className="h-3 w-5/6 rounded-full bg-slate-200 dark:bg-slate-800" />
    <div className="h-3 w-2/3 rounded-full bg-slate-200 dark:bg-slate-800" />
    <div className="h-3 w-4/6 rounded-full bg-slate-200 dark:bg-slate-800" />
  </div>
);

const genderLine = (gender?: Record<string, number>) => {
  const parts = [
    `M ${gender?.Male ?? 0}`,
    `F ${gender?.Female ?? 0}`,
    `U ${gender?.Unknown ?? 0}`,
  ];
  return parts.join(' · ');
};

const TopProgrammeList: React.FC<{ data?: DashboardProgrammeCountsResponse; empty: string; expanded?: boolean }> = ({ data, empty, expanded = false }) => {
  const allRows = data?.programmes ?? [];
  const rows = expanded ? allRows : allRows.slice(0, 3);
  if (!rows.length) return <p className="text-sm text-slate-500 dark:text-slate-400">{empty}</p>;
  return (
    <div className="space-y-2">
      {rows.map(row => (
        <div key={`${row.department}-${row.programme}`} className="rounded-xl border border-transparent py-1 text-sm">
          <div className="flex items-center justify-between gap-3">
            <span className="min-w-0 truncate font-semibold text-[#1b1c1c] dark:text-slate-100">{row.programme}</span>
            <span className="shrink-0 text-xs font-bold text-slate-500 dark:text-slate-400">{row.total} · {genderLine(row.gender)}</span>
          </div>
          {expanded && (
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span>{row.department}</span>
              {row.completionSessions && Object.keys(row.completionSessions).length > 0 && (
                <span>{Object.entries(row.completionSessions).map(([label, count]) => `${label}: ${count}`).join(' · ')}</span>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

const LevelList: React.FC<{ data?: DashboardLevelCountsResponse; expanded?: boolean }> = ({ data, expanded = false }) => {
  const rows = data?.levels ?? [];
  if (!rows.length) return <p className="text-sm text-slate-500 dark:text-slate-400">No active students in this academic session.</p>;
  return (
    <div className="space-y-2">
      {rows.map(row => (
        <div key={row.level} className="text-sm">
          <div className="flex items-center justify-between gap-3">
            <span className="font-semibold text-[#1b1c1c] dark:text-slate-100">Level {row.level}</span>
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">{row.total} · {genderLine(row.gender)}</span>
          </div>
          {expanded && (
            <div className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
              Male {row.gender.Male ?? 0} · Female {row.gender.Female ?? 0} · Unknown {row.gender.Unknown ?? 0}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

const StudentAnalyticsSummary: React.FC = () => {
  const navigate = useNavigate();
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const sessionsQ = useQuery({ queryKey: ['dashboard-analytics-sessions'], queryFn: fetchAcademicSessions });
  const session = sessionsQ.data?.[0];
  const params = session ? { academicSessionId: session.id } : undefined;
  const enabled = Boolean(session);

  const levelsQ = useQuery({
    queryKey: ['dashboard-level-counts', session?.id],
    queryFn: () => getDashboardLevelCounts(params),
    enabled,
  });
  const programmesQ = useQuery({
    queryKey: ['dashboard-programme-counts', session?.id],
    queryFn: () => getDashboardProgrammeCounts(params),
    enabled,
  });
  const eligibleQ = useQuery({
    queryKey: ['dashboard-graduation-eligible', session?.id],
    queryFn: () => getDashboardGraduationEligible(params),
    enabled,
  });
  const earlierQ = useQuery({
    queryKey: ['dashboard-earlier-completion', session?.id],
    queryFn: () => getDashboardEarlierCompletion(params),
    enabled,
  });

  const loadingSession = sessionsQ.isLoading || !enabled;
  const toggle = (key: string) => setExpandedCards(prev => ({ ...prev, [key]: !prev[key] }));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-bold text-[#004f45] dark:text-teal-100">Student Analytics</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">{session?.label ?? 'Loading academic session'}</p>
        </div>
        <button
          onClick={() => navigate('/student-analytics')}
          className="inline-flex items-center gap-2 rounded-2xl bg-[#004f45] px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-[#00695c]"
        >
          <i className="fa-solid fa-chart-column" />
          Open Analytics
        </button>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-4">
        <Card
          title="Current Students"
          icon="fa-solid fa-layer-group"
          loading={loadingSession || levelsQ.isLoading}
          total={levelsQ.data?.total}
          expandable={(levelsQ.data?.levels?.length ?? 0) > 0}
          expanded={!!expandedCards.levels}
          onToggle={() => toggle('levels')}
        >
          <LevelList data={levelsQ.data} expanded={!!expandedCards.levels} />
        </Card>
        <Card
          title="Department & Programme"
          icon="fa-solid fa-building-columns"
          loading={loadingSession || programmesQ.isLoading}
          total={programmesQ.data?.total}
          expandable={(programmesQ.data?.programmes?.length ?? 0) > 0}
          expanded={!!expandedCards.programmes}
          onToggle={() => toggle('programmes')}
        >
          <TopProgrammeList data={programmesQ.data} empty="No programme population found." expanded={!!expandedCards.programmes} />
        </Card>
        <Card
          title="Graduation Eligible"
          icon="fa-solid fa-user-check"
          loading={loadingSession || eligibleQ.isLoading}
          total={eligibleQ.data?.total}
          expandable={(eligibleQ.data?.programmes?.length ?? 0) > 0}
          expanded={!!expandedCards.eligible}
          onToggle={() => toggle('eligible')}
        >
          <TopProgrammeList data={eligibleQ.data} empty="No students are currently graduation eligible." expanded={!!expandedCards.eligible} />
        </Card>
        <Card
          title="Earlier Completion"
          icon="fa-solid fa-clock-rotate-left"
          loading={loadingSession || earlierQ.isLoading}
          total={earlierQ.data?.total}
          expandable={(earlierQ.data?.programmes?.length ?? 0) > 0}
          expanded={!!expandedCards.earlier}
          onToggle={() => toggle('earlier')}
        >
          <TopProgrammeList data={earlierQ.data} empty="No earlier-completion records for this session." expanded={!!expandedCards.earlier} />
        </Card>
      </div>
    </div>
  );
};

export default StudentAnalyticsSummary;

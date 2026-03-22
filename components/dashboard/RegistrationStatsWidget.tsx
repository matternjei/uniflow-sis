import React, { useState, useEffect } from 'react';
import { fetchStudents } from '../../services/firebaseService';
import { Student } from '../../types';
import { Card, Skeleton } from '../ui';

interface RegStats {
  active: number;
  suspended: number;
  other: number;
  total: number;
}

const Bar: React.FC<{ pct: number; color: string }> = ({ pct, color }) => (
  <div className="w-full h-3 bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden">
    <div
      className="h-full rounded-full transition-all duration-500"
      style={{ width: `${Math.min(pct, 100)}%`, backgroundColor: color }}
    />
  </div>
);

const RegistrationStatsWidget: React.FC = () => {
  const [stats, setStats] = useState<RegStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const students: Student[] = await fetchStudents();
        const active = students.filter((s) => s.status === 'Active').length;
        const suspended = students.filter((s) => s.status === 'Suspended').length;
        const other = students.filter(
          (s) => s.status !== 'Active' && s.status !== 'Suspended'
        ).length;
        setStats({ active, suspended, other, total: students.length });
      } catch (e) {
        console.error('RegistrationStatsWidget error:', e);
        setError(true);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const pct = (n: number) =>
    stats && stats.total > 0 ? Math.round((n / stats.total) * 100) : 0;

  const rows = stats
    ? [
        { label: 'Active', count: stats.active, color: '#10b981', p: pct(stats.active) },
        { label: 'Suspended', count: stats.suspended, color: '#f59e0b', p: pct(stats.suspended) },
        { label: 'Alumni / Withdrawn', count: stats.other, color: '#94a3b8', p: pct(stats.other) },
      ]
    : [];

  return (
    <Card>
      <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100 mb-4">
        Student Registration Status
      </h3>
      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} variant="rectangular" height="36px" />
          ))}
        </div>
      ) : error ? (
        <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">
          Unable to load student data.
        </p>
      ) : (
        <>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            {stats?.total ?? 0} students total
          </p>
          <div className="space-y-4">
            {rows.map(({ label, count, color, p }) => (
              <div key={label}>
                <div className="flex justify-between items-center mb-1">
                  <span className="text-sm text-slate-700 dark:text-slate-300">{label}</span>
                  <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    {count}{' '}
                    <span className="font-normal text-slate-400 dark:text-slate-500">({p}%)</span>
                  </span>
                </div>
                <Bar pct={p} color={color} />
              </div>
            ))}
          </div>
        </>
      )}
    </Card>
  );
};

export default RegistrationStatsWidget;

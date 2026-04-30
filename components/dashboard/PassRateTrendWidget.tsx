import React, { useState, useEffect } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell } from 'recharts';
import { getCoursePassRates, CoursePassRate } from '../../services/dataService';
import { Card, Skeleton } from '../ui';

const PassRateTrendWidget: React.FC = () => {
  const [data, setData] = useState<CoursePassRate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const rates = await getCoursePassRates();
        const sorted = [...rates]
          .sort((a, b) => b.passRate - a.passRate)
          .slice(0, 10);
        setData(sorted);
      } catch (e) {
        console.error('PassRateTrendWidget error:', e);
        setError(true);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const getBarColor = (passRate: number) => {
    if (passRate > 70) return '#10b981'; // green
    if (passRate >= 50) return '#f59e0b'; // amber
    return '#ef4444'; // red
  };

  return (
    <Card>
      <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100 mb-4">
        Course Pass Rates
      </h3>
      {loading ? (
        <div className="space-y-3">
          <Skeleton variant="rectangular" height="220px" />
        </div>
      ) : error ? (
        <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">
          Unable to load pass rate data.
        </p>
      ) : data.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">
          No published results found.
        </p>
      ) : (
        <div className="h-[220px] min-h-[220px] min-w-0 w-full overflow-hidden">
          <ResponsiveContainer width="100%" height={220} minWidth={1}>
            <BarChart data={data} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis
                dataKey="courseCode"
                tick={{ fontSize: 11, fill: '#64748b' }}
                interval={0}
                angle={-35}
                textAnchor="end"
                height={48}
              />
              <YAxis
                domain={[0, 100]}
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickFormatter={(v) => `${v}%`}
              />
              <Tooltip
                formatter={(value: number) => [`${value}%`, 'Pass Rate']}
                contentStyle={{ fontSize: 12 }}
              />
              <Bar dataKey="passRate" radius={[4, 4, 0, 0]}>
                {data.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={getBarColor(entry.passRate)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
};

export default PassRateTrendWidget;

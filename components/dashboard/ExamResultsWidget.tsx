import React, { useState, useEffect } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { fetchAllResults } from '../../services/dataService';
import { ResultStatus } from '../../types';
import { Card } from '../ui';

const COLORS = { pass: '#7c3aed', fail: '#f97316' };

interface CourseResult {
  course: string;
  pass: number;
  fail: number;
}

const FAIL_GRADES = ['F', 'E'];

const ExamResultsWidget: React.FC = () => {
  const [data, setData] = useState<CourseResult[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const allResults = await fetchAllResults();
        // Only count published/approved results
        const published = allResults.filter(r =>
          r.status === ResultStatus.PUBLISHED || r.status === ResultStatus.APPROVED
        );

        // Group by courseCode and compute pass/fail
        const courseMap = new Map<string, { pass: number; fail: number }>();
        for (const r of published) {
          const code = r.courseCode || 'Unknown';
          if (!courseMap.has(code)) courseMap.set(code, { pass: 0, fail: 0 });
          const entry = courseMap.get(code)!;
          if (FAIL_GRADES.includes(r.grade)) {
            entry.fail++;
          } else {
            entry.pass++;
          }
        }

        // Convert to array, sort by total count descending, take top 8
        const chartData: CourseResult[] = Array.from(courseMap.entries())
          .map(([course, counts]) => ({ course, ...counts }))
          .sort((a, b) => (b.pass + b.fail) - (a.pass + a.fail))
          .slice(0, 8);

        setData(chartData);
      } catch (e) {
        console.error('Failed to load exam results', e);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  return (
    <Card padding="md">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-bold text-slate-800 dark:text-white">All Exam Results</h3>
        <div className="flex items-center gap-3 text-[10px]">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: COLORS.pass }} />
            <span className="text-slate-500">Pass</span>
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: COLORS.fail }} />
            <span className="text-slate-500">Fail</span>
          </span>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-48">
          <i className="fa-solid fa-spinner fa-spin text-slate-300 text-xl"></i>
        </div>
      ) : data.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-48 text-slate-400">
          <i className="fa-regular fa-chart-bar text-3xl mb-2"></i>
          <p className="text-xs">No exam results available yet</p>
        </div>
      ) : (
        <div className="h-52 min-h-52 min-w-0 w-full overflow-hidden">
          <ResponsiveContainer width="100%" height={208} minWidth={1}>
            <BarChart data={data} barGap={2} barSize={16}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis
                dataKey="course"
                tick={{ fontSize: 10, fill: '#94a3b8' }}
                axisLine={false}
                tickLine={false}
                interval={0}
                angle={-25}
                textAnchor="end"
                height={50}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                axisLine={false}
                tickLine={false}
                width={30}
              />
              <Tooltip
                contentStyle={{
                  borderRadius: 12,
                  border: 'none',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
                  fontSize: 12,
                }}
              />
              <Bar dataKey="pass" name="Pass" fill={COLORS.pass} radius={[4, 4, 0, 0]} />
              <Bar dataKey="fail" name="Fail" fill={COLORS.fail} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
};

export default ExamResultsWidget;

import React, { useState, useEffect } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, LineChart, Line, Legend
} from 'recharts';
import StatCard from '../components/StatCard';
import { PageHeader, Card, Badge, Button, EmptyState } from '../components/ui';
import { ResultStatus, User } from '../types';
import { buildStaffIdentityIndex } from '../utils/staffIdentity';
import {
  fetchAllResults, fetchAllAssessments, fetchMountedCourses, fetchStaffUsers
} from '../services/dataService';

interface TutorStat {
  name: string;
  passRate: number;
  avgRating: number;
  totalResults: number;
  totalAssessments: number;
}

interface CourseStat {
  name: string;
  pass: number;
  fail: number;
}

const StaffAnalytics: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tutorStats, setTutorStats] = useState<TutorStat[]>([]);
  const [courseStats, setCourseStats] = useState<CourseStat[]>([]);
  const [summary, setSummary] = useState({ avgPassRate: 0, totalStaff: 0, totalPublished: 0 });
  const [staffUsers, setStaffUsers] = useState<User[]>([]);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const [allResults, assessments, mounted, staffData] = await Promise.all([
        fetchAllResults(),
        fetchAllAssessments(),
        fetchMountedCourses(),
        fetchStaffUsers(),
      ]);

      setStaffUsers(staffData);

      const published = allResults.filter(r => r.status === ResultStatus.PUBLISHED);

      // Build tutor → mountIds map
      const tutorMounts: Record<string, string[]> = {};
      for (const mount of mounted.raw) {
        if (!mount.tutorId) continue;
        if (!tutorMounts[mount.tutorId]) tutorMounts[mount.tutorId] = [];
        tutorMounts[mount.tutorId].push(mount.mountId || mount.courseId);
      }

      // Per-tutor stats
      const { ownerOf } = buildStaffIdentityIndex(staffData);
      const stats: TutorStat[] = staffData.map(tutor => {
        const mountIds = new Set(Object.entries(tutorMounts)
          .filter(([key]) => ownerOf.get(key) === tutor)
          .flatMap(([, ids]) => ids));
        const tutorResults = published.filter(r => mountIds.has(r.mountId || ''));
        const passCount = tutorResults.filter(r => !['E', 'F'].includes(r.grade)).length;
        const passRate = tutorResults.length > 0 ? Math.round((passCount / tutorResults.length) * 100) : 0;

        const tutorAssessments = assessments.filter(a => ownerOf.get(String(a.tutorId)) === tutor);
        let totalRating = 0, ratingCount = 0;
        tutorAssessments.forEach(a => {
          Object.values(a.responses || {}).forEach(v => {
            if (typeof v === 'number') { totalRating += v; ratingCount++; }
          });
        });
        const avgRating = ratingCount > 0 ? Number((totalRating / ratingCount).toFixed(1)) : 0;

        return {
          name: tutor.name.split(' ').slice(-1)[0], // last name for chart
          passRate,
          avgRating,
          totalResults: tutorResults.length,
          totalAssessments: tutorAssessments.length,
        };
      }).filter(s => s.totalResults > 0 || s.totalAssessments > 0);

      // Per-course stats
      const courseMap: Record<string, { pass: number; fail: number }> = {};
      published.forEach(r => {
        if (!courseMap[r.courseCode]) courseMap[r.courseCode] = { pass: 0, fail: 0 };
        if (['E', 'F'].includes(r.grade)) courseMap[r.courseCode].fail++;
        else courseMap[r.courseCode].pass++;
      });
      const courses: CourseStat[] = Object.entries(courseMap)
        .map(([name, { pass, fail }]) => ({ name, pass, fail }))
        .sort((a, b) => (b.pass + b.fail) - (a.pass + a.fail))
        .slice(0, 8);

      const avgPassRate = stats.length > 0
        ? Math.round(stats.reduce((s, t) => s + t.passRate, 0) / stats.length)
        : 0;

      setTutorStats(stats);
      setCourseStats(courses);
      setSummary({ avgPassRate, totalStaff: stats.length, totalPublished: published.length });
    } catch (e) {
      console.error('Failed to load staff analytics:', e);
      setLoadError('Failed to load analytics data. Please refresh the page.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 pb-20">
      <PageHeader
        title="Staff Analytics"
        subtitle="Department performance overview from published results."
        icon="fa-solid fa-chart-line"
        actions={
          <Button variant="outline" size="sm" icon="fa-solid fa-rotate" onClick={loadData}>
            Refresh
          </Button>
        }
      />

      {loadError && (
          <div className="px-4 py-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 text-sm">
              <i className="fa-solid fa-triangle-exclamation mr-2"></i>{loadError}
          </div>
      )}

      {loading ? (
        <div className="p-20 text-center">
          <div className="w-10 h-10 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-slate-500">Computing analytics...</p>
        </div>
      ) : tutorStats.length === 0 && courseStats.length === 0 ? (
        <>
          {/* Summary cards (zeros are meaningful here) */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <StatCard title="Active Staff" value={String(staffUsers.length)} icon="fa-solid fa-users-gear" color="amber" />
            <StatCard title="Published Results" value="0" icon="fa-solid fa-chart-pie" color="purple" />
            <StatCard title="Avg Pass Rate" value="N/A" icon="fa-solid fa-percent" color="green" />
          </div>
          <Card>
            <EmptyState
              icon="fa-solid fa-chart-bar"
              title="No Results Data Yet"
              description="Analytics will appear once results are published by tutors."
            />
          </Card>
        </>
      ) : (
        <>
          {/* Summary stat cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <StatCard title="Active Staff (with data)" value={String(summary.totalStaff)} icon="fa-solid fa-users-gear" color="amber" />
            <StatCard title="Published Results" value={String(summary.totalPublished)} icon="fa-solid fa-file-circle-check" color="blue" />
            <StatCard title="Avg Pass Rate" value={`${summary.avgPassRate}%`} icon="fa-solid fa-percent" color="green" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Course Pass/Fail Chart */}
            {courseStats.length > 0 && (
              <Card>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-1">Course Pass / Fail Rates</h3>
                <p className="text-xs text-slate-400 mb-4">Based on published results</p>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={courseStats}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        cursor={{ fill: 'transparent' }}
                        contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                      />
                      <Legend iconType="circle" />
                      <Bar dataKey="pass" name="Passed" fill="#10b981" radius={[4, 4, 0, 0]} barSize={24} />
                      <Bar dataKey="fail" name="Failed" fill="#ef4444" radius={[4, 4, 0, 0]} barSize={24} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            )}

            {/* Staff Pass Rate Chart */}
            {tutorStats.length > 0 && (
              <Card>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-1">Tutor Pass Rates</h3>
                <p className="text-xs text-slate-400 mb-4">% of students passing courses per tutor</p>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={tutorStats}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        formatter={(value: number, key: string) => key === 'passRate' ? [`${value}%`, 'Pass Rate'] : [value, key]}
                        contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                      />
                      <Legend iconType="circle" />
                      <Line type="monotone" dataKey="passRate" name="Pass Rate %" stroke="#3b82f6" strokeWidth={2} dot={{ r: 4 }} />
                      {tutorStats.some(t => t.avgRating > 0) && (
                        <Line type="monotone" dataKey="avgRating" name="Avg Rating (×20)" stroke="#f59e0b" strokeWidth={2} dot={{ r: 4 }}
                          // Scale 1–5 rating to 0–100 for visual comparison
                          data={tutorStats.map(t => ({ ...t, avgRating: t.avgRating * 20 }))}
                        />
                      )}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            )}
          </div>

          {/* Staff table */}
          <Card padding="none" header={<h3 className="font-bold text-slate-900 dark:text-white">Staff Performance Summary</h3>}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-slate-900/50">
                  <tr>
                    <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Tutor</th>
                    <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Results</th>
                    <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Pass Rate</th>
                    <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Avg Rating</th>
                    <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Evaluations</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                  {staffUsers.map(staff => {
                    const stat = tutorStats.find(t => {
                      const lastName = staff.name.split(' ').slice(-1)[0];
                      return t.name === lastName;
                    });
                    return (
                      <tr key={staff.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{staff.name}</td>
                        <td className="px-4 py-3 text-center text-slate-600 dark:text-slate-400">{stat?.totalResults ?? 0}</td>
                        <td className="px-4 py-3 text-center">
                          {stat && stat.totalResults > 0 ? (
                            <span className={`font-bold ${stat.passRate >= 70 ? 'text-emerald-600' : stat.passRate >= 50 ? 'text-amber-600' : 'text-red-600'}`}>
                              {stat.passRate}%
                            </span>
                          ) : <span className="text-slate-400 text-xs">No data</span>}
                        </td>
                        <td className="px-4 py-3 text-center">
                          {stat && stat.avgRating > 0 ? (
                            <span className="font-bold text-amber-600">{stat.avgRating} / 5.0</span>
                          ) : <span className="text-slate-400 text-xs">No ratings</span>}
                        </td>
                        <td className="px-4 py-3 text-center text-slate-600 dark:text-slate-400">{stat?.totalAssessments ?? 0}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
};

export default StaffAnalytics;

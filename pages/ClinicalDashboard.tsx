import React, { useState, useEffect } from 'react';
import {
  RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
  ResponsiveContainer, Tooltip,
} from 'recharts';
import { ClinicalSkillDefinition, ClinicalSkillLog, OsceScore, Student, UserRole } from '../types';
import {
    getSkillDefinitions,
    getStudentSkillProgress,
    getAllOsceStations,
    getOsceScoresForMount,
    fetchStudents,
    fetchActiveCoursesForEntry,
} from '../services/dataService';
import { useAuth } from '../context/AuthContext';
import { PageHeader, Card, Badge, PageLoader, ProgressBar } from '../components/ui';

const SKILL_CATEGORIES = [
  'Basic Nursing', 'Midwifery', 'Critical Care', 'Surgical Nursing',
  'Paediatric Nursing', 'Community Health', 'Mental Health', 'Other',
];

interface CategoryStats {
  category: string;
  total: number;
  logged: number;
  pct: number;
}

interface StudentRow {
  id: string;
  name: string;
  logged: number;
  total: number;
  pct: number;
}

function buildCategoryStats(
  definitions: ClinicalSkillDefinition[],
  logs: ClinicalSkillLog[],
): CategoryStats[] {
  const loggedSkillIds = new Set(logs.map(l => l.skillId));
  return SKILL_CATEGORIES.map(cat => {
    const defs = definitions.filter(d => d.category === cat && d.isActive);
    const logged = defs.filter(d => loggedSkillIds.has(d.id)).length;
    const total = defs.length;
    return { category: cat, total, logged, pct: total > 0 ? Math.round((logged / total) * 100) : 0 };
  });
}

function variantForPct(pct: number): 'success' | 'warning' | 'danger' | 'default' {
  if (pct >= 75) return 'success';
  if (pct >= 40) return 'warning';
  if (pct > 0)  return 'danger';
  return 'default';
}

// ── Student View ─────────────────────────────────────────────────────────────

interface StudentDashboardProps {
  definitions: ClinicalSkillDefinition[];
  logs: ClinicalSkillLog[];
  osceTotal: number | null;
  osceStationCount: number;
}

const StudentDashboard: React.FC<StudentDashboardProps> = ({
  definitions, logs, osceTotal, osceStationCount,
}) => {
  const stats = buildCategoryStats(definitions, logs);
  const radarData = stats.map(s => ({ subject: s.category.replace(' Nursing', '\nNursing'), value: s.pct }));
  const totalLogged = logs.length;
  const totalSkills = definitions.filter(d => d.isActive).length;
  const overallPct = totalSkills > 0 ? Math.round((new Set(logs.map(l => l.skillId)).size / totalSkills) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Summary strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Card padding="sm">
          <p className="text-xs text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Skills Logged</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white">{totalLogged}</p>
        </Card>
        <Card padding="sm">
          <p className="text-xs text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Skills Covered</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white">
            {new Set(logs.map(l => l.skillId)).size}
            <span className="text-sm font-normal text-slate-400 ml-1">/ {totalSkills}</span>
          </p>
        </Card>
        <Card padding="sm">
          <p className="text-xs text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Overall Coverage</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white">{overallPct}%</p>
        </Card>
        {osceTotal !== null ? (
          <Card padding="sm">
            <p className="text-xs text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">OSCE Total</p>
            <p className="text-2xl font-bold text-slate-900 dark:text-white">
              {osceTotal}
              <span className="text-sm font-normal text-slate-400 ml-1">/ {osceStationCount * 20}</span>
            </p>
          </Card>
        ) : (
          <Card padding="sm">
            <p className="text-xs text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">OSCE</p>
            <p className="text-sm text-slate-400 dark:text-slate-500 mt-1">No scores yet</p>
          </Card>
        )}
      </div>

      {/* Category progress bars + radar side by side on lg */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card header={<h2 className="font-semibold text-slate-900 dark:text-white">Progress by Category</h2>}>
          <div className="space-y-4">
            {stats.map(s => (
              <div key={s.category}>
                <ProgressBar
                  label={s.category}
                  value={s.pct}
                  showPercent
                  variant={variantForPct(s.pct)}
                  size="md"
                />
                <p className="text-xs text-slate-400 mt-0.5">{s.logged} of {s.total} skills logged</p>
              </div>
            ))}
          </div>
        </Card>

        <Card header={<h2 className="font-semibold text-slate-900 dark:text-white">Competency Radar</h2>}>
          {totalSkills === 0 ? (
            <p className="text-sm text-slate-400 py-8 text-center">No skill definitions found.</p>
          ) : (
            <ResponsiveContainer width="100%" height={320}>
              <RadarChart data={radarData} margin={{ top: 10, right: 30, bottom: 10, left: 30 }}>
                <PolarGrid stroke="#e2e8f0" />
                <PolarAngleAxis dataKey="subject" tick={{ fontSize: 11, fill: '#64748b' }} />
                <PolarRadiusAxis angle={90} domain={[0, 100]} tick={{ fontSize: 10, fill: '#94a3b8' }} />
                <Radar
                  name="Coverage %"
                  dataKey="value"
                  stroke="#0d9488"
                  fill="#0d9488"
                  fillOpacity={0.25}
                />
                <Tooltip formatter={(v: number) => [`${v}%`, 'Coverage']} />
              </RadarChart>
            </ResponsiveContainer>
          )}
        </Card>
      </div>
    </div>
  );
};

// ── Admin / HOD View ─────────────────────────────────────────────────────────

interface AdminDashboardProps {
  definitions: ClinicalSkillDefinition[];
  allStudentLogs: Map<string, ClinicalSkillLog[]>;
  students: Student[];
}

const AdminDashboard: React.FC<AdminDashboardProps> = ({ definitions, allStudentLogs, students }) => {
  const activeSkills = definitions.filter(d => d.isActive);
  const totalSkills = activeSkills.length;

  // Per-category cohort averages
  const categoryStats: CategoryStats[] = SKILL_CATEGORIES.map(cat => {
    const catDefs = activeSkills.filter(d => d.category === cat);
    const catTotal = catDefs.length;
    if (catTotal === 0) return { category: cat, total: 0, logged: 0, pct: 0 };
    const studentPcts = students.map(s => {
      const logs = allStudentLogs.get(s.id) ?? [];
      const loggedIds = new Set(logs.map(l => l.skillId));
      return catDefs.filter(d => loggedIds.has(d.id)).length / catTotal;
    });
    const avg = studentPcts.length > 0 ? studentPcts.reduce((a, b) => a + b, 0) / studentPcts.length : 0;
    return { category: cat, total: catTotal, logged: 0, pct: Math.round(avg * 100) };
  });

  // Per-student overall completion
  const studentRows: StudentRow[] = students.map(s => {
    const logs = allStudentLogs.get(s.id) ?? [];
    const logged = new Set(logs.map(l => l.skillId)).size;
    const pct = totalSkills > 0 ? Math.round((logged / totalSkills) * 100) : 0;
    return { id: s.id, name: s.name, logged, total: totalSkills, pct };
  }).sort((a, b) => a.pct - b.pct);

  const bottomStudents = studentRows.slice(0, 10);

  const totalStudents = students.length;
  const avgPct = studentRows.length > 0
    ? Math.round(studentRows.reduce((acc, r) => acc + r.pct, 0) / studentRows.length)
    : 0;
  const above75 = studentRows.filter(r => r.pct >= 75).length;

  return (
    <div className="space-y-6">
      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Card padding="sm">
          <p className="text-xs text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Total Students</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white">{totalStudents}</p>
        </Card>
        <Card padding="sm">
          <p className="text-xs text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Avg. Coverage</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white">{avgPct}%</p>
        </Card>
        <Card padding="sm">
          <p className="text-xs text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">≥75% Coverage</p>
          <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{above75}</p>
        </Card>
        <Card padding="sm">
          <p className="text-xs text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Total Skills</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white">{totalSkills}</p>
        </Card>
      </div>

      {/* Cohort category bars */}
      <Card header={<h2 className="font-semibold text-slate-900 dark:text-white">Cohort Completion by Category</h2>}>
        <div className="space-y-4">
          {categoryStats.map(s => (
            <div key={s.category}>
              <ProgressBar
                label={s.category}
                value={s.pct}
                showPercent
                variant={variantForPct(s.pct)}
                size="md"
              />
              <p className="text-xs text-slate-400 mt-0.5">{s.total} skill{s.total !== 1 ? 's' : ''} in category — cohort average</p>
            </div>
          ))}
        </div>
      </Card>

      {/* Bottom students table */}
      <Card header={
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-slate-900 dark:text-white">Students with Lowest Completion</h2>
          <Badge variant="warning">Needs Attention</Badge>
        </div>
      }>
        {bottomStudents.length === 0 ? (
          <p className="text-sm text-slate-400 py-4 text-center">No student data available.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-700">
                  <th className="pb-2 font-medium">Student</th>
                  <th className="pb-2 font-medium text-right">Skills Covered</th>
                  <th className="pb-2 font-medium text-right">Coverage</th>
                  <th className="pb-2 font-medium w-32 pl-4">Progress</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
                {bottomStudents.map(row => (
                  <tr key={row.id} className="py-2">
                    <td className="py-2 text-slate-900 dark:text-white font-medium">{row.name}</td>
                    <td className="py-2 text-right text-slate-600 dark:text-slate-400">{row.logged} / {row.total}</td>
                    <td className="py-2 text-right">
                      <Badge variant={row.pct >= 75 ? 'success' : row.pct >= 40 ? 'warning' : 'danger'}>
                        {row.pct}%
                      </Badge>
                    </td>
                    <td className="py-2 pl-4">
                      <ProgressBar value={row.pct} variant={variantForPct(row.pct)} size="sm" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};

// ── Main Page ────────────────────────────────────────────────────────────────

const ClinicalDashboard: React.FC = () => {
  const { user } = useAuth();
  const isStudent = user?.role === UserRole.STUDENT;
  const isAdmin   = user?.role === UserRole.ADMIN;
  const isHOD     = user?.role === UserRole.HOD;

  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState<string | null>(null);

  // Student state
  const [definitions, setDefinitions] = useState<ClinicalSkillDefinition[]>([]);
  const [myLogs, setMyLogs]           = useState<ClinicalSkillLog[]>([]);
  const [osceTotal, setOsceTotal]     = useState<number | null>(null);
  const [osceStationCount, setOsceStationCount] = useState(0);

  // Admin state
  const [allStudents, setAllStudents]       = useState<Student[]>([]);
  const [allStudentLogs, setAllStudentLogs] = useState<Map<string, ClinicalSkillLog[]>>(new Map());

  useEffect(() => {
    if (!user) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const defs = await getSkillDefinitions();
      setDefinitions(defs.filter(d => d.isActive));

      if (isStudent) {
        const [logs, stations] = await Promise.all([
          getStudentSkillProgress(user!.id),
          getAllOsceStations(),
        ]);
        setMyLogs(logs);
        setOsceStationCount(stations.filter(s => s.isActive).length);

        // Fetch OSCE scores — non-critical, don't block on failure
        try {
          const courses = await fetchActiveCoursesForEntry(user!.role, user!.id);
          if (courses.length > 0) {
            const allScoreSets = await Promise.all(
              courses.map(c => getOsceScoresForMount(c.id)),
            );
            const myScores: OsceScore[] = allScoreSets.flat().filter(
              (sc: OsceScore) => sc.studentId === user!.id,
            );
            if (myScores.length > 0) {
              setOsceTotal(myScores.reduce((sum, sc) => sum + (sc.score ?? 0), 0));
            }
          }
        } catch {
          // fetchActiveCoursesForEntry may fail for students (staff user lookup)
        }
      } else if (isAdmin || isHOD) {
        const students = await fetchStudents();
        setAllStudents(students);

        const logMap = new Map<string, ClinicalSkillLog[]>();
        await Promise.all(
          students.map(async s => {
            const logs = await getStudentSkillProgress(s.id);
            logMap.set(s.id, logs);
          }),
        );
        setAllStudentLogs(logMap);
      }
    } catch (e) {
      console.error('ClinicalDashboard load error:', e);
      setError('Failed to load dashboard data. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (loading) return <PageLoader />;

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <PageHeader
        title="Clinical Skills Dashboard"
        subtitle={
          isStudent
            ? 'Your competency progress across all clinical skill categories'
            : 'Cohort-wide clinical competency overview'
        }
      />

      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 p-4 text-sm text-red-700 dark:text-red-400">
          {error}
        </div>
      )}

      {!error && isStudent && (
        <StudentDashboard
          definitions={definitions}
          logs={myLogs}
          osceTotal={osceTotal}
          osceStationCount={osceStationCount}
        />
      )}

      {!error && (isAdmin || isHOD) && (
        <AdminDashboard
          definitions={definitions}
          allStudentLogs={allStudentLogs}
          students={allStudents}
        />
      )}

      {!error && !isStudent && !isAdmin && !isHOD && (
        <div className="text-center py-16 text-slate-400">
          This dashboard is available to students and management staff only.
        </div>
      )}
    </div>
  );
};

export default ClinicalDashboard;

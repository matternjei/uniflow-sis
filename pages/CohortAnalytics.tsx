import React, { useState, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { UserRole } from '../types';
import { useAuth } from '../context/AuthContext';
import {
    fetchAcademicConfig,
    getCoursePassRates,
    getAttendanceRates,
} from '../services/dataService';
import type { CoursePassRate, AttendanceRate } from '../services/dataService';
import {
    BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, Cell,
} from 'recharts';
import { PageHeader, Badge, Button, Card, EmptyState, PageLoader } from '../components/ui';

const GRADE_ORDER = ['A', 'B+', 'B', 'C+', 'C', 'D+', 'D', 'E', 'F'];

const CohortAnalytics: React.FC = () => {
    const { user } = useAuth();
    const allowed = [UserRole.HOD, UserRole.ADMIN];
    if (!user || !allowed.includes(user.role)) return <Navigate to="/" replace />;

    const [semesterId, setSemesterId] = useState('');
    const [passRates, setPassRates] = useState<CoursePassRate[]>([]);
    const [attendanceRates, setAttendanceRates] = useState<AttendanceRate[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [selectedCourse, setSelectedCourse] = useState<CoursePassRate | null>(null);

    useEffect(() => {
        const loadConfig = async () => {
            const cfg = await fetchAcademicConfig();
            if (cfg?.academicYear && cfg?.semester) {
                setSemesterId(`${cfg.academicYear.replace('/', '_')}_${cfg.semester}`);
            }
        };
        loadConfig();
    }, []);

    const load = async () => {
        setLoading(true);
        setError(null);
        setSelectedCourse(null);
        try {
            const [pr, ar] = await Promise.all([
                getCoursePassRates(semesterId || undefined),
                getAttendanceRates(),
            ]);
            setPassRates(pr);
            setAttendanceRates(ar);
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : 'Failed to load cohort analytics.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        setSelectedCourse(null);
    }, [semesterId]);

    useEffect(() => {
        if (semesterId) load();
    }, [semesterId]);

    // Prepare data for charts (limit to top 15 courses)
    const passRateData = passRates.slice(0, 15).map(r => ({
        name: r.courseCode,
        'Pass Rate %': r.passRate,
        'Avg Score': r.averageScore,
    }));

    const attendanceData = attendanceRates.slice(0, 15).map(r => ({
        name: r.courseCode,
        'Attendance %': r.averageAttendanceRate,
        students: r.studentCount,
    }));

    const gradeDistData = selectedCourse
        ? GRADE_ORDER.map(g => ({
            grade: g,
            count: selectedCourse.gradeDistribution[g] || 0,
        })).filter(d => d.count > 0)
        : [];

    const gradeColors: Record<string, string> = {
        'A': '#10b981', 'B+': '#14b8a6', 'B': '#3b82f6', 'C+': '#6366f1',
        'C': '#8b5cf6', 'D+': '#a78bfa', 'D': '#f59e0b', 'E': '#f97316', 'F': '#ef4444',
    };

    return (
        <div className="space-y-6 pb-20">
            <PageHeader
                title="Cohort Analytics"
                subtitle="Pass rates, grade distributions, and attendance across courses."
                actions={
                    <div className="flex items-center gap-2">
                        <input
                            type="text"
                            value={semesterId}
                            onChange={e => setSemesterId(e.target.value)}
                            placeholder="Semester ID (blank = all)"
                            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none w-48"
                        />
                        <Button variant="primary" onClick={load} disabled={loading} loading={loading}>Refresh</Button>
                    </div>
                }
            />

            {error && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-700 text-sm flex items-center gap-2">
                    <i className="fa-solid fa-circle-exclamation"></i>{error}
                </div>
            )}

            {loading && <PageLoader />}

            {!loading && !error && passRates.length === 0 && attendanceRates.length === 0 && (
                <EmptyState
                    icon={<i className="fa-solid fa-chart-bar text-4xl text-slate-300"></i>}
                    title="No published results found"
                    description="Publish semester results to see cohort analytics here."
                />
            )}

            {!loading && (passRates.length > 0 || attendanceRates.length > 0) && (
                <>
                    {/* Summary Cards */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        {[
                            { label: 'Courses Analysed', value: passRates.length, icon: 'fa-book', color: 'text-brand-600' },
                            { label: 'Overall Pass Rate', value: passRates.length > 0 ? `${Math.round(passRates.reduce((s, r) => s + r.passRate, 0) / passRates.length)}%` : '—', icon: 'fa-circle-check', color: 'text-emerald-600' },
                            { label: 'Avg Score (All)', value: passRates.length > 0 ? `${(passRates.reduce((s, r) => s + r.averageScore, 0) / passRates.length).toFixed(1)}%` : '—', icon: 'fa-chart-line', color: 'text-blue-600' },
                            { label: 'Avg Attendance', value: attendanceRates.length > 0 ? `${Math.round(attendanceRates.reduce((s, r) => s + r.averageAttendanceRate, 0) / attendanceRates.length)}%` : '—', icon: 'fa-clipboard-user', color: 'text-indigo-600' },
                        ].map(card => (
                            <div key={card.label} className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4">
                                <i className={`fa-solid ${card.icon} ${card.color} mb-2`}></i>
                                <p className={`text-2xl font-black ${card.color}`}>{card.value}</p>
                                <p className="text-xs text-slate-500 mt-0.5">{card.label}</p>
                            </div>
                        ))}
                    </div>

                    {/* Pass Rate Chart */}
                    {passRates.length > 0 && (
                        <Card padding="md">
                            <h2 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-4">Course Pass Rates</h2>
                            <p className="text-xs text-slate-400 mb-4">Click a bar to view grade distribution for that course.</p>
                            <ResponsiveContainer width="100%" height={280}>
                                <BarChart data={passRateData} margin={{ top: 0, right: 20, left: 0, bottom: 60 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                                    <XAxis dataKey="name" tick={{ fontSize: 10 }} angle={-35} textAnchor="end" interval={0} />
                                    <YAxis tick={{ fontSize: 11 }} domain={[0, 100]} unit="%" />
                                    <Tooltip formatter={(val: any) => [`${val}%`]} />
                                    <Legend wrapperStyle={{ fontSize: 11, paddingTop: 12 }} />
                                    <Bar
                                        dataKey="Pass Rate %"
                                        fill="#6366f1"
                                        radius={[4, 4, 0, 0]}
                                        cursor="pointer"
                                        onClick={(data) => {
                                            const course = passRates.find(r => r.courseCode === data.name);
                                            setSelectedCourse(course || null);
                                        }}
                                    >
                                        {passRateData.map((entry) => {
                                            const pr = entry['Pass Rate %'];
                                            const fill = pr >= 70 ? '#10b981' : pr >= 50 ? '#f59e0b' : '#ef4444';
                                            return <Cell key={entry.name} fill={fill} />;
                                        })}
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </Card>
                    )}

                    {/* Grade Distribution for Selected Course */}
                    {selectedCourse && gradeDistData.length > 0 && (
                        <Card padding="md">
                            <div className="flex items-center justify-between mb-4">
                                <h2 className="text-sm font-bold text-slate-500 uppercase tracking-wider">
                                    Grade Distribution — <span className="text-brand-600">{selectedCourse.courseCode}</span>
                                </h2>
                                <Button variant="ghost" size="sm" onClick={() => setSelectedCourse(null)} className="text-slate-400 hover:text-slate-600">
                                    <i className="fa-solid fa-xmark mr-1"></i> Close
                                </Button>
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div className="flex flex-wrap gap-3 items-start content-start">
                                    {gradeDistData.map(({ grade, count }) => (
                                        <div key={grade} className="text-center min-w-[48px]">
                                            <div
                                                className="w-10 h-10 rounded-lg flex items-center justify-center text-sm font-black text-white mx-auto mb-1"
                                                style={{ backgroundColor: gradeColors[grade] || '#94a3b8' }}
                                            >
                                                {grade}
                                            </div>
                                            <p className="text-xs font-bold text-slate-700 dark:text-slate-300">{count}</p>
                                            <p className="text-[10px] text-slate-400">
                                                {selectedCourse.total > 0 ? Math.round((count / selectedCourse.total) * 100) : 0}%
                                            </p>
                                        </div>
                                    ))}
                                </div>
                                <ResponsiveContainer width="100%" height={180}>
                                    <BarChart data={gradeDistData} margin={{ top: 0, right: 10, left: -20, bottom: 0 }}>
                                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                                        <XAxis dataKey="grade" tick={{ fontSize: 11 }} />
                                        <YAxis tick={{ fontSize: 11 }} />
                                        <Tooltip />
                                        <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                                            {gradeDistData.map(({ grade }) => (
                                                <Cell key={grade} fill={gradeColors[grade] || '#94a3b8'} />
                                            ))}
                                        </Bar>
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        </Card>
                    )}

                    {/* Attendance Rate Chart */}
                    {attendanceRates.length > 0 && (
                        <Card padding="md">
                            <h2 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-4">Course Attendance Rates</h2>
                            <ResponsiveContainer width="100%" height={280}>
                                <BarChart data={attendanceData} margin={{ top: 0, right: 20, left: 0, bottom: 60 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                                    <XAxis dataKey="name" tick={{ fontSize: 10 }} angle={-35} textAnchor="end" interval={0} />
                                    <YAxis tick={{ fontSize: 11 }} domain={[0, 100]} unit="%" />
                                    <Tooltip formatter={(val: any) => [`${val}%`]} />
                                    <Legend wrapperStyle={{ fontSize: 11, paddingTop: 12 }} />
                                    <Bar dataKey="Attendance %" radius={[4, 4, 0, 0]}>
                                        {attendanceData.map((entry) => {
                                            const ar = entry['Attendance %'];
                                            const fill = ar >= 80 ? '#10b981' : ar >= 60 ? '#f59e0b' : '#ef4444';
                                            return <Cell key={entry.name} fill={fill} />;
                                        })}
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </Card>
                    )}

                    {/* Data Table */}
                    <Card padding="none">
                        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-700">
                            <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider">Course-Level Data</h3>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-slate-50 dark:bg-slate-900/50">
                                    <tr>
                                        <th className="text-left px-5 py-3 text-xs font-bold text-slate-500 uppercase">Course</th>
                                        <th className="text-right px-4 py-3 text-xs font-bold text-slate-500 uppercase">Students</th>
                                        <th className="text-right px-4 py-3 text-xs font-bold text-slate-500 uppercase">Pass Rate</th>
                                        <th className="text-right px-4 py-3 text-xs font-bold text-slate-500 uppercase">Avg Score</th>
                                        <th className="text-right px-4 py-3 text-xs font-bold text-slate-500 uppercase">Attendance</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                    {passRates.map(r => {
                                        const attRow = attendanceRates.find(a => a.courseCode === r.courseCode || a.mountId === r.mountId);
                                        return (
                                            <tr key={r.mountId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                                <td className="px-5 py-3 font-mono font-bold text-slate-800 dark:text-white">{r.courseCode}</td>
                                                <td className="px-4 py-3 text-right text-slate-600 dark:text-slate-400">{r.total}</td>
                                                <td className="px-4 py-3 text-right">
                                                    <Badge variant={r.passRate >= 70 ? 'success' : r.passRate >= 50 ? 'warning' : 'danger'} size="sm">
                                                        {r.passRate}%
                                                    </Badge>
                                                </td>
                                                <td className="px-4 py-3 text-right text-slate-600 dark:text-slate-400">{r.averageScore}%</td>
                                                <td className="px-4 py-3 text-right">
                                                    {attRow ? (
                                                        <Badge variant={attRow.averageAttendanceRate >= 80 ? 'success' : attRow.averageAttendanceRate >= 60 ? 'warning' : 'danger'} size="sm">
                                                            {attRow.averageAttendanceRate}%
                                                        </Badge>
                                                    ) : <span className="text-slate-300">—</span>}
                                                </td>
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

export default CohortAnalytics;

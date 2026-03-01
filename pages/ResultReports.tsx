import React, { useState, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { UserRole } from '../types';
import { useAuth } from '../context/AuthContext';
import {
    fetchAcademicConfig,
    getSemesterResultSummary,
    getCourseResultReport,
    fetchMountedCourses,
    SemesterResultSummary,
    CourseResultReport,
} from '../services/firebaseService';

const GRADE_COLORS: Record<string, string> = {
    'A':  'bg-emerald-100 text-emerald-700',
    'B+': 'bg-teal-100 text-teal-700',
    'B':  'bg-blue-100 text-blue-700',
    'C+': 'bg-sky-100 text-sky-700',
    'C':  'bg-indigo-100 text-indigo-700',
    'D+': 'bg-violet-100 text-violet-700',
    'D':  'bg-purple-100 text-purple-700',
    'E':  'bg-amber-100 text-amber-700',
    'F':  'bg-red-100 text-red-700',
};

const ResultReports: React.FC = () => {
    const { user } = useAuth();
    const allowed = [UserRole.HOD, UserRole.REGISTRAR, UserRole.ADMIN];
    if (!user || !allowed.includes(user.role)) return <Navigate to="/" replace />;

    const [semesterId, setSemesterId] = useState('');
    const [selectedMount, setSelectedMount] = useState('');
    const [mounts, setMounts] = useState<{ mountId: string; courseCode: string; semester: string }[]>([]);
    const [summary, setSummary] = useState<SemesterResultSummary | null>(null);
    const [courseReport, setCourseReport] = useState<CourseResultReport | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const loadInitialData = async () => {
            const cfg = await fetchAcademicConfig();
            if (cfg?.academicYear && cfg?.semester) {
                const id = `${cfg.academicYear.replace('/', '_')}_${cfg.semester}`;
                setSemesterId(id);
            }
            const data = await fetchMountedCourses();
            const list = data.raw.map((m: any) => ({
                mountId: m.mountId,
                courseCode: m.courseId || m.mountId,
                semester: m.semester || '',
            }));
            setMounts(list);
        };
        loadInitialData();
    }, []);

    const loadSemesterSummary = async () => {
        if (!semesterId) return;
        setLoading(true);
        setError(null);
        setCourseReport(null);
        try {
            const data = await getSemesterResultSummary(semesterId);
            setSummary(data);
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : 'Failed to load semester summary.');
        } finally {
            setLoading(false);
        }
    };

    const loadCourseReport = async () => {
        if (!selectedMount) return;
        setLoading(true);
        setError(null);
        setSummary(null);
        try {
            const data = await getCourseResultReport(selectedMount);
            setCourseReport(data);
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : 'Failed to load course report.');
        } finally {
            setLoading(false);
        }
    };

    const exportSummaryCSV = () => {
        if (!summary) return;
        const lines = [
            `Semester Result Summary — ${summary.semesterId}`,
            `Total Results,${summary.totalResults}`,
            `Pass Count,${summary.passCount}`,
            `Fail Count,${summary.failCount}`,
            `Average Score,${summary.averageScore}`,
            '',
            'Grade Distribution',
            ...Object.entries(summary.gradeDistribution).map(([g, c]) => `${g},${c}`),
            '',
            'Course Breakdown',
            'Course Code,Pass Rate (%),Count',
            ...summary.courseBreakdown.map(c => `${c.courseCode},${c.passRate},${c.count}`),
        ];
        downloadCSV(lines.join('\n'), `semester_summary_${summary.semesterId}.csv`);
    };

    const exportCourseCSV = () => {
        if (!courseReport) return;
        const lines = [
            `Course Result Report — ${courseReport.courseCode}`,
            `Semester,${courseReport.semesterId}`,
            `Pass Count,${courseReport.passCount}`,
            `Fail Count,${courseReport.failCount}`,
            `Average Score,${courseReport.averageScore}`,
            '',
            'Student ID,Student Name,Score,Grade,Status,Type',
            ...courseReport.results.map(r =>
                `${r.studentId},"${r.studentName}",${r.score},${r.grade},${r.status},${r.registrationType}`
            ),
        ];
        downloadCSV(lines.join('\n'), `course_report_${courseReport.courseCode}.csv`);
    };

    const downloadCSV = (content: string, filename: string) => {
        const blob = new Blob([content], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = filename;
        document.body.appendChild(a); a.click();
        document.body.removeChild(a); URL.revokeObjectURL(url);
    };

    const allGrades = ['A', 'B+', 'B', 'C+', 'C', 'D+', 'D', 'E', 'F'];

    return (
        <div className="space-y-6 pb-20">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Result Reports</h1>
                    <p className="text-slate-500">Semester summary and per-course class list with grade breakdown.</p>
                </div>
                <button onClick={() => window.print()} className="flex items-center gap-2 px-4 py-2 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-sm font-medium hover:bg-slate-200 transition">
                    <i className="fa-solid fa-print"></i> Print
                </button>
            </div>

            {/* Query Panel */}
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-5">
                <h2 className="text-sm font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-4">Generate Report</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Semester Summary */}
                    <div className="space-y-3">
                        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Semester Summary</p>
                        <input
                            type="text"
                            value={semesterId}
                            onChange={e => setSemesterId(e.target.value)}
                            placeholder="e.g. 2023_2024_1"
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
                        />
                        <button
                            onClick={loadSemesterSummary}
                            disabled={!semesterId || loading}
                            className="w-full px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-semibold hover:bg-brand-700 disabled:opacity-50 transition"
                        >
                            {loading ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : null}
                            Load Semester Summary
                        </button>
                    </div>
                    {/* Course Report */}
                    <div className="space-y-3">
                        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Per-Course Class List</p>
                        <select
                            value={selectedMount}
                            onChange={e => setSelectedMount(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
                        >
                            <option value="">— Select a mounted course —</option>
                            {mounts.map(m => (
                                <option key={m.mountId} value={m.mountId}>{m.courseCode} ({m.semester})</option>
                            ))}
                        </select>
                        <button
                            onClick={loadCourseReport}
                            disabled={!selectedMount || loading}
                            className="w-full px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 transition"
                        >
                            {loading ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : null}
                            Load Course Report
                        </button>
                    </div>
                </div>
            </div>

            {error && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-700 text-sm flex items-center gap-2">
                    <i className="fa-solid fa-circle-exclamation"></i>{error}
                </div>
            )}

            {/* Semester Summary */}
            {summary && (
                <div className="space-y-4">
                    <div className="flex items-center justify-between">
                        <h2 className="text-lg font-bold text-slate-800 dark:text-white">
                            Semester: <span className="text-brand-600">{summary.semesterId.replace(/_/g, '/')}</span>
                        </h2>
                        <button onClick={exportSummaryCSV} className="flex items-center gap-2 px-3 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-semibold hover:bg-emerald-100 transition">
                            <i className="fa-solid fa-file-csv"></i> Export CSV
                        </button>
                    </div>

                    {/* Summary Cards */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        {[
                            { label: 'Total Results', value: summary.totalResults, icon: 'fa-list', color: 'text-slate-600' },
                            { label: 'Pass Count', value: summary.passCount, icon: 'fa-circle-check', color: 'text-emerald-600' },
                            { label: 'Fail Count', value: summary.failCount, icon: 'fa-circle-xmark', color: 'text-red-600' },
                            { label: 'Average Score', value: `${summary.averageScore}%`, icon: 'fa-chart-bar', color: 'text-brand-600' },
                        ].map(card => (
                            <div key={card.label} className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
                                <i className={`fa-solid ${card.icon} ${card.color} mb-2`}></i>
                                <p className="text-2xl font-black text-slate-900 dark:text-white">{card.value}</p>
                                <p className="text-xs text-slate-500 mt-0.5">{card.label}</p>
                            </div>
                        ))}
                    </div>

                    {/* Grade Distribution */}
                    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-5">
                        <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-4">Grade Distribution</h3>
                        <div className="flex flex-wrap gap-3">
                            {allGrades.map(g => {
                                const count = summary.gradeDistribution[g] || 0;
                                const pct = summary.totalResults > 0 ? Math.round((count / summary.totalResults) * 100) : 0;
                                return (
                                    <div key={g} className="flex flex-col items-center">
                                        <span className={`px-3 py-1.5 rounded-lg text-sm font-bold ${GRADE_COLORS[g] || 'bg-slate-100 text-slate-600'}`}>{g}</span>
                                        <span className="text-xs font-bold text-slate-700 dark:text-slate-300 mt-1">{count}</span>
                                        <span className="text-[10px] text-slate-400">{pct}%</span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Course Breakdown Table */}
                    {summary.courseBreakdown.length > 0 && (
                        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-700">
                                <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider">Course Breakdown</h3>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead className="bg-slate-50 dark:bg-slate-900/50">
                                        <tr>
                                            <th className="text-left px-5 py-3 text-xs font-bold text-slate-500 uppercase">Course</th>
                                            <th className="text-right px-5 py-3 text-xs font-bold text-slate-500 uppercase">Students</th>
                                            <th className="text-right px-5 py-3 text-xs font-bold text-slate-500 uppercase">Pass Rate</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                        {summary.courseBreakdown.map(c => (
                                            <tr key={c.courseCode} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                                <td className="px-5 py-3 font-mono font-bold text-slate-800 dark:text-white">{c.courseCode}</td>
                                                <td className="px-5 py-3 text-right text-slate-600 dark:text-slate-400">{c.count}</td>
                                                <td className="px-5 py-3 text-right">
                                                    <span className={`font-bold ${c.passRate >= 70 ? 'text-emerald-600' : c.passRate >= 50 ? 'text-amber-600' : 'text-red-600'}`}>
                                                        {c.passRate}%
                                                    </span>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Course Report (Class List) */}
            {courseReport && (
                <div className="space-y-4">
                    <div className="flex items-center justify-between">
                        <h2 className="text-lg font-bold text-slate-800 dark:text-white">
                            Class List: <span className="text-indigo-600">{courseReport.courseCode || courseReport.mountId}</span>
                        </h2>
                        <button onClick={exportCourseCSV} className="flex items-center gap-2 px-3 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-semibold hover:bg-emerald-100 transition">
                            <i className="fa-solid fa-file-csv"></i> Export CSV
                        </button>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        {[
                            { label: 'Total Students', value: courseReport.results.length, color: 'text-slate-600' },
                            { label: 'Pass Count', value: courseReport.passCount, color: 'text-emerald-600' },
                            { label: 'Fail Count', value: courseReport.failCount, color: 'text-red-600' },
                            { label: 'Class Average', value: `${courseReport.averageScore}%`, color: 'text-brand-600' },
                        ].map(card => (
                            <div key={card.label} className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
                                <p className={`text-2xl font-black ${card.color}`}>{card.value}</p>
                                <p className="text-xs text-slate-500 mt-0.5">{card.label}</p>
                            </div>
                        ))}
                    </div>

                    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-slate-50 dark:bg-slate-900/50">
                                    <tr>
                                        <th className="text-left px-5 py-3 text-xs font-bold text-slate-500 uppercase">#</th>
                                        <th className="text-left px-5 py-3 text-xs font-bold text-slate-500 uppercase">Student ID</th>
                                        <th className="text-left px-5 py-3 text-xs font-bold text-slate-500 uppercase">Name</th>
                                        <th className="text-right px-5 py-3 text-xs font-bold text-slate-500 uppercase">Score</th>
                                        <th className="text-center px-5 py-3 text-xs font-bold text-slate-500 uppercase">Grade</th>
                                        <th className="text-center px-5 py-3 text-xs font-bold text-slate-500 uppercase">Type</th>
                                        <th className="text-center px-5 py-3 text-xs font-bold text-slate-500 uppercase">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                    {courseReport.results.map((r, idx) => (
                                        <tr key={r.studentId + idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                            <td className="px-5 py-3 text-slate-400 text-xs">{idx + 1}</td>
                                            <td className="px-5 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{r.studentId}</td>
                                            <td className="px-5 py-3 font-medium text-slate-900 dark:text-white">{r.studentName}</td>
                                            <td className="px-5 py-3 text-right font-bold text-slate-800 dark:text-white">{r.score}</td>
                                            <td className="px-5 py-3 text-center">
                                                <span className={`px-2 py-0.5 rounded text-xs font-bold ${GRADE_COLORS[r.grade] || 'bg-slate-100 text-slate-600'}`}>{r.grade}</span>
                                            </td>
                                            <td className="px-5 py-3 text-center text-xs text-slate-500">
                                                {r.registrationType === 'TRAIL' ? (
                                                    <span className="px-1.5 py-0.5 bg-amber-100 text-amber-700 rounded text-[10px] font-bold">Resit</span>
                                                ) : 'Regular'}
                                            </td>
                                            <td className="px-5 py-3 text-center">
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${r.status === 'PUBLISHED' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                                                    {r.status.replace(/_/g, ' ')}
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ResultReports;

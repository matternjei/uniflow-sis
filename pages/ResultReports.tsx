import React, { useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { UserRole, CourseOffering } from '../types';
import { useAuth } from '../context/AuthContext';
import {
    getSemesterResultSummary,
    getCourseResultReport,
    getCourseOfferings,
    SemesterResultSummary,
    CourseResultReport,
} from '../services/dataService';
import { useActiveSession } from '../hooks/useActiveSession';
import SessionSelect from '../components/admin/SessionSelect';
import SemesterSelect from '../components/admin/SemesterSelect';
import { PageHeader, Badge, Button, Card, EmptyState } from '../components/ui';

const GRADE_COLORS: Record<string, string> = {
    'A': 'bg-emerald-100 text-emerald-700',
    'B+': 'bg-teal-100 text-teal-700',
    'B': 'bg-blue-100 text-blue-700',
    'C+': 'bg-sky-100 text-sky-700',
    'C': 'bg-indigo-100 text-indigo-700',
    'D+': 'bg-violet-100 text-violet-700',
    'D': 'bg-purple-100 text-purple-700',
    'E': 'bg-amber-100 text-amber-700',
    'F': 'bg-red-100 text-red-700',
};

const allGrades = ['A', 'B+', 'B', 'C+', 'C', 'D+', 'D', 'E', 'F'];

const downloadCSV = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
};

const semesterResultId = (sessionLabel?: string, semesterNumber?: number, semesterType?: string) => {
    if (!sessionLabel || !semesterNumber) return '';
    const base = `${sessionLabel.replace('/', '_')}_${semesterNumber}`;
    return semesterType === 'RESIT' ? `${base}_RESIT` : base;
};

const ResultReports: React.FC = () => {
    const { user } = useAuth();
    const {
        activeSession,
        activeSemester,
        sessions,
        semesters,
        loading: sessionLoading,
    } = useActiveSession();
    const [selectedSessionId, setSelectedSessionId] = useState('');
    const [selectedSemesterId, setSelectedSemesterId] = useState('');
    const [selectedCourseCode, setSelectedCourseCode] = useState('');
    const [courseOptions, setCourseOptions] = useState<CourseOffering[]>([]);
    const [summary, setSummary] = useState<SemesterResultSummary | null>(null);
    const [courseReport, setCourseReport] = useState<CourseResultReport | null>(null);
    const [loading, setLoading] = useState(false);
    const [coursesLoading, setCoursesLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const allowed = [UserRole.HOD, UserRole.PRINCIPAL, UserRole.ADMIN];
    const selectedSession = useMemo(
        () => sessions.find(s => s.id === selectedSessionId) ?? null,
        [sessions, selectedSessionId],
    );
    const selectedSemester = useMemo(
        () => semesters.find(s => s.id === selectedSemesterId) ?? null,
        [semesters, selectedSemesterId],
    );
    const selectedSemesterLabel = selectedSemester
        ? `${selectedSemester.label} ${selectedSession?.label ?? selectedSemester.academicSessionLabel}`
        : 'selected semester';
    const selectedResultSemesterId = semesterResultId(
        selectedSession?.label ?? selectedSemester?.academicSessionLabel,
        selectedSemester?.semesterNumber,
        selectedSemester?.semesterType,
    );

    useEffect(() => {
        if (!selectedSessionId && activeSession?.id) setSelectedSessionId(activeSession.id);
    }, [activeSession, selectedSessionId]);

    useEffect(() => {
        if (!selectedSemesterId && activeSemester?.id) setSelectedSemesterId(activeSemester.id);
    }, [activeSemester, selectedSemesterId]);

    useEffect(() => {
        if (!selectedSessionId || sessionLoading) return;
        const semesterBelongsToSession = semesters.some(
            semester => semester.id === selectedSemesterId && String(semester.academicSession) === String(selectedSessionId),
        );
        if (selectedSemesterId && semesterBelongsToSession) return;
        const preferred = String(activeSemester?.academicSession ?? '') === String(selectedSessionId)
            ? activeSemester
            : semesters.find(semester => String(semester.academicSession) === String(selectedSessionId));
        setSelectedSemesterId(preferred?.id ?? '');
    }, [activeSemester, selectedSemesterId, selectedSessionId, semesters, sessionLoading]);

    useEffect(() => {
        setSelectedCourseCode('');
        setSummary(null);
        setCourseReport(null);
    }, [selectedSessionId, selectedSemesterId]);

    useEffect(() => {
        if (!selectedSemester || !selectedSession) {
            setCourseOptions([]);
            return;
        }
        let cancelled = false;
        const loadCourses = async () => {
            setCoursesLoading(true);
            try {
                const data = await getCourseOfferings({
                    semester: String(selectedSemester.semesterNumber),
                    year: selectedSession.startYear,
                });
                if (!cancelled) setCourseOptions(data);
            } catch (e) {
                console.error('Failed to load course options:', e);
                if (!cancelled) setCourseOptions([]);
            } finally {
                if (!cancelled) setCoursesLoading(false);
            }
        };
        loadCourses();
        return () => { cancelled = true; };
    }, [selectedSemester, selectedSession]);

    if (!user || !allowed.includes(user.role)) return <Navigate to="/" replace />;

    const loadSemesterSummary = async () => {
        if (!selectedSemester) return;
        setLoading(true);
        setError(null);
        setCourseReport(null);
        try {
            setSummary(await getSemesterResultSummary(selectedResultSemesterId));
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : 'Failed to load semester summary.');
        } finally {
            setLoading(false);
        }
    };

    const loadCourseReport = async () => {
        if (!selectedSemester || !selectedCourseCode) return;
        setLoading(true);
        setError(null);
        setSummary(null);
        try {
            const report = await getCourseResultReport(`${selectedCourseCode}|${selectedResultSemesterId}`);
            const offering = courseOptions.find(c => c.course.code === selectedCourseCode);
            setCourseReport({
                ...report,
                courseTitle: offering?.course.title || report.courseTitle || '',
            });
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : 'Failed to load course report.');
        } finally {
            setLoading(false);
        }
    };

    const exportSummaryCSV = () => {
        if (!summary) return;
        const lines = [
            `Semester Result Summary - ${selectedSemesterLabel}`,
            `Total Results,${summary.totalResults ?? 0}`,
            `Pass Count,${summary.passCount ?? 0}`,
            `Fail Count,${summary.failCount ?? 0}`,
            `Average Score,${summary.averageScore ?? 0}`,
            '',
            'Grade Distribution',
            ...Object.entries(summary.gradeDistribution ?? {}).map(([g, c]) => `${g},${c}`),
            '',
            'Course Breakdown',
            'Course Code,Pass Rate (%),Count',
            ...summary.courseBreakdown.map(c => `${c.courseCode},${c.passRate},${c.count ?? 0}`),
        ];
        downloadCSV(lines.join('\n'), `semester_summary_${selectedResultSemesterId || 'results'}.csv`);
    };

    const exportCourseCSV = () => {
        if (!courseReport) return;
        const lines = [
            `Course Result Report - ${courseReport.courseCode}`,
            `Semester,${selectedSemesterLabel}`,
            `Pass Count,${courseReport.passCount ?? 0}`,
            `Fail Count,${courseReport.failCount ?? 0}`,
            `Average Score,${courseReport.averageScore ?? 0}`,
            '',
            'Student ID,Student Name,Score,Grade,Status,Type',
            ...(courseReport.results ?? []).map(r =>
                `${r.studentId},"${r.studentName ?? r.name}",${r.score},${r.grade},${r.status},${r.registrationType ?? 'REGULAR'}`
            ),
        ];
        downloadCSV(lines.join('\n'), `course_report_${courseReport.courseCode}_${selectedResultSemesterId || 'results'}.csv`);
    };

    return (
        <div className="space-y-6 pb-20">
            <PageHeader
                title="Result Reports"
                subtitle="Semester summary and per-course class list with grade breakdown."
                actions={
                    <Button variant="secondary" icon={<i className="fa-solid fa-print"></i>} onClick={() => window.print()}>
                        Print
                    </Button>
                }
            />

            <Card padding="md">
                <h2 className="mb-4 text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">Generate Report</h2>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
                    <SessionSelect
                        value={selectedSessionId}
                        onChange={setSelectedSessionId}
                        sessions={sessions}
                        loading={sessionLoading}
                        className="lg:col-span-1"
                    />
                    <SemesterSelect
                        value={selectedSemesterId}
                        onChange={(id) => {
                            setSelectedSemesterId(id);
                            setSelectedCourseCode('');
                            setSummary(null);
                            setCourseReport(null);
                        }}
                        semesters={semesters}
                        filter={{ academicSession: selectedSessionId }}
                        loading={sessionLoading}
                        disabled={!selectedSessionId}
                        className="lg:col-span-1"
                    />
                    <label className="block text-xs font-bold uppercase text-slate-500 lg:col-span-1">
                        Per-Course Class List
                        <select
                            value={selectedCourseCode}
                            onChange={e => setSelectedCourseCode(e.target.value)}
                            disabled={!selectedSemesterId || coursesLoading || courseOptions.length === 0}
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        >
                            <option value="">{coursesLoading ? 'Loading courses...' : 'Select a mounted course'}</option>
                            {courseOptions.map(m => (
                                <option key={m.id} value={m.course.code}>
                                    {m.course.code} - {m.course.title}
                                </option>
                            ))}
                        </select>
                    </label>
                    <div className="flex flex-col justify-end gap-2 lg:col-span-1">
                        <Button variant="primary" onClick={loadSemesterSummary} disabled={!selectedResultSemesterId || loading} loading={loading}>
                            Load Semester Summary
                        </Button>
                        <Button variant="secondary" onClick={loadCourseReport} disabled={!selectedResultSemesterId || !selectedCourseCode || loading} loading={loading}>
                            Load Course Report
                        </Button>
                    </div>
                </div>
            </Card>

            {error && (
                <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                    <i className="fa-solid fa-circle-exclamation"></i>{error}
                </div>
            )}

            {summary && (
                <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 className="text-lg font-bold text-slate-800 dark:text-white">
                            Semester: <span className="text-brand-600">{selectedSemesterLabel}</span>
                        </h2>
                        <Button variant="secondary" size="sm" icon={<i className="fa-solid fa-file-csv"></i>} onClick={exportSummaryCSV}>
                            Export CSV
                        </Button>
                    </div>

                    <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                        {[
                            { label: 'Total Results', value: summary.totalResults ?? 0, icon: 'fa-list', color: 'text-slate-600' },
                            { label: 'Pass Count', value: summary.passCount ?? 0, icon: 'fa-circle-check', color: 'text-emerald-600' },
                            { label: 'Fail Count', value: summary.failCount ?? 0, icon: 'fa-circle-xmark', color: 'text-red-600' },
                            { label: 'Average Score', value: `${summary.averageScore ?? 0}%`, icon: 'fa-chart-bar', color: 'text-brand-600' },
                        ].map(card => (
                            <div key={card.label} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
                                <i className={`fa-solid ${card.icon} ${card.color} mb-2`}></i>
                                <p className="text-2xl font-black text-slate-900 dark:text-white">{card.value}</p>
                                <p className="mt-0.5 text-xs text-slate-500">{card.label}</p>
                            </div>
                        ))}
                    </div>

                    <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-800">
                        <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-slate-500">Grade Distribution</h3>
                        <div className="flex flex-wrap gap-3">
                            {allGrades.map(g => {
                                const count = summary.gradeDistribution?.[g] || 0;
                                const pct = (summary.totalResults ?? 0) > 0 ? Math.round((count / (summary.totalResults ?? 1)) * 100) : 0;
                                return (
                                    <div key={g} className="flex flex-col items-center">
                                        <span className={`rounded-lg px-3 py-1.5 text-sm font-bold ${GRADE_COLORS[g] || 'bg-slate-100 text-slate-600'}`}>{g}</span>
                                        <span className="mt-1 text-xs font-bold text-slate-700 dark:text-slate-300">{count}</span>
                                        <span className="text-[10px] text-slate-400">{pct}%</span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {summary.courseBreakdown.length === 0 ? (
                        <EmptyState icon="fa-solid fa-file-circle-check" title="No published results" description={`No published results found for ${selectedSemesterLabel}.`} />
                    ) : (
                        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
                            <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-700">
                                <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">Course Breakdown</h3>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead className="bg-slate-50 dark:bg-slate-900/50">
                                        <tr>
                                            <th className="px-5 py-3 text-left text-xs font-bold uppercase text-slate-500">Course</th>
                                            <th className="px-5 py-3 text-right text-xs font-bold uppercase text-slate-500">Students</th>
                                            <th className="px-5 py-3 text-right text-xs font-bold uppercase text-slate-500">Pass Rate</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                        {summary.courseBreakdown.map(c => (
                                            <tr key={c.courseCode} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                                <td className="px-5 py-3 font-mono font-bold text-slate-800 dark:text-white">{c.courseCode}</td>
                                                <td className="px-5 py-3 text-right text-slate-600 dark:text-slate-400">{c.count ?? 0}</td>
                                                <td className="px-5 py-3 text-right">
                                                    <Badge variant={c.passRate >= 70 ? 'success' : c.passRate >= 50 ? 'warning' : 'danger'} size="sm">
                                                        {c.passRate}%
                                                    </Badge>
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

            {courseReport && (
                <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 className="text-lg font-bold text-slate-800 dark:text-white">
                            Class List: <span className="text-indigo-600">{courseReport.courseCode}</span>
                            {courseReport.courseTitle ? <span className="ml-2 text-sm font-medium text-slate-500">{courseReport.courseTitle}</span> : null}
                        </h2>
                        <Button variant="secondary" size="sm" icon={<i className="fa-solid fa-file-csv"></i>} onClick={exportCourseCSV}>
                            Export CSV
                        </Button>
                    </div>

                    <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                        {[
                            { label: 'Total Students', value: courseReport.results?.length ?? 0, color: 'text-slate-600' },
                            { label: 'Pass Count', value: courseReport.passCount ?? 0, color: 'text-emerald-600' },
                            { label: 'Fail Count', value: courseReport.failCount ?? 0, color: 'text-red-600' },
                            { label: 'Class Average', value: `${courseReport.averageScore ?? 0}%`, color: 'text-brand-600' },
                        ].map(card => (
                            <div key={card.label} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
                                <p className={`text-2xl font-black ${card.color}`}>{card.value}</p>
                                <p className="mt-0.5 text-xs text-slate-500">{card.label}</p>
                            </div>
                        ))}
                    </div>

                    {(courseReport.results?.length ?? 0) === 0 ? (
                        <EmptyState icon="fa-solid fa-file-circle-check" title="No published results" description={`No published rows found for ${courseReport.courseCode} in ${selectedSemesterLabel}.`} />
                    ) : (
                        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead className="bg-slate-50 dark:bg-slate-900/50">
                                        <tr>
                                            <th className="px-5 py-3 text-left text-xs font-bold uppercase text-slate-500">#</th>
                                            <th className="px-5 py-3 text-left text-xs font-bold uppercase text-slate-500">Student ID</th>
                                            <th className="px-5 py-3 text-left text-xs font-bold uppercase text-slate-500">Name</th>
                                            <th className="px-5 py-3 text-right text-xs font-bold uppercase text-slate-500">Score</th>
                                            <th className="px-5 py-3 text-center text-xs font-bold uppercase text-slate-500">Grade</th>
                                            <th className="px-5 py-3 text-center text-xs font-bold uppercase text-slate-500">Type</th>
                                            <th className="px-5 py-3 text-center text-xs font-bold uppercase text-slate-500">Status</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                        {(courseReport.results ?? []).map((r, idx) => (
                                            <tr key={r.studentId + idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                                <td className="px-5 py-3 text-xs text-slate-400">{idx + 1}</td>
                                                <td className="px-5 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{r.studentId}</td>
                                                <td className="px-5 py-3 font-medium text-slate-900 dark:text-white">{r.studentName ?? r.name}</td>
                                                <td className="px-5 py-3 text-right font-bold text-slate-800 dark:text-white">{r.score}</td>
                                                <td className="px-5 py-3 text-center">
                                                    <span className={`rounded px-2 py-0.5 text-xs font-bold ${GRADE_COLORS[r.grade] || 'bg-slate-100 text-slate-600'}`}>{r.grade}</span>
                                                </td>
                                                <td className="px-5 py-3 text-center text-xs text-slate-500">
                                                    {r.registrationType === 'TRAIL' || r.registrationType === 'RESIT' ? (
                                                        <Badge variant="warning" size="sm">Resit</Badge>
                                                    ) : 'Regular'}
                                                </td>
                                                <td className="px-5 py-3 text-center">
                                                    <Badge variant={r.status === 'PUBLISHED' ? 'success' : 'neutral'} size="sm">
                                                        {r.status.replace(/_/g, ' ')}
                                                    </Badge>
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
        </div>
    );
};

export default ResultReports;

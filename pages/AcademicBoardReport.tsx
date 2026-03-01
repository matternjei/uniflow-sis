import React, { useState, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { UserRole } from '../types';
import { useAuth } from '../context/AuthContext';
import { getAcademicBoardReport, AcademicBoardReport as BoardReport, AcademicBoardReportRow } from '../services/firebaseService';
import { downloadPDF } from '../services/pdfService';
import BoardReportPDF from '../components/pdf/BoardReportPDF';

const STANDING_COLORS: Record<string, string> = {
    GOOD_STANDING: 'bg-emerald-100 text-emerald-700',
    PROBATION:     'bg-amber-100 text-amber-700',
    REPEAT:        'bg-orange-100 text-orange-700',
    WITHDRAWN:     'bg-red-100 text-red-700',
    BARRED_EXAM:   'bg-red-100 text-red-700',
    DEFERRED:      'bg-slate-100 text-slate-600',
    SUSPENDED:     'bg-rose-100 text-rose-700',
    GRADUATED:     'bg-indigo-100 text-indigo-700',
};

const RECOMMEND_COLORS: Record<string, string> = {
    PROMOTE:  'bg-emerald-100 text-emerald-700',
    NORMAL:   'bg-emerald-100 text-emerald-700',
    REPEAT:   'bg-orange-100 text-orange-700',
    WITHDRAW: 'bg-red-100 text-red-700',
    GRADUATE: 'bg-indigo-100 text-indigo-700',
};

const AcademicBoardReport: React.FC = () => {
    const { user } = useAuth();
    if (!user || (user.role !== UserRole.ADMIN && user.role !== UserRole.HOD)) {
        return <Navigate to="/" replace />;
    }

    const [report, setReport] = useState<BoardReport | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [standingFilter, setStandingFilter] = useState('');
    const [levelFilter, setLevelFilter] = useState('');
    const [search, setSearch] = useState('');
    const [pdfLoading, setPdfLoading] = useState(false);

    const load = async () => {
        setLoading(true);
        setError(null);
        try {
            const data = await getAcademicBoardReport();
            setReport(data);
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : 'Failed to load academic board report.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { load(); }, []);

    const filteredRows = report?.rows.filter(r => {
        if (standingFilter && r.academicStanding !== standingFilter) return false;
        if (levelFilter && String(r.level) !== levelFilter) return false;
        if (search && !r.studentName.toLowerCase().includes(search.toLowerCase()) && !r.studentId.includes(search)) return false;
        return true;
    }) ?? [];

    const exportCSV = () => {
        if (!report) return;
        const lines = [
            `Academic Board Report — Generated ${new Date(report.generatedAt).toLocaleDateString('en-GB')}`,
            `Total Students,${report.totalStudents}`,
            `Promoting,${report.promoting}`,
            `Repeating,${report.repeating}`,
            `Withdrawing,${report.withdrawing}`,
            `On Probation,${report.onProbation}`,
            '',
            'Student ID,Student Name,Level,CGPA,Standing,Credits Earned,Failed Courses,Recommendation',
            ...report.rows.map(r =>
                `${r.studentId},"${r.studentName}",${r.level},${r.cgpa.toFixed(2)},${r.academicStanding},${r.creditsEarned},${r.failedCoursesCount},${r.recommendation}`
            ),
        ];
        const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = `academic_board_report_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a); a.click();
        document.body.removeChild(a); URL.revokeObjectURL(url);
    };

    const generateMinutesText = () => {
        if (!report) return;
        const lines = [
            `ACADEMIC BOARD MEETING MINUTES`,
            `Generated: ${new Date(report.generatedAt).toLocaleString('en-GB')}`,
            ``,
            `ATTENDANCE AND ACADEMIC STANDING REPORT`,
            `Total Active Students: ${report.totalStudents}`,
            ``,
            `SUMMARY`,
            `- Students for promotion: ${report.promoting}`,
            `- Students to repeat: ${report.repeating}`,
            `- Students to withdraw: ${report.withdrawing}`,
            `- Students graduating: ${report.graduating}`,
            `- Students on academic probation: ${report.onProbation}`,
            ``,
            `DETAILED RECOMMENDATIONS`,
            ...report.rows.map(r => `${r.studentId} | ${r.studentName} | Level ${r.level} | CGPA ${r.cgpa.toFixed(2)} | ${r.recommendation}`),
            ``,
            `Signed: _________________________`,
            `Chair, Academic Board`,
            `Date: _________________________`,
        ];
        const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = `board_minutes_${new Date().toISOString().slice(0, 10)}.txt`;
        document.body.appendChild(a); a.click();
        document.body.removeChild(a); URL.revokeObjectURL(url);
    };

    return (
        <div className="space-y-6 pb-20">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Academic Board Report</h1>
                    <p className="text-slate-500">Student academic standing summary for board review.</p>
                </div>
                <div className="flex items-center gap-2">
                    <button onClick={generateMinutesText} className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700 transition">
                        <i className="fa-solid fa-file-lines"></i> Generate Board Minutes
                    </button>
                    <button onClick={exportCSV} disabled={!report} className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700 disabled:opacity-50 transition">
                        <i className="fa-solid fa-file-csv"></i> Export CSV
                    </button>
                    <button
                        disabled={!report || pdfLoading}
                        onClick={async () => {
                            if (!report) return;
                            setPdfLoading(true);
                            try {
                                await downloadPDF(
                                    <BoardReportPDF report={report} />,
                                    `academic_board_report_${new Date().toISOString().slice(0, 10)}.pdf`,
                                );
                            } finally {
                                setPdfLoading(false);
                            }
                        }}
                        className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 disabled:opacity-50 transition"
                    >
                        {pdfLoading
                            ? <i className="fa-solid fa-spinner fa-spin"></i>
                            : <i className="fa-solid fa-file-pdf"></i>
                        }
                        Download PDF
                    </button>
                    <button onClick={() => window.print()} className="flex items-center gap-2 px-4 py-2 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-sm font-medium hover:bg-slate-200 transition">
                        <i className="fa-solid fa-print"></i> Print
                    </button>
                </div>
            </div>

            {loading && (
                <div className="p-20 text-center">
                    <div className="w-10 h-10 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mx-auto mb-4"></div>
                    <p className="text-slate-500">Generating academic board report...</p>
                </div>
            )}

            {error && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-700 text-sm flex items-center gap-2">
                    <i className="fa-solid fa-circle-exclamation"></i>{error}
                </div>
            )}

            {report && (
                <>
                    {/* Summary Cards */}
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                        {[
                            { label: 'Total Students', value: report.totalStudents, color: 'text-slate-700 dark:text-slate-300', bg: 'bg-slate-50 dark:bg-slate-800' },
                            { label: 'Promoting', value: report.promoting, color: 'text-emerald-700', bg: 'bg-emerald-50 dark:bg-emerald-900/20' },
                            { label: 'Repeating', value: report.repeating, color: 'text-orange-700', bg: 'bg-orange-50 dark:bg-orange-900/20' },
                            { label: 'Withdrawing', value: report.withdrawing, color: 'text-red-700', bg: 'bg-red-50 dark:bg-red-900/20' },
                            { label: 'On Probation', value: report.onProbation, color: 'text-amber-700', bg: 'bg-amber-50 dark:bg-amber-900/20' },
                        ].map(card => (
                            <div key={card.label} className={`${card.bg} rounded-xl border border-slate-200 dark:border-slate-700 p-4`}>
                                <p className={`text-3xl font-black ${card.color}`}>{card.value}</p>
                                <p className="text-xs text-slate-500 mt-0.5">{card.label}</p>
                            </div>
                        ))}
                    </div>

                    {/* Filters */}
                    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div className="relative">
                                <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm"></i>
                                <input
                                    value={search}
                                    onChange={e => setSearch(e.target.value)}
                                    placeholder="Search by name or ID..."
                                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
                                />
                            </div>
                            <select
                                value={standingFilter}
                                onChange={e => setStandingFilter(e.target.value)}
                                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
                            >
                                <option value="">All Standings</option>
                                {['GOOD_STANDING', 'PROBATION', 'REPEAT', 'WITHDRAWN', 'BARRED_EXAM', 'DEFERRED', 'SUSPENDED'].map(s => (
                                    <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
                                ))}
                            </select>
                            <select
                                value={levelFilter}
                                onChange={e => setLevelFilter(e.target.value)}
                                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
                            >
                                <option value="">All Levels</option>
                                {['100', '200', '300', '400'].map(l => (
                                    <option key={l} value={l}>Level {l}</option>
                                ))}
                            </select>
                        </div>
                        {(search || standingFilter || levelFilter) && (
                            <div className="flex items-center justify-between mt-3 pt-3 border-t border-slate-100 dark:border-slate-700">
                                <span className="text-xs text-slate-500">{filteredRows.length} of {report.totalStudents} students</span>
                                <button onClick={() => { setSearch(''); setStandingFilter(''); setLevelFilter(''); }} className="text-xs text-brand-600 hover:text-brand-700 font-medium">
                                    Clear filters
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Student Table */}
                    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-700 flex items-center gap-2">
                            <i className="fa-solid fa-users text-slate-400"></i>
                            <span className="text-sm font-medium text-slate-600 dark:text-slate-400">{filteredRows.length} students</span>
                            <span className="text-xs text-slate-400 ml-2">Generated: {new Date(report.generatedAt).toLocaleString('en-GB')}</span>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-slate-50 dark:bg-slate-900/50">
                                    <tr>
                                        <th className="text-left px-5 py-3 text-xs font-bold text-slate-500 uppercase">#</th>
                                        <th className="text-left px-5 py-3 text-xs font-bold text-slate-500 uppercase">Student</th>
                                        <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Level</th>
                                        <th className="text-right px-4 py-3 text-xs font-bold text-slate-500 uppercase">CGPA</th>
                                        <th className="text-right px-4 py-3 text-xs font-bold text-slate-500 uppercase">Credits</th>
                                        <th className="text-right px-4 py-3 text-xs font-bold text-slate-500 uppercase">Failed</th>
                                        <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Standing</th>
                                        <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Recommendation</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                    {filteredRows.map((row, idx) => (
                                        <tr key={row.studentId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                            <td className="px-5 py-3 text-slate-400 text-xs">{idx + 1}</td>
                                            <td className="px-5 py-3">
                                                <p className="font-medium text-slate-900 dark:text-white">{row.studentName}</p>
                                                <p className="text-xs text-slate-400 font-mono">{row.studentId}</p>
                                            </td>
                                            <td className="px-4 py-3 text-center font-bold text-slate-600 dark:text-slate-400">{row.level}</td>
                                            <td className="px-4 py-3 text-right">
                                                <span className={`font-black ${row.cgpa >= 3.0 ? 'text-emerald-600' : row.cgpa >= 2.0 ? 'text-blue-600' : row.cgpa >= 1.5 ? 'text-amber-600' : 'text-red-600'}`}>
                                                    {row.cgpa.toFixed(2)}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-right text-slate-600 dark:text-slate-400">{row.creditsEarned}</td>
                                            <td className="px-4 py-3 text-right text-slate-600 dark:text-slate-400">
                                                {row.failedCoursesCount > 0 && (
                                                    <span className="text-red-600 font-bold">{row.failedCoursesCount}</span>
                                                )}
                                                {row.failedCoursesCount === 0 && '—'}
                                            </td>
                                            <td className="px-4 py-3 text-center">
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${STANDING_COLORS[row.academicStanding] || 'bg-slate-100 text-slate-600'}`}>
                                                    {row.academicStanding.replace(/_/g, ' ')}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-center">
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${RECOMMEND_COLORS[row.recommendation] || 'bg-slate-100 text-slate-600'}`}>
                                                    {row.recommendation}
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
};

export default AcademicBoardReport;

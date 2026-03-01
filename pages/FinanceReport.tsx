import React, { useState, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { UserRole } from '../types';
import { useAuth } from '../context/AuthContext';
import {
    getOutstandingBalancesReport,
    getPaymentCollectionSummary,
    fetchAcademicConfig,
    OutstandingBalanceRow,
    PaymentCollectionSummary,
} from '../services/firebaseService';
import { downloadPDF } from '../services/pdfService';
import FinanceReportPDF from '../components/pdf/FinanceReportPDF';

const FinanceReport: React.FC = () => {
    const { user } = useAuth();
    const allowed = [UserRole.ADMIN, UserRole.REGISTRAR];
    if (!user || !allowed.includes(user.role)) return <Navigate to="/" replace />;

    const [semesterId, setSemesterId] = useState('');
    const [summary, setSummary] = useState<PaymentCollectionSummary | null>(null);
    const [balances, setBalances] = useState<OutstandingBalanceRow[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [search, setSearch] = useState('');
    const [pdfLoading, setPdfLoading] = useState(false);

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
        try {
            const [sum, bal] = await Promise.all([
                semesterId ? getPaymentCollectionSummary(semesterId) : Promise.resolve(null),
                getOutstandingBalancesReport(semesterId || undefined),
            ]);
            setSummary(sum);
            setBalances(bal);
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : 'Failed to load finance report.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (semesterId) load();
    }, [semesterId]);

    const filteredBalances = balances.filter(b =>
        !search ||
        b.studentName.toLowerCase().includes(search.toLowerCase()) ||
        b.studentId.includes(search)
    );

    const exportCSV = () => {
        const lines = [
            summary
                ? [`Finance Collection Report — Semester: ${semesterId}`,
                   `Total Billed,GHS ${summary.totalBilled.toFixed(2)}`,
                   `Total Collected,GHS ${summary.totalCollected.toFixed(2)}`,
                   `Total Outstanding,GHS ${summary.totalOutstanding.toFixed(2)}`,
                   `Collection Rate,${summary.collectionRate}%`,
                   ''].join('\n')
                : '',
            'Student ID,Student Name,Semester,Total Billed,Paid,Outstanding,Status',
            ...balances.map(b =>
                `${b.studentId},"${b.studentName}",${b.semesterId},${b.totalAmount.toFixed(2)},${b.paidAmount.toFixed(2)},${b.outstandingAmount.toFixed(2)},${b.status}`
            ),
        ];
        const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = `finance_report_${semesterId || 'all'}.csv`;
        document.body.appendChild(a); a.click();
        document.body.removeChild(a); URL.revokeObjectURL(url);
    };

    const fmt = (n: number) => `GHS ${n.toLocaleString('en-GH', { minimumFractionDigits: 2 })}`;

    return (
        <div className="space-y-6 pb-20">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Finance Collection Report</h1>
                    <p className="text-slate-500">Outstanding balances and payment collection summary.</p>
                </div>
                <div className="flex items-center gap-2">
                    <button onClick={exportCSV} disabled={balances.length === 0} className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700 disabled:opacity-50 transition">
                        <i className="fa-solid fa-file-csv"></i> Export CSV
                    </button>
                    <button
                        disabled={balances.length === 0 || pdfLoading}
                        onClick={async () => {
                            setPdfLoading(true);
                            try {
                                await downloadPDF(
                                    <FinanceReportPDF semesterId={semesterId} summary={summary} balances={balances} />,
                                    `finance_report_${semesterId || 'all'}.pdf`,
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

            {/* Query Panel */}
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-5">
                <div className="flex items-end gap-3">
                    <div className="flex-1">
                        <label className="text-xs font-bold text-slate-500 uppercase block mb-1">Semester ID</label>
                        <input
                            type="text"
                            value={semesterId}
                            onChange={e => setSemesterId(e.target.value)}
                            placeholder="e.g. 2023_2024_1 (blank = all semesters)"
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
                        />
                    </div>
                    <button
                        onClick={load}
                        disabled={loading}
                        className="px-5 py-2 bg-brand-600 text-white rounded-lg text-sm font-semibold hover:bg-brand-700 disabled:opacity-50 transition"
                    >
                        {loading ? <i className="fa-solid fa-spinner fa-spin mr-1"></i> : null}
                        Generate Report
                    </button>
                </div>
            </div>

            {error && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-700 text-sm flex items-center gap-2">
                    <i className="fa-solid fa-circle-exclamation"></i>{error}
                </div>
            )}

            {loading && (
                <div className="p-20 text-center">
                    <div className="w-10 h-10 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mx-auto mb-4"></div>
                    <p className="text-slate-500">Loading finance data...</p>
                </div>
            )}

            {!loading && summary && (
                <>
                    {/* Collection Summary Cards */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        {[
                            { label: 'Total Billed', value: fmt(summary.totalBilled), icon: 'fa-file-invoice-dollar', color: 'text-slate-700 dark:text-slate-300', bg: 'bg-white dark:bg-slate-800' },
                            { label: 'Total Collected', value: fmt(summary.totalCollected), icon: 'fa-sack-dollar', color: 'text-emerald-700', bg: 'bg-emerald-50 dark:bg-emerald-900/20' },
                            { label: 'Outstanding', value: fmt(summary.totalOutstanding), icon: 'fa-circle-exclamation', color: 'text-red-700', bg: 'bg-red-50 dark:bg-red-900/20' },
                            { label: 'Collection Rate', value: `${summary.collectionRate}%`, icon: 'fa-percent', color: 'text-brand-700', bg: 'bg-brand-50 dark:bg-brand-900/20' },
                        ].map(card => (
                            <div key={card.label} className={`${card.bg} rounded-xl border border-slate-200 dark:border-slate-700 p-4`}>
                                <i className={`fa-solid ${card.icon} ${card.color} mb-2`}></i>
                                <p className={`text-xl font-black ${card.color}`}>{card.value}</p>
                                <p className="text-xs text-slate-500 mt-0.5">{card.label}</p>
                            </div>
                        ))}
                    </div>

                    {/* Status Breakdown */}
                    <div className="grid grid-cols-3 gap-4">
                        {[
                            { label: 'Fully Paid', value: summary.paidCount, color: 'text-emerald-600', bg: 'bg-emerald-50 dark:bg-emerald-900/20' },
                            { label: 'Partial', value: summary.partialCount, color: 'text-amber-600', bg: 'bg-amber-50 dark:bg-amber-900/20' },
                            { label: 'Unpaid', value: summary.unpaidCount, color: 'text-red-600', bg: 'bg-red-50 dark:bg-red-900/20' },
                        ].map(card => (
                            <div key={card.label} className={`${card.bg} rounded-xl border border-slate-200 dark:border-slate-700 p-4 text-center`}>
                                <p className={`text-3xl font-black ${card.color}`}>{card.value}</p>
                                <p className="text-xs text-slate-500 mt-0.5">{card.label}</p>
                            </div>
                        ))}
                    </div>
                </>
            )}

            {!loading && balances.length > 0 && (
                <>
                    {/* Outstanding Balance Table */}
                    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider">
                                Outstanding Balances ({filteredBalances.length})
                            </h3>
                            <div className="relative">
                                <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                                <input
                                    value={search}
                                    onChange={e => setSearch(e.target.value)}
                                    placeholder="Search student..."
                                    className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-xs focus:ring-2 focus:ring-brand-500 focus:outline-none"
                                />
                            </div>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-slate-50 dark:bg-slate-900/50">
                                    <tr>
                                        <th className="text-left px-5 py-3 text-xs font-bold text-slate-500 uppercase">#</th>
                                        <th className="text-left px-5 py-3 text-xs font-bold text-slate-500 uppercase">Student</th>
                                        <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Semester</th>
                                        <th className="text-right px-4 py-3 text-xs font-bold text-slate-500 uppercase">Billed</th>
                                        <th className="text-right px-4 py-3 text-xs font-bold text-slate-500 uppercase">Paid</th>
                                        <th className="text-right px-4 py-3 text-xs font-bold text-slate-500 uppercase">Outstanding</th>
                                        <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                    {filteredBalances.map((row, idx) => (
                                        <tr key={`${row.studentId}-${row.semesterId}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                            <td className="px-5 py-3 text-slate-400 text-xs">{idx + 1}</td>
                                            <td className="px-5 py-3">
                                                <p className="font-medium text-slate-900 dark:text-white">{row.studentName}</p>
                                                <p className="text-xs text-slate-400 font-mono">{row.studentId}</p>
                                            </td>
                                            <td className="px-4 py-3 text-slate-600 dark:text-slate-400 text-xs font-mono">
                                                {row.semesterId.replace(/_/g, '/')}
                                            </td>
                                            <td className="px-4 py-3 text-right text-slate-600 dark:text-slate-400">{fmt(row.totalAmount)}</td>
                                            <td className="px-4 py-3 text-right text-emerald-600 font-medium">{fmt(row.paidAmount)}</td>
                                            <td className="px-4 py-3 text-right text-red-600 font-bold">{fmt(row.outstandingAmount)}</td>
                                            <td className="px-4 py-3 text-center">
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                                    row.status === 'PAID' ? 'bg-emerald-100 text-emerald-700' :
                                                    row.status === 'PARTIAL' ? 'bg-amber-100 text-amber-700' :
                                                    'bg-red-100 text-red-700'
                                                }`}>
                                                    {row.status}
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

            {!loading && !error && balances.length === 0 && !summary && (
                <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-16 text-center">
                    <i className="fa-solid fa-circle-check text-4xl text-emerald-400 mb-4"></i>
                    <h3 className="font-semibold text-slate-600 dark:text-slate-300">No outstanding balances</h3>
                    <p className="text-slate-400 text-sm mt-1">All student bills for the selected semester have been paid, or no bills have been generated yet.</p>
                </div>
            )}
        </div>
    );
};

export default FinanceReport;

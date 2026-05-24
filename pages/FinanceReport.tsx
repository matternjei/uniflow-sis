import React, { useState, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { UserRole } from '../types';
import { useAuth } from '../context/AuthContext';
import {
    getOutstandingBalancesReport,
    fetchAcademicConfig,
    getPaymentCollectionSummary,
} from '../services/dataService';
import type { OutstandingBalanceRow, PaymentCollectionSummary } from '../services/dataService';
import { downloadPDF } from '../services/pdfService';
import { PageHeader, Badge, Button, PageLoader, EmptyState, Card, Input } from '../components/ui';

const FinanceReport: React.FC = () => {
    const { user } = useAuth();
    const allowed = [UserRole.ADMIN, UserRole.HOD];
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
            setBalances(bal as unknown as OutstandingBalanceRow[]);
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
            <PageHeader
                title="Finance Collection Report"
                subtitle="Outstanding balances and payment collection summary."
                actions={
                    <div className="flex items-center gap-2">
                        <Button
                            variant="secondary"
                            size="sm"
                            disabled={balances.length === 0}
                            onClick={exportCSV}
                            icon={<i className="fa-solid fa-file-csv"></i>}
                        >
                            Export CSV
                        </Button>
                        <Button
                            variant="danger"
                            size="sm"
                            disabled={balances.length === 0 || pdfLoading}
                            loading={pdfLoading}
                            icon={<i className="fa-solid fa-file-pdf"></i>}
                            onClick={async () => {
                                setPdfLoading(true);
                                try {
                                    const { default: FinanceReportPDF } = await import('../components/pdf/FinanceReportPDF');
                                    await downloadPDF(
                                        <FinanceReportPDF semesterId={semesterId} summary={summary} balances={balances} />,
                                        `finance_report_${semesterId || 'all'}.pdf`,
                                    );
                                } finally {
                                    setPdfLoading(false);
                                }
                            }}
                        >
                            Download PDF
                        </Button>
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => window.print()}
                            icon={<i className="fa-solid fa-print"></i>}
                        >
                            Print
                        </Button>
                    </div>
                }
            />

            {/* Query Panel */}
            <Card padding="md">
                <div className="flex items-end gap-3">
                    <div className="flex-1">
                        <Input
                            label="Semester ID"
                            type="text"
                            value={semesterId}
                            onChange={e => setSemesterId(e.target.value)}
                            placeholder="e.g. 2023_2024_1 (blank = all semesters)"
                        />
                    </div>
                    <Button
                        variant="primary"
                        size="md"
                        onClick={load}
                        disabled={loading}
                        loading={loading}
                    >
                        Generate Report
                    </Button>
                </div>
            </Card>

            {error && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-700 text-sm flex items-center gap-2">
                    <i className="fa-solid fa-circle-exclamation"></i>{error}
                </div>
            )}

            {loading && <PageLoader />}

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
                            <div key={card.label} className={`${card.bg} rounded-2xl border border-slate-200 dark:border-slate-700 p-4 hover-lift transition-all duration-200`}>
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
                    <Card padding="none">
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
                                                <Badge
                                                    size="sm"
                                                    variant={
                                                        row.status === 'PAID' ? 'success'
                                                        : row.status === 'PARTIAL' ? 'warning'
                                                        : 'danger'
                                                    }
                                                >
                                                    {row.status}
                                                </Badge>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </Card>
                </>
            )}

            {!loading && !error && balances.length === 0 && !summary && (
                <EmptyState
                    icon={<i className="fa-solid fa-circle-check text-4xl text-emerald-400"></i>}
                    title="No outstanding balances"
                    description="All student bills for the selected semester have been paid, or no bills have been generated yet."
                />
            )}
        </div>
    );
};

export default FinanceReport;

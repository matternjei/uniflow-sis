import React, { useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getResitManagementData } from '../services/dataService';
import type {
    ResitCourseSummary,
    ResitDisplayStatus,
    ResitManagementData,
    ResitManagementRecord,
} from '../services/api/resitManagementService';
import { updateResitMountDetails } from '../services/api/resitManagementService';
import { UserRole } from '../types';
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui';

const statusMeta: Record<ResitDisplayStatus, { label: string; variant: 'success' | 'warning' | 'danger' | 'info' | 'neutral' }> = {
    eligible: { label: 'Resit Eligible', variant: 'info' },
    confirmed: { label: 'Resit Confirmed', variant: 'success' },
    pending_payment: { label: 'Awaiting Payment', variant: 'warning' },
    graded: { label: 'Score Entered', variant: 'neutral' },
    not_registered: { label: 'Not Registered', variant: 'danger' },
};

const StatusBadge: React.FC<{ status: ResitDisplayStatus }> = ({ status }) => {
    const meta = statusMeta[status];
    return <Badge variant={meta.variant}>{meta.label}</Badge>;
};

const ScoreEntered: React.FC<{ record: ResitManagementRecord }> = ({ record }) => (
    <div className="flex items-center gap-2">
        <StatusBadge status={record.scoreEntered ? 'graded' : 'eligible'} />
        {record.scoreEntered && (
            <span className="text-xs font-semibold text-slate-500">
                {record.score ?? '-'} - {record.resultStatus ?? 'Saved'}
            </span>
        )}
    </div>
);

const ResitManagement: React.FC = () => {
    const { user } = useAuth();
    const [data, setData] = useState<ResitManagementData>({ periods: [], summaries: [] });
    const [selectedPeriod, setSelectedPeriod] = useState('');
    const [expandedCourse, setExpandedCourse] = useState<string>('');
    const [editingMount, setEditingMount] = useState('');
    const [editDate, setEditDate] = useState('');
    const [editVenue, setEditVenue] = useState('');
    const [savingMount, setSavingMount] = useState('');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const loadData = async (cancelled?: () => boolean) => {
        setLoading(true);
        setError(null);
        try {
            const nextData = await getResitManagementData();
            if (cancelled?.()) return;
            setData(nextData);
            setSelectedPeriod(current => current || nextData.periods[nextData.periods.length - 1] || '');
        } catch (err) {
            if (!cancelled?.()) setError(err instanceof Error ? err.message : 'Unable to load resit management data.');
        } finally {
            if (!cancelled?.()) setLoading(false);
        }
    };

    useEffect(() => {
        let cancelled = false;
        loadData(() => cancelled);
        return () => { cancelled = true; };
    }, []);

    const startEditing = (summary: ResitCourseSummary) => {
        setEditingMount(summary.resitMountId);
        setEditDate(summary.date || '');
        setEditVenue(summary.venue || '');
    };

    const saveMountDetails = async (summary: ResitCourseSummary) => {
        if (!summary.resitMountId) return;
        setSavingMount(summary.resitMountId);
        setError(null);
        try {
            await updateResitMountDetails(summary.resitMountId, {
                date: editDate,
                venue: editVenue || 'TBD',
            });
            setEditingMount('');
            await loadData();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Unable to update resit mount.');
        } finally {
            setSavingMount('');
        }
    };

    const summaries = useMemo<ResitCourseSummary[]>(() => {
        if (!selectedPeriod) return data.summaries;
        return data.summaries.filter(summary => summary.semesterId === selectedPeriod);
    }, [data.summaries, selectedPeriod]);

    const totals = useMemo(() => ({
        courses: summaries.length,
        trails: summaries.reduce((sum, item) => sum + item.totalTrailRecords, 0),
        confirmed: summaries.reduce((sum, item) => sum + item.confirmedCount, 0),
        graded: summaries.reduce((sum, item) => sum + item.gradedCount, 0),
    }), [summaries]);

    if (!user || (user.role !== UserRole.ADMIN && user.role !== UserRole.HOD)) {
        return <Navigate to="/" replace />;
    }

    return (
        <div className="space-y-5">
            <PageHeader
                title="Resit Management"
                subtitle="Track generated resit records, confirmations, and score-entry progress."
                icon="fa-solid fa-rotate"
                actions={(
                    <select
                        value={selectedPeriod}
                        onChange={(event) => {
                            setSelectedPeriod(event.target.value);
                            setExpandedCourse('');
                        }}
                        className="min-h-10 rounded-xl border border-[#bec9c5] bg-white px-3 py-2 text-sm font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-brand-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                        {data.periods.length === 0 ? (
                            <option value="">No resit periods</option>
                        ) : data.periods.map(period => (
                            <option key={period} value={period}>{period.replace(/_/g, ' ')}</option>
                        ))}
                    </select>
                )}
            />

            <div className="grid gap-3 md:grid-cols-4">
                {[
                    ['Courses', totals.courses],
                    ['Resit Records', totals.trails],
                    ['Confirmed', totals.confirmed],
                    ['Score Entered', totals.graded],
                ].map(([label, value]) => (
                    <Card key={label} padding="sm" variant="subtle">
                        <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{label}</p>
                        <p className="mt-1 text-2xl font-black text-brand-900 dark:text-white">{value}</p>
                    </Card>
                ))}
            </div>

            <Card padding="none" variant="panel">
                {loading ? (
                    <div className="p-8 text-sm text-slate-500">Loading resit records...</div>
                ) : error ? (
                    <EmptyState icon="fa-solid fa-triangle-exclamation" title="Unable to load resit records" description={error} />
                ) : summaries.length === 0 ? (
                    <EmptyState icon="fa-solid fa-rotate" title="No resit records for this period" />
                ) : (
                    <div className="divide-y divide-[#bec9c5]/60 dark:divide-slate-700">
                        {summaries.map(summary => {
                            const expanded = expandedCourse === summary.id;
                            return (
                                <div key={summary.id}>
                                    <button
                                        type="button"
                                        onClick={() => setExpandedCourse(expanded ? '' : summary.id)}
                                        className="flex w-full flex-col gap-3 px-5 py-4 text-left transition hover:bg-[#f1f8f7] dark:hover:bg-slate-800/60 md:flex-row md:items-center md:justify-between"
                                    >
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="font-black text-brand-900 dark:text-white">{summary.courseCode}</span>
                                                <Badge variant="warning">RESIT</Badge>
                                            </div>
                                            <p className="mt-1 text-sm text-slate-500">{summary.courseTitle}</p>
                                            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                                                <span><i className="fa-regular fa-calendar mr-1" />{summary.date || 'Date not set'}</span>
                                                <span><i className="fa-solid fa-location-dot mr-1" />{summary.venue || 'TBD'}</span>
                                            </div>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                                            <Badge variant="info">{summary.totalTrailRecords} resit</Badge>
                                            <Badge variant="success">{summary.confirmedCount} confirmed</Badge>
                                            <Badge variant="neutral">{summary.gradedCount} scored</Badge>
                                            <i className={`fa-solid ${expanded ? 'fa-chevron-up' : 'fa-chevron-down'} text-slate-400`} />
                                        </div>
                                    </button>
                                    {expanded && (
                                        <div className="overflow-x-auto border-t border-[#bec9c5]/50 bg-white dark:border-slate-700 dark:bg-slate-900/40">
                                            <div className="flex flex-col gap-3 border-b border-[#bec9c5]/50 px-5 py-4 dark:border-slate-700 md:flex-row md:items-end md:justify-between">
                                                {editingMount === summary.resitMountId ? (
                                                    <div className="grid flex-1 gap-3 md:grid-cols-[180px_minmax(220px,1fr)]">
                                                        <label className="text-xs font-bold uppercase text-slate-500">
                                                            Date
                                                            <input
                                                                type="date"
                                                                value={editDate}
                                                                onChange={(event) => setEditDate(event.target.value)}
                                                                className="mt-1 block w-full rounded-lg border border-[#bec9c5] bg-white px-3 py-2 text-sm font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-brand-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                                            />
                                                        </label>
                                                        <label className="text-xs font-bold uppercase text-slate-500">
                                                            Venue
                                                            <input
                                                                value={editVenue}
                                                                onChange={(event) => setEditVenue(event.target.value)}
                                                                className="mt-1 block w-full rounded-lg border border-[#bec9c5] bg-white px-3 py-2 text-sm font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-brand-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                                            />
                                                        </label>
                                                    </div>
                                                ) : (
                                                    <div className="text-sm text-slate-600 dark:text-slate-300">
                                                        <span className="font-bold text-slate-900 dark:text-white">Resit session:</span>{' '}
                                                        {summary.date || 'Date not set'} · {summary.venue || 'TBD'}
                                                    </div>
                                                )}
                                                <div className="flex gap-2">
                                                    {editingMount === summary.resitMountId ? (
                                                        <>
                                                            <Button variant="outline" size="sm" onClick={() => setEditingMount('')} disabled={savingMount === summary.resitMountId}>
                                                                Cancel
                                                            </Button>
                                                            <Button size="sm" onClick={() => saveMountDetails(summary)} loading={savingMount === summary.resitMountId}>
                                                                Save
                                                            </Button>
                                                        </>
                                                    ) : (
                                                        <Button variant="outline" size="sm" icon="fa-solid fa-pen" onClick={() => startEditing(summary)}>
                                                            Edit date/venue
                                                        </Button>
                                                    )}
                                                </div>
                                            </div>
                                            <table className="w-full text-left text-sm">
                                                <thead className="bg-[#f1f8f7] text-xs uppercase text-slate-500 dark:bg-slate-900 dark:text-slate-400">
                                                    <tr>
                                                        <th className="px-5 py-3">Student ID</th>
                                                        <th className="px-5 py-3">Student Name</th>
                                                        <th className="px-5 py-3">Resit Status</th>
                                                        <th className="px-5 py-3">Confirmation Status</th>
                                                        <th className="px-5 py-3">Score Entered</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-[#bec9c5]/50 dark:divide-slate-700">
                                                    {summary.records.map(record => (
                                                        <tr key={record.id} className="hover:bg-[#f7fbfa] dark:hover:bg-slate-800/60">
                                                            <td className="px-5 py-3 font-bold text-slate-800 dark:text-slate-100">{record.studentId}</td>
                                                            <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{record.studentName}</td>
                                                            <td className="px-5 py-3"><StatusBadge status={record.trailStatus} /></td>
                                                            <td className="px-5 py-3"><StatusBadge status={record.confirmationStatus} /></td>
                                                            <td className="px-5 py-3"><ScoreEntered record={record} /></td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </Card>
        </div>
    );
};

export default ResitManagement;

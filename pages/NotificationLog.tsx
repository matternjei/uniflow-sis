import { useInstitution } from '../services/api/institutionService';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Navigate } from 'react-router-dom';
import DOMPurify from 'dompurify';
import { UserRole } from '../types';
import { useAuth } from '../context/AuthContext';
import { fetchMailQueue, MailQueueEntry, queueEmail } from '../services/notificationService';
import {
    PageHeader, Badge, Button, PageLoader, EmptyState, Card, Input, Select, Modal, Tabs, AnimatedNumber, Textarea, ConfirmDialog
} from '../components/ui';
import StatCard from '../components/StatCard';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { deleteNotificationById, getUsersByRole, getUsersByDepartment } from '../services/dataService';

// ============================================================================
// TYPES
// ============================================================================

type DeliveryState = 'PENDING' | 'PROCESSING' | 'SUCCESS' | 'ERROR';
type NotificationCategory = 'all' | 'system' | 'academic' | 'financial' | 'administrative';

interface TrendDataPoint {
    date: string;
    count: number;
}

interface ComposeForm {
    recipientType: 'individual' | 'role' | 'department';
    recipientEmail: string;
    recipientRole: string;
    recipientDepartment: string;
    subject: string;
    body: string;
}

const EMPTY_COMPOSE: ComposeForm = {
    recipientType: 'individual',
    recipientEmail: '',
    recipientRole: '',
    recipientDepartment: '',
    subject: '',
    body: '',
};

// ============================================================================
// HELPERS
// ============================================================================

const formatTime = (ts: any): string => {
    try {
        const d = ts?.toDate ? ts.toDate() : new Date(ts);
        return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch { return '\u2014'; }
};

const formatDateShort = (ts: any): string => {
    try {
        const d = ts?.toDate ? ts.toDate() : new Date(ts);
        return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
    } catch { return '\u2014'; }
};

const getDeliveryState = (entry: MailQueueEntry): DeliveryState =>
    (entry.delivery?.state || 'PENDING') as DeliveryState;

const getStatusVariant = (state: DeliveryState): 'success' | 'warning' | 'info' | 'danger' | 'neutral' => {
    switch (state) {
        case 'SUCCESS': return 'success';
        case 'PENDING': return 'warning';
        case 'PROCESSING': return 'info';
        case 'ERROR': return 'danger';
        default: return 'neutral';
    }
};

const categorizeEmail = (entry: MailQueueEntry): string => {
    const subject = (entry.message?.subject || '').toLowerCase();
    if (subject.includes('result') || subject.includes('grade') || subject.includes('academic') || subject.includes('published')) return 'academic';
    if (subject.includes('payment') || subject.includes('fee') || subject.includes('finance') || subject.includes('bill')) return 'financial';
    if (subject.includes('hold') || subject.includes('request') || subject.includes('clearance') || subject.includes('transcript')) return 'administrative';
    return 'system';
};

const getCategoryIcon = (cat: string): string => {
    switch (cat) {
        case 'academic': return 'fa-solid fa-graduation-cap';
        case 'financial': return 'fa-solid fa-coins';
        case 'administrative': return 'fa-solid fa-file-lines';
        default: return 'fa-solid fa-gear';
    }
};

const getCategoryColor = (cat: string): string => {
    switch (cat) {
        case 'academic': return 'text-blue-600 dark:text-blue-400';
        case 'financial': return 'text-amber-600 dark:text-amber-400';
        case 'administrative': return 'text-purple-600 dark:text-purple-400';
        default: return 'text-slate-500 dark:text-slate-400';
    }
};

// ============================================================================
// MAIN COMPONENT
// ============================================================================

const NotificationLog: React.FC = () => {
  const branding = useInstitution();
    const { user } = useAuth();

    if (user?.role !== UserRole.ADMIN) return <Navigate to="/" replace />;

    // ── Data ──
    const [entries, setEntries] = useState<MailQueueEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // ── Filters ──
    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState<string>('all');
    const [categoryFilter, setCategoryFilter] = useState<NotificationCategory>('all');
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [sortKey, setSortKey] = useState<'date' | 'recipient' | 'subject' | 'status'>('date');
    const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

    // ── Pagination ──
    const [currentPage, setCurrentPage] = useState(0);
    const pageSize = 20;

    // ── Selection ──
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [expandedId, setExpandedId] = useState<string | null>(null);

    // ── Compose ──
    const [showCompose, setShowCompose] = useState(false);
    const [compose, setCompose] = useState<ComposeForm>(EMPTY_COMPOSE);
    const [showPreview, setShowPreview] = useState(false);
    const [sending, setSending] = useState(false);
    const [sendResult, setSendResult] = useState<{ success: boolean; message: string } | null>(null);

    const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
    const [confirmConfig, setConfirmConfig] = useState<{title: string; message: string; variant: 'danger' | 'warning' | 'info'} | null>(null);

    // ── Bulk actions ──
    const [bulkProcessing, setBulkProcessing] = useState(false);

    // ── Detail modal ──
    const [detailEntry, setDetailEntry] = useState<MailQueueEntry | null>(null);

    // ── Tab ──
    const [activeTab, setActiveTab] = useState('log');

    const emailEnabled = import.meta.env.VITE_EMAIL_SERVICE_ENABLED === 'true';

    // ── Load data ──
    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const data = await fetchMailQueue(500);
            setEntries(data);
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : 'Failed to load notification log.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    // ── Computed stats ──
    const stats = useMemo(() => {
        const total = entries.length;
        const pending = entries.filter(e => getDeliveryState(e) === 'PENDING').length;
        const processing = entries.filter(e => getDeliveryState(e) === 'PROCESSING').length;
        const sent = entries.filter(e => getDeliveryState(e) === 'SUCCESS').length;
        const failed = entries.filter(e => getDeliveryState(e) === 'ERROR').length;
        return { total, pending: pending + processing, sent, failed };
    }, [entries]);

    // ── 7-day trend data ──
    const trendData = useMemo((): TrendDataPoint[] => {
        const days: TrendDataPoint[] = [];
        const now = new Date();
        for (let i = 6; i >= 0; i--) {
            const d = new Date(now);
            d.setDate(d.getDate() - i);
            const dateStr = d.toISOString().slice(0, 10);
            const label = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
            const count = entries.filter(e => {
                try {
                    const ed = e.createdAt?.toDate ? e.createdAt.toDate() : new Date(e.createdAt);
                    return ed.toISOString().slice(0, 10) === dateStr;
                } catch { return false; }
            }).length;
            days.push({ date: label, count });
        }
        return days;
    }, [entries]);

    // ── Filtered + sorted entries ──
    const filtered = useMemo(() => {
        let result = [...entries];

        // Status filter
        if (statusFilter !== 'all') {
            result = result.filter(e => getDeliveryState(e) === statusFilter);
        }

        // Category filter
        if (categoryFilter !== 'all') {
            result = result.filter(e => categorizeEmail(e) === categoryFilter);
        }

        // Search
        if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase();
            result = result.filter(e =>
                (e.to?.join(', ') || '').toLowerCase().includes(q) ||
                (e.message?.subject || '').toLowerCase().includes(q) ||
                (e.message?.html || '').toLowerCase().includes(q)
            );
        }

        // Date range
        if (dateFrom) {
            const from = new Date(dateFrom);
            from.setHours(0, 0, 0, 0);
            result = result.filter(e => {
                try {
                    const d = e.createdAt?.toDate ? e.createdAt.toDate() : new Date(e.createdAt);
                    return d >= from;
                } catch { return true; }
            });
        }
        if (dateTo) {
            const to = new Date(dateTo);
            to.setHours(23, 59, 59, 999);
            result = result.filter(e => {
                try {
                    const d = e.createdAt?.toDate ? e.createdAt.toDate() : new Date(e.createdAt);
                    return d <= to;
                } catch { return true; }
            });
        }

        // Sort
        result.sort((a, b) => {
            let cmp = 0;
            switch (sortKey) {
                case 'date': {
                    const da = a.createdAt?.toDate ? a.createdAt.toDate().getTime() : new Date(a.createdAt).getTime();
                    const db2 = b.createdAt?.toDate ? b.createdAt.toDate().getTime() : new Date(b.createdAt).getTime();
                    cmp = da - db2;
                    break;
                }
                case 'recipient':
                    cmp = (a.to?.[0] || '').localeCompare(b.to?.[0] || '');
                    break;
                case 'subject':
                    cmp = (a.message?.subject || '').localeCompare(b.message?.subject || '');
                    break;
                case 'status':
                    cmp = getDeliveryState(a).localeCompare(getDeliveryState(b));
                    break;
            }
            return sortDir === 'asc' ? cmp : -cmp;
        });

        return result;
    }, [entries, statusFilter, categoryFilter, searchQuery, dateFrom, dateTo, sortKey, sortDir]);

    // ── Paged entries ──
    const totalPages = Math.ceil(filtered.length / pageSize);
    const paged = useMemo(() =>
        filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize),
        [filtered, currentPage]
    );

    // Reset page when filters change
    useEffect(() => { setCurrentPage(0); }, [searchQuery, statusFilter, categoryFilter, dateFrom, dateTo]);

    // ── Sort handler ──
    const handleSort = (key: typeof sortKey) => {
        if (sortKey === key) {
            setSortDir(d => d === 'asc' ? 'desc' : 'asc');
        } else {
            setSortKey(key);
            setSortDir('desc');
        }
    };

    const sortIcon = (key: typeof sortKey) =>
        sortKey === key ? (
            <i className={`fa-solid fa-chevron-${sortDir === 'asc' ? 'up' : 'down'} text-[10px] ml-1`} />
        ) : null;

    // ── Selection handlers ──
    const toggleSelect = (id: string) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const toggleSelectAll = () => {
        if (selectedIds.size === paged.length) {
            setSelectedIds(new Set());
        } else {
            setSelectedIds(new Set(paged.map(e => e.id)));
        }
    };

    // ── Retry single email ──
    const retryEmail = async (entry: MailQueueEntry) => {
        try {
            await queueEmail(Array.isArray(entry.to) ? entry.to[0] : entry.to, entry.message?.subject || '', entry.message?.html || '');
            await load();
        } catch (e) {
            console.error('Retry failed:', e);
        }
    };

    // ── Bulk retry failed ──
    const bulkRetryFailed = async () => {
        setBulkProcessing(true);
        try {
            const failedSelected = entries.filter(e => selectedIds.has(e.id) && getDeliveryState(e) === 'ERROR');
            for (const entry of failedSelected) {
                await queueEmail(Array.isArray(entry.to) ? entry.to[0] : entry.to, entry.message?.subject || '', entry.message?.html || '');
            }
            setSelectedIds(new Set());
            await load();
        } catch (e) {
            console.error('Bulk retry failed:', e);
        } finally {
            setBulkProcessing(false);
        }
    };

    // ── Bulk delete ──
    const bulkDelete = () => {
        const count = selectedIds.size;
        setPendingAction(() => async () => {
            setBulkProcessing(true);
            try {
                for (const id of selectedIds) {
                    await deleteNotificationById(id);
                }
                setSelectedIds(new Set());
                await load();
            } catch (e) {
                console.error('Bulk delete failed:', e);
            } finally {
                setBulkProcessing(false);
            }
        });
        setConfirmConfig({ title: 'Delete Notifications', message: `Delete ${count} notification(s)? This cannot be undone.`, variant: 'danger' });
    };

    // ── Compose send ──
    const handleSend = async () => {
        setSending(true);
        setSendResult(null);
        try {
            if (compose.recipientType === 'individual') {
                if (!compose.recipientEmail.trim()) throw new Error('Recipient email is required.');
                if (!compose.subject.trim()) throw new Error('Subject is required.');
                if (!compose.body.trim()) throw new Error('Message body is required.');

                const htmlBody = compose.body
                    .split('\n')
                    .map(line => `<p>${line || '&nbsp;'}</p>`)
                    .join('');

                const result = await queueEmail(compose.recipientEmail.trim(), compose.subject.trim(), htmlBody);
                if (!result.success) throw new Error(result.error || 'Failed to queue email.');
            } else if (compose.recipientType === 'role') {
                if (!compose.recipientRole) throw new Error('Please select a role.');
                if (!compose.subject.trim()) throw new Error('Subject is required.');
                if (!compose.body.trim()) throw new Error('Message body is required.');

                // Fetch users by role
                const roleUsers = await getUsersByRole(compose.recipientRole);
                const emails = roleUsers.map(u => (u as any).email).filter(Boolean);

                if (emails.length === 0) throw new Error(`No users found with role ${compose.recipientRole}.`);

                const htmlBody = compose.body.split('\n').map(line => `<p>${line || '&nbsp;'}</p>`).join('');

                for (const email of emails) {
                    await queueEmail(email, compose.subject.trim(), htmlBody);
                }
            } else if (compose.recipientType === 'department') {
                if (!compose.recipientDepartment.trim()) throw new Error('Department name is required.');
                if (!compose.subject.trim()) throw new Error('Subject is required.');
                if (!compose.body.trim()) throw new Error('Message body is required.');

                const deptUsers = await getUsersByDepartment(compose.recipientDepartment.trim());
                const emails = deptUsers.map(u => (u as any).email).filter(Boolean);

                if (emails.length === 0) throw new Error(`No users found in department "${compose.recipientDepartment}".`);

                const htmlBody = compose.body.split('\n').map(line => `<p>${line || '&nbsp;'}</p>`).join('');

                for (const email of emails) {
                    await queueEmail(email, compose.subject.trim(), htmlBody);
                }
            }

            setSendResult({ success: true, message: 'Email(s) queued successfully.' });
            setCompose(EMPTY_COMPOSE);
            setShowPreview(false);
            setTimeout(() => {
                setShowCompose(false);
                setSendResult(null);
                load();
            }, 1500);
        } catch (e: unknown) {
            setSendResult({ success: false, message: e instanceof Error ? e.message : 'Failed to send email.' });
        } finally {
            setSending(false);
        }
    };

    // ============================================================================
    // RENDER
    // ============================================================================

    const tabs = [
        { key: 'log', label: 'Notification Log', icon: 'fa-solid fa-list', count: entries.length },
        { key: 'compose', label: 'Compose New', icon: 'fa-solid fa-pen-to-square' },
    ];

    return (
        <div className="space-y-5 pb-20">
            {/* ── Page Header ── */}
            <PageHeader
                title="Notification Management"
                subtitle="Manage queued emails, delivery status, and broadcasts."
                actions={
                    <div className="flex items-center gap-3">
                        <Badge variant={emailEnabled ? 'success' : 'neutral'}>
                            <i className={`fa-solid ${emailEnabled ? 'fa-envelope-circle-check' : 'fa-envelope-open'} mr-1.5`}></i>
                            Email Service: {emailEnabled ? 'ENABLED' : 'DISABLED'}
                        </Badge>
                        <Button variant="secondary" size="sm" onClick={load} icon={<i className="fa-solid fa-rotate"></i>}>
                            Refresh
                        </Button>
                    </div>
                }
            />

            {/* ── Email disabled banner ── */}
            {!emailEnabled && (
                <div className="bg-brand-50 dark:bg-brand-900/20 border border-[#bec9c5]/70 dark:border-brand-700 rounded-2xl p-4 flex items-start gap-3">
                    <i className="fa-solid fa-circle-info text-blue-500 mt-0.5"></i>
                    <div>
                        <p className="text-sm font-semibold text-blue-800 dark:text-blue-300">Email notifications are currently disabled</p>
                        <p className="text-xs text-blue-700 dark:text-blue-400 mt-0.5">
                            Set <code className="bg-blue-100 dark:bg-blue-800 px-1 rounded">VITE_EMAIL_SERVICE_ENABLED=true</code> in your environment to enable. The Firebase Trigger Email Extension must also be installed in your Firebase project.
                        </p>
                    </div>
                </div>
            )}

            {loading ? (
                <PageLoader />
            ) : error ? (
                <div className="bg-red-50 border border-red-200 rounded-xl p-6 text-center text-red-700 text-sm">
                    <i className="fa-solid fa-circle-exclamation text-2xl mb-2 block"></i>
                    {error}
                    <div className="mt-3">
                        <Button variant="secondary" size="sm" onClick={load}>Try Again</Button>
                    </div>
                </div>
            ) : (
                <>
                    {/* ── Status Dashboard ── */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <StatCard
                            title="Total Sent"
                            value={stats.sent}
                            icon="fa-solid fa-paper-plane"
                            color="green"
                            trend={stats.total > 0 ? `${Math.round((stats.sent / stats.total) * 100)}%` : undefined}
                            trendUp={true}
                        />
                        <StatCard
                            title="Pending"
                            value={stats.pending}
                            icon="fa-solid fa-clock"
                            color="amber"
                            trend={stats.total > 0 ? `${Math.round((stats.pending / stats.total) * 100)}%` : undefined}
                            trendUp={false}
                        />
                        <StatCard
                            title="Failed"
                            value={stats.failed}
                            icon="fa-solid fa-triangle-exclamation"
                            color="purple"
                            trend={stats.total > 0 ? `${Math.round((stats.failed / stats.total) * 100)}%` : undefined}
                            trendUp={false}
                        />
                        <StatCard
                            title="Total Queued"
                            value={stats.total}
                            icon="fa-solid fa-envelope"
                            color="blue"
                        />
                    </div>

                    {/* ── 7-Day Trend ── */}
                    {entries.length > 0 && (
                        <Card variant="panel">
                            <div className="flex items-center justify-between mb-4">
                                <div>
                                    <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">Sends Over Last 7 Days</h3>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                        Total: <AnimatedNumber value={trendData.reduce((s, d) => s + d.count, 0)} className="font-semibold" /> emails
                                    </p>
                                </div>
                            </div>
                            <div className="h-40">
                                <ResponsiveContainer width="100%" height="100%">
                                    <AreaChart data={trendData} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                                        <defs>
                                            <linearGradient id="emailTrendGrad" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                                                <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                                            </linearGradient>
                                        </defs>
                                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                                        <XAxis dataKey="date" tick={{ fontSize: 11 }} stroke="#94a3b8" />
                                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} stroke="#94a3b8" />
                                        <Tooltip
                                            contentStyle={{ borderRadius: '12px', fontSize: '12px', border: '1px solid #e2e8f0' }}
                                            formatter={(value: number) => [value, 'Emails']}
                                        />
                                        <Area
                                            type="monotone"
                                            dataKey="count"
                                            stroke="#3b82f6"
                                            strokeWidth={2}
                                            fill="url(#emailTrendGrad)"
                                        />
                                    </AreaChart>
                                </ResponsiveContainer>
                            </div>
                        </Card>
                    )}

                    {/* ── Tabs ── */}
                    <Tabs tabs={tabs} activeKey={activeTab} onChange={setActiveTab} variant="pills" />

                    {/* ── Compose Tab ── */}
                    {activeTab === 'compose' && (
                        <Card variant="panel">
                            <h3 className="text-base font-semibold text-slate-800 dark:text-white mb-4">
                                <i className="fa-solid fa-pen-to-square mr-2 text-brand-600"></i>
                                Compose New Notification
                            </h3>

                            <div className="space-y-4">
                                {/* Recipient type */}
                                <div>
                                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide mb-1 block">
                                        Send To
                                    </label>
                                    <div className="flex gap-2 flex-wrap">
                                        {(['individual', 'role', 'department'] as const).map(type => (
                                            <button
                                                key={type}
                                                onClick={() => setCompose(prev => ({ ...prev, recipientType: type }))}
                                                className={`px-4 py-2 rounded-xl text-sm font-medium transition-all ${
                                                    compose.recipientType === type
                                                        ? 'bg-brand-600 text-white shadow-sm'
                                                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                                                }`}
                                            >
                                                <i className={`fa-solid ${type === 'individual' ? 'fa-user' : type === 'role' ? 'fa-users' : 'fa-building'} mr-1.5`}></i>
                                                {type === 'individual' ? 'Individual Email' : type === 'role' ? 'Role Group' : 'Department'}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* Recipient input */}
                                {compose.recipientType === 'individual' && (
                                    <Input
                                        label="Recipient Email"
                                        type="email"
                                        value={compose.recipientEmail}
                                        onChange={e => setCompose(prev => ({ ...prev, recipientEmail: e.target.value }))}
                                        placeholder={`student@${branding.accountEmailDomain}`}
                                    />
                                )}
                                {compose.recipientType === 'role' && (
                                    <Select
                                        label="Select Role"
                                        value={compose.recipientRole}
                                        onChange={e => setCompose(prev => ({ ...prev, recipientRole: e.target.value }))}
                                        options={[
                                            { value: '', label: '-- Select Role --' },
                                            { value: 'STUDENT', label: 'All Students' },
                                            { value: 'TUTOR', label: 'All Tutors' },
                                            { value: 'HOD', label: 'All Heads of Department' },
                                            { value: 'ADMIN', label: 'All Admins' },
                                        ]}
                                    />
                                )}
                                {compose.recipientType === 'department' && (
                                    <Input
                                        label="Department Name"
                                        value={compose.recipientDepartment}
                                        onChange={e => setCompose(prev => ({ ...prev, recipientDepartment: e.target.value }))}
                                        placeholder="e.g. Nursing, Midwifery"
                                    />
                                )}

                                {/* Subject */}
                                <Input
                                    label="Subject"
                                    value={compose.subject}
                                    onChange={e => setCompose(prev => ({ ...prev, subject: e.target.value }))}
                                    placeholder="Notification subject..."
                                />

                                {/* Body */}
                                <Textarea
                                    label="Message Body"
                                    value={compose.body}
                                    onChange={e => setCompose(prev => ({ ...prev, body: e.target.value }))}
                                    placeholder="Type your message here... (plain text, line breaks will be preserved)"
                                    rows={6}
                                />

                                {/* Actions */}
                                <div className="flex items-center gap-3 pt-2">
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => {
                                            setShowPreview(true);
                                            setShowCompose(true);
                                        }}
                                        disabled={!compose.subject.trim() || !compose.body.trim()}
                                        icon={<i className="fa-solid fa-eye"></i>}
                                    >
                                        Preview
                                    </Button>
                                    <Button
                                        variant="primary"
                                        size="sm"
                                        onClick={handleSend}
                                        disabled={sending || !compose.subject.trim() || !compose.body.trim()}
                                        icon={<i className="fa-solid fa-paper-plane"></i>}
                                    >
                                        {sending ? 'Sending...' : 'Send'}
                                    </Button>
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => setCompose(EMPTY_COMPOSE)}
                                        icon={<i className="fa-solid fa-eraser"></i>}
                                    >
                                        Clear
                                    </Button>
                                </div>

                                {/* Send result feedback */}
                                {sendResult && (
                                    <div className={`p-3 rounded-xl text-sm ${sendResult.success
                                        ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-700'
                                        : 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-700'
                                    }`}>
                                        <i className={`fa-solid ${sendResult.success ? 'fa-check-circle' : 'fa-exclamation-circle'} mr-1.5`}></i>
                                        {sendResult.message}
                                    </div>
                                )}
                            </div>
                        </Card>
                    )}

                    {/* ── Log Tab ── */}
                    {activeTab === 'log' && (
                        <>
                            {/* ── Filters ── */}
                            <Card variant="panel">
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                                    <div className="lg:col-span-2">
                                        <Input
                                            label="Search"
                                            value={searchQuery}
                                            onChange={e => setSearchQuery(e.target.value)}
                                            placeholder="Search by email, subject, or content..."
                                        />
                                    </div>
                                    <Select
                                        label="Status"
                                        value={statusFilter}
                                        onChange={e => setStatusFilter(e.target.value)}
                                        options={[
                                            { value: 'all', label: 'All Statuses' },
                                            { value: 'PENDING', label: 'Pending' },
                                            { value: 'PROCESSING', label: 'Processing' },
                                            { value: 'SUCCESS', label: 'Sent' },
                                            { value: 'ERROR', label: 'Failed' },
                                        ]}
                                    />
                                    <Select
                                        label="Category"
                                        value={categoryFilter}
                                        onChange={e => setCategoryFilter(e.target.value as NotificationCategory)}
                                        options={[
                                            { value: 'all', label: 'All Categories' },
                                            { value: 'system', label: 'System' },
                                            { value: 'academic', label: 'Academic' },
                                            { value: 'financial', label: 'Financial' },
                                            { value: 'administrative', label: 'Administrative' },
                                        ]}
                                    />
                                    <div>
                                        <Input
                                            label="Date From"
                                            type="date"
                                            value={dateFrom}
                                            onChange={e => setDateFrom(e.target.value)}
                                        />
                                    </div>
                                </div>
                                <div className="mt-3 flex items-center gap-3 flex-wrap">
                                    <Input
                                        label="Date To"
                                        type="date"
                                        value={dateTo}
                                        onChange={e => setDateTo(e.target.value)}
                                    />
                                    {(searchQuery || statusFilter !== 'all' || categoryFilter !== 'all' || dateFrom || dateTo) && (
                                        <Button
                                            variant="secondary"
                                            size="sm"
                                            onClick={() => {
                                                setSearchQuery('');
                                                setStatusFilter('all');
                                                setCategoryFilter('all');
                                                setDateFrom('');
                                                setDateTo('');
                                            }}
                                            icon={<i className="fa-solid fa-filter-circle-xmark"></i>}
                                        >
                                            Clear Filters
                                        </Button>
                                    )}
                                    <span className="text-xs text-slate-500 dark:text-slate-400 ml-auto">
                                        {filtered.length} of {entries.length} notifications
                                    </span>
                                </div>
                            </Card>

                            {/* ── Bulk actions bar ── */}
                            {selectedIds.size > 0 && (
                                <div className="bg-brand-50 dark:bg-brand-900/20 border border-brand-200 dark:border-brand-700 rounded-xl px-4 py-3 flex items-center gap-3 flex-wrap">
                                    <span className="text-sm font-semibold text-brand-700 dark:text-brand-300">
                                        <i className="fa-solid fa-check-double mr-1.5"></i>
                                        {selectedIds.size} selected
                                    </span>
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        onClick={bulkRetryFailed}
                                        disabled={bulkProcessing}
                                        icon={<i className="fa-solid fa-rotate-right"></i>}
                                    >
                                        {bulkProcessing ? 'Retrying...' : 'Retry Failed'}
                                    </Button>
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        onClick={bulkDelete}
                                        disabled={bulkProcessing}
                                        icon={<i className="fa-solid fa-trash"></i>}
                                    >
                                        {bulkProcessing ? 'Deleting...' : 'Delete Selected'}
                                    </Button>
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => setSelectedIds(new Set())}
                                        icon={<i className="fa-solid fa-xmark"></i>}
                                    >
                                        Clear Selection
                                    </Button>
                                </div>
                            )}

                            {/* ── Notification Table ── */}
                            {filtered.length === 0 ? (
                                <EmptyState
                                    icon={<i className="fa-solid fa-inbox text-4xl text-slate-300"></i>}
                                    title={entries.length === 0 ? 'No emails queued' : 'No matching notifications'}
                                    description={
                                        entries.length === 0
                                            ? 'The mail queue is empty. Emails are added here when notifications are triggered.'
                                            : 'Try adjusting your search or filter criteria.'
                                    }
                                />
                            ) : (
                                <Card padding="none" variant="panel">
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-sm">
                                            <thead className="bg-[#f1f8f7] dark:bg-slate-800/50">
                                                <tr>
                                                    <th className="px-4 py-3 text-left w-10">
                                                        <input
                                                            type="checkbox"
                                                            checked={selectedIds.size === paged.length && paged.length > 0}
                                                            onChange={toggleSelectAll}
                                                            className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                                                        />
                                                    </th>
                                                    <th
                                                        className="px-4 py-3 text-left text-xs font-bold text-slate-500 uppercase cursor-pointer select-none whitespace-nowrap hover:text-slate-700 dark:hover:text-slate-300"
                                                        onClick={() => handleSort('date')}
                                                    >
                                                        Date {sortIcon('date')}
                                                    </th>
                                                    <th
                                                        className="px-4 py-3 text-left text-xs font-bold text-slate-500 uppercase cursor-pointer select-none hover:text-slate-700 dark:hover:text-slate-300"
                                                        onClick={() => handleSort('recipient')}
                                                    >
                                                        Recipient {sortIcon('recipient')}
                                                    </th>
                                                    <th
                                                        className="px-4 py-3 text-left text-xs font-bold text-slate-500 uppercase cursor-pointer select-none hover:text-slate-700 dark:hover:text-slate-300"
                                                        onClick={() => handleSort('subject')}
                                                    >
                                                        Subject {sortIcon('subject')}
                                                    </th>
                                                    <th className="px-4 py-3 text-left text-xs font-bold text-slate-500 uppercase whitespace-nowrap">
                                                        Category
                                                    </th>
                                                    <th
                                                        className="px-4 py-3 text-left text-xs font-bold text-slate-500 uppercase cursor-pointer select-none hover:text-slate-700 dark:hover:text-slate-300"
                                                        onClick={() => handleSort('status')}
                                                    >
                                                        Status {sortIcon('status')}
                                                    </th>
                                                    <th className="px-4 py-3 text-left text-xs font-bold text-slate-500 uppercase whitespace-nowrap">
                                                        Actions
                                                    </th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                                {paged.map(entry => {
                                                    const deliveryState = getDeliveryState(entry);
                                                    const category = categorizeEmail(entry);
                                                    const isExpanded = expandedId === entry.id;

                                                    return (
                                                        <React.Fragment key={entry.id}>
                                                            <tr className={`hover:bg-[#f1f8f7]/80 dark:hover:bg-slate-800/50 transition-colors ${selectedIds.has(entry.id) ? 'bg-brand-50/30 dark:bg-brand-900/10' : ''}`}>
                                                                <td className="px-4 py-3">
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={selectedIds.has(entry.id)}
                                                                        onChange={() => toggleSelect(entry.id)}
                                                                        className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                                                                    />
                                                                </td>
                                                                <td className="px-4 py-3 text-slate-500 font-mono text-xs whitespace-nowrap">
                                                                    {formatTime(entry.createdAt)}
                                                                </td>
                                                                <td className="px-4 py-3 text-xs">
                                                                    <div className="text-slate-700 dark:text-slate-300 font-medium">
                                                                        {entry.to?.join(', ')}
                                                                    </div>
                                                                </td>
                                                                <td className="px-4 py-3 text-slate-600 dark:text-slate-400 text-xs max-w-[250px]">
                                                                    <div className="truncate" title={entry.message?.subject}>
                                                                        {entry.message?.subject}
                                                                    </div>
                                                                </td>
                                                                <td className="px-4 py-3">
                                                                    <span className={`inline-flex items-center gap-1 text-xs font-medium ${getCategoryColor(category)}`}>
                                                                        <i className={`${getCategoryIcon(category)} text-[10px]`}></i>
                                                                        <span className="capitalize">{category}</span>
                                                                    </span>
                                                                </td>
                                                                <td className="px-4 py-3">
                                                                    <Badge
                                                                        size="sm"
                                                                        variant={getStatusVariant(deliveryState)}
                                                                    >
                                                                        {deliveryState}
                                                                    </Badge>
                                                                    {entry.delivery?.error && (
                                                                        <p className="text-[10px] text-red-500 mt-0.5 max-w-[180px] truncate" title={entry.delivery.error}>
                                                                            {entry.delivery.error}
                                                                        </p>
                                                                    )}
                                                                </td>
                                                                <td className="px-4 py-3">
                                                                    <div className="flex items-center gap-1">
                                                                        <button
                                                                            onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                                                                            className="p-1.5 text-slate-400 hover:text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-900/20 rounded-lg transition-all"
                                                                            title={isExpanded ? 'Collapse' : 'Expand'}
                                                                        >
                                                                            <i className={`fa-solid fa-chevron-${isExpanded ? 'up' : 'down'} text-xs`}></i>
                                                                        </button>
                                                                        <button
                                                                            onClick={() => setDetailEntry(entry)}
                                                                            className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition-all"
                                                                            title="View Details"
                                                                        >
                                                                            <i className="fa-solid fa-eye text-xs"></i>
                                                                        </button>
                                                                        {deliveryState === 'ERROR' && (
                                                                            <button
                                                                                onClick={() => retryEmail(entry)}
                                                                                className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-lg transition-all"
                                                                                title="Retry"
                                                                            >
                                                                                <i className="fa-solid fa-rotate-right text-xs"></i>
                                                                            </button>
                                                                        )}
                                                                        <button
                                                                            onClick={() => retryEmail(entry)}
                                                                            className="p-1.5 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg transition-all"
                                                                            title="Resend"
                                                                        >
                                                                            <i className="fa-solid fa-paper-plane text-xs"></i>
                                                                        </button>
                                                                    </div>
                                                                </td>
                                                            </tr>
                                                            {/* ── Expanded detail row ── */}
                                                            {isExpanded && (
                                                                <tr className="bg-slate-50/50 dark:bg-slate-800/30">
                                                                    <td colSpan={7} className="px-6 py-4">
                                                                        <div className="space-y-2">
                                                                            <div className="flex items-center gap-4 text-xs text-slate-500">
                                                                                <span><strong>ID:</strong> {entry.id}</span>
                                                                                {entry.delivery?.endTime && (
                                                                                    <span><strong>Delivered:</strong> {formatTime(entry.delivery.endTime)}</span>
                                                                                )}
                                                                            </div>
                                                                            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4 text-xs text-slate-600 dark:text-slate-400 max-h-48 overflow-y-auto">
                                                                                <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(entry.message?.html || '<em>No content</em>') }} />
                                                                            </div>
                                                                        </div>
                                                                    </td>
                                                                </tr>
                                                            )}
                                                        </React.Fragment>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>

                                    {/* ── Pagination ── */}
                                    {totalPages > 1 && (
                                        <div className="flex items-center justify-between px-6 py-3 border-t border-[#bec9c5]/60 dark:border-slate-700">
                                            <span className="text-sm text-slate-500 dark:text-slate-400">
                                                Showing {currentPage * pageSize + 1}\u2013{Math.min((currentPage + 1) * pageSize, filtered.length)} of {filtered.length}
                                            </span>
                                            <div className="flex items-center gap-1">
                                                <button
                                                    onClick={() => setCurrentPage(p => Math.max(0, p - 1))}
                                                    disabled={currentPage === 0}
                                                    className="px-3 py-1.5 text-sm rounded-xl border border-[#bec9c5] dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-[#f1f8f7] dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition"
                                                >
                                                    <i className="fa-solid fa-chevron-left text-xs" />
                                                </button>
                                                {Array.from({ length: Math.min(totalPages, 5) }).map((_, i) => {
                                                    let pageNum: number;
                                                    if (totalPages <= 5) {
                                                        pageNum = i;
                                                    } else if (currentPage < 3) {
                                                        pageNum = i;
                                                    } else if (currentPage > totalPages - 4) {
                                                        pageNum = totalPages - 5 + i;
                                                    } else {
                                                        pageNum = currentPage - 2 + i;
                                                    }
                                                    return (
                                                        <button
                                                            key={pageNum}
                                                            onClick={() => setCurrentPage(pageNum)}
                                                            className={`px-3 py-1.5 text-sm rounded-xl transition ${
                                                                pageNum === currentPage
                                                                    ? 'bg-brand-600 text-white'
                                                                    : 'border border-[#bec9c5] dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-[#f1f8f7] dark:hover:bg-slate-800'
                                                            }`}
                                                        >
                                                            {pageNum + 1}
                                                        </button>
                                                    );
                                                })}
                                                <button
                                                    onClick={() => setCurrentPage(p => Math.min(totalPages - 1, p + 1))}
                                                    disabled={currentPage >= totalPages - 1}
                                                    className="px-3 py-1.5 text-sm rounded-xl border border-[#bec9c5] dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-[#f1f8f7] dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition"
                                                >
                                                    <i className="fa-solid fa-chevron-right text-xs" />
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </Card>
                            )}
                        </>
                    )}
                </>
            )}

            {/* ── Detail Modal ── */}
            <Modal
                isOpen={!!detailEntry}
                onClose={() => setDetailEntry(null)}
                title="Notification Details"
                size="xl"
                footer={
                    <div className="flex items-center gap-2">
                        {detailEntry && getDeliveryState(detailEntry) === 'ERROR' && (
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => { retryEmail(detailEntry); setDetailEntry(null); }}
                                icon={<i className="fa-solid fa-rotate-right"></i>}
                            >
                                Retry
                            </Button>
                        )}
                        {detailEntry && (
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => { retryEmail(detailEntry); setDetailEntry(null); }}
                                icon={<i className="fa-solid fa-paper-plane"></i>}
                            >
                                Resend
                            </Button>
                        )}
                        <Button variant="secondary" size="sm" onClick={() => setDetailEntry(null)}>
                            Close
                        </Button>
                    </div>
                }
            >
                {detailEntry && (
                    <div className="space-y-4">
                        <div className="grid grid-cols-2 gap-4 text-sm">
                            <div>
                                <label className="text-xs font-semibold text-slate-500 uppercase">Recipient</label>
                                <p className="text-slate-800 dark:text-white mt-0.5">{detailEntry.to?.join(', ')}</p>
                            </div>
                            <div>
                                <label className="text-xs font-semibold text-slate-500 uppercase">Status</label>
                                <div className="mt-0.5">
                                    <Badge variant={getStatusVariant(getDeliveryState(detailEntry))}>
                                        {getDeliveryState(detailEntry)}
                                    </Badge>
                                </div>
                            </div>
                            <div>
                                <label className="text-xs font-semibold text-slate-500 uppercase">Queued At</label>
                                <p className="text-slate-800 dark:text-white mt-0.5 font-mono text-xs">{formatTime(detailEntry.createdAt)}</p>
                            </div>
                            <div>
                                <label className="text-xs font-semibold text-slate-500 uppercase">Category</label>
                                <p className={`mt-0.5 capitalize text-sm font-medium ${getCategoryColor(categorizeEmail(detailEntry))}`}>
                                    <i className={`${getCategoryIcon(categorizeEmail(detailEntry))} mr-1`}></i>
                                    {categorizeEmail(detailEntry)}
                                </p>
                            </div>
                            {detailEntry.delivery?.endTime && (
                                <div>
                                    <label className="text-xs font-semibold text-slate-500 uppercase">Delivered At</label>
                                    <p className="text-slate-800 dark:text-white mt-0.5 font-mono text-xs">{formatTime(detailEntry.delivery.endTime)}</p>
                                </div>
                            )}
                            <div>
                                <label className="text-xs font-semibold text-slate-500 uppercase">Document ID</label>
                                <p className="text-slate-500 mt-0.5 font-mono text-xs">{detailEntry.id}</p>
                            </div>
                        </div>

                        {detailEntry.delivery?.error && (
                            <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-700 rounded-xl p-3">
                                <p className="text-xs font-semibold text-red-700 dark:text-red-400">Error</p>
                                <p className="text-xs text-red-600 dark:text-red-300 mt-0.5">{detailEntry.delivery.error}</p>
                            </div>
                        )}

                        <div>
                            <label className="text-xs font-semibold text-slate-500 uppercase">Subject</label>
                            <p className="text-slate-800 dark:text-white mt-0.5 font-medium">{detailEntry.message?.subject}</p>
                        </div>

                        <div>
                            <label className="text-xs font-semibold text-slate-500 uppercase mb-1 block">Message Body</label>
                            <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-4 text-sm text-slate-600 dark:text-slate-400 max-h-64 overflow-y-auto">
                                <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(detailEntry.message?.html || '<em>No content</em>') }} />
                            </div>
                        </div>
                    </div>
                )}
            </Modal>

            {/* ── Preview Modal ── */}
            <Modal
                isOpen={showCompose && showPreview}
                onClose={() => setShowPreview(false)}
                title="Email Preview"
                size="lg"
                footer={
                    <div className="flex items-center gap-2">
                        <Button variant="secondary" size="sm" onClick={() => setShowPreview(false)}>
                            Edit
                        </Button>
                        <Button
                            variant="primary"
                            size="sm"
                            onClick={() => { setShowPreview(false); handleSend(); }}
                            disabled={sending}
                            icon={<i className="fa-solid fa-paper-plane"></i>}
                        >
                            {sending ? 'Sending...' : 'Confirm & Send'}
                        </Button>
                    </div>
                }
            >
                <div className="space-y-3">
                    <div className="text-sm">
                        <span className="font-semibold text-slate-500">To:</span>{' '}
                        <span className="text-slate-700 dark:text-slate-300">
                            {compose.recipientType === 'individual' && compose.recipientEmail}
                            {compose.recipientType === 'role' && `All ${compose.recipientRole}s`}
                            {compose.recipientType === 'department' && `Department: ${compose.recipientDepartment}`}
                        </span>
                    </div>
                    <div className="text-sm">
                        <span className="font-semibold text-slate-500">Subject:</span>{' '}
                        <span className="text-slate-700 dark:text-slate-300">{compose.subject}</span>
                    </div>
                    <hr className="border-slate-200 dark:border-slate-700" />
                    <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-4 text-sm text-slate-600 dark:text-slate-400">
                        {compose.body.split('\n').map((line, i) => (
                            <p key={i}>{line || '\u00A0'}</p>
                        ))}
                    </div>
                </div>
            </Modal>
            <ConfirmDialog
                isOpen={!!confirmConfig}
                onConfirm={() => { pendingAction?.(); setPendingAction(null); setConfirmConfig(null); }}
                onCancel={() => { setPendingAction(null); setConfirmConfig(null); }}
                title={confirmConfig?.title || ''}
                message={confirmConfig?.message || ''}
                variant={confirmConfig?.variant || 'danger'}
                confirmLabel="Delete"
            />
        </div>
    );
};

export default NotificationLog;

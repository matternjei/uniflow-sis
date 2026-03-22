import React, { useState, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { UserRole } from '../types';
import { useAuth } from '../context/AuthContext';
import { fetchMailQueue, MailQueueEntry } from '../services/notificationService';
import { PageHeader, Badge, Button, PageLoader, EmptyState, Card } from '../components/ui';

const STATE_COLORS: Record<string, string> = {
    PENDING:    'bg-amber-100 text-amber-700',
    PROCESSING: 'bg-blue-100 text-blue-700',
    SUCCESS:    'bg-emerald-100 text-emerald-700',
    ERROR:      'bg-red-100 text-red-700',
};

const NotificationLog: React.FC = () => {
    const { user } = useAuth();

    if (user?.role !== UserRole.ADMIN) return <Navigate to="/" replace />;

    const [entries, setEntries] = useState<MailQueueEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const emailEnabled = import.meta.env.VITE_EMAIL_SERVICE_ENABLED === 'true';

    const load = async () => {
        setLoading(true);
        setError(null);
        try {
            const data = await fetchMailQueue(100);
            setEntries(data);
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : 'Failed to load notification log.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { load(); }, []);

    const formatTime = (ts: any): string => {
        try {
            const d = ts?.toDate ? ts.toDate() : new Date(ts);
            return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        } catch { return '—'; }
    };

    return (
        <div className="space-y-6 pb-20">
            <PageHeader
                title="Notification Log"
                subtitle={<>Email queue from the <code className="text-xs bg-slate-100 dark:bg-slate-700 px-1 py-0.5 rounded">mail_queue</code> collection.</>}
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

            {!emailEnabled && (
                <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-700 rounded-xl p-4 flex items-start gap-3">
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
                </div>
            ) : entries.length === 0 ? (
                <EmptyState
                    icon={<i className="fa-solid fa-inbox text-4xl text-slate-300"></i>}
                    title="No emails queued"
                    description="The mail queue is empty. Emails are added here when notifications are triggered."
                />
            ) : (
                <Card padding="none">
                    <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between">
                        <span className="text-sm font-medium text-slate-600 dark:text-slate-400">{entries.length} entries (most recent first)</span>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="bg-slate-50 dark:bg-slate-900/50">
                                <tr>
                                    <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase whitespace-nowrap">Queued At</th>
                                    <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Recipient</th>
                                    <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Subject</th>
                                    <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Delivery</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                {entries.map(entry => {
                                    const deliveryState = entry.delivery?.state || 'PENDING';
                                    return (
                                        <tr key={entry.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                            <td className="px-4 py-3 text-slate-500 font-mono text-xs whitespace-nowrap">
                                                {formatTime(entry.createdAt)}
                                            </td>
                                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300 text-xs">
                                                {entry.to?.join(', ')}
                                            </td>
                                            <td className="px-4 py-3 text-slate-600 dark:text-slate-400 text-xs max-w-xs truncate">
                                                {entry.message?.subject}
                                            </td>
                                            <td className="px-4 py-3">
                                                <Badge
                                                    size="sm"
                                                    variant={
                                                        deliveryState === 'SUCCESS' ? 'success'
                                                        : deliveryState === 'PENDING' ? 'warning'
                                                        : deliveryState === 'PROCESSING' ? 'info'
                                                        : deliveryState === 'ERROR' ? 'danger'
                                                        : 'neutral'
                                                    }
                                                >
                                                    {deliveryState}
                                                </Badge>
                                                {entry.delivery?.error && (
                                                    <p className="text-[10px] text-red-500 mt-0.5 max-w-[200px] truncate" title={entry.delivery.error}>
                                                        {entry.delivery.error}
                                                    </p>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </Card>
            )}
        </div>
    );
};

export default NotificationLog;

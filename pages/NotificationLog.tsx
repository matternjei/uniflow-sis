import React, { useState, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { UserRole } from '../types';
import { useAuth } from '../context/AuthContext';
import { fetchMailQueue, MailQueueEntry } from '../services/notificationService';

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
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Notification Log</h1>
                    <p className="text-slate-500">Email queue from the <code className="text-xs bg-slate-100 dark:bg-slate-700 px-1 py-0.5 rounded">mail_queue</code> collection.</p>
                </div>
                <div className="flex items-center gap-3">
                    <span className={`px-3 py-1.5 rounded-full text-xs font-bold ${emailEnabled ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                        <i className={`fa-solid ${emailEnabled ? 'fa-envelope-circle-check' : 'fa-envelope-open'} mr-1.5`}></i>
                        Email Service: {emailEnabled ? 'ENABLED' : 'DISABLED'}
                    </span>
                    <button
                        onClick={load}
                        className="text-xs font-bold uppercase px-3 py-1.5 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-full border border-slate-200 dark:border-slate-700 hover:bg-slate-100 transition"
                    >
                        <i className="fa-solid fa-rotate mr-1"></i> Refresh
                    </button>
                </div>
            </div>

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
                <div className="p-20 text-center">
                    <div className="w-10 h-10 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mx-auto mb-4"></div>
                    <p className="text-slate-500">Loading mail queue...</p>
                </div>
            ) : error ? (
                <div className="bg-red-50 border border-red-200 rounded-xl p-6 text-center text-red-700 text-sm">
                    <i className="fa-solid fa-circle-exclamation text-2xl mb-2 block"></i>
                    {error}
                </div>
            ) : entries.length === 0 ? (
                <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-16 text-center">
                    <i className="fa-solid fa-inbox text-4xl text-slate-300 mb-4"></i>
                    <h3 className="font-semibold text-slate-600 dark:text-slate-300">No emails queued</h3>
                    <p className="text-slate-400 text-sm mt-1">The mail queue is empty. Emails are added here when notifications are triggered.</p>
                </div>
            ) : (
                <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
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
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${STATE_COLORS[deliveryState] || 'bg-slate-100 text-slate-600'}`}>
                                                    {deliveryState}
                                                </span>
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
                </div>
            )}
        </div>
    );
};

export default NotificationLog;

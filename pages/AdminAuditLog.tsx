import React, { useState, useEffect, useMemo } from 'react';
import { Navigate } from 'react-router-dom';
import { AuditLog, AuditAction, UserRole } from '../types';
import { fetchAuditLogs, getAuditLogsForDocument } from '../services/firebaseService';
import { useAuth } from '../context/AuthContext';

const ACTION_COLORS: Partial<Record<AuditAction, string>> = {
  [AuditAction.RESULT_PUBLISHED]:  'bg-emerald-100 text-emerald-700',
  [AuditAction.RESULT_APPROVED]:   'bg-blue-100 text-blue-700',
  [AuditAction.RESULT_RETURNED]:   'bg-amber-100 text-amber-700',
  [AuditAction.RESULT_UPLOAD]:     'bg-sky-100 text-sky-700',
  [AuditAction.RESULT_UNAPPROVED]: 'bg-orange-100 text-orange-700',
  [AuditAction.STUDENT_PROMOTED]:  'bg-purple-100 text-purple-700',
  [AuditAction.STUDENT_GRADUATED]: 'bg-indigo-100 text-indigo-700',
  [AuditAction.USER_CREATED]:      'bg-teal-100 text-teal-700',
  [AuditAction.LOGIN]:             'bg-slate-100 text-slate-600',
  [AuditAction.PASSWORD_CHANGE]:   'bg-rose-100 text-rose-700',
  [AuditAction.STANDING_UPDATED]:  'bg-violet-100 text-violet-700',
};

const DEFAULT_BADGE = 'bg-slate-100 text-slate-600';

const BATCH_SIZE = 50;

const AdminAuditLog: React.FC = () => {
  const { user } = useAuth();

  if (user?.role !== UserRole.ADMIN) return <Navigate to="/" replace />;

  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<string>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  useEffect(() => {
    loadInitial();
  }, []);

  const loadInitial = async () => {
    setLoading(true);
    try {
      const data = await fetchAuditLogs(BATCH_SIZE);
      setLogs(data);
      setHasMore(data.length === BATCH_SIZE);
    } catch (e) {
      console.error('Failed to load audit logs:', e);
    } finally {
      setLoading(false);
    }
  };

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const data = await fetchAuditLogs(logs.length + BATCH_SIZE);
      setLogs(data);
      setHasMore(data.length === logs.length + BATCH_SIZE);
    } catch (e) {
      console.error('Failed to load more:', e);
    } finally {
      setLoadingMore(false);
    }
  };

  const filtered = useMemo(() => {
    return logs.filter(log => {
      if (search && !log.userId.toLowerCase().includes(search.toLowerCase()) &&
          !log.entityId.toLowerCase().includes(search.toLowerCase()) &&
          !(log.details || '').toLowerCase().includes(search.toLowerCase())) return false;
      if (actionFilter && log.action !== actionFilter) return false;
      if (dateFrom && log.timestamp < dateFrom) return false;
      if (dateTo && log.timestamp > dateTo + 'T23:59:59') return false;
      return true;
    });
  }, [logs, search, actionFilter, dateFrom, dateTo]);

  const formatTimestamp = (ts: any) => {
    try {
      const date = ts?.toDate ? ts.toDate() : new Date(ts);
      if (isNaN(date.getTime())) return String(ts) || '---';
      return date.toLocaleString('en-GB', {
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
      });
    } catch {
      return String(ts) || '---';
    }
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Audit Log</h1>
          <p className="text-slate-500">System-wide activity trail — read-only.</p>
        </div>
        <button
          onClick={loadInitial}
          className="text-xs font-bold uppercase px-3 py-1 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-full border border-slate-200 dark:border-slate-700 hover:bg-slate-100 transition"
        >
          <i className="fa-solid fa-rotate mr-1"></i>Refresh
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm"></i>
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search user, entity, details..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
            />
          </div>
          <select
            value={actionFilter}
            onChange={e => setActionFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
          >
            <option value="">All Actions</option>
            {Object.values(AuditAction).map(a => (
              <option key={a} value={a}>{a.replace(/_/g, ' ')}</option>
            ))}
          </select>
          <input
            type="date"
            value={dateFrom}
            onChange={e => setDateFrom(e.target.value)}
            placeholder="From date"
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
          />
          <input
            type="date"
            value={dateTo}
            onChange={e => setDateTo(e.target.value)}
            placeholder="To date"
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
          />
        </div>
        {(search || actionFilter || dateFrom || dateTo) && (
          <div className="flex items-center justify-between mt-3 pt-3 border-t border-slate-100 dark:border-slate-700">
            <span className="text-xs text-slate-500">{filtered.length} of {logs.length} entries</span>
            <button
              onClick={() => { setSearch(''); setActionFilter(''); setDateFrom(''); setDateTo(''); }}
              className="text-xs text-brand-600 hover:text-brand-700 font-medium"
            >
              Clear filters
            </button>
          </div>
        )}
      </div>

      {/* Table */}
      {loading ? (
        <div className="p-20 text-center">
          <div className="w-10 h-10 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-slate-500">Loading audit logs...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-16 text-center">
          <i className="fa-solid fa-scroll text-4xl text-slate-300 mb-4"></i>
          <h3 className="font-semibold text-slate-600 dark:text-slate-300">No Audit Entries</h3>
          <p className="text-slate-400 text-sm mt-1">
            {logs.length === 0 ? 'No activity has been recorded yet.' : 'No entries match your current filters.'}
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900/50">
                <tr>
                  <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase whitespace-nowrap">Timestamp</th>
                  <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Actor</th>
                  <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Action</th>
                  <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Entity</th>
                  <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Entity ID</th>
                  <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {filtered.map(log => (
                  <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 align-top">
                    <td className="px-4 py-3 text-slate-500 font-mono text-xs whitespace-nowrap">
                      {formatTimestamp(log.timestamp)}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white font-mono text-xs">
                      {log.userId}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${ACTION_COLORS[log.action] || DEFAULT_BADGE}`}>
                        {log.action.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500 text-xs">{log.entityName}</td>
                    <td className="px-4 py-3 text-slate-500 font-mono text-xs">{log.entityId}</td>
                    <td className="px-4 py-3 text-slate-500 text-xs max-w-xs">
                      {log.details && <p className="truncate">{log.details}</p>}
                      {(log.oldValue || log.newValue) && (
                        <details className="mt-1">
                          <summary className="cursor-pointer text-brand-600 hover:text-brand-700 text-[10px] font-bold">
                            View diff
                          </summary>
                          <div className="mt-1 space-y-1">
                            {log.oldValue && (
                              <pre className="bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 rounded p-1.5 text-[10px] overflow-x-auto">
                                {JSON.stringify(log.oldValue, null, 2)}
                              </pre>
                            )}
                            {log.newValue && (
                              <pre className="bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 rounded p-1.5 text-[10px] overflow-x-auto">
                                {JSON.stringify(log.newValue, null, 2)}
                              </pre>
                            )}
                          </div>
                        </details>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Load more */}
          {hasMore && !search && !actionFilter && !dateFrom && !dateTo && (
            <div className="p-4 border-t border-slate-100 dark:border-slate-700 text-center">
              <button
                onClick={loadMore}
                disabled={loadingMore}
                className="text-sm font-medium text-brand-600 hover:text-brand-700 disabled:opacity-50"
              >
                {loadingMore ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : null}
                Load more entries
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default AdminAuditLog;

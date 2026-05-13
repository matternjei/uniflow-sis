import React, { useState, useEffect, useMemo } from 'react';
import { Navigate } from 'react-router-dom';
import { AuditLog, AuditAction, UserRole } from '../types';
import { fetchAuditLogs } from '../services/dataService';
import { useAuth } from '../context/AuthContext';
import { PageHeader, Badge, Button, DataTable, Card } from '../components/ui';

const ACTION_BADGE_VARIANT: Partial<Record<AuditAction, 'success' | 'info' | 'warning' | 'danger' | 'neutral' | 'default'>> = {
  [AuditAction.RESULT_PUBLISHED]:  'success',
  [AuditAction.RESULT_APPROVED]:   'info',
  [AuditAction.RESULT_RETURNED]:   'warning',
  [AuditAction.RESULT_UPLOAD]:     'info',
  [AuditAction.RESULT_UNAPPROVED]: 'warning',
  [AuditAction.STUDENT_PROMOTED]:  'default',
  [AuditAction.STUDENT_GRADUATED]: 'default',
  [AuditAction.USER_CREATED]:      'success',
  [AuditAction.LOGIN]:             'neutral',
  [AuditAction.PASSWORD_CHANGE]:   'danger',
  [AuditAction.STANDING_UPDATED]:  'default',
};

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

  const hasActiveFilters = !!(search || actionFilter || dateFrom || dateTo);

  const columns = [
    {
      key: 'timestamp',
      header: 'Timestamp',
      sortable: true,
      className: 'text-slate-500 font-mono text-xs whitespace-nowrap',
      render: (log: AuditLog) => formatTimestamp(log.timestamp),
    },
    {
      key: 'userId',
      header: 'Actor',
      sortable: true,
      className: 'font-medium text-slate-900 dark:text-white font-mono text-xs',
    },
    {
      key: 'action',
      header: 'Action',
      sortable: true,
      render: (log: AuditLog) => (
        <Badge variant={ACTION_BADGE_VARIANT[log.action] || 'neutral'} size="sm">
          {log.action.replace(/_/g, ' ')}
        </Badge>
      ),
    },
    {
      key: 'entityName',
      header: 'Entity',
      className: 'text-slate-500 text-xs',
    },
    {
      key: 'entityId',
      header: 'Entity ID',
      className: 'text-slate-500 font-mono text-xs',
    },
    {
      key: 'details',
      header: 'Details',
      className: 'text-slate-500 text-xs max-w-xs',
      render: (log: AuditLog) => (
        <>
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
        </>
      ),
    },
  ];

  return (
    <div className="space-y-5 pb-20">
      {/* Header */}
      <PageHeader
        title="Audit Log"
        subtitle="Activity trail and accountability records."
        icon="fa-solid fa-scroll"
        actions={
          <Button variant="outline" size="sm" icon="fa-solid fa-rotate" onClick={loadInitial}>
            Refresh
          </Button>
        }
      />

      {/* Filters */}
      <Card padding="sm" variant="panel">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm"></i>
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search user, entity, details..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-600/20 focus:outline-none"
            />
          </div>
          <select
            value={actionFilter}
            onChange={e => setActionFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-600/20 focus:outline-none"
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
            className="px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-600/20 focus:outline-none"
          />
          <input
            type="date"
            value={dateTo}
            onChange={e => setDateTo(e.target.value)}
            placeholder="To date"
            className="px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-600/20 focus:outline-none"
          />
        </div>
        {hasActiveFilters && (
          <div className="flex items-center justify-between mt-3 pt-3 border-t border-[#bec9c5]/60 dark:border-slate-700">
            <span className="text-xs text-slate-500">{filtered.length} of {logs.length} entries</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => { setSearch(''); setActionFilter(''); setDateFrom(''); setDateTo(''); }}
            >
              Clear filters
            </Button>
          </div>
        )}
      </Card>

      {/* Table with built-in pagination */}
      <DataTable
        columns={columns}
        data={filtered}
        loading={loading}
        pageSize={BATCH_SIZE}
        rowKey={(log: AuditLog) => log.id}
        compact
        emptyIcon="fa-solid fa-scroll"
        emptyTitle="No Audit Entries"
        emptyDescription={logs.length === 0 ? 'No activity has been recorded yet.' : 'No entries match your current filters.'}
      />

      {/* Load more server-side data when no filters active */}
      {hasMore && !hasActiveFilters && !loading && (
        <div className="text-center">
          <Button
            variant="ghost"
            size="sm"
            icon={loadingMore ? 'fa-solid fa-spinner fa-spin' : undefined}
            loading={loadingMore}
            onClick={loadMore}
          >
            Load more entries
          </Button>
        </div>
      )}
    </div>
  );
};

export default AdminAuditLog;

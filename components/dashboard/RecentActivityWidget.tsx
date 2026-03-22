import React, { useState, useEffect } from 'react';
import { fetchAuditLogs } from '../../services/firebaseService';
import { AuditLog, AuditAction } from '../../types';
import { Card, Badge } from '../ui';

const ACTION_ICON: Record<string, { icon: string; color: string }> = {
  [AuditAction.USER_CREATED]: { icon: 'fa-plus', color: 'text-emerald-500' },
  [AuditAction.LOGIN]: { icon: 'fa-right-to-bracket', color: 'text-slate-500' },
  [AuditAction.PASSWORD_CHANGE]: { icon: 'fa-key', color: 'text-blue-500' },
  [AuditAction.RESULT_UPLOAD]: { icon: 'fa-pen', color: 'text-blue-500' },
  [AuditAction.RESULT_APPROVED]: { icon: 'fa-pen', color: 'text-blue-500' },
  [AuditAction.RESULT_DEPT_APPROVED]: { icon: 'fa-pen', color: 'text-blue-500' },
  [AuditAction.RESULT_PRINCIPAL_APPROVED]: { icon: 'fa-pen', color: 'text-blue-500' },
  [AuditAction.RESULT_RETURNED]: { icon: 'fa-trash', color: 'text-red-500' },
  [AuditAction.RESULT_DEPT_RETURNED]: { icon: 'fa-trash', color: 'text-red-500' },
  [AuditAction.RESULT_PUBLISHED]: { icon: 'fa-pen', color: 'text-blue-500' },
  [AuditAction.STANDING_UPDATED]: { icon: 'fa-pen', color: 'text-blue-500' },
  [AuditAction.STUDENT_PROMOTED]: { icon: 'fa-pen', color: 'text-blue-500' },
  [AuditAction.STUDENT_GRADUATED]: { icon: 'fa-pen', color: 'text-blue-500' },
  [AuditAction.HOLD_PLACED]: { icon: 'fa-trash', color: 'text-red-500' },
  [AuditAction.HOLD_LIFTED]: { icon: 'fa-plus', color: 'text-emerald-500' },
  [AuditAction.CLEARANCE_INITIATED]: { icon: 'fa-plus', color: 'text-emerald-500' },
  [AuditAction.CLEARANCE_UPDATED]: { icon: 'fa-pen', color: 'text-blue-500' },
  [AuditAction.NMC_RECORD_ADDED]: { icon: 'fa-plus', color: 'text-emerald-500' },
};

const ACTION_BADGE_VARIANT: Record<string, 'success' | 'info' | 'danger' | 'warning' | 'neutral'> = {
  [AuditAction.USER_CREATED]: 'success',
  [AuditAction.LOGIN]: 'neutral',
  [AuditAction.RESULT_UPLOAD]: 'info',
  [AuditAction.RESULT_PUBLISHED]: 'success',
  [AuditAction.RESULT_RETURNED]: 'danger',
  [AuditAction.RESULT_DEPT_RETURNED]: 'danger',
  [AuditAction.HOLD_PLACED]: 'danger',
  [AuditAction.HOLD_LIFTED]: 'success',
  [AuditAction.STUDENT_PROMOTED]: 'success',
  [AuditAction.STUDENT_GRADUATED]: 'success',
};

function relativeTime(isoString: string): string {
  const diff = Date.now() - new Date(isoString).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function formatAction(action: string): string {
  return action
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

const RecentActivityWidget: React.FC = () => {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const entries = await fetchAuditLogs(10);
        setLogs(entries);
      } catch (e) {
        console.error('RecentActivityWidget error:', e);
        setError(true);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  return (
    <Card>
      <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100 mb-4">
        Recent Activity
      </h3>
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3">
              <div className="w-7 h-7 bg-slate-200 dark:bg-slate-700 rounded-full animate-pulse flex-shrink-0" />
              <div className="flex-1 h-4 bg-slate-200 dark:bg-slate-700 rounded animate-pulse" />
              <div className="w-12 h-3 bg-slate-100 dark:bg-slate-700 rounded animate-pulse" />
            </div>
          ))}
        </div>
      ) : error ? (
        <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">
          Unable to load activity log.
        </p>
      ) : logs.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">
          No recent activity.
        </p>
      ) : (
        <ul className="space-y-3">
          {logs.map((entry) => {
            const meta = ACTION_ICON[entry.action] ?? { icon: 'fa-circle-info', color: 'text-slate-400' };
            const badgeVariant = ACTION_BADGE_VARIANT[entry.action] ?? 'neutral';
            return (
              <li key={entry.id} className="flex items-start gap-3">
                <div className={`w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-700 flex items-center justify-center flex-shrink-0 mt-0.5`}>
                  <i className={`fa-solid ${meta.icon} text-xs ${meta.color}`} />
                </div>
                <div className="flex-1 min-w-0">
                  <Badge variant={badgeVariant} size="sm">
                    {formatAction(entry.action)}
                  </Badge>
                  {entry.details && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {entry.details}
                    </p>
                  )}
                </div>
                <span className="text-xs text-slate-400 dark:text-slate-500 flex-shrink-0 mt-0.5">
                  {relativeTime(entry.timestamp)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
};

export default RecentActivityWidget;

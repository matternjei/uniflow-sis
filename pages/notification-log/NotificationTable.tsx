import React from 'react';
import DOMPurify from 'dompurify';
import { MailQueueEntry } from '../../services/notificationService';
import { Badge, Card, EmptyState } from '../../components/ui';
import {
    formatTime, getDeliveryState, getStatusVariant,
    categorizeEmail, getCategoryIcon, getCategoryColor,
} from './types';

export interface NotificationTableProps {
    filtered: MailQueueEntry[];
    paged: MailQueueEntry[];
    totalEntries: number;
    selectedIds: Set<string>;
    expandedId: string | null;
    currentPage: number;
    totalPages: number;
    pageSize: number;
    sortKey: 'date' | 'recipient' | 'subject' | 'status';
    sortDir: 'asc' | 'desc';
    onSort: (key: 'date' | 'recipient' | 'subject' | 'status') => void;
    onToggleSelect: (id: string) => void;
    onToggleSelectAll: () => void;
    onSetExpandedId: (id: string | null) => void;
    onSetDetailEntry: (entry: MailQueueEntry) => void;
    onRetryEmail: (entry: MailQueueEntry) => void;
    onSetCurrentPage: (page: number) => void;
}

export const NotificationTable: React.FC<NotificationTableProps> = ({
    filtered, paged, totalEntries,
    selectedIds, expandedId,
    currentPage, totalPages, pageSize,
    sortKey, sortDir,
    onSort, onToggleSelect, onToggleSelectAll,
    onSetExpandedId, onSetDetailEntry, onRetryEmail, onSetCurrentPage,
}) => {
    const sortIcon = (key: typeof sortKey) =>
        sortKey === key ? (
            <i className={`fa-solid fa-chevron-${sortDir === 'asc' ? 'up' : 'down'} text-[10px] ml-1`} />
        ) : null;

    if (filtered.length === 0) {
        return (
            <EmptyState
                icon={<i className="fa-solid fa-inbox text-4xl text-slate-300"></i>}
                title={totalEntries === 0 ? 'No emails queued' : 'No matching notifications'}
                description={
                    totalEntries === 0
                        ? 'The mail queue is empty. Emails are added here when notifications are triggered.'
                        : 'Try adjusting your search or filter criteria.'
                }
            />
        );
    }

    return (
        <Card padding="none">
            <div className="overflow-x-auto">
                <table className="w-full text-sm">
                    <thead className="bg-slate-50/80 dark:bg-slate-800/50">
                        <tr>
                            <th className="px-4 py-3 text-left w-10">
                                <input
                                    type="checkbox"
                                    checked={selectedIds.size === paged.length && paged.length > 0}
                                    onChange={onToggleSelectAll}
                                    className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                                />
                            </th>
                            <th
                                className="px-4 py-3 text-left text-xs font-bold text-slate-500 uppercase cursor-pointer select-none whitespace-nowrap hover:text-slate-700 dark:hover:text-slate-300"
                                onClick={() => onSort('date')}
                            >
                                Date {sortIcon('date')}
                            </th>
                            <th
                                className="px-4 py-3 text-left text-xs font-bold text-slate-500 uppercase cursor-pointer select-none hover:text-slate-700 dark:hover:text-slate-300"
                                onClick={() => onSort('recipient')}
                            >
                                Recipient {sortIcon('recipient')}
                            </th>
                            <th
                                className="px-4 py-3 text-left text-xs font-bold text-slate-500 uppercase cursor-pointer select-none hover:text-slate-700 dark:hover:text-slate-300"
                                onClick={() => onSort('subject')}
                            >
                                Subject {sortIcon('subject')}
                            </th>
                            <th className="px-4 py-3 text-left text-xs font-bold text-slate-500 uppercase whitespace-nowrap">
                                Category
                            </th>
                            <th
                                className="px-4 py-3 text-left text-xs font-bold text-slate-500 uppercase cursor-pointer select-none hover:text-slate-700 dark:hover:text-slate-300"
                                onClick={() => onSort('status')}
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
                                    <tr className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors ${selectedIds.has(entry.id) ? 'bg-brand-50/30 dark:bg-brand-900/10' : ''}`}>
                                        <td className="px-4 py-3">
                                            <input
                                                type="checkbox"
                                                checked={selectedIds.has(entry.id)}
                                                onChange={() => onToggleSelect(entry.id)}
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
                                                    onClick={() => onSetExpandedId(isExpanded ? null : entry.id)}
                                                    className="p-1.5 text-slate-400 hover:text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-900/20 rounded-lg transition-all"
                                                    title={isExpanded ? 'Collapse' : 'Expand'}
                                                >
                                                    <i className={`fa-solid fa-chevron-${isExpanded ? 'up' : 'down'} text-xs`}></i>
                                                </button>
                                                <button
                                                    onClick={() => onSetDetailEntry(entry)}
                                                    className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition-all"
                                                    title="View Details"
                                                >
                                                    <i className="fa-solid fa-eye text-xs"></i>
                                                </button>
                                                {deliveryState === 'ERROR' && (
                                                    <button
                                                        onClick={() => onRetryEmail(entry)}
                                                        className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-lg transition-all"
                                                        title="Retry"
                                                    >
                                                        <i className="fa-solid fa-rotate-right text-xs"></i>
                                                    </button>
                                                )}
                                                <button
                                                    onClick={() => onRetryEmail(entry)}
                                                    className="p-1.5 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg transition-all"
                                                    title="Resend"
                                                >
                                                    <i className="fa-solid fa-paper-plane text-xs"></i>
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                    {/* Expanded detail row */}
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

            {/* Pagination */}
            {totalPages > 1 && (
                <div className="flex items-center justify-between px-6 py-3 border-t border-slate-100 dark:border-slate-700">
                    <span className="text-sm text-slate-500 dark:text-slate-400">
                        Showing {currentPage * pageSize + 1}&ndash;{Math.min((currentPage + 1) * pageSize, filtered.length)} of {filtered.length}
                    </span>
                    <div className="flex items-center gap-1">
                        <button
                            onClick={() => onSetCurrentPage(Math.max(0, currentPage - 1))}
                            disabled={currentPage === 0}
                            className="px-3 py-1.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition"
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
                                    onClick={() => onSetCurrentPage(pageNum)}
                                    className={`px-3 py-1.5 text-sm rounded-xl transition ${
                                        pageNum === currentPage
                                            ? 'bg-brand-600 text-white'
                                            : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    {pageNum + 1}
                                </button>
                            );
                        })}
                        <button
                            onClick={() => onSetCurrentPage(Math.min(totalPages - 1, currentPage + 1))}
                            disabled={currentPage >= totalPages - 1}
                            className="px-3 py-1.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition"
                        >
                            <i className="fa-solid fa-chevron-right text-xs" />
                        </button>
                    </div>
                </div>
            )}
        </Card>
    );
};

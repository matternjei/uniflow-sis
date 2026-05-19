import React from 'react';
import DOMPurify from 'dompurify';
import { MailQueueEntry } from '../../services/notificationService';
import { Badge, Button, Modal } from '../../components/ui';
import {
    formatTime, getDeliveryState, getStatusVariant,
    categorizeEmail, getCategoryIcon, getCategoryColor,
} from './types';

export interface LogDetailPanelProps {
    detailEntry: MailQueueEntry | null;
    onClose: () => void;
    onRetryEmail: (entry: MailQueueEntry) => void;
}

export const LogDetailPanel: React.FC<LogDetailPanelProps> = ({
    detailEntry, onClose, onRetryEmail,
}) => {
    return (
        <Modal
            isOpen={!!detailEntry}
            onClose={onClose}
            title="Notification Details"
            size="xl"
            footer={
                <div className="flex items-center gap-2">
                    {detailEntry && getDeliveryState(detailEntry) === 'ERROR' && (
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => { onRetryEmail(detailEntry); onClose(); }}
                            icon={<i className="fa-solid fa-rotate-right"></i>}
                        >
                            Retry
                        </Button>
                    )}
                    {detailEntry && (
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => { onRetryEmail(detailEntry); onClose(); }}
                            icon={<i className="fa-solid fa-paper-plane"></i>}
                        >
                            Resend
                        </Button>
                    )}
                    <Button variant="secondary" size="sm" onClick={onClose}>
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
    );
};

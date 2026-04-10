import React from 'react';
import { Button } from '../../components/ui';

export interface BulkActionsBarProps {
    selectedCount: number;
    bulkProcessing: boolean;
    onBulkRetryFailed: () => void;
    onBulkDelete: () => void;
    onClearSelection: () => void;
}

export const BulkActionsBar: React.FC<BulkActionsBarProps> = ({
    selectedCount, bulkProcessing,
    onBulkRetryFailed, onBulkDelete, onClearSelection,
}) => {
    if (selectedCount === 0) return null;

    return (
        <div className="bg-brand-50 dark:bg-brand-900/20 border border-brand-200 dark:border-brand-700 rounded-xl px-4 py-3 flex items-center gap-3 flex-wrap">
            <span className="text-sm font-semibold text-brand-700 dark:text-brand-300">
                <i className="fa-solid fa-check-double mr-1.5"></i>
                {selectedCount} selected
            </span>
            <Button
                variant="secondary"
                size="sm"
                onClick={onBulkRetryFailed}
                disabled={bulkProcessing}
                icon={<i className="fa-solid fa-rotate-right"></i>}
            >
                {bulkProcessing ? 'Retrying...' : 'Retry Failed'}
            </Button>
            <Button
                variant="secondary"
                size="sm"
                onClick={onBulkDelete}
                disabled={bulkProcessing}
                icon={<i className="fa-solid fa-trash"></i>}
            >
                {bulkProcessing ? 'Deleting...' : 'Delete Selected'}
            </Button>
            <Button
                variant="secondary"
                size="sm"
                onClick={onClearSelection}
                icon={<i className="fa-solid fa-xmark"></i>}
            >
                Clear Selection
            </Button>
        </div>
    );
};

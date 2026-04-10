import React from 'react';
import { Card, Button } from '../../components/ui';

export interface SystemHealthCardProps {
  onIntegrityScan: () => void;
  onPurgeGhosts: () => void;
  isProcessing: boolean;
}

export const SystemHealthCard: React.FC<SystemHealthCardProps> = ({
  onIntegrityScan,
  onPurgeGhosts,
  isProcessing,
}) => {
  return (
    <Card>
      <div className="flex flex-col md:flex-row justify-between items-center gap-4">
        <div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <i className="fa-solid fa-stethoscope text-emerald-600"></i> System Health & Integrity
          </h3>
          <p className="text-sm text-slate-500">Scan database for orphaned results and missing course references.</p>
        </div>
        <div className="flex gap-3">
          <Button
            onClick={onIntegrityScan}
            disabled={isProcessing}
            loading={isProcessing}
            icon="fa-solid fa-check-double"
            className="bg-emerald-600 hover:bg-emerald-700 border-transparent"
          >
            Run Integrity Scan
          </Button>
          <Button
            onClick={onPurgeGhosts}
            disabled={isProcessing}
            icon="fa-solid fa-broom"
            className="bg-amber-600 hover:bg-amber-700 border-transparent"
          >
            Purge Ghosts
          </Button>
        </div>
      </div>
    </Card>
  );
};

import React from 'react';
import { Modal, Button, Textarea } from '../../components/ui';
import type { AtRiskStudent } from './types';

export interface HoldModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedStudent: AtRiskStudent | null;
  holdReason: string;
  setHoldReason: (r: string) => void;
  savingHold: boolean;
  onPlaceHold: () => void;
}

export const HoldModal: React.FC<HoldModalProps> = ({
  isOpen,
  onClose,
  selectedStudent,
  holdReason,
  setHoldReason,
  savingHold,
  onPlaceHold,
}) => {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Place Academic Hold"
      size="md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="danger" onClick={onPlaceHold} disabled={savingHold || !holdReason.trim()}>
            {savingHold ? 'Placing...' : 'Place Hold'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-500">
          Place an academic hold on <strong>{selectedStudent?.name}</strong>. This will block registration and result access.
        </p>
        <Textarea
          label="Reason"
          placeholder="Reason for placing the academic hold..."
          value={holdReason}
          onChange={(e) => setHoldReason(e.target.value)}
          rows={3}
        />
      </div>
    </Modal>
  );
};

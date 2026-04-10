import React from 'react';
import { Modal, Button, Input } from '../../components/ui';

export interface PurgeConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  purgeConfirmationText: string;
  onConfirmationTextChange: (value: string) => void;
  onPurge: () => void;
  isProcessing: boolean;
}

export const PurgeConfirmModal: React.FC<PurgeConfirmModalProps> = ({
  isOpen,
  onClose,
  purgeConfirmationText,
  onConfirmationTextChange,
  onPurge,
  isProcessing,
}) => {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      footer={
        <div className="flex gap-3 w-full">
          <Button
            variant="secondary"
            fullWidth
            size="lg"
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            fullWidth
            size="lg"
            onClick={onPurge}
            disabled={purgeConfirmationText !== 'DELETE' || isProcessing}
            loading={isProcessing}
            icon="fa-solid fa-trash-can"
            className="shadow-lg shadow-red-500/30"
          >
            Purge Data
          </Button>
        </div>
      }
    >
      <div className="flex flex-col items-center text-center">
        <div className="w-16 h-16 rounded-full bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-500 flex items-center justify-center mb-4 animate-pulse">
          <i className="fa-solid fa-radiation text-3xl"></i>
        </div>
        <h3 className="text-xl font-bold text-red-600 dark:text-red-500 mb-2">System Reset Imminent</h3>
        <p className="text-slate-600 dark:text-slate-300 text-sm mb-4">
          You are about to permanently delete <strong>ALL STUDENT RECORDS</strong>. This includes users, academic results, and course registrations.
          <br/><br/>
          <span className="font-bold text-red-600">This action cannot be undone.</span>
        </p>

        <div className="w-full bg-slate-100 dark:bg-slate-800 p-4 rounded-lg mb-4">
          <Input
            label='Type "DELETE" to confirm'
            type="text"
            value={purgeConfirmationText}
            onChange={(e) => onConfirmationTextChange(e.target.value)}
            placeholder="DELETE"
            className="text-center font-bold text-red-600 tracking-widest uppercase"
          />
        </div>
      </div>
    </Modal>
  );
};

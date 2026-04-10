import React from 'react';
import { Modal, Button, Select, Textarea } from '../../components/ui';
import { INTERVENTION_LABELS } from './types';
import type { InterventionType, AtRiskStudent } from './types';

export interface InterventionModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedStudent: AtRiskStudent | null;
  interventionType: InterventionType;
  setInterventionType: (t: InterventionType) => void;
  interventionNotes: string;
  setInterventionNotes: (n: string) => void;
  savingIntervention: boolean;
  onSave: () => void;
}

export const InterventionModal: React.FC<InterventionModalProps> = ({
  isOpen,
  onClose,
  selectedStudent,
  interventionType,
  setInterventionType,
  interventionNotes,
  setInterventionNotes,
  savingIntervention,
  onSave,
}) => {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Log Intervention"
      size="md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={onSave} disabled={savingIntervention || !interventionNotes.trim()}>
            {savingIntervention ? 'Saving...' : 'Save Intervention'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-500">Recording intervention for <strong>{selectedStudent?.name}</strong></p>
        <Select
          label="Intervention Type"
          options={Object.entries(INTERVENTION_LABELS).map(([value, label]) => ({ value, label }))}
          value={interventionType}
          onChange={(e) => setInterventionType(e.target.value as InterventionType)}
        />
        <Textarea
          label="Notes"
          placeholder="Describe the intervention, outcomes, and any follow-up actions..."
          value={interventionNotes}
          onChange={(e) => setInterventionNotes(e.target.value)}
          rows={4}
        />
      </div>
    </Modal>
  );
};

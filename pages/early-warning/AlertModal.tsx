import React from 'react';
import { Modal, Button, Input, Textarea } from '../../components/ui';
import type { AtRiskStudent } from './types';

export interface AlertModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedStudent: AtRiskStudent | null;
  alertSubject: string;
  setAlertSubject: (s: string) => void;
  alertMessage: string;
  setAlertMessage: (m: string) => void;
  sendingAlert: boolean;
  onSend: () => void;
}

export const AlertModal: React.FC<AlertModalProps> = ({
  isOpen,
  onClose,
  selectedStudent,
  alertSubject,
  setAlertSubject,
  alertMessage,
  setAlertMessage,
  sendingAlert,
  onSend,
}) => {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Send Alert Notification"
      size="md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={onSend} disabled={sendingAlert || !alertSubject.trim() || !alertMessage.trim()}>
            {sendingAlert ? 'Sending...' : 'Send Alert'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-500">
          Sending alert to <strong>{selectedStudent?.name}</strong>
          {selectedStudent?.email ? ` (${selectedStudent.email})` : ' — no email on file'}
        </p>
        <Input
          label="Subject"
          value={alertSubject}
          onChange={(e) => setAlertSubject(e.target.value)}
        />
        <Textarea
          label="Message"
          value={alertMessage}
          onChange={(e) => setAlertMessage(e.target.value)}
          rows={5}
        />
      </div>
    </Modal>
  );
};

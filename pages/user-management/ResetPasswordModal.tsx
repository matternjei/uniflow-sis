import React from 'react';
import { User } from '../../types';
import { Modal, Button, Input } from '../../components/ui';

export interface ResetPasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
  resetPasswordUser: User | null;
  resetPasswordValue: string;
  onPasswordChange: (value: string) => void;
  onResetPassword: () => void;
  isResettingPassword: boolean;
}

export const ResetPasswordModal: React.FC<ResetPasswordModalProps> = ({
  isOpen,
  onClose,
  resetPasswordUser,
  resetPasswordValue,
  onPasswordChange,
  onResetPassword,
  isResettingPassword,
}) => {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Reset User Password"
      size="sm"
      footer={
        <div className="flex gap-3 w-full">
          <Button variant="ghost" fullWidth onClick={onClose}>Cancel</Button>
          <Button
            variant="warning"
            fullWidth
            onClick={onResetPassword}
            disabled={resetPasswordValue.length < 6 || isResettingPassword}
            loading={isResettingPassword}
            icon="fa-solid fa-key"
          >
            Reset Password
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-800 rounded-lg">
          <div className="w-10 h-10 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-600 flex items-center justify-center">
            <i className="fa-solid fa-user"></i>
          </div>
          <div>
            <p className="font-semibold text-slate-900 dark:text-white">{resetPasswordUser?.name}</p>
            <p className="text-xs text-slate-500">{resetPasswordUser?.email} &middot; {resetPasswordUser?.role}</p>
          </div>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Set a temporary password for this user. They will be required to change it on their next login.
        </p>
        <Input
          label="New Temporary Password"
          type="password"
          value={resetPasswordValue}
          onChange={(e) => onPasswordChange(e.target.value)}
          placeholder="Minimum 6 characters"
          icon="fa-solid fa-lock"
        />
        {resetPasswordValue.length > 0 && resetPasswordValue.length < 6 && (
          <p className="text-xs text-red-500">Password must be at least 6 characters.</p>
        )}
      </div>
    </Modal>
  );
};

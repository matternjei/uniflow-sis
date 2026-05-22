import React, { useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';

type ConfirmVariant = 'danger' | 'warning' | 'info';

interface ConfirmDialogProps {
  isOpen: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  title: string;
  message: string | React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: ConfirmVariant;
  loading?: boolean;
}

const variantConfig: Record<ConfirmVariant, { icon: string; iconBg: string; iconColor: string; confirmBg: string }> = {
  danger: {
    icon: 'fa-solid fa-triangle-exclamation',
    iconBg: 'bg-red-100 dark:bg-red-900/30',
    iconColor: 'text-red-600 dark:text-red-400',
    confirmBg: 'bg-red-600 hover:bg-red-700 focus:ring-red-500',
  },
  warning: {
    icon: 'fa-solid fa-circle-exclamation',
    iconBg: 'bg-amber-100 dark:bg-amber-900/30',
    iconColor: 'text-amber-600 dark:text-amber-400',
    confirmBg: 'bg-amber-600 hover:bg-amber-700 focus:ring-amber-500',
  },
  info: {
    icon: 'fa-solid fa-circle-info',
    iconBg: 'bg-brand-100 dark:bg-brand-900/30',
    iconColor: 'text-brand-600 dark:text-brand-400',
    confirmBg: 'bg-brand-600 hover:bg-brand-700 focus:ring-brand-500',
  },
};

const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  onConfirm,
  onCancel,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  loading = false,
}) => {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const config = variantConfig[variant];

  useEffect(() => {
    if (!isOpen) return;

    // Focus the cancel button (safe default)
    requestAnimationFrame(() => cancelRef.current?.focus());

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();

      // Trap focus within dialog
      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
    };
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[60] overflow-y-auto bg-brand-950/45 backdrop-blur-sm"
      onClick={onCancel}
      role="presentation"
    >
      <div className="flex min-h-full items-center justify-center p-4 pb-20 sm:pb-4">
        <div
          ref={dialogRef}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
          aria-describedby="confirm-dialog-message"
          className="bg-white dark:bg-slate-900 rounded-[28px] border border-[#bec9c5]/70 dark:border-slate-700 shadow-[0_30px_70px_-24px_rgba(0,77,64,0.45)] max-w-md w-full p-6"
          onClick={(e) => e.stopPropagation()}
          style={{ animation: 'modalSlideIn 0.2s ease-out forwards' }}
        >
          <div className="flex items-start gap-4">
            <div className={`flex-shrink-0 w-10 h-10 rounded-2xl ${config.iconBg} flex items-center justify-center`}>
              <i className={`${config.icon} ${config.iconColor}`} />
            </div>
            <div className="flex-1 min-w-0">
              <h3
                id="confirm-dialog-title"
                className="text-lg font-semibold text-brand-900 dark:text-white"
              >
                {title}
              </h3>
              <div
                id="confirm-dialog-message"
                className="mt-1 text-sm text-slate-600 dark:text-slate-400"
              >
                {message}
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap gap-3 justify-end">
            <button
              ref={cancelRef}
              onClick={onCancel}
              disabled={loading}
              className="px-4 py-2 text-sm font-medium rounded-xl border border-[#bec9c5] dark:border-slate-700 text-brand-800 dark:text-slate-300 hover:bg-brand-50 dark:hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-1 transition-colors"
            >
              {cancelLabel}
            </button>
            <button
              onClick={onConfirm}
              disabled={loading}
              className={`px-4 py-2 text-sm font-medium rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-offset-1 transition-colors disabled:opacity-60 ${config.confirmBg}`}
            >
              {loading && <i className="fa-solid fa-spinner fa-spin mr-2" />}
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default ConfirmDialog;

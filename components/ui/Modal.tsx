import React, { useEffect, useRef, useCallback, useState } from 'react';

type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | 'full';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  size?: ModalSize;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

const sizeClasses: Record<ModalSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-2xl',
  full: 'max-w-5xl',
};

const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  size = 'md',
  closeOnBackdrop = true,
  closeOnEscape = true,
  children,
  footer,
}) => {
  const contentRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [closing, setClosing] = useState(false);

  const handleClose = useCallback(() => {
    setClosing(true);
    setTimeout(() => {
      setClosing(false);
      setVisible(false);
      onClose();
    }, 200);
  }, [onClose]);

  const handleEscape = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape' && closeOnEscape) handleClose();
    },
    [handleClose, closeOnEscape]
  );

  useEffect(() => {
    if (isOpen) {
      setVisible(true);
      setClosing(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!visible) return;
    document.addEventListener('keydown', handleEscape);
    document.body.style.overflow = 'hidden';

    // Focus trap: focus the modal content
    requestAnimationFrame(() => {
      const el = contentRef.current;
      if (el) {
        const focusable = el.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length) focusable[0].focus();
      }
    });

    return () => {
      document.removeEventListener('keydown', handleEscape);
      document.body.style.overflow = '';
    };
  }, [visible, handleEscape]);

  if (!visible) return null;

  return (
    <div
      className={`fixed inset-0 z-50 overflow-y-auto transition-colors duration-200 ${closing ? 'bg-black/0' : 'bg-black/50 backdrop-blur-sm'}`}
      onClick={closeOnBackdrop ? handleClose : undefined}
      style={{ animation: closing ? 'none' : 'fadeIn 0.2s ease-out forwards' }}
    >
      {/* Flex wrapper — uses min-h-full so the modal scrolls within the overlay when tall */}
      <div className="flex min-h-full items-end sm:items-center justify-center p-2 sm:p-4">
        <div
          ref={contentRef}
          className={`
            relative bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl w-full
            shadow-[0_25px_60px_-12px_rgba(0,0,0,0.35)] dark:shadow-[0_25px_60px_-12px_rgba(0,0,0,0.6)]
            ${sizeClasses[size]}
          `.trim()}
          onClick={(e) => e.stopPropagation()}
          style={{
            animation: closing
              ? 'modalSlideOut 0.2s ease-in forwards'
              : 'modalSlideIn 0.3s cubic-bezier(0.34, 1.56, 0.64, 1) forwards',
          }}
        >
          {title && (
            <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-700 rounded-t-2xl">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                {title}
              </h3>
              <button
                onClick={handleClose}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:text-slate-300 dark:hover:bg-slate-800 transition-all"
              >
                <i className="fa-solid fa-xmark text-lg" />
              </button>
            </div>
          )}

          <div className="px-5 sm:px-6 py-4 max-h-[60vh] sm:max-h-[70vh] overflow-y-auto overscroll-contain">{children}</div>

          {footer && (
            <div className="sticky bottom-0 bg-white dark:bg-slate-900 px-5 sm:px-6 py-4 border-t border-slate-100 dark:border-slate-700 flex items-center justify-end gap-3 rounded-b-2xl">
              {footer}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Modal;

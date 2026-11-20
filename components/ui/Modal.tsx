import React, { useEffect, useRef, useCallback, useState, useId } from 'react';
import { createPortal } from 'react-dom';

type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | 'full';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAfterClose?: () => void;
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
  onAfterClose,
  title,
  size = 'md',
  closeOnBackdrop = false,
  closeOnEscape = true,
  children,
  footer,
}) => {
  const contentRef = useRef<HTMLDivElement>(null);
  const didFocusRef = useRef(false);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [visible, setVisible] = useState(false);
  const [closing, setClosing] = useState(false);
  const titleId = useId();
  const wasOpenRef = useRef(false);
  const closeCompletedRef = useRef(false);
  const onAfterCloseRef = useRef(onAfterClose);
  onAfterCloseRef.current = onAfterClose;

  const handleClose = useCallback(() => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    setClosing(true);
    closeTimerRef.current = setTimeout(() => {
      closeCompletedRef.current = true;
      setClosing(false);
      setVisible(false);
      onClose();
    }, 200);
  }, [onClose]);

  const handleDirectClose = useCallback(() => {
    closeCompletedRef.current = true;
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = null;
    setClosing(false);
    setVisible(false);
    onClose();
  }, [onClose]);

  useEffect(() => () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
  }, []);

  const getFocusableElements = useCallback((): HTMLElement[] => {
    const el = contentRef.current;
    if (!el) return [];
    return Array.from(el.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter(node => !node.hasAttribute('disabled') && node.getAttribute('aria-hidden') !== 'true');
  }, []);

  const handleEscape = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape' && closeOnEscape) handleClose();
      if (e.key === 'Tab') {
        const focusable = getFocusableElements();
        if (focusable.length === 0) {
          e.preventDefault();
          contentRef.current?.focus();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    },
    [closeOnEscape, getFocusableElements, handleClose]
  );

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      setVisible(true);
      setClosing(false);
      didFocusRef.current = false;
      previouslyFocusedRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    } else if (!isOpen && visible && !closing) {
      handleClose();
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, visible, closing, handleClose]);

  const handleEscapeRef = useRef(handleEscape);
  handleEscapeRef.current = handleEscape;

  useEffect(() => {
    if (!visible) return;
    const listener = (e: KeyboardEvent) => handleEscapeRef.current(e);
    document.addEventListener('keydown', listener);
    document.body.style.overflow = 'hidden';

    if (!didFocusRef.current) {
      didFocusRef.current = true;
      requestAnimationFrame(() => {
        const el = contentRef.current;
        if (el) {
          const focusable = getFocusableElements();
          if (focusable.length) focusable[0].focus();
          else el.focus();
        }
      });
    }

    return () => {
      document.removeEventListener('keydown', listener);
      document.body.style.overflow = '';
      previouslyFocusedRef.current?.focus();
      if (closeCompletedRef.current) {
        closeCompletedRef.current = false;
        onAfterCloseRef.current?.();
      }
    };
  }, [getFocusableElements, visible]);

  if (!visible) return null;

  return createPortal(
    <div
      className={`fixed inset-0 z-50 overflow-y-auto transition-colors duration-200 ${closing ? 'bg-black/0' : 'bg-brand-950/45 backdrop-blur-sm'}`}
      onClick={closeOnBackdrop ? handleClose : undefined}
      style={{ animation: closing ? 'none' : 'fadeIn 0.2s ease-out forwards' }}
      role="presentation"
    >
      {/* Flex wrapper — centers modal, pb-20 clears mobile bottom nav */}
      <div className="flex min-h-full items-center justify-center p-2 pb-20 sm:p-4 sm:pb-4">
        <div
          ref={contentRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={title ? titleId : undefined}
          tabIndex={-1}
          className={`
            relative bg-white dark:bg-slate-900 rounded-t-[28px] sm:rounded-[28px] w-full
            max-h-[90vh] flex flex-col
            border border-[#bec9c5]/70 dark:border-slate-700
            shadow-[0_30px_70px_-24px_rgba(0,77,64,0.45)] dark:shadow-[0_25px_60px_-12px_rgba(0,0,0,0.5)]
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
            <div className="flex-shrink-0 bg-white dark:bg-slate-900 flex items-center justify-between px-5 sm:px-6 py-4 border-b border-[#bec9c5]/60 dark:border-slate-700 rounded-t-[28px]">
              <h3 id={titleId} className="text-lg font-semibold text-brand-900 dark:text-white">
                {title}
              </h3>
              <button
                type="button"
                onClick={handleDirectClose}
                aria-label="Close dialog"
                className="w-8 h-8 flex items-center justify-center rounded-xl text-slate-400 hover:text-brand-800 hover:bg-brand-50 dark:hover:text-slate-300 dark:hover:bg-slate-800 transition-all"
              >
                <i className="fa-solid fa-xmark text-lg" />
              </button>
            </div>
          )}

          <div className="flex-1 min-h-0 px-5 sm:px-6 py-4 overflow-y-auto overscroll-contain">{children}</div>

          {footer && (
            <div className="flex-shrink-0 bg-white dark:bg-slate-900 px-5 sm:px-6 py-4 border-t border-[#bec9c5]/60 dark:border-slate-700 flex flex-wrap items-center justify-end gap-3 rounded-b-[28px]">
              {footer}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

export default Modal;

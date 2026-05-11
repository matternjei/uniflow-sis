import React, { useCallback, useEffect, useId, useRef, useState } from 'react';

type Side = 'top' | 'bottom' | 'left' | 'right';

interface HelpHintProps {
  content: string;
  label?: string;
  side?: Side;
  size?: 'sm' | 'md';
  className?: string;
}

const sideClasses: Record<Side, string> = {
  top: 'bottom-full left-1/2 -translate-x-1/2 mb-2',
  bottom: 'top-full left-1/2 -translate-x-1/2 mt-2',
  left: 'right-full top-1/2 -translate-y-1/2 mr-2',
  right: 'left-full top-1/2 -translate-y-1/2 ml-2',
};

const arrowClasses: Record<Side, string> = {
  top: 'top-full left-1/2 -translate-x-1/2 border-t-slate-900 dark:border-t-slate-700 border-x-transparent border-b-transparent',
  bottom: 'bottom-full left-1/2 -translate-x-1/2 border-b-slate-900 dark:border-b-slate-700 border-x-transparent border-t-transparent',
  left: 'left-full top-1/2 -translate-y-1/2 border-l-slate-900 dark:border-l-slate-700 border-y-transparent border-r-transparent',
  right: 'right-full top-1/2 -translate-y-1/2 border-r-slate-900 dark:border-r-slate-700 border-y-transparent border-l-transparent',
};

const HelpHint: React.FC<HelpHintProps> = ({
  content,
  label = 'More information',
  side = 'top',
  size = 'sm',
  className = '',
}) => {
  const rawId = useId();
  const tooltipId = `helphint-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const show = useCallback(() => setOpen(true), []);
  const hide = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.blur();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const iconBox = size === 'sm' ? 'w-4 h-4 text-xs' : 'w-5 h-5 text-sm';

  return (
    <span className={`relative inline-flex items-center align-middle ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-describedby={tooltipId}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        className={`inline-flex items-center justify-center ${iconBox} rounded-full text-slate-400 hover:text-brand-600 dark:hover:text-brand-300 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-1 transition-colors`}
      >
        <i className="fa-solid fa-circle-question" aria-hidden="true" />
      </button>
      <span
        id={tooltipId}
        role="tooltip"
        className={`absolute z-50 ${sideClasses[side]} px-3 py-2 text-xs font-medium leading-snug text-white bg-slate-900 dark:bg-slate-700 rounded-md shadow-lg whitespace-normal max-w-xs w-max pointer-events-none transition-opacity duration-150 ${open ? 'opacity-100' : 'opacity-0'}`}
      >
        {content}
        <span className={`absolute w-0 h-0 border-4 ${arrowClasses[side]}`} aria-hidden="true" />
      </span>
    </span>
  );
};

export default HelpHint;

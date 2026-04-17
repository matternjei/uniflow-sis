import React, { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';

// ─── Types ───────────────────────────────────────────────────────────────────

type ToastType = 'success' | 'error' | 'warning' | 'loading' | 'info';

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
}

interface ToastContextValue {
  showToast: (message: string, type?: ToastType) => number;
  dismissToast: (id: number) => void;
}

// ─── Context ─────────────────────────────────────────────────────────────────

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const MAX_VISIBLE = 3;
const AUTO_DISMISS_MS = 4000;

const ICON_MAP: Record<ToastType, string> = {
  success: 'fa-circle-check',
  error: 'fa-triangle-exclamation',
  warning: 'fa-circle-exclamation',
  loading: 'fa-spinner fa-spin',
  info: 'fa-circle-info',
};

const COLOR_MAP: Record<ToastType, string> = {
  success: 'bg-emerald-600 border-emerald-500 text-white',
  error: 'bg-red-600 border-red-500 text-white',
  warning: 'bg-amber-500 border-amber-400 text-white',
  loading: 'bg-slate-700 border-slate-600 text-white',
  info: 'bg-blue-600 border-blue-500 text-white',
};

// ─── Provider ────────────────────────────────────────────────────────────────

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(0);
  const timers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  const dismissToast = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) { clearTimeout(timer); timers.current.delete(id); }
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const showToast = useCallback((message: string, type: ToastType = 'success') => {
    const id = ++nextId.current;
    setToasts(prev => {
      // A non-loading toast represents the outcome of whatever was loading.
      // Drop any stale loading toasts so their spinners don't hang forever.
      const base = type === 'loading'
        ? prev
        : prev.filter(t => {
            if (t.type !== 'loading') return true;
            const timer = timers.current.get(t.id);
            if (timer) { clearTimeout(timer); timers.current.delete(t.id); }
            return false;
          });
      const next = [...base, { id, message, type }];
      return next.length > MAX_VISIBLE ? next.slice(next.length - MAX_VISIBLE) : next;
    });
    if (type !== 'loading') {
      const timer = setTimeout(() => dismissToast(id), AUTO_DISMISS_MS);
      timers.current.set(id, timer);
    }
    return id;
  }, [dismissToast]);

  // Cleanup timers on unmount
  useEffect(() => {
    const t = timers.current;
    return () => { t.forEach(timer => clearTimeout(timer)); };
  }, []);

  return (
    <ToastContext.Provider value={{ showToast, dismissToast }}>
      {children}
      {/* Toast container */}
      <div className="fixed top-24 right-6 z-[100] flex flex-col gap-2 pointer-events-none print:hidden">
        {toasts.map(t => (
          <div
            key={t.id}
            role="status"
            aria-live="polite"
            className={`pointer-events-auto px-5 py-3 rounded-xl shadow-2xl border flex items-center gap-3 animate-slide-up min-w-[260px] max-w-sm ${COLOR_MAP[t.type]}`}
          >
            <i className={`fa-solid ${ICON_MAP[t.type]}`}></i>
            <span className="font-bold text-sm flex-1">{t.message}</span>
            {t.type !== 'loading' && (
              <button
                onClick={() => dismissToast(t.id)}
                className="ml-2 opacity-70 hover:opacity-100 transition-opacity"
                aria-label="Dismiss"
              >
                <i className="fa-solid fa-xmark text-xs"></i>
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};

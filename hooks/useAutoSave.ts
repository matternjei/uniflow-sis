import { useState, useEffect, useRef, useCallback } from 'react';

/**
 * Auto-saves form data to localStorage on a debounced interval.
 * Restores on mount if a draft exists. Call clearDraft() after successful submit.
 *
 * @param key - Unique localStorage key for this form/context
 * @param data - Current form data to persist
 * @param intervalMs - Debounce interval in ms (default 5000)
 */
export function useAutoSave<T>(key: string, data: T, intervalMs = 5000) {
  const storageKey = `uniflow_draft_${key}`;

  // Restore draft on mount (once)
  const [restoredData, setRestoredData] = useState<T | null>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        return parsed.data as T;
      }
    } catch { /* ignore corrupt data */ }
    return null;
  });

  // Track whether user has dismissed the restore prompt
  const [hasDismissed, setHasDismissed] = useState(false);

  // Debounced auto-save
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      try {
        localStorage.setItem(storageKey, JSON.stringify({
          data,
          savedAt: new Date().toISOString(),
        }));
      } catch { /* storage full — silently fail */ }
    }, intervalMs);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [data, storageKey, intervalMs]);

  const clearDraft = useCallback(() => {
    localStorage.removeItem(storageKey);
    setRestoredData(null);
    setHasDismissed(true);
  }, [storageKey]);

  const dismissRestore = useCallback(() => {
    setRestoredData(null);
    setHasDismissed(true);
  }, []);

  return {
    /** Draft data from a previous session, or null if none */
    restoredData: hasDismissed ? null : restoredData,
    /** Call after successful submit to remove the draft */
    clearDraft,
    /** Dismiss the restore prompt without applying */
    dismissRestore,
    /** Whether a draft exists in storage */
    hasDraft: !hasDismissed && restoredData !== null,
  };
}

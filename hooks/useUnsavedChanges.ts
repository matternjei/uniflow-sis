import { useEffect, useCallback, useState } from 'react';

/**
 * Warns users before navigating away from a page with unsaved changes.
 * - Intercepts browser back/forward via popstate + window.confirm
 * - Blocks browser tab close/refresh via beforeunload
 *
 * Note: useBlocker requires a data router (createBrowserRouter) which this
 * app does not use. This implementation achieves the same UX using standard
 * browser APIs that work with <BrowserRouter> / <HashRouter>.
 */
export function useUnsavedChanges(isDirty: boolean) {
  const [isBlocked, setIsBlocked] = useState(false);

  // Browser tab close / refresh
  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty]);

  // In-app back/forward navigation — intercept via popstate
  useEffect(() => {
    if (!isDirty) return;

    const handler = () => {
      if (!window.confirm('You have unsaved changes. Leave this page?')) {
        // User cancelled — push state back to stay on the page
        window.history.pushState(null, '', window.location.href);
        setIsBlocked(true);
      } else {
        setIsBlocked(false);
      }
    };

    window.addEventListener('popstate', handler);
    return () => window.removeEventListener('popstate', handler);
  }, [isDirty]);

  const confirmLeave = useCallback(() => setIsBlocked(false), []);
  const cancelLeave = useCallback(() => setIsBlocked(false), []);

  return { isBlocked, confirmLeave, cancelLeave };
}

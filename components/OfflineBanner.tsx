import React, { useState, useEffect, useCallback } from 'react';
import { pendingWriteCount } from '../services/offlineStorage';
import { replayPendingWrites } from '../services/syncManager';
import { useToast } from './Toast';

/**
 * Floating banner that appears when the browser goes offline.
 * Shows the number of pending writes queued for sync.
 * On reconnect, replays pending writes and shows sync results.
 */
const OfflineBanner: React.FC = () => {
    const [isOffline, setIsOffline] = useState(!navigator.onLine);
    const [pending, setPending] = useState(0);
    const [syncing, setSyncing] = useState(false);
    const { showToast } = useToast();

    const refresh = useCallback(async () => {
        try {
            const count = await pendingWriteCount();
            setPending(count);
        } catch {
            // IndexedDB may be unavailable in some contexts
        }
    }, []);

    useEffect(() => {
        const handleOffline = () => { setIsOffline(true); refresh(); };

        const handleOnline = async () => {
            setIsOffline(false);
            // Replay pending writes on reconnect
            const count = await pendingWriteCount();
            if (count > 0) {
                setSyncing(true);
                try {
                    const result = await replayPendingWrites();
                    if (result.replayed > 0 && result.failed === 0) {
                        showToast(`Synced ${result.replayed} offline ${result.replayed === 1 ? 'change' : 'changes'}.`, 'success');
                    } else if (result.failed > 0) {
                        showToast(`Synced ${result.replayed}/${result.total}. ${result.failed} failed: ${result.firstError}`, 'warning');
                    }
                } catch {
                    showToast('Failed to sync offline changes.', 'error');
                } finally {
                    setSyncing(false);
                    refresh();
                }
            }
        };

        window.addEventListener('offline', handleOffline);
        window.addEventListener('online',  handleOnline);

        // Initial check
        if (!navigator.onLine) refresh();

        return () => {
            window.removeEventListener('offline', handleOffline);
            window.removeEventListener('online',  handleOnline);
        };
    }, [refresh, showToast]);

    if (!isOffline && !syncing) return null;

    return (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[9999] flex items-center gap-3 px-5 py-3 rounded-xl shadow-lg bg-amber-500 text-white text-sm font-semibold animate-slide-up print:hidden">
            {syncing ? (
                <>
                    <i className="fa-solid fa-spinner fa-spin text-base"></i>
                    <span>Syncing offline changes…</span>
                </>
            ) : (
                <>
                    <i className="fa-solid fa-wifi-slash text-base"></i>
                    <span>You are offline</span>
                    {pending > 0 && (
                        <span className="bg-white/25 px-2 py-0.5 rounded-full text-xs">
                            {pending} pending {pending === 1 ? 'change' : 'changes'}
                        </span>
                    )}
                </>
            )}
        </div>
    );
};

export default OfflineBanner;

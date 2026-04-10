/**
 * UniFlow SIS — Sync Manager
 *
 * Legacy offline write replay. With Django as the backend, Firestore
 * writes are no longer queued. This module drains any leftover entries
 * from IndexedDB and provides the same API surface for OfflineBanner.
 */

import { getPendingWrites, removePendingWrite, enqueuePendingWrite, type PendingWrite } from './offlineStorage';

export interface SyncResult {
  total: number;
  replayed: number;
  failed: number;
  firstError?: string;
}

/**
 * Drain legacy Firestore pending writes from IndexedDB.
 * Since all data now flows through Django REST API, these queued
 * writes are stale and are simply discarded.
 */
export async function replayPendingWrites(): Promise<SyncResult> {
  const writes = await getPendingWrites();
  const result: SyncResult = { total: writes.length, replayed: 0, failed: 0 };

  for (const write of writes) {
    try {
      await removePendingWrite(write.id!);
      result.replayed++;
    } catch (e) {
      result.failed = result.total - result.replayed;
      result.firstError = e instanceof Error ? e.message : String(e);
      break;
    }
  }

  if (result.replayed > 0) {
    console.info(`[syncManager] Drained ${result.replayed} legacy offline writes.`);
  }

  return result;
}

/**
 * Wraps a write — when online, runs the action directly.
 * Offline queueing is no longer used (Django API calls fail gracefully).
 */
export async function wrapOfflineWrite(
  _collectionPath: string,
  _docId: string | undefined,
  _operation: PendingWrite['operation'],
  _data: Record<string, unknown> | undefined,
  onlineAction: () => Promise<void>,
): Promise<boolean> {
  if (navigator.onLine) {
    await onlineAction();
    return true;
  }

  // Offline: attempt the action anyway — the API client handles retries.
  try {
    await onlineAction();
    return true;
  } catch {
    return false;
  }
}

/**
 * UniFlow SIS — Sync Manager
 *
 * Replays queued offline writes against Firestore when connectivity is restored.
 * Also provides a wrapper for critical writes that queues them when offline.
 */

import { doc, setDoc, updateDoc, deleteDoc, addDoc, collection } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { getPendingWrites, removePendingWrite, enqueuePendingWrite, type PendingWrite } from './offlineStorage';

export interface SyncResult {
  total: number;
  replayed: number;
  failed: number;
  firstError?: string;
}

/**
 * Replay all pending writes in FIFO order.
 * Stops on the first failure to preserve ordering guarantees.
 */
export async function replayPendingWrites(): Promise<SyncResult> {
  const writes = await getPendingWrites();
  const result: SyncResult = { total: writes.length, replayed: 0, failed: 0 };

  for (const write of writes) {
    try {
      await replayOne(write);
      await removePendingWrite(write.id!);
      result.replayed++;
    } catch (e) {
      result.failed = result.total - result.replayed;
      result.firstError = e instanceof Error ? e.message : String(e);
      break; // stop on first failure to preserve order
    }
  }

  return result;
}

async function replayOne(write: PendingWrite): Promise<void> {
  const { collection: collPath, docId, operation, data } = write;

  switch (operation) {
    case 'set':
      if (!docId) throw new Error('set requires docId');
      await setDoc(doc(db, collPath, docId), data ?? {}, { merge: true });
      break;
    case 'update':
      if (!docId) throw new Error('update requires docId');
      await updateDoc(doc(db, collPath, docId), data ?? {});
      break;
    case 'delete':
      if (!docId) throw new Error('delete requires docId');
      await deleteDoc(doc(db, collPath, docId));
      break;
    case 'add':
      await addDoc(collection(db, collPath), data ?? {});
      break;
  }
}

/**
 * Wraps a Firestore write so it's queued when offline.
 * When online, runs the action directly.
 * Returns true if the action ran online, false if queued.
 */
export async function wrapOfflineWrite(
  collectionPath: string,
  docId: string | undefined,
  operation: PendingWrite['operation'],
  data: Record<string, unknown> | undefined,
  onlineAction: () => Promise<void>,
): Promise<boolean> {
  if (navigator.onLine) {
    await onlineAction();
    return true;
  }

  await enqueuePendingWrite({ collection: collectionPath, docId, operation, data });
  return false;
}

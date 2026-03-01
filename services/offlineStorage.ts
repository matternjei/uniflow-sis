/**
 * UniFlow SIS — Offline Storage Service
 *
 * Uses the `idb` package for type-safe IndexedDB access.
 * Provides two object stores:
 *   - `cached_data`    — read-through cache for Firestore documents
 *   - `pending_writes` — queue for mutations made while offline
 *
 * Pending writes are replayed in FIFO order when connectivity is restored
 * (see OfflineBanner.tsx for the sync trigger).
 */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

// ─── Schema ──────────────────────────────────────────────────────────────────

export interface PendingWrite {
    id?: number;                // auto-incremented
    collection: string;         // Firestore collection path
    docId?: string;             // document ID (undefined for add)
    operation: 'set' | 'update' | 'add' | 'delete';
    data?: Record<string, unknown>;
    createdAt: number;          // Date.now()
}

interface CachedEntry {
    key: string;                // composite key: "collection/docId"
    data: unknown;
    cachedAt: number;
}

interface UniFlowDB extends DBSchema {
    pending_writes: {
        key: number;
        value: PendingWrite;
        indexes: { 'by-created': number };
    };
    cached_data: {
        key: string;
        value: CachedEntry;
    };
}

// ─── Database singleton ──────────────────────────────────────────────────────

const DB_NAME = 'uniflow-offline';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<UniFlowDB>> | null = null;

function getDB(): Promise<IDBPDatabase<UniFlowDB>> {
    if (!dbPromise) {
        dbPromise = openDB<UniFlowDB>(DB_NAME, DB_VERSION, {
            upgrade(db) {
                // Pending writes store — FIFO queue for offline mutations
                const writeStore = db.createObjectStore('pending_writes', {
                    keyPath: 'id',
                    autoIncrement: true,
                });
                writeStore.createIndex('by-created', 'createdAt');

                // Cached data store — key-value cache for read-through
                db.createObjectStore('cached_data', { keyPath: 'key' });
            },
        });
    }
    return dbPromise;
}

// ─── Pending writes API ──────────────────────────────────────────────────────

/** Enqueue an offline write to be replayed when online. */
export async function enqueuePendingWrite(
    write: Omit<PendingWrite, 'id' | 'createdAt'>
): Promise<void> {
    const db = await getDB();
    await db.add('pending_writes', {
        ...write,
        createdAt: Date.now(),
    } as PendingWrite);
}

/** Return all pending writes in FIFO order. */
export async function getPendingWrites(): Promise<PendingWrite[]> {
    const db = await getDB();
    return db.getAllFromIndex('pending_writes', 'by-created');
}

/** Remove a single pending write after successful replay. */
export async function removePendingWrite(id: number): Promise<void> {
    const db = await getDB();
    await db.delete('pending_writes', id);
}

/** Number of pending writes (shown in OfflineBanner badge). */
export async function pendingWriteCount(): Promise<number> {
    const db = await getDB();
    return db.count('pending_writes');
}

// ─── Cached data API ─────────────────────────────────────────────────────────

/** Cache a Firestore document for offline reads. */
export async function cacheDocument(
    collection: string,
    docId: string,
    data: unknown
): Promise<void> {
    const db = await getDB();
    await db.put('cached_data', {
        key: `${collection}/${docId}`,
        data,
        cachedAt: Date.now(),
    });
}

/** Retrieve a cached document (returns undefined if not cached). */
export async function getCachedDocument<T = unknown>(
    collection: string,
    docId: string
): Promise<T | undefined> {
    const db = await getDB();
    const entry = await db.get('cached_data', `${collection}/${docId}`);
    return entry?.data as T | undefined;
}

/** Clear all cached data (e.g. on logout). */
export async function clearCache(): Promise<void> {
    const db = await getDB();
    await db.clear('cached_data');
}

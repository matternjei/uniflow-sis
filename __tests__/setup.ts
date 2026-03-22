/**
 * Vitest setup — mocks Firebase so service-layer tests run without a real backend.
 *
 * Strategy: We maintain an in-memory document store keyed by "collection/docId".
 * Every Firestore operation (setDoc, getDoc, getDocs, updateDoc, deleteDoc, etc.)
 * is intercepted and redirected to this store.  This lets us test the full
 * student-lifecycle workflow (import → registration → results → approval →
 * GPA → graduation → alumni) purely in-process.
 */

import { vi } from 'vitest';

// ─── In-Memory Document Store ────────────────────────────────────────────────
export const __firestoreStore: Record<string, Record<string, any>> = {};
let __autoIdCounter = 0;

export function resetStore() {
  for (const key of Object.keys(__firestoreStore)) delete __firestoreStore[key];
  __autoIdCounter = 0;
}

// Helper: get or create a "collection" object in the store
function _col(name: string): Record<string, any> {
  if (!__firestoreStore[name]) __firestoreStore[name] = {};
  return __firestoreStore[name];
}

// ─── Fake DocumentReference / DocumentSnapshot ──────────────────────────────
class FakeDocRef {
  constructor(public _collection: string, public id: string) {}
  get path() { return `${this._collection}/${this.id}`; }
}

class FakeDocSnap {
  constructor(private _ref: FakeDocRef, private _data: any) {}
  exists() { return this._data != null; }
  data() { return this._data ? { ...this._data } : undefined; }
  get id() { return this._ref.id; }
  get ref() { return this._ref; }
}

class FakeQuerySnap {
  docs: FakeDocSnap[];
  constructor(docs: FakeDocSnap[]) { this.docs = docs; }
  get size() { return this.docs.length; }
  get empty() { return this.docs.length === 0; }
  forEach(cb: (d: FakeDocSnap) => void) { this.docs.forEach(cb); }
}

// ─── Mock Firestore functions ───────────────────────────────────────────────
const fakeCollection = (_db: any, name: string) => ({ _type: 'collection', _name: name });

const fakeDoc = (...args: any[]) => {
  if (args.length === 3) {
    // doc(db, collection, id)
    return new FakeDocRef(args[1], args[2]);
  }
  if (args.length === 1 && args[0]._type === 'collection') {
    // doc(collectionRef) — auto-id
    return new FakeDocRef(args[0]._name, `auto_${++__autoIdCounter}`);
  }
  // doc(db, collection) — shouldn't happen normally but handle
  return new FakeDocRef(args[1] || 'unknown', `auto_${++__autoIdCounter}`);
};

const fakeGetDoc = async (ref: FakeDocRef) => {
  const col = _col(ref._collection);
  return new FakeDocSnap(ref, col[ref.id] ?? null);
};

const fakeSetDoc = async (ref: FakeDocRef, data: any, options?: { merge?: boolean }) => {
  const col = _col(ref._collection);
  if (options?.merge && col[ref.id]) {
    col[ref.id] = { ...col[ref.id], ...data };
  } else {
    col[ref.id] = { ...data };
  }
};

const fakeUpdateDoc = async (ref: FakeDocRef, data: any) => {
  const col = _col(ref._collection);
  if (!col[ref.id]) throw new Error(`Document ${ref.path} does not exist`);
  // Handle deleteField sentinels
  const cleaned = { ...data };
  for (const [k, v] of Object.entries(cleaned)) {
    if (v && typeof v === 'object' && (v as any).__deleteField) {
      delete col[ref.id][k];
      delete cleaned[k];
    }
  }
  col[ref.id] = { ...col[ref.id], ...cleaned };
};

const fakeDeleteDoc = async (ref: FakeDocRef) => {
  const col = _col(ref._collection);
  delete col[ref.id];
};

const fakeAddDoc = async (colRef: { _name: string }, data: any) => {
  const id = `auto_${++__autoIdCounter}`;
  const col = _col(colRef._name);
  col[id] = { ...data };
  return new FakeDocRef(colRef._name, id);
};

// Query helpers
type WhereClause = { field: string; op: string; value: any };
type OrderByClause = { field: string; dir: string };

class FakeQuery {
  constructor(
    public _colName: string,
    public _wheres: WhereClause[] = [],
    public _orderBys: OrderByClause[] = [],
    public _limit?: number,
    public _startAfter?: any,
  ) {}
}

const fakeQuery = (colRef: any, ...constraints: any[]) => {
  const q = new FakeQuery(colRef._name || colRef._colName);
  for (const c of constraints) {
    if (c?._type === 'where') q._wheres.push(c);
    if (c?._type === 'orderBy') q._orderBys.push(c);
    if (c?._type === 'limit') q._limit = c._value;
    if (c?._type === 'startAfter') q._startAfter = c._value;
  }
  return q;
};

const fakeWhere = (field: string, op: string, value: any) => ({ _type: 'where' as const, field, op, value });
const fakeOrderBy = (field: string, dir?: string) => ({ _type: 'orderBy' as const, field, dir: dir || 'asc' });
const fakeLimit = (n: number) => ({ _type: 'limit' as const, _value: n });
const fakeStartAfter = (v: any) => ({ _type: 'startAfter' as const, _value: v });

function matchesWhere(docData: any, w: WhereClause): boolean {
  const val = docData[w.field];
  switch (w.op) {
    case '==': return val === w.value;
    case '!=': return val !== w.value;
    case '<': return val < w.value;
    case '<=': return val <= w.value;
    case '>': return val > w.value;
    case '>=': return val >= w.value;
    case 'in': return Array.isArray(w.value) && w.value.includes(val);
    case 'array-contains': return Array.isArray(val) && val.includes(w.value);
    default: return true;
  }
}

const fakeGetDocs = async (queryOrCol: any) => {
  const colName = queryOrCol._colName || queryOrCol._name;
  const col = _col(colName);
  const wheres: WhereClause[] = queryOrCol._wheres || [];
  let entries = Object.entries(col);

  // Apply where filters
  for (const w of wheres) {
    entries = entries.filter(([, data]) => matchesWhere(data, w));
  }

  // Apply orderBy
  const orderBys: OrderByClause[] = queryOrCol._orderBys || [];
  if (orderBys.length > 0) {
    entries.sort((a, b) => {
      for (const ob of orderBys) {
        const va = a[1][ob.field];
        const vb = b[1][ob.field];
        const cmp = va < vb ? -1 : va > vb ? 1 : 0;
        if (cmp !== 0) return ob.dir === 'desc' ? -cmp : cmp;
      }
      return 0;
    });
  }

  // Apply limit
  if (queryOrCol._limit) {
    entries = entries.slice(0, queryOrCol._limit);
  }

  const docs = entries.map(([id, data]) => {
    const ref = new FakeDocRef(colName, id);
    return new FakeDocSnap(ref, data);
  });

  return new FakeQuerySnap(docs);
};

// Fake writeBatch
const fakeWriteBatch = (_db: any) => {
  const ops: (() => Promise<void>)[] = [];
  return {
    set: (ref: FakeDocRef, data: any, options?: { merge?: boolean }) => {
      ops.push(() => fakeSetDoc(ref, data, options));
    },
    update: (ref: FakeDocRef, data: any) => {
      ops.push(() => fakeUpdateDoc(ref, data));
    },
    delete: (ref: FakeDocRef) => {
      ops.push(() => fakeDeleteDoc(ref));
    },
    commit: async () => {
      for (const op of ops) await op();
    },
  };
};

// Fake runTransaction
const fakeRunTransaction = async (_db: any, fn: (t: any) => Promise<any>) => {
  const transaction = {
    get: async (ref: FakeDocRef) => fakeGetDoc(ref),
    set: (ref: FakeDocRef, data: any, options?: { merge?: boolean }) => {
      // Synchronous in transaction — apply immediately
      const col = _col(ref._collection);
      if (options?.merge && col[ref.id]) {
        col[ref.id] = { ...col[ref.id], ...data };
      } else {
        col[ref.id] = { ...data };
      }
    },
    update: (ref: FakeDocRef, data: any) => {
      const col = _col(ref._collection);
      if (col[ref.id]) {
        col[ref.id] = { ...col[ref.id], ...data };
      }
    },
  };
  return fn(transaction);
};

const fakeServerTimestamp = () => new Date().toISOString();
const fakeDeleteField = () => ({ __deleteField: true });

const fakeOnSnapshot = (queryOrRef: any, cb: (snap: any) => void) => {
  // Immediately invoke with current data, return unsubscribe
  (async () => {
    if (queryOrRef instanceof FakeDocRef) {
      const snap = await fakeGetDoc(queryOrRef);
      cb(snap);
    } else {
      const snap = await fakeGetDocs(queryOrRef);
      cb(snap);
    }
  })();
  return () => {}; // unsubscribe
};

// ─── Mock firebase/firestore ────────────────────────────────────────────────
vi.mock('firebase/firestore', () => ({
  collection: fakeCollection,
  doc: fakeDoc,
  getDoc: fakeGetDoc,
  getDocs: fakeGetDocs,
  setDoc: fakeSetDoc,
  updateDoc: fakeUpdateDoc,
  deleteDoc: fakeDeleteDoc,
  addDoc: fakeAddDoc,
  query: fakeQuery,
  where: fakeWhere,
  orderBy: fakeOrderBy,
  limit: fakeLimit,
  startAfter: fakeStartAfter,
  writeBatch: fakeWriteBatch,
  runTransaction: fakeRunTransaction,
  serverTimestamp: fakeServerTimestamp,
  onSnapshot: fakeOnSnapshot,
  deleteField: fakeDeleteField,
  initializeFirestore: () => ({}),
  persistentLocalCache: () => ({}),
  persistentMultipleTabManager: () => ({}),
  Unsubscribe: undefined,
}));

// ─── Mock firebase/auth ─────────────────────────────────────────────────────
vi.mock('firebase/auth', () => ({
  getAuth: () => ({ currentUser: { uid: 'test-admin-uid' } }),
  onAuthStateChanged: (_auth: any, cb: (u: any) => void) => { cb({ uid: 'test-admin-uid' }); return () => {}; },
  createUserWithEmailAndPassword: async (_auth: any, email: string, _pw: string) => ({ user: { uid: `uid_${email}` } }),
  signInWithEmailAndPassword: async () => ({ user: { uid: 'test-admin-uid' } }),
  updatePassword: async () => {},
  signOut: async () => {},
}));

// ─── Mock firebase/app ──────────────────────────────────────────────────────
vi.mock('firebase/app', () => ({
  initializeApp: () => ({}),
  getApps: () => [],
}));

// ─── Mock firebase/storage ──────────────────────────────────────────────────
vi.mock('firebase/storage', () => ({
  getStorage: () => ({}),
  ref: () => ({}),
  uploadBytes: async () => ({}),
  getDownloadURL: async () => 'https://fake-url.example.com/file',
}));

// ─── Mock firebase/functions ────────────────────────────────────────────────
vi.mock('firebase/functions', () => ({
  getFunctions: () => ({}),
  httpsCallable: () => async () => ({ data: {} }),
  httpsCallableFromURL: () => async () => ({ data: {} }),
}));

// ─── Mock firebaseConfig (the project's own config module) ──────────────────
vi.mock('../firebaseConfig', () => ({
  db: {},
  auth: { currentUser: { uid: 'test-admin-uid' } },
  secondaryAuth: {},
  storage: {},
  functionUrls: {
    bootstrapAuthMap: 'https://bootstrapauthmap-test.a.run.app',
    geminiProxy: 'https://geminiproxy-test.a.run.app',
    webauthnGenerateRegistrationOptions: 'https://test.a.run.app',
    webauthnVerifyRegistration: 'https://test.a.run.app',
    webauthnGenerateAuthOptions: 'https://test.a.run.app',
    webauthnVerifyAuthentication: 'https://test.a.run.app',
    webauthnListCredentials: 'https://test.a.run.app',
    webauthnRemoveCredential: 'https://test.a.run.app',
  },
  authReady: Promise.resolve(),
}));

// ─── Mock notification service (no-op in tests) ─────────────────────────────
vi.mock('../services/notificationService', () => ({
  queueResultPublished: async () => {},
  queueRequestStatusChange: async () => {},
  queueHoldNotification: async () => {},
  queuePaymentConfirmation: async () => {},
  queueEmail: async () => {},
  fetchMailQueue: async () => [],
}));

// ─── Mock audit service (record calls for assertions) ───────────────────────
export const __auditLogs: any[] = [];
vi.mock('../services/auditService', () => ({
  logAudit: async (...args: any[]) => {
    __auditLogs.push(args);
  },
}));

// ─── Mock courseService ─────────────────────────────────────────────────────
vi.mock('../services/courseService', () => ({
  getMountId: (academicYear: string, semester: string, courseCode: string) => {
    const sanitizedYear = academicYear.replace(/[\/\s\-]/g, '_');
    const sanitizedSem = semester.replace(/[^0-9]/g, '');
    return `${sanitizedYear}_${sanitizedSem}_${courseCode}`;
  },
}));

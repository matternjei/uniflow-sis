import { initializeApp, getApps } from "firebase/app";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from "firebase/firestore";
import { getAuth, onAuthStateChanged } from "firebase/auth";
import { getStorage } from "firebase/storage";

// SIS Firebase Configuration — ALL values must be provided via .env.local (VITE_FIREBASE_*).
// Hardcoded fallbacks have been removed: missing env variables now throw a descriptive
// error at startup so misconfiguration is caught immediately rather than silently
// connecting to a wrong project.
const requireEnv = (name: string): string => {
  const value = import.meta.env[name];
  if (!value) {
    throw new Error(
      `Missing required environment variable: ${name}. ` +
      "Add it to .env.local (e.g. VITE_FIREBASE_API_KEY=AIza...)"
    );
  }
  return value as string;
};

const firebaseConfig = {
  apiKey:            requireEnv('VITE_FIREBASE_API_KEY'),
  authDomain:        requireEnv('VITE_FIREBASE_AUTH_DOMAIN'),
  projectId:         requireEnv('VITE_FIREBASE_PROJECT_ID'),
  storageBucket:     requireEnv('VITE_FIREBASE_STORAGE_BUCKET'),
  messagingSenderId: requireEnv('VITE_FIREBASE_MESSAGING_SENDER_ID'),
  appId:             requireEnv('VITE_FIREBASE_APP_ID'),
  measurementId:     import.meta.env.VITE_FIREBASE_MEASUREMENT_ID as string | undefined,
};

// Primary Firebase App
const app = initializeApp(firebaseConfig);

// Firestore with persistent multi-tab cache.
// ignoreUndefinedProperties prevents write failures when optional fields
// are set to undefined (e.g. `description: form.value || undefined`).
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager()
  }),
  ignoreUndefinedProperties: true,
});

// Primary Auth and Storage
export const auth = getAuth(app);
export const storage = getStorage(app);

/**
 * Secondary Firebase App — used for creating new Firebase Auth accounts
 * (e.g. bulk user import) without signing out the currently logged-in admin.
 */
const SECONDARY_APP_NAME = "uniflow-secondary";
const secondaryApp = getApps().find(a => a.name === SECONDARY_APP_NAME)
  ?? initializeApp(firebaseConfig, SECONDARY_APP_NAME);
export const secondaryAuth = getAuth(secondaryApp);

/**
 * Resolves once Firebase Auth emits its first state change event (signed in or not).
 * Used as a guard in service functions to ensure auth is initialised before DB ops.
 */
export const authReady = new Promise<void>((resolve) => {
  const unsub = onAuthStateChanged(auth, () => {
    unsub();
    resolve();
  });
  // Safety fallback: resolve after 5 s even if onAuthStateChanged never fires
  setTimeout(resolve, 5000);
});

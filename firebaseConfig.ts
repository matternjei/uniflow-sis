import { initializeApp, getApps } from "firebase/app";
import {
  initializeFirestore,
  memoryLocalCache
} from "firebase/firestore";
import { getAuth, onAuthStateChanged } from "firebase/auth";
import { getStorage } from "firebase/storage";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";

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

// Firestore with in-memory cache (no persistent IndexedDB channel).
// Data operations now go through Django REST API. Firestore is only used
// for auth-related queries (loginUser user_auth_map lookup).
export const db = initializeFirestore(app, {
  localCache: memoryLocalCache(),
  ignoreUndefinedProperties: true,
});

// Primary Auth and Storage
export const auth = getAuth(app);
export const storage = getStorage(app);

// App Check — reCAPTCHA Enterprise (validates requests originate from the real web app)
// E2E tests inject FIREBASE_APPCHECK_DEBUG_TOKEN via addInitScript before page load.
// When detected, skip App Check entirely: reCAPTCHA Enterprise hangs in headless Chromium
// and the 24h client-side throttle blocks all getDocs queries. Firestore enforcement is
// UNENFORCED server-side so queries work without a token; Cloud Function callables will
// fail but loginUser() catches this and falls back to getDoc(user_auth_map).
const debugAppCheckToken = typeof self !== 'undefined'
  ? (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN
  : undefined;
const recaptchaSiteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined;
if (recaptchaSiteKey && !debugAppCheckToken) {
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(recaptchaSiteKey),
    isTokenAutoRefreshEnabled: true,
  });
}

/**
 * Secondary Firebase App — used for creating new Firebase Auth accounts
 * (e.g. bulk user import) without signing out the currently logged-in admin.
 */
const SECONDARY_APP_NAME = "uniflow-secondary";
const secondaryApp = getApps().find(a => a.name === SECONDARY_APP_NAME)
  ?? initializeApp(firebaseConfig, SECONDARY_APP_NAME);
export const secondaryAuth = getAuth(secondaryApp);

/**
 * Cloud Function URLs — v2 functions deploy on Cloud Run with unique URLs,
 * NOT at the legacy cloudfunctions.net endpoint. Use these with
 * `httpsCallableFromURL()` instead of `httpsCallable()` by name.
 */
export const functionUrls = {
  bootstrapAuthMap:                    import.meta.env.VITE_FN_BOOTSTRAP_AUTH_MAP as string || '',
  geminiProxy:                         import.meta.env.VITE_FN_GEMINI_PROXY as string || '',
  webauthnGenerateRegistrationOptions: import.meta.env.VITE_FN_WEBAUTHN_GENERATE_REG_OPTIONS as string || '',
  webauthnVerifyRegistration:          import.meta.env.VITE_FN_WEBAUTHN_VERIFY_REGISTRATION as string || '',
  webauthnGenerateAuthOptions:         import.meta.env.VITE_FN_WEBAUTHN_GENERATE_AUTH_OPTIONS as string || '',
  webauthnVerifyAuthentication:        import.meta.env.VITE_FN_WEBAUTHN_VERIFY_AUTHENTICATION as string || '',
  webauthnListCredentials:             import.meta.env.VITE_FN_WEBAUTHN_LIST_CREDENTIALS as string || '',
  webauthnRemoveCredential:            import.meta.env.VITE_FN_WEBAUTHN_REMOVE_CREDENTIAL as string || '',
  resolveUserEmail:                    import.meta.env.VITE_FN_RESOLVE_USER_EMAIL as string || '',
  adminResetPassword:                  import.meta.env.VITE_FN_ADMIN_RESET_PASSWORD as string || '',
  sendPasswordReset:                   import.meta.env.VITE_FN_SEND_PASSWORD_RESET as string || '',
};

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

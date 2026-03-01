
import { doc, getDoc, setDoc, onSnapshot, Unsubscribe } from "firebase/firestore";
import { db } from "../firebaseConfig";
import { SystemFeatureFlags, DEFAULT_FEATURE_FLAGS } from "../types";

const FLAGS_DOC_PATH = ["system_settings", "feature_flags"] as const;

export const subscribeToFeatureFlags = (callback: (flags: SystemFeatureFlags) => void): Unsubscribe => {
  const docRef = doc(db, FLAGS_DOC_PATH[0], FLAGS_DOC_PATH[1]);
  
  try {
    return onSnapshot(
      docRef,
      (snap) => {
        if (snap.exists()) {
          callback({ ...DEFAULT_FEATURE_FLAGS, ...snap.data() } as SystemFeatureFlags);
        } else {
          callback(DEFAULT_FEATURE_FLAGS);
        }
      },
      (error) => {
        // Suppress and explain permission errors for realtime streams
        if (error.code === 'permission-denied') {
            console.warn("UniFlow: Feature Flag stream blocked by Firestore rules. Using local defaults.");
        } else {
            console.error("Feature Flags Sync Failure:", error.message);
        }
        callback(DEFAULT_FEATURE_FLAGS);
      }
    );
  } catch (err) {
    console.error("Feature Flags Critical Exception:", err);
    callback(DEFAULT_FEATURE_FLAGS);
    return () => {};
  }
};

export const updateFeatureFlag = async (key: keyof SystemFeatureFlags, value: boolean): Promise<void> => {
  const docRef = doc(db, FLAGS_DOC_PATH[0], FLAGS_DOC_PATH[1]);
  try {
    await setDoc(docRef, { [key]: value }, { merge: true });
  } catch (error: unknown) {
    const code = error && typeof error === 'object' && 'code' in error ? (error as { code: string }).code : '';
    if (code === 'permission-denied') {
        console.error("UniFlow: Database write blocked. Ensure rules allow updates to /system_settings.");
    }
    throw error;
  }
};

export const initializeFlagsIfMissing = async (): Promise<void> => {
  const docRef = doc(db, FLAGS_DOC_PATH[0], FLAGS_DOC_PATH[1]);
  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      await setDoc(docRef, DEFAULT_FEATURE_FLAGS);
    }
  } catch (_error: unknown) {
    // Fail silently - app uses local defaults from FeatureContext
  }
};

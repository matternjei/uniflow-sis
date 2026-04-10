
import { SystemFeatureFlags, DEFAULT_FEATURE_FLAGS } from "../types";
import * as django from "./apiClient";

type Unsubscribe = () => void;

const POLL_INTERVAL_MS = 30_000;

/**
 * Polls Django /api/v1/feature-flags/ and delivers updates via callback.
 * Replaces the former Firestore onSnapshot listener.
 */
export const subscribeToFeatureFlags = (callback: (flags: SystemFeatureFlags) => void): Unsubscribe => {
  let active = true;

  const poll = async () => {
    try {
      const raw = await django.getFeatureFlags();
      if (active) {
        callback({ ...DEFAULT_FEATURE_FLAGS, ...raw } as SystemFeatureFlags);
      }
    } catch (err) {
      console.warn("UniFlow: Feature flag poll failed, using defaults.", err);
      if (active) {
        callback(DEFAULT_FEATURE_FLAGS);
      }
    }
  };

  // Immediate fetch + interval
  poll();
  const timer = setInterval(poll, POLL_INTERVAL_MS);

  return () => {
    active = false;
    clearInterval(timer);
  };
};

/**
 * Updates a single feature flag via Django REST API.
 */
export const updateFeatureFlag = async (key: keyof SystemFeatureFlags, value: boolean): Promise<void> => {
  await django.updateFeatureFlag(String(key), value);
};

/**
 * No-op — Django handles flag initialization via migrations/admin.
 */
export const initializeFlagsIfMissing = async (): Promise<void> => {
  // Django backend initialises defaults; nothing to do client-side.
};

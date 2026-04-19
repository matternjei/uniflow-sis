
import { SystemFeatureFlags, DEFAULT_FEATURE_FLAGS } from "../types";
import * as django from "./api";

type Unsubscribe = () => void;

// Tight poll so admin toggles propagate to every client within seconds.
const POLL_INTERVAL_MS = 5_000;

/** One-shot fetch, merged with defaults. Exported for manual refresh paths. */
export const fetchFeatureFlagsOnce = async (): Promise<SystemFeatureFlags> => {
  try {
    const raw = await django.getFeatureFlags();
    return { ...DEFAULT_FEATURE_FLAGS, ...raw } as SystemFeatureFlags;
  } catch (err) {
    console.warn("UniFlow: Feature flag fetch failed, using defaults.", err);
    return DEFAULT_FEATURE_FLAGS;
  }
};

/**
 * Polls Django /api/v1/feature-flags/ and delivers updates via callback.
 *
 * Callback only fires when the flag payload actually changes — the 5s poll
 * cadence is intentional (fast admin propagation) but waking every consumer
 * every 5s just to re-render the same flags wastes cycles.
 */
export const subscribeToFeatureFlags = (callback: (flags: SystemFeatureFlags) => void): Unsubscribe => {
  let active = true;
  let lastSerialized: string | null = null;

  const poll = async () => {
    const flags = await fetchFeatureFlagsOnce();
    if (!active) return;
    const serialized = JSON.stringify(flags);
    if (serialized === lastSerialized) return;
    lastSerialized = serialized;
    callback(flags);
  };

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

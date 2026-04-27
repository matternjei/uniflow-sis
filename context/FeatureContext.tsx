import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { SystemFeatureFlags, DEFAULT_FEATURE_FLAGS } from '../types';
import { subscribeToFeatureFlags, updateFeatureFlag, initializeFlagsIfMissing, fetchFeatureFlagsOnce } from '../services/featureService';
import { useAuth } from './AuthContext';

interface FeatureContextType {
  flags: SystemFeatureFlags;
  isLoading: boolean;
  setFlag: (key: keyof SystemFeatureFlags, value: boolean) => Promise<void>;
  refreshFlags: () => Promise<void>;
  lastUpdated: Date | null;
}

const FeatureContext = createContext<FeatureContextType | undefined>(undefined);

export const FeatureProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isLoading: authLoading, isAuthenticated } = useAuth();
  const [flags, setFlags] = useState<SystemFeatureFlags>(DEFAULT_FEATURE_FLAGS);
  const [isLoading, setIsLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const flagsRef = useRef<SystemFeatureFlags>(DEFAULT_FEATURE_FLAGS);

  useEffect(() => {
    if (authLoading) return;

    if (!isAuthenticated) {
      setIsLoading(false);
      return;
    }

    initializeFlagsIfMissing();

    const unsubscribe = subscribeToFeatureFlags((newFlags) => {
      flagsRef.current = newFlags;
      setFlags(newFlags);
      setLastUpdated(new Date());
      setIsLoading(false);
    });
    return () => unsubscribe();
  }, [authLoading, isAuthenticated]);

  const refreshFlags = useCallback(async () => {
    const fresh = await fetchFeatureFlagsOnce();
    flagsRef.current = fresh;
    setFlags(fresh);
    setLastUpdated(new Date());
  }, []);

  const setFlag = useCallback(async (key: keyof SystemFeatureFlags, value: boolean) => {
    // Optimistic update so the toggle reflects immediately.
    const previous = flagsRef.current[key];
    const optimistic = { ...flagsRef.current, [key]: value } as SystemFeatureFlags;
    flagsRef.current = optimistic;
    setFlags(optimistic);
    setLastUpdated(new Date());
    try {
      await updateFeatureFlag(key, value);
      // Force an immediate re-poll so we observe server truth right away.
      await refreshFlags();
    } catch (err) {
      // Roll back on failure.
      const rolledBack = { ...flagsRef.current, [key]: previous } as SystemFeatureFlags;
      flagsRef.current = rolledBack;
      setFlags(rolledBack);
      throw err;
    }
  }, [refreshFlags]);

  return (
    <FeatureContext.Provider value={{ flags, isLoading, setFlag, refreshFlags, lastUpdated }}>
      {children}
    </FeatureContext.Provider>
  );
};

export const useFeatures = () => {
  const context = useContext(FeatureContext);
  if (!context) {
    throw new Error('useFeatures must be used within a FeatureProvider');
  }
  return context;
};
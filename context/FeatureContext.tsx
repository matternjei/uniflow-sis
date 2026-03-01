import React, { createContext, useContext, useState, useEffect } from 'react';
import { SystemFeatureFlags, DEFAULT_FEATURE_FLAGS } from '../types';
import { subscribeToFeatureFlags, updateFeatureFlag, initializeFlagsIfMissing } from '../services/featureService';

interface FeatureContextType {
  flags: SystemFeatureFlags;
  isLoading: boolean;
  setFlag: (key: keyof SystemFeatureFlags, value: boolean) => Promise<void>;
}

const FeatureContext = createContext<FeatureContextType | undefined>(undefined);

export const FeatureProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [flags, setFlags] = useState<SystemFeatureFlags>(DEFAULT_FEATURE_FLAGS);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // Initialize defaults if document doesn't exist
    initializeFlagsIfMissing();

    const unsubscribe = subscribeToFeatureFlags((newFlags) => {
      setFlags(newFlags);
      setIsLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const setFlag = async (key: keyof SystemFeatureFlags, value: boolean) => {
    await updateFeatureFlag(key, value);
  };

  return (
    <FeatureContext.Provider value={{ flags, isLoading, setFlag }}>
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
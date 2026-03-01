import React from 'react';
import { useFeatures } from '../context/FeatureContext';
import { useAuth } from '../context/AuthContext';
import { UserRole, SystemFeatureFlags } from '../types';

interface FeatureGuardProps {
  feature: keyof SystemFeatureFlags;
  children: React.ReactNode;
  fallback?: React.ReactNode;
  requireAdminBypass?: boolean;
}

/**
 * FeatureGuard protects modules based on Admin-controlled Feature Flags.
 */
const FeatureGuard: React.FC<FeatureGuardProps> = ({ 
  feature, 
  children, 
  fallback = null, 
  requireAdminBypass = true 
}) => {
  const { flags, isLoading } = useFeatures();
  const { user } = useAuth();

  if (isLoading) return null;

  // 1. Admin Bypass Logic
  if (requireAdminBypass && user?.role === UserRole.ADMIN) {
    return <>{children}</>;
  }

  // 2. Global Maintenance Mode Check
  // If maintenance mode is ON, and we aren't bypassing it (handled above),
  // we treat all features as "OFF" except maintenance_mode itself if queried.
  if (flags.maintenance_mode && feature !== 'maintenance_mode') {
    return <>{fallback}</>;
  }

  // 3. Feature Check
  if (flags[feature]) {
    return <>{children}</>;
  }

  // 4. Default Fallback
  return <>{fallback}</>;
};

export default FeatureGuard;
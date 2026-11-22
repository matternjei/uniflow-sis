
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { auth } from '../firebaseConfig';
import { clearLocalAuthToken, getLocalAuthToken, USE_DJANGO_BACKEND } from '../services/api/_shared';
import { User } from '../types';
import { invalidateInstitution } from '../services/api/institutionService';

const SESSION_TIMEOUT_MS = 15 * 60 * 1000;

interface AuthContextType {
  user: User | null;
  login: (user: User) => void;
  logout: () => Promise<void>;
  isAuthenticated: boolean;
  isLoading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastResetRef = useRef(0);
  const userRef = useRef<User | null>(null);
  userRef.current = user;
  useEffect(() => { invalidateInstitution(); }, [user?.id, user?.authUid]);

  const resetIdleTimer = useCallback(() => {
    const now = Date.now();
    if (now - lastResetRef.current < 1000) return;
    lastResetRef.current = now;
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(async () => {
      if (userRef.current) {
        try { await signOut(auth); } catch { /* ignore */ }
        clearLocalAuthToken();
        setUser(null);
        sessionStorage.removeItem('uniflow_active_user');
        sessionStorage.removeItem('uni_role');
      }
    }, SESSION_TIMEOUT_MS);
  }, []);

  useEffect(() => {
    if (!user) return;

    const events: (keyof WindowEventMap)[] = ['mousedown', 'keydown', 'scroll', 'touchstart'];
    events.forEach(e => window.addEventListener(e, resetIdleTimer, { passive: true }));
    resetIdleTimer();

    return () => {
      events.forEach(e => window.removeEventListener(e, resetIdleTimer));
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, [user, resetIdleTimer]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        // Try sessionStorage cache first (fast path)
        const stored = sessionStorage.getItem('uniflow_active_user');
        if (stored) {
          try {
            const parsed: User = JSON.parse(stored);
            // Validate cache belongs to current Firebase user
            if (parsed.authUid === fbUser.uid) {
              setUser(parsed);
              setIsLoading(false);
              return;
            }
          } catch {
            // ignore parse error — fall through to Firestore resolution
          }
        }

        try {
          async function resolveFromFirestore(uid: string, retryOnMiss: boolean): Promise<User | null> {
            const { doc, getDoc } = await import('firebase/firestore');
            const { db } = await import('../firebaseConfig');
            let mapSnap = await getDoc(doc(db, 'user_auth_map', uid));
            if (!mapSnap.exists() && retryOnMiss) {
              await new Promise(r => setTimeout(r, 800));
              mapSnap = await getDoc(doc(db, 'user_auth_map', uid));
            }
            if (!mapSnap.exists()) return null;
            const { userId } = mapSnap.data() as { userId: string; role: string };
            const userSnap = await getDoc(doc(db, 'users', userId));
            if (!userSnap.exists()) return null;
            return { id: userSnap.id, ...userSnap.data(), authUid: uid } as User;
          }

          let profile: User | null = null;
          if (getLocalAuthToken() || USE_DJANGO_BACKEND) {
            try {
              const { getMe } = await import('../services/api');
              profile = await getMe();
            } catch (djangoErr) {
              console.warn('AuthContext: Django getMe() failed:', djangoErr);
              if (USE_DJANGO_BACKEND) throw djangoErr;
            }
            if (!profile && !USE_DJANGO_BACKEND) profile = await resolveFromFirestore(fbUser.uid, false);
          } else {
            profile = await resolveFromFirestore(fbUser.uid, true);
          }

          if (profile) {
            const userData = { ...profile, authUid: fbUser.uid } as User;
            setUser(userData);
            sessionStorage.setItem('uniflow_active_user', JSON.stringify(userData));
          }
        } catch (e) {
          console.error("AuthContext: Failed to resolve user profile:", e);
        }
      } else {
        const localToken = getLocalAuthToken();
        if (localToken) {
          try {
            const { getMe } = await import('../services/api');
            const profile = await getMe();
            const userData = { ...profile, authUid: `local:${profile.id}` } as User;
            setUser(userData);
            sessionStorage.setItem('uniflow_active_user', JSON.stringify(userData));
          } catch (e) {
            console.warn('AuthContext: local Django session could not be restored:', e);
            clearLocalAuthToken();
            setUser(null);
            sessionStorage.removeItem('uniflow_active_user');
            sessionStorage.removeItem('uni_role');
          }
        } else {
          // Signed out
          setUser(null);
          sessionStorage.removeItem('uniflow_active_user');
          sessionStorage.removeItem('uni_role');
        }
      }
      setIsLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const login = useCallback((userData: User) => {
    if (userData) {
      setUser(userData);
      sessionStorage.setItem('uniflow_active_user', JSON.stringify(userData));
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await signOut(auth);
    } catch (e) {
      console.error('AuthContext: Logout error', e);
    } finally {
      clearLocalAuthToken();
      setUser(null);
      sessionStorage.clear();
      localStorage.removeItem('userRole');
    }
  }, []);

  const value = useMemo(() => ({
    user, login, logout, isAuthenticated: !!user, isLoading
  }), [user, login, logout, isLoading]);

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

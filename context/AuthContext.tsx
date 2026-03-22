
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../firebaseConfig';
import { logoutUser } from '../services/firebaseService';
import { User } from '../types';

interface AuthContextType {
  user: User | null;
  login: (user: User) => void;
  logout: () => void;
  isAuthenticated: boolean;
  isLoading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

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

        // Cache miss or stale — resolve profile from Firestore.
        // Retry once after a short delay if user_auth_map is missing,
        // because loginUser() may still be writing it after signIn.
        try {
          let mapSnap = await getDoc(doc(db, "user_auth_map", fbUser.uid));
          if (!mapSnap.exists()) {
            // Race condition: onAuthStateChanged fired before _writeUserAuthMap completed
            await new Promise(r => setTimeout(r, 800));
            mapSnap = await getDoc(doc(db, "user_auth_map", fbUser.uid));
          }
          if (mapSnap.exists()) {
            const { userId } = mapSnap.data() as { userId: string; role: string };
            const userSnap = await getDoc(doc(db, "users", userId));
            if (userSnap.exists()) {
              const profile = { id: userSnap.id, ...userSnap.data(), authUid: fbUser.uid } as User;
              setUser(profile);
              sessionStorage.setItem('uniflow_active_user', JSON.stringify(profile));
            }
          }
        } catch (e) {
          console.error("AuthContext: Failed to resolve user profile:", e);
        }
      } else {
        // Signed out
        setUser(null);
        sessionStorage.removeItem('uniflow_active_user');
        sessionStorage.removeItem('uni_role');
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
    await logoutUser();
    setUser(null);
    sessionStorage.removeItem('uniflow_active_user');
    sessionStorage.removeItem('uni_role');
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

import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { SCHOOL_ASSETS } from '../services/mockData';
import { loginUser } from '../services/firebaseService';
import { isWebAuthnSupported, authenticateWithPasskey } from '../services/webauthnService';
import { useToast } from '../components/Toast';

const Login: React.FC = () => {
  const { login, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const webAuthnSupported = isWebAuthnSupported();

  // Form State
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Passkey State
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const [awaitingPasskeyAuth, setAwaitingPasskeyAuth] = useState(false);

  // Navigate once AuthContext resolves the user after passkey sign-in
  useEffect(() => {
    if (awaitingPasskeyAuth && isAuthenticated) {
      showToast('Welcome back! You have successfully logged in.', 'success');
      navigate('/');
    }
  }, [awaitingPasskeyAuth, isAuthenticated, navigate]);

  const handlePasskeyLogin = async () => {
    setPasskeyLoading(true);
    setError('');
    try {
      await authenticateWithPasskey();
      // signInWithCustomToken completed; wait for onAuthStateChanged to resolve the UniFlow profile
      setAwaitingPasskeyAuth(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Passkey sign-in failed. Try your password instead.');
      setPasskeyLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
        const user = await loginUser(identifier.trim(), password.trim());
        login(user);
        const firstName = user.name?.split(' ').find(w => !['Dr.', 'Prof.', 'Mr.', 'Mrs.', 'Ms.'].includes(w)) || user.name;
        showToast(`Welcome back, ${firstName}! You have successfully logged in.`, 'success');
        navigate('/');
    } catch (err: unknown) {
        console.error("Login error:", err);
        setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
        setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-xl p-8 border border-slate-100 dark:border-slate-800">
        <div className="text-center mb-8">
          <div className="w-24 h-24 bg-white rounded-full flex items-center justify-center mx-auto mb-4 shadow-lg p-2 border border-slate-100 dark:border-slate-700">
             <img
               src={SCHOOL_ASSETS.logoUrl}
               onError={(e) => { e.currentTarget.src = SCHOOL_ASSETS.logoFallback }}
               alt="School Logo"
               className="w-full h-full object-contain"
             />
          </div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">{SCHOOL_ASSETS.name}</h1>
          <p className="text-sm font-medium text-brand-600 mt-1 mb-2">{SCHOOL_ASSETS.schoolName}</p>

          <p className="text-xs text-slate-400 mt-2">Student Information System</p>
        </div>

        {error && (
            <div className="mb-4 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg flex items-start gap-3 text-sm text-red-600 dark:text-red-400">
                <i className="fa-solid fa-circle-exclamation mt-0.5"></i>
                <div className="flex-1">
                    <p className="font-bold">Login Failed</p>
                    <p className="text-xs mt-1 leading-relaxed">{error}</p>
                </div>
            </div>
        )}

        <form onSubmit={handleLogin} className="space-y-5">
            <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    User ID or Email
                </label>
                <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                        <i className="fa-solid fa-user"></i>
                    </span>
                    <input
                        type="text"
                        required
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="Index Number / Staff ID"
                        className="w-full pl-10 pr-4 py-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500 transition-all"
                    />
                </div>
            </div>

            <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Password
                </label>
                <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                        <i className="fa-solid fa-lock"></i>
                    </span>
                    <input
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full pl-10 pr-4 py-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500 transition-all"
                    />
                </div>
            </div>

            <button
                type="submit"
                disabled={loading}
                className="w-full py-3 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-bold shadow-lg shadow-brand-500/30 transition-all flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
            >
                {loading ? <i className="fa-solid fa-circle-notch fa-spin"></i> : <i className="fa-solid fa-right-to-bracket"></i>}
                {loading ? 'Signing In...' : 'Sign In'}
            </button>
        </form>

        {webAuthnSupported && (
          <div className="mt-5">
            <div className="relative flex items-center gap-3">
              <div className="flex-1 border-t border-slate-200 dark:border-slate-700"></div>
              <span className="text-xs text-slate-400 font-medium">or</span>
              <div className="flex-1 border-t border-slate-200 dark:border-slate-700"></div>
            </div>
            <button
              type="button"
              onClick={handlePasskeyLogin}
              disabled={passkeyLoading || awaitingPasskeyAuth}
              className="mt-4 w-full py-3 bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white rounded-lg font-bold transition-all flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
            >
              {passkeyLoading || awaitingPasskeyAuth
                ? <><i className="fa-solid fa-circle-notch fa-spin"></i> Verifying…</>
                : <><i className="fa-solid fa-fingerprint"></i> Sign in with Passkey</>
              }
            </button>
          </div>
        )}

        <div className="mt-6 pt-6 border-t border-slate-100 dark:border-slate-800 text-center">
           <p className="text-[10px] text-slate-400">&copy; {new Date().getFullYear()} {SCHOOL_ASSETS.schoolName}</p>
        </div>
      </div>
    </div>
  );
};

export default Login;

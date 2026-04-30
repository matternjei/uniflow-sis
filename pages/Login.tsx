import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate, Link } from 'react-router-dom';
import { SCHOOL_ASSETS } from '../services/mockData';
import { loginUser } from '../services/dataService';
import { isWebAuthnSupported, authenticateWithPasskey } from '../services/webauthnService';
import { useToast } from '../components/Toast';
import { loginSchema, validate } from '../services/validation';

/* ── Inline SVG Illustrations ─────────────────────────────────────────────── */

const NurseIllustration = () => (
  <svg viewBox="0 0 280 320" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-56 h-64 login-float">
    {/* Nurse body */}
    <ellipse cx="140" cy="305" rx="50" ry="8" fill="rgba(255,255,255,0.1)" />
    {/* Legs */}
    <rect x="122" y="230" width="14" height="60" rx="7" fill="#F5D0A9" />
    <rect x="146" y="225" width="14" height="65" rx="7" fill="#F5D0A9" />
    {/* Shoes */}
    <ellipse cx="129" cy="292" rx="12" ry="6" fill="#334155" />
    <ellipse cx="153" cy="292" rx="12" ry="6" fill="#334155" />
    {/* Scrub pants */}
    <path d="M115 195 L120 240 H140 L140 195 Z" fill="#0284c7" />
    <path d="M140 195 L140 235 H162 L167 195 Z" fill="#0369a1" />
    {/* Scrub top */}
    <path d="M108 130 Q110 200 115 195 H167 Q172 200 174 130 Q170 115 140 110 Q112 115 108 130Z" fill="#0ea5e9" />
    <path d="M108 130 Q105 160 110 175 L130 170 L130 130 Z" fill="#38bdf8" opacity="0.5" />
    {/* Pocket */}
    <rect x="145" y="145" width="16" height="14" rx="2" fill="#0284c7" />
    <rect x="148" y="148" width="3" height="6" rx="1" fill="#38bdf8" />
    {/* Neck */}
    <rect x="133" y="100" width="16" height="15" rx="4" fill="#F5D0A9" />
    {/* Head */}
    <circle cx="141" cy="85" r="28" fill="#F5D0A9" />
    {/* Hair */}
    <path d="M113 78 Q113 50 141 48 Q169 50 169 78 Q165 65 141 63 Q117 65 113 78Z" fill="#1e293b" />
    {/* Nurse cap */}
    <path d="M122 58 L141 45 L160 58 L155 62 L141 52 L127 62 Z" fill="white" />
    <rect x="137" y="45" width="8" height="6" rx="1" fill="#ef4444" />
    {/* Face */}
    <circle cx="132" cy="82" r="2.5" fill="#1e293b" />
    <circle cx="152" cy="82" r="2.5" fill="#1e293b" />
    <path d="M136 93 Q141 98 147 93" stroke="#1e293b" strokeWidth="1.5" fill="none" strokeLinecap="round" />
    {/* Stethoscope */}
    <path d="M130 120 Q115 130 118 155 Q120 170 130 168" stroke="#64748b" strokeWidth="2.5" fill="none" />
    <circle cx="130" cy="168" r="5" fill="#64748b" />
    <circle cx="130" cy="168" r="3" fill="#94a3b8" />
    {/* Clipboard in hand */}
    <g transform="translate(170, 140) rotate(15)">
      <rect x="0" y="0" width="30" height="40" rx="3" fill="#fbbf24" />
      <rect x="3" y="8" width="24" height="28" rx="2" fill="white" />
      <rect x="8" y="0" width="14" height="6" rx="2" fill="#d97706" />
      <line x1="7" y1="15" x2="23" y2="15" stroke="#cbd5e1" strokeWidth="1.5" />
      <line x1="7" y1="20" x2="23" y2="20" stroke="#cbd5e1" strokeWidth="1.5" />
      <line x1="7" y1="25" x2="18" y2="25" stroke="#cbd5e1" strokeWidth="1.5" />
      <rect x="18" y="28" width="6" height="6" rx="1" stroke="#0ea5e9" strokeWidth="1.5" fill="none" />
      <path d="M19 31 L20.5 33 L23 29" stroke="#0ea5e9" strokeWidth="1.2" fill="none" />
    </g>
    {/* Arm reaching to clipboard */}
    <path d="M174 135 Q185 140 183 155" stroke="#F5D0A9" strokeWidth="12" fill="none" strokeLinecap="round" />
    {/* Left arm */}
    <path d="M108 135 Q95 155 100 170" stroke="#0ea5e9" strokeWidth="12" fill="none" strokeLinecap="round" />
    <circle cx="100" cy="172" r="6" fill="#F5D0A9" />
  </svg>
);

const FloatingElements = () => (
  <>
    {/* Floating pill capsule */}
    <div className="absolute top-16 right-12 login-float-2" style={{ animationDelay: '1s' }}>
      <svg viewBox="0 0 40 20" className="w-12 h-6 opacity-30">
        <rect x="0" y="0" width="40" height="20" rx="10" fill="white" />
        <rect x="20" y="0" width="20" height="20" rx="10" fill="#fbbf24" />
      </svg>
    </div>
    {/* Floating heart/pulse */}
    <div className="absolute bottom-32 left-8 login-float" style={{ animationDelay: '2s' }}>
      <svg viewBox="0 0 40 36" className="w-8 h-8 opacity-20">
        <path d="M20 35 L3 18 Q-2 10 5 5 Q12 0 20 10 Q28 0 35 5 Q42 10 37 18 Z" fill="white" />
      </svg>
    </div>
    {/* Floating plus sign */}
    <div className="absolute top-1/3 left-10 login-float-2" style={{ animationDelay: '0.5s' }}>
      <div className="w-6 h-6 flex items-center justify-center text-white/20 text-2xl font-light">+</div>
    </div>
    {/* Floating circle */}
    <div className="absolute bottom-20 right-20 login-float" style={{ animationDelay: '3s' }}>
      <div className="w-4 h-4 rounded-full border-2 border-white/15"></div>
    </div>
    {/* DNA helix dots */}
    <div className="absolute top-2/3 right-8 login-float-2" style={{ animationDelay: '1.5s' }}>
      <svg viewBox="0 0 20 40" className="w-5 h-10 opacity-15">
        <circle cx="4" cy="5" r="3" fill="white" />
        <circle cx="16" cy="15" r="3" fill="white" />
        <circle cx="4" cy="25" r="3" fill="white" />
        <circle cx="16" cy="35" r="3" fill="white" />
        <line x1="4" y1="5" x2="16" y2="15" stroke="white" strokeWidth="1" />
        <line x1="16" y1="15" x2="4" y2="25" stroke="white" strokeWidth="1" />
        <line x1="4" y1="25" x2="16" y2="35" stroke="white" strokeWidth="1" />
      </svg>
    </div>
  </>
);

/* ── Component ────────────────────────────────────────────────────────────── */

const Login: React.FC = () => {
  const { login, logout, isAuthenticated, isLoading: authLoading } = useAuth();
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
  }, [awaitingPasskeyAuth, isAuthenticated, navigate, showToast]);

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
    if (authLoading) return;

    const v = validate(loginSchema, { identifier, password });
    if (!v.success) { setError((v as { success: false; error: string }).error); return; }

    setLoading(true);

    try {
        if (isAuthenticated) {
          await logout();
        }
        const user = await loginUser(v.data.identifier, v.data.password);
        login(user);
        const firstName = user.name?.split(' ').find(w => !['Dr.', 'Prof.', 'Mr.', 'Mrs.', 'Ms.'].includes(w)) || user.name;
        showToast(`Welcome back, ${firstName}! You have successfully logged in.`, 'success');
        navigate('/', { replace: true });
    } catch (err: unknown) {
        console.error("Login error:", err);
        setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
        setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 overflow-hidden">

      {/* ── Brand Panel (desktop) ──────────────────────────────────────────── */}
      <div className="hidden lg:flex lg:w-1/2 relative overflow-hidden bg-gradient-to-br from-brand-700 via-brand-600 to-brand-900 login-gradient flex-col items-center justify-center p-12 text-white">

        {/* Animated background blobs */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute -top-20 -left-20 w-80 h-80 bg-brand-500/20 login-blob" />
          <div className="absolute -bottom-32 -right-16 w-96 h-96 bg-white/5 login-blob" style={{ animationDelay: '4s' }} />
          <div className="absolute top-1/2 left-1/4 w-48 h-48 bg-brand-400/10 rounded-full blur-2xl" style={{ animation: 'loginPulseRing 4s ease-in-out infinite' }} />
        </div>

        <FloatingElements />

        <div className="relative z-10 flex flex-col items-center text-center max-w-md">
          {/* Logo with pulse ring */}
          <div className="relative mb-8 login-stagger-1">
            <div className="absolute inset-0 w-28 h-28 bg-white/10 rounded-2xl" style={{ animation: 'loginPulseRing 3s ease-in-out infinite' }} />
            <div className="w-28 h-28 bg-white/15 backdrop-blur-sm rounded-2xl flex items-center justify-center border border-white/20 shadow-2xl relative">
              <img
                src={SCHOOL_ASSETS.logoUrl}
                onError={(e) => { e.currentTarget.src = SCHOOL_ASSETS.logoFallback }}
                alt="School Logo"
                className="w-20 h-20 object-contain"
              />
            </div>
          </div>

          <h1 className="text-3xl font-bold mb-2 login-stagger-2">{SCHOOL_ASSETS.name}</h1>
          <p className="text-brand-100 font-medium mb-6 login-stagger-2">{SCHOOL_ASSETS.schoolName}</p>

          {/* Nurse illustration */}
          <div className="login-stagger-3 mb-8">
            <NurseIllustration />
          </div>

          {/* Feature pills */}
          <div className="flex flex-wrap gap-2 justify-center login-stagger-4">
            {[
              { icon: 'fa-solid fa-graduation-cap', text: 'Academics' },
              { icon: 'fa-solid fa-chart-line', text: 'Analytics' },
              { icon: 'fa-solid fa-credit-card', text: 'Payments' },
              { icon: 'fa-solid fa-hospital', text: 'Clinical' },
            ].map((f) => (
              <div key={f.text} className="flex items-center gap-2 px-3 py-1.5 bg-white/10 backdrop-blur-sm rounded-full border border-white/10 text-xs font-medium text-brand-100 transition-all hover:bg-white/20 hover:scale-105">
                <i className={`${f.icon} text-[10px]`} />
                <span>{f.text}</span>
              </div>
            ))}
          </div>
        </div>

        <p className="absolute bottom-6 text-xs text-brand-200/60 login-stagger-6">
          &copy; {new Date().getFullYear()} {SCHOOL_ASSETS.schoolName}
        </p>
      </div>

      {/* ── Form Panel ─────────────────────────────────────────────────────── */}
      <div className="flex-1 flex items-center justify-center p-4 sm:p-8 relative">

        {/* Decorative background for form panel */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute -top-32 -right-32 w-64 h-64 bg-brand-100/30 dark:bg-brand-900/10 rounded-full blur-3xl" />
          <div className="absolute -bottom-24 -left-24 w-56 h-56 bg-brand-50/50 dark:bg-brand-900/5 rounded-full blur-3xl" />
        </div>

        <div className="w-full max-w-md relative z-10">
          {/* Mobile-only logo with animation */}
          <div className="text-center mb-8 lg:hidden login-stagger-1">
            <div className="w-20 h-20 bg-white dark:bg-slate-800 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-xl shadow-brand-500/10 p-2 border border-slate-100 dark:border-slate-700">
              <img
                src={SCHOOL_ASSETS.logoUrl}
                onError={(e) => { e.currentTarget.src = SCHOOL_ASSETS.logoFallback }}
                alt="School Logo"
                className="w-full h-full object-contain"
              />
            </div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">{SCHOOL_ASSETS.name}</h1>
            <p className="text-xs text-brand-600 font-medium mt-1">{SCHOOL_ASSETS.schoolName}</p>
          </div>

          {/* Desktop heading */}
          <div className="hidden lg:block mb-8 login-stagger-1">
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Welcome back</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Sign in to your account to continue</p>
          </div>

          {/* Error alert with animation */}
          {error && (
            <div className="mb-5 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl flex items-start gap-3 text-sm text-red-600 dark:text-red-400 animate-slide-up">
              <div className="w-8 h-8 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center flex-shrink-0 mt-0.5">
                <i className="fa-solid fa-circle-exclamation text-xs"></i>
              </div>
              <div className="flex-1">
                <p className="font-bold">Login Failed</p>
                <p className="text-xs mt-1 leading-relaxed">{error}</p>
              </div>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleLogin} className="space-y-5">
            <div className="login-stagger-2">
              <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                User ID or Email
              </label>
              <div className="relative login-input-focus rounded-xl">
                <span className="absolute inset-y-0 left-0 flex items-center pl-4 text-slate-400 pointer-events-none">
                  <i className="fa-solid fa-user text-sm"></i>
                </span>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Index Number / Staff ID"
                  className="w-full pl-11 pr-4 py-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent transition-all text-sm"
                />
              </div>
            </div>

            <div className="login-stagger-3">
              <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                Password
              </label>
              <div className="relative login-input-focus rounded-xl">
                <span className="absolute inset-y-0 left-0 flex items-center pl-4 text-slate-400 pointer-events-none">
                  <i className="fa-solid fa-lock text-sm"></i>
                </span>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full pl-11 pr-4 py-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent transition-all text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end login-stagger-3">
              <Link to="/forgot-password" className="text-xs text-brand-600 hover:text-brand-700 dark:text-brand-400 font-medium transition-colors">
                Forgot Password?
              </Link>
            </div>

            <div className="login-stagger-4 pt-1">
              <button
                type="submit"
                disabled={loading || authLoading}
                className="group w-full py-3.5 bg-brand-600 hover:bg-brand-700 active:bg-brand-800 text-white rounded-xl font-bold shadow-lg shadow-brand-500/25 hover:shadow-xl hover:shadow-brand-500/30 transition-all duration-300 flex items-center justify-center gap-2.5 disabled:opacity-70 disabled:cursor-not-allowed disabled:hover:shadow-lg transform hover:-translate-y-0.5 active:translate-y-0"
              >
                {authLoading ? (
                  <><i className="fa-solid fa-circle-notch fa-spin"></i> Preparing Session...</>
                ) : loading ? (
                  <><i className="fa-solid fa-circle-notch fa-spin"></i> Signing In...</>
                ) : (
                  <><i className="fa-solid fa-right-to-bracket transition-transform group-hover:translate-x-0.5"></i> Sign In</>
                )}
              </button>
            </div>
          </form>

          {/* Passkey divider + button */}
          {webAuthnSupported && (
            <div className="mt-6 login-stagger-5">
              <div className="relative flex items-center gap-3 my-5">
                <div className="flex-1 border-t border-slate-200 dark:border-slate-700"></div>
                <span className="text-xs text-slate-400 font-medium px-2 bg-slate-50 dark:bg-slate-950">or continue with</span>
                <div className="flex-1 border-t border-slate-200 dark:border-slate-700"></div>
              </div>
              <button
                type="button"
                onClick={handlePasskeyLogin}
                disabled={passkeyLoading || awaitingPasskeyAuth}
                className="w-full py-3.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-white rounded-xl font-bold transition-all duration-300 flex items-center justify-center gap-2.5 disabled:opacity-70 disabled:cursor-not-allowed border border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 shadow-sm hover:shadow transform hover:-translate-y-0.5 active:translate-y-0"
              >
                {passkeyLoading || awaitingPasskeyAuth
                  ? <><i className="fa-solid fa-circle-notch fa-spin"></i> Verifying...</>
                  : <><i className="fa-solid fa-fingerprint text-brand-500"></i> Sign in with Passkey</>
                }
              </button>
            </div>
          )}

          {/* Footer */}
          <div className="mt-8 pt-6 border-t border-slate-100 dark:border-slate-800 text-center login-stagger-6">
            <p className="text-[11px] text-slate-400 flex items-center justify-center gap-1.5">
              <i className="fa-solid fa-shield-halved text-brand-500/50 text-[9px]"></i>
              Secured with App Check &amp; WebAuthn
            </p>
            <p className="text-[10px] text-slate-300 dark:text-slate-600 mt-2">&copy; {new Date().getFullYear()} {SCHOOL_ASSETS.schoolName}</p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Login;

import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { getFunctions, httpsCallableFromURL } from 'firebase/functions';
import { functionUrls } from '../firebaseConfig';
import { SCHOOL_ASSETS } from '../services/schoolBranding';

const ForgotPassword: React.FC = () => {
  const [identifier, setIdentifier] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const fnUrl = functionUrls.sendPasswordReset;
      if (!fnUrl) {
        throw new Error('Password reset service is not configured.');
      }
      const fns = getFunctions();
      const resetFn = httpsCallableFromURL<
        { identifier: string },
        { status: string; message: string }
      >(fns, fnUrl);
      await resetFn({ identifier: identifier.trim() });
      setSubmitted(true);
    } catch (err: unknown) {
      console.error('Password reset request failed:', err);
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main id="main-content" className="min-h-screen flex items-center justify-center bg-[#e0f2f1] dark:bg-slate-950 p-4 sm:p-6">
      <div className="w-full max-w-md relative z-10 bg-white/95 dark:bg-slate-900 rounded-[28px] border border-[#bec9c5]/70 dark:border-slate-700 shadow-soft-lg p-6 sm:p-8">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="w-16 h-16 bg-white dark:bg-slate-800 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-soft p-2 border border-[#bec9c5]/70 dark:border-slate-700">
            <img
              src={SCHOOL_ASSETS.logoUrl}
              onError={(e) => { e.currentTarget.src = SCHOOL_ASSETS.logoFallback; }}
              alt="School Logo"
              className="w-full h-full object-contain"
            />
          </div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Reset password</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {submitted
              ? 'Check your email for instructions.'
              : 'Enter your user ID or email to receive a reset link.'}
          </p>
        </div>

        {submitted ? (
          /* Success State */
          <div className="bg-[#f1f8f7] dark:bg-slate-800 rounded-[24px] p-6 border border-[#bec9c5]/70 dark:border-slate-700 text-center space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 flex items-center justify-center mx-auto">
              <i className="fa-solid fa-envelope-circle-check text-2xl"></i>
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Email sent</h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              If an account with that identifier exists, a password reset link has been sent to the associated email address. Please check your inbox and spam folder.
            </p>
            <div className="pt-4 space-y-3">
              <button
                onClick={() => { setSubmitted(false); setIdentifier(''); }}
                className="w-full py-3 bg-white dark:bg-slate-700 hover:bg-brand-50 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 rounded-xl font-medium transition-all text-sm border border-[#bec9c5]/70 dark:border-slate-600"
              >
                Try a Different Identifier
              </button>
              <Link
                to="/login"
                className="block w-full py-3 bg-brand-600 hover:bg-brand-700 text-white rounded-xl font-bold shadow-soft transition-all text-sm text-center"
              >
                <i className="fa-solid fa-arrow-left mr-2"></i>Back to Login
              </Link>
            </div>
          </div>
        ) : (
          /* Form State */
          <div className="bg-[#f1f8f7] dark:bg-slate-800 rounded-[24px] p-6 border border-[#bec9c5]/70 dark:border-slate-700">
            {error && (
              <div className="mb-5 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl flex items-start gap-3 text-sm text-red-600 dark:text-red-400">
                <i className="fa-solid fa-circle-exclamation mt-0.5"></i>
                <p>{error}</p>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label htmlFor="reset-identifier" className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  User ID or Email
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-4 text-slate-400 pointer-events-none">
                    <i className="fa-solid fa-user text-sm"></i>
                  </span>
                  <input
                    id="reset-identifier"
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="Index Number / Staff ID / Email"
                    className="w-full pl-11 pr-4 py-3.5 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-600/20 focus:border-brand-600 transition-all text-sm"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading || !identifier.trim()}
                className="w-full py-3.5 bg-brand-600 hover:bg-brand-700 active:bg-brand-800 text-white rounded-xl font-bold shadow-soft transition-all duration-200 flex items-center justify-center gap-2.5 disabled:opacity-70 disabled:cursor-not-allowed text-sm"
              >
                {loading ? (
                  <><i className="fa-solid fa-circle-notch fa-spin"></i> Sending...</>
                ) : (
                  <><i className="fa-solid fa-paper-plane"></i> Send Reset Link</>
                )}
              </button>
            </form>

            <div className="mt-6 pt-4 border-t border-[#bec9c5]/60 dark:border-slate-700 text-center">
              <Link to="/login" className="text-sm text-brand-600 hover:text-brand-700 font-medium transition-colors">
                <i className="fa-solid fa-arrow-left mr-1.5"></i>Back to Login
              </Link>
            </div>
          </div>
        )}
      </div>
    </main>
  );
};

export default ForgotPassword;

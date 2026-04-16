import React, { useState, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { updateUserPassword } from '../services/dataService';
import { useToast } from './Toast';

const getPasswordStrength = (pw: string): { score: number; label: string; color: string; bg: string } => {
  if (!pw) return { score: 0, label: '', color: '', bg: 'bg-slate-100 dark:bg-slate-700' };
  let score = 0;
  if (pw.length >= 6) score++;
  if (pw.length >= 10) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  if (score <= 1) return { score, label: 'Very Weak', color: 'text-red-500', bg: 'bg-red-500' };
  if (score === 2) return { score, label: 'Weak', color: 'text-orange-500', bg: 'bg-orange-500' };
  if (score === 3) return { score, label: 'Fair', color: 'text-amber-500', bg: 'bg-amber-500' };
  if (score === 4) return { score, label: 'Good', color: 'text-lime-600', bg: 'bg-lime-500' };
  return { score, label: 'Strong', color: 'text-emerald-600', bg: 'bg-emerald-500' };
};

const ForcePasswordChange: React.FC = () => {
  const { user, login } = useAuth();
  const { showToast } = useToast();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const strength = useMemo(() => getPasswordStrength(newPassword), [newPassword]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!user) return;

    if (newPassword.length < 6) {
      setError("Password must be at least 6 characters long.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      await updateUserPassword(user.id, newPassword);
      
      // Update local session immediately to bypass the gate — never store password in session
      const { password: _pw, ...safeUser } = user;
      login({ ...safeUser, mustChangePassword: false });
      
      showToast("Password changed successfully! Welcome to UniFlow.", 'success');
    } catch (err: unknown) {
      console.error("Change Password Error:", err);
      setError("Failed to update password. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white dark:bg-slate-900 rounded-2xl shadow-xl p-8 border border-slate-100 dark:border-slate-800 animate-zoom-in">
        <div className="text-center mb-6">
          <div className="w-16 h-16 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center mx-auto mb-4 text-2xl">
            <i className="fa-solid fa-lock-open"></i>
          </div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Security Update Required</h2>
          <p className="text-slate-500 mt-2 text-sm">
            For your security, you must update your default password before accessing the system.
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 text-sm rounded-lg flex items-center gap-2">
            <i className="fa-solid fa-circle-exclamation"></i>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase mb-1">New Password</label>
            <input 
              type="password" 
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-4 py-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              placeholder="Enter new password"
            />
            {/* Strength meter */}
            {newPassword.length > 0 && (
              <div className="mt-2">
                <div className="flex gap-1 mb-1">
                  {[1,2,3,4,5].map(i => (
                    <div
                      key={i}
                      className={`h-1 flex-1 rounded-full transition-all duration-300 ${i <= strength.score ? strength.bg : 'bg-slate-200 dark:bg-slate-700'}`}
                    />
                  ))}
                </div>
                <p className={`text-[11px] font-semibold ${strength.color}`}>{strength.label}</p>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Confirm Password</label>
            <input 
              type="password" 
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-4 py-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              placeholder="Re-enter new password"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-bold shadow-lg shadow-brand-500/30 transition-all flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed mt-2"
          >
            {loading ? <i className="fa-solid fa-circle-notch fa-spin"></i> : <i className="fa-solid fa-check-circle"></i>}
            Update Password & Login
          </button>
        </form>
      </div>
    </div>
  );
};

export default ForcePasswordChange;
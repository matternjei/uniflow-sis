import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Student, UserRole } from '../types';

interface Action {
  icon: string;
  label: string;
  to: string;
  color: string;
}

const roleActions: Record<string, Action[]> = {
  [UserRole.STUDENT]: [
    { icon: 'fa-solid fa-book-open', label: 'Register Courses', to: '/course-registration', color: 'bg-brand-600' },
    { icon: 'fa-solid fa-chart-bar', label: 'View Results', to: '/results', color: 'bg-emerald-600' },
    { icon: 'fa-solid fa-file-invoice-dollar', label: 'Fee Payment', to: '/payments', color: 'bg-amber-600' },
  ],
  [UserRole.TUTOR]: [
    { icon: 'fa-solid fa-pen-to-square', label: 'Enter Results', to: '/results-entry', color: 'bg-brand-600' },
    { icon: 'fa-solid fa-calendar-check', label: 'Attendance', to: '/attendance', color: 'bg-emerald-600' },
  ],
  [UserRole.HOD]: [
    { icon: 'fa-solid fa-check-double', label: 'Approvals', to: '/approvals', color: 'bg-brand-600' },
    { icon: 'fa-solid fa-address-book', label: 'Students', to: '/student-directory', color: 'bg-emerald-600' },
  ],
  [UserRole.ADMIN]: [
    { icon: 'fa-solid fa-check-double', label: 'Approvals', to: '/approvals', color: 'bg-brand-600' },
    { icon: 'fa-solid fa-address-book', label: 'Students', to: '/student-directory', color: 'bg-emerald-600' },
    { icon: 'fa-solid fa-screwdriver-wrench', label: 'Setup', to: '/academic-setup', color: 'bg-slate-600' },
  ],
};

const FloatingActionButton: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);

  if (!user) return null;
  const isAlumni = user.role === UserRole.STUDENT && (user as Student).status === 'Alumni';
  if (isAlumni) return null;
  if (location.pathname.startsWith('/course-manager')) return null;
  const actions = roleActions[user.role] ?? [];
  if (actions.length === 0) return null;

  return (
    <div
      className="fixed bottom-20 right-4 z-40 lg:hidden flex flex-col items-end gap-2 print:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      {/* Action items */}
      {open && (
        <div className="flex flex-col items-end gap-2 mb-1">
          {actions.map((action) => (
            <button
              key={action.to}
              onClick={() => { setOpen(false); navigate(action.to); }}
              className={`flex items-center gap-2 px-3 py-2 rounded-full ${action.color} text-white text-xs font-semibold shadow-lg animate-slide-up`}
            >
              <span>{action.label}</span>
              <i className={`${action.icon} text-sm`} />
            </button>
          ))}
        </div>
      )}

      {/* Main FAB */}
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? 'Close quick actions' : 'Quick actions'}
        aria-expanded={open}
        className={`w-14 h-14 rounded-full shadow-xl flex items-center justify-center transition-all duration-300 ${
          open
            ? 'bg-slate-700 rotate-45'
            : 'bg-brand-600 hover:bg-brand-700'
        }`}
      >
        <i className={`fa-solid fa-plus text-white text-xl transition-transform duration-300`} />
      </button>

      {/* Backdrop */}
      {open && (
        <div
          className="fixed inset-0 z-[-1]"
          onClick={() => setOpen(false)}
          aria-hidden="true"
        />
      )}
    </div>
  );
};

export default FloatingActionButton;

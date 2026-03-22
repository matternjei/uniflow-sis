import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types';

interface NavItem {
  to: string;
  icon: string;
  label: string;
}

const studentNav: NavItem[] = [
  { to: '/', icon: 'fa-solid fa-gauge-high', label: 'Home' },
  { to: '/courses', icon: 'fa-solid fa-book-open', label: 'Courses' },
  { to: '/results', icon: 'fa-solid fa-chart-bar', label: 'Results' },
  { to: '/payments', icon: 'fa-solid fa-credit-card', label: 'Payments' },
  { to: '/profile', icon: 'fa-solid fa-user-gear', label: 'Profile' },
];

const tutorNav: NavItem[] = [
  { to: '/', icon: 'fa-solid fa-gauge-high', label: 'Home' },
  { to: '/courses', icon: 'fa-solid fa-chalkboard-user', label: 'Courses' },
  { to: '/results-entry', icon: 'fa-solid fa-pen-to-square', label: 'Results' },
  { to: '/attendance', icon: 'fa-solid fa-clipboard-user', label: 'Attend.' },
  { to: '/profile', icon: 'fa-solid fa-user-gear', label: 'Profile' },
];

const adminNav: NavItem[] = [
  { to: '/', icon: 'fa-solid fa-gauge-high', label: 'Home' },
  { to: '/student-directory', icon: 'fa-solid fa-address-book', label: 'Students' },
  { to: '/approvals', icon: 'fa-solid fa-check-double', label: 'Approvals' },
  { to: '/announcements', icon: 'fa-solid fa-bullhorn', label: 'Notices' },
  { to: '/profile', icon: 'fa-solid fa-user-gear', label: 'Profile' },
];

const MobileBottomNav: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();

  if (!user) return null;

  let navItems: NavItem[];
  switch (user.role) {
    case UserRole.STUDENT:
      navItems = studentNav;
      break;
    case UserRole.TUTOR:
      navItems = tutorNav;
      break;
    default:
      navItems = adminNav;
  }

  const isActive = (path: string) => {
    if (path === '/') return location.pathname === '/';
    return location.pathname.startsWith(path);
  };

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 lg:hidden bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 print:hidden">
      <div className="flex items-center justify-around h-16">
        {navItems.map((item) => {
          const active = isActive(item.to);
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`flex flex-col items-center justify-center flex-1 h-full gap-0.5 transition-colors ${
                active
                  ? 'text-brand-600 dark:text-brand-400'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              <i className={`${item.icon} text-lg`} />
              <span className="text-[10px] font-medium">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};

export default MobileBottomNav;

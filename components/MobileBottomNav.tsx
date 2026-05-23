import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Student, UserRole } from '../types';

interface NavItem {
  to: string;
  icon: string;
  label: string;
}

const studentNav: NavItem[] = [
  { to: '/', icon: 'fa-solid fa-gauge-high', label: 'Home' },
  { to: '/courses', icon: 'fa-solid fa-book-open', label: 'Courses' },
  { to: '/results', icon: 'fa-solid fa-chart-bar', label: 'Results' },
  { to: '/profile', icon: 'fa-solid fa-user-gear', label: 'Profile' },
];

const alumniNav: NavItem[] = [
  { to: '/alumni', icon: 'fa-solid fa-user-graduate', label: 'Home' },
  { to: '/requests', icon: 'fa-solid fa-file-signature', label: 'Requests' },
  { to: '/profile', icon: 'fa-solid fa-user-gear', label: 'Profile' },
];

const tutorNav: NavItem[] = [
  { to: '/', icon: 'fa-solid fa-gauge-high', label: 'Home' },
  { to: '/courses', icon: 'fa-solid fa-chalkboard-user', label: 'Courses' },
  { to: '/results-entry', icon: 'fa-solid fa-pen-to-square', label: 'Results' },
  { to: '/profile', icon: 'fa-solid fa-user-gear', label: 'Profile' },
];

const adminNav: NavItem[] = [
  { to: '/', icon: 'fa-solid fa-gauge-high', label: 'Home' },
  { to: '/student-directory', icon: 'fa-solid fa-address-book', label: 'Students' },
  { to: '/approvals', icon: 'fa-solid fa-check-double', label: 'Approvals' },
  { to: '/profile', icon: 'fa-solid fa-user-gear', label: 'Profile' },
];

const MobileBottomNav: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();

  if (!user) return null;

  const isAlumni = user.role === UserRole.STUDENT && (user as Student).status === 'Alumni';
  let navItems: NavItem[];
  if (isAlumni) {
    navItems = alumniNav;
  } else {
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
  }

  const isActive = (path: string) => {
    if (path === '/') return location.pathname === '/';
    return location.pathname.startsWith(path);
  };

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-40 lg:hidden bg-white/95 dark:bg-slate-900/90 backdrop-blur-md border-t border-[#bec9c5]/70 dark:border-slate-800 shadow-[0_-16px_30px_-26px_rgba(0,77,64,0.45)] print:hidden"
      style={{ touchAction: 'manipulation', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <div className="flex items-center justify-around h-16">
        {navItems.map((item) => {
          const active = isActive(item.to);
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`flex flex-col items-center justify-center flex-1 h-full gap-0.5 transition-colors ${
                active
                  ? 'text-brand-800 dark:text-brand-300'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              <span className={`flex h-8 w-8 items-center justify-center rounded-2xl ${active ? 'bg-brand-50 dark:bg-brand-900/30' : ''}`}>
                <i className={`${item.icon} text-lg`} />
              </span>
              <span className="text-[10px] font-medium">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};

export default MobileBottomNav;

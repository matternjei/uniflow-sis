
import React, { useState, useRef, useEffect } from 'react';
import { AppNotification, NotificationType } from '../types';
import {
  subscribeToUserNotifications,
  markNotificationRead,
  markAllNotificationsRead
} from '../services/dataService';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';

interface TopBarProps {
  onMenuClick: () => void;
  isDark: boolean;
  toggleTheme: () => void;
  compact?: boolean;
}

const TopBar: React.FC<TopBarProps> = ({ onMenuClick, isDark, toggleTheme, compact = false }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Subscribe to real Firestore notifications for the logged-in user
  useEffect(() => {
    if (!user?.id) return;
    const unsub = subscribeToUserNotifications(user.id, setNotifications);
    return () => unsub();
  }, [user?.id]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const unreadCount = notifications.filter(n => !n.isRead).length;

  const handleOpenDropdown = () => {
    setShowNotifications(!showNotifications);
  };

  const handleClickNotification = async (n: AppNotification) => {
    if (!n.isRead) {
      await markNotificationRead(n.id);
    }
    setShowNotifications(false);
    if (n.linkTo) navigate(n.linkTo);
  };

  const handleMarkAllRead = async () => {
    const hasUnread = notifications.some(n => !n.isRead);
    if (hasUnread && user?.id) {
      await markAllNotificationsRead(user.id);
    }
  };

  const getIcon = (type: NotificationType) => {
    switch (type) {
      case 'RESULT':       return 'fa-chart-bar text-blue-500';
      case 'ANNOUNCEMENT': return 'fa-bullhorn text-amber-500';
      case 'POSTING':      return 'fa-hospital text-emerald-500';
      case 'SYSTEM':       return 'fa-gear text-slate-500';
      default:             return 'fa-circle-info text-slate-500';
    }
  };

  const formatTime = (iso: string) => {
    try {
      const diff = Date.now() - new Date(iso).getTime();
      const mins = Math.floor(diff / 60000);
      if (mins < 60) return `${mins}m ago`;
      const hrs = Math.floor(mins / 60);
      if (hrs < 24) return `${hrs}h ago`;
      return `${Math.floor(hrs / 24)}d ago`;
    } catch {
      return '';
    }
  };

  return (
    <header className={`sticky top-0 z-30 bg-[#e0f2f1]/85 dark:bg-slate-950/80 backdrop-blur-md flex min-w-0 items-center justify-between gap-2 print:hidden ${compact ? 'h-12 px-2 sm:px-3 lg:px-4' : 'h-16 px-3 sm:px-5 lg:px-7'}`}>
      <div className="flex min-w-0 items-center">
        <button
          onClick={onMenuClick}
          aria-label="Open navigation menu"
          className="lg:hidden p-3 text-brand-800 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 rounded-2xl"
        >
          <i className="fa-solid fa-bars text-xl"></i>
        </button>
      </div>

      <div className={`flex shrink-0 items-center space-x-2 rounded-[24px] border border-[#bec9c5]/70 bg-white/90 shadow-soft dark:border-slate-700 dark:bg-slate-900/85 ${compact ? 'px-1.5 py-1.5' : 'px-2 py-2'}`}>
        {/* Notifications */}
        <div className="relative" ref={dropdownRef}>
          <button
            onClick={handleOpenDropdown}
            aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
            aria-expanded={showNotifications}
            aria-haspopup="true"
            className="p-2 relative text-brand-800 hover:bg-brand-50 dark:text-slate-300 dark:hover:bg-slate-800 rounded-2xl transition-colors"
          >
            <i className="fa-regular fa-bell text-lg"></i>
            {unreadCount > 0 && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-red-500 rounded-full border-2 border-white dark:border-slate-900 animate-pulse"></span>
            )}
          </button>

          {showNotifications && (
            <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-1.5rem)] bg-white dark:bg-slate-900 rounded-[24px] shadow-soft-lg border border-[#bec9c5]/70 dark:border-slate-700 overflow-hidden z-50">
              <div className="p-3 border-b border-[#bec9c5]/60 dark:border-slate-800 bg-[#f1f8f7] dark:bg-slate-900/50 flex justify-between items-center">
                <span className="text-sm font-bold text-brand-900 dark:text-white">
                  Notifications {unreadCount > 0 && <span className="ml-1 text-[10px] bg-red-100 text-red-600 px-1.5 py-0.5 rounded-full font-bold">{unreadCount}</span>}
                </span>
                {unreadCount > 0 && (
                  <button onClick={handleMarkAllRead} className="text-xs text-brand-600 hover:text-brand-700">
                    Mark all read
                  </button>
                )}
              </div>

              <div className="max-h-80 overflow-y-auto">
                {notifications.length === 0 ? (
                  <div className="p-8 text-center">
                    <i className="fa-regular fa-bell-slash text-2xl text-slate-300 mb-2"></i>
                    <p className="text-xs text-slate-400">No notifications yet</p>
                  </div>
                ) : (
                  notifications.map(n => (
                    <button
                      key={n.id}
                      onClick={() => handleClickNotification(n)}
                      className={`w-full text-left p-3 border-b border-[#bec9c5]/40 dark:border-slate-800 hover:bg-brand-50 dark:hover:bg-slate-800/50 transition-colors flex gap-3 ${!n.isRead ? 'bg-brand-50/70 dark:bg-brand-900/10' : ''}`}
                    >
                      <div className="mt-1 flex-shrink-0">
                        <i className={`fa-solid ${getIcon(n.type)}`}></i>
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className={`text-sm ${!n.isRead ? 'font-bold text-slate-900 dark:text-white' : 'font-medium text-slate-700 dark:text-slate-300'}`}>
                          {n.title}
                        </h4>
                        <p className="text-xs text-slate-500 mt-0.5 truncate">{n.message}</p>
                        <p className="text-[10px] text-slate-400 mt-1">{formatTime(n.createdAt)}</p>
                      </div>
                      {!n.isRead && <span className="mt-2 w-2 h-2 bg-brand-600 rounded-full flex-shrink-0"></span>}
                    </button>
                  ))
                )}
              </div>

              <div className="p-2 text-center border-t border-slate-100 dark:border-slate-800">
                <button
                  onClick={() => setShowNotifications(false)}
                  className="text-xs font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Theme Toggle */}
        <button
          onClick={toggleTheme}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          className="p-2 text-brand-800 hover:bg-brand-50 dark:text-slate-300 dark:hover:bg-slate-800 rounded-2xl transition-colors"
        >
          {isDark ? (
            <i className="fa-solid fa-sun text-lg text-amber-500"></i>
          ) : (
            <i className="fa-solid fa-moon text-lg text-slate-600"></i>
          )}
        </button>

        {/* Sign Out */}
        <button
          onClick={async () => {
            await logout();
            navigate('/login', { replace: true });
          }}
          aria-label="Sign out"
          className="p-2 text-brand-800 hover:bg-red-50 hover:text-red-600 dark:text-slate-300 dark:hover:bg-red-900/20 dark:hover:text-red-400 rounded-2xl transition-colors"
          title="Sign Out"
        >
          <i className="fa-solid fa-right-from-bracket text-lg"></i>
        </button>
      </div>
    </header>
  );
};

export default TopBar;

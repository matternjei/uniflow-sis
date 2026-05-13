import React, { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import { useAuth } from './context/AuthContext';
import ForcePasswordChange from './components/ForcePasswordChange';
import ErrorBoundary from './components/ErrorBoundary';
import OfflineBanner from './components/OfflineBanner';
import { ToastProvider } from './components/Toast';
import { Breadcrumbs, PageTransition } from './components/ui';
import MobileBottomNav from './components/MobileBottomNav';
import CommandPalette from './components/CommandPalette';
import FloatingActionButton from './components/FloatingActionButton';

interface ThemeContextType {
  isDark: boolean;
  toggleTheme: () => void;
}

const Layout: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();
  const isDashboard = location.pathname === '/';
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isDark, setIsDark] = useState(() => {
    return localStorage.getItem('uniflow_theme') === 'dark';
  });

  const toggleTheme = () => {
    const newMode = !isDark;
    setIsDark(newMode);
    localStorage.setItem('uniflow_theme', newMode ? 'dark' : 'light');
  };

  React.useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDark]);

  if (user?.mustChangePassword) {
    return <ForcePasswordChange />;
  }

  return (
    <ToastProvider>
      <div className="min-h-screen bg-[#e0f2f1] dark:bg-slate-950 flex print:bg-white print:block">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

        <div className="min-w-0 flex-1 lg:ml-64 flex flex-col min-h-screen transition-all duration-300 print:ml-0 print:h-auto">
          <TopBar
            onMenuClick={() => setSidebarOpen(true)}
            isDark={isDark}
            toggleTheme={toggleTheme}
            compact={isDashboard}
          />

          <main
            id="main-content"
            tabIndex={-1}
            className={`${isDashboard ? 'p-2 sm:p-3 lg:p-4' : 'p-3 sm:p-5 lg:p-7'} min-w-0 flex-1 pb-24 lg:pb-8 overflow-y-auto print:p-0 print:overflow-visible outline-none`}
          >
            <div className={`${isDashboard ? 'w-full min-w-0 max-w-none' : 'w-full min-w-0 max-w-7xl mx-auto'} print:max-w-none`}>
              {!isDashboard && <Breadcrumbs className="mb-4 rounded-2xl border border-[#bec9c5]/60 bg-white/75 px-4 py-3 shadow-soft dark:border-slate-700 dark:bg-slate-900/70 print:hidden" />}
              {/* key resets the boundary on every navigation so stale errors don't bleed across pages */}
              <ErrorBoundary key={location.pathname}>
                <PageTransition>
                  <Outlet context={{ isDark, toggleTheme }} />
                </PageTransition>
              </ErrorBoundary>
            </div>
          </main>
        </div>

        <OfflineBanner />
        <MobileBottomNav />
        <FloatingActionButton />
        <CommandPalette />
      </div>
    </ToastProvider>
  );
};

export default Layout;

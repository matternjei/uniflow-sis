import React, { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import AiAssistant from './components/AiAssistant';
import { useAuth } from './context/AuthContext';
import ForcePasswordChange from './components/ForcePasswordChange';
import ErrorBoundary from './components/ErrorBoundary';
import OfflineBanner from './components/OfflineBanner';
import { ToastProvider } from './components/Toast';
import { Breadcrumbs, PageTransition } from './components/ui';
import MobileBottomNav from './components/MobileBottomNav';
import CommandPalette from './components/CommandPalette';

interface ThemeContextType {
  isDark: boolean;
  toggleTheme: () => void;
}

const Layout: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isDark, setIsDark] = useState(() => {
    // Persist theme selection
    return localStorage.getItem('uniflow_theme') === 'dark';
  });

  const toggleTheme = () => {
    const newMode = !isDark;
    setIsDark(newMode);
    localStorage.setItem('uniflow_theme', newMode ? 'dark' : 'light');
  };

  // Simple theme toggle effect
  React.useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDark]);

  // --- SECURITY GATE: Force Password Change ---
  // If the user flag is set, block access to the entire layout (Sidebar/Topbar/Content)
  // and show the mandatory update form instead.
  if (user?.mustChangePassword) {
    return <ForcePasswordChange />;
  }

  return (
    <ToastProvider>
      <div className="min-h-screen bg-[#f8fafc] dark:bg-slate-950 flex print:bg-white print:block">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

        <div className="flex-1 lg:ml-64 flex flex-col min-h-screen transition-all duration-300 print:ml-0 print:h-auto">
          <TopBar
            onMenuClick={() => setSidebarOpen(true)}
            isDark={isDark}
            toggleTheme={toggleTheme}
          />

          <main className="flex-1 p-4 lg:p-8 pb-20 lg:pb-8 overflow-y-auto print:p-0 print:overflow-visible">
            <div className="max-w-7xl mx-auto print:max-w-none">
              <Breadcrumbs className="mb-4 print:hidden" />
              {/* key resets the boundary on every navigation so stale errors don't bleed across pages */}
              <ErrorBoundary key={location.pathname}>
                <PageTransition>
                  <Outlet context={{ isDark, toggleTheme }} />
                </PageTransition>
              </ErrorBoundary>
            </div>
          </main>
        </div>

        <div className="print:hidden">
          <ErrorBoundary inline>
            <AiAssistant />
          </ErrorBoundary>
        </div>

        <OfflineBanner />
        <MobileBottomNav />
        <CommandPalette />
      </div>
    </ToastProvider>
  );
};

export default Layout;
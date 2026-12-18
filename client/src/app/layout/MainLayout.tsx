import React, { useEffect, useState } from 'react';
import { Outlet, Navigate } from 'react-router-dom';
import { useAuth } from '../providers/AuthProvider';
import { Navbar } from './Navbar';
import { Sidebar } from './Sidebar';
import { CommandPalette } from './CommandPalette';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { WifiOff } from 'lucide-react';

export const MainLayout: React.FC = () => {
  const { isAuthenticated, isLoading } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    const handleOffline = () => setIsOffline(true);
    const handleOnline = () => setIsOffline(false);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#EEF2F7] dark:bg-[#0B101B]">
        <LoadingSpinner size="lg" label="Đang kiểm tra phiên làm việc..." />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="h-screen flex bg-[#EEF2F7] dark:bg-[#0B101B] text-slate-900 dark:text-slate-100 overflow-hidden relative transition-colors duration-200">
      {/* Subtle 3D Ambient Canvas Glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 right-16 w-[420px] h-[420px] rounded-full bg-indigo-500/[0.06] dark:bg-indigo-500/[0.09] blur-[100px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 left-1/3 w-[380px] h-[380px] rounded-full bg-cyan-500/[0.05] dark:bg-cyan-500/[0.07] blur-[100px]"
      />

      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[120] focus:bg-indigo-600 focus:text-white focus:px-3 focus:py-2 focus:rounded-xl focus:text-xs focus:font-semibold focus:shadow-lg"
      >
        Chuyển tới nội dung chính
      </a>

      <Sidebar
        isMobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="relative z-10 flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden">
        <Navbar
          isMobileMenuOpen={mobileNavOpen}
          onToggleMobileMenu={() => setMobileNavOpen((prev) => !prev)}
          onOpenCommandPalette={() => setCommandOpen(true)}
        />

        {isOffline && (
          <div
            role="status"
            aria-live="polite"
            data-testid="offline-network-banner"
            className="bg-amber-50 dark:bg-amber-950/70 border-b border-amber-200 dark:border-amber-800/70 px-3 sm:px-6 py-2 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2 shrink-0"
          >
            <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
            <span>
              Mất kết nối mạng: Dữ liệu bạn đang nhập trên biểu mẫu vẫn được giữ nguyên. Hãy kiểm tra kết nối trước khi lưu hoặc gửi.
            </span>
          </div>
        )}

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 p-3 sm:p-5 lg:p-6 overflow-y-auto min-w-0 focus:outline-none"
        >
          <Outlet />
        </main>
      </div>

      <CommandPalette isOpen={commandOpen} onClose={() => setCommandOpen(false)} />
    </div>
  );
};

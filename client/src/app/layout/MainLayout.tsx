import React, { useEffect, useState } from 'react';
import { Outlet, Navigate } from 'react-router-dom';
import { useAuth } from '../providers/AuthProvider';
import { Navbar } from './Navbar';
import { Sidebar } from './Sidebar';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { WifiOff } from 'lucide-react';

export const MainLayout: React.FC = () => {
  const { isAuthenticated, isLoading } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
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

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <LoadingSpinner size="lg" label="Đang kiểm tra phiên làm việc..." />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="h-screen flex flex-col bg-slate-50 overflow-hidden">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[120] focus:bg-indigo-600 focus:text-white focus:px-3 focus:py-2 focus:rounded-lg focus:text-xs focus:font-semibold"
      >
        Chuyển tới nội dung chính
      </a>

      <Navbar
        isMobileMenuOpen={mobileNavOpen}
        onToggleMobileMenu={() => setMobileNavOpen((prev) => !prev)}
      />

      {isOffline && (
        <div
          role="status"
          aria-live="polite"
          data-testid="offline-network-banner"
          className="bg-amber-50 border-b border-amber-200 px-3 sm:px-6 py-2 text-xs text-amber-900 flex items-center gap-2 shrink-0"
        >
          <WifiOff className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
          <span>
            Mất kết nối mạng: Dữ liệu bạn đang nhập trên biểu mẫu vẫn được giữ nguyên. Hãy kiểm tra kết nối trước khi lưu hoặc gửi.
          </span>
        </div>
      )}

      <div className="flex flex-1 min-w-0 min-h-0 overflow-hidden">
        <Sidebar
          isMobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
        />
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 p-3 sm:p-5 lg:p-6 overflow-y-auto min-w-0 focus:outline-none"
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
};

import React from 'react';
import { useAuth } from '../providers/AuthProvider';
import { useUnreadNotificationCount } from '@/features/notifications/hooks/useNotifications';
import { Bell, LogOut, Menu } from 'lucide-react';
import { Badge } from '@/shared/ui/Badge';
import { Link } from 'react-router-dom';

interface NavbarProps {
  isMobileMenuOpen?: boolean;
  onToggleMobileMenu?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  isMobileMenuOpen = false,
  onToggleMobileMenu,
}) => {
  const { user, logout } = useAuth();
  const { data: unreadCount = 0 } = useUnreadNotificationCount();

  return (
    <header className="h-16 bg-white border-b border-gray-200 px-3 sm:px-6 flex items-center justify-between gap-2 sticky top-0 z-30">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        {onToggleMobileMenu && (
          <button
            type="button"
            onClick={onToggleMobileMenu}
            aria-label={isMobileMenuOpen ? 'Đóng menu điều hướng' : 'Mở menu điều hướng'}
            aria-expanded={isMobileMenuOpen}
            aria-controls="mobile-navigation-drawer"
            className="lg:hidden p-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </button>
        )}

        <Link
          to="/"
          className="flex items-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-lg pr-1"
        >
          <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center text-white font-bold text-lg shrink-0">
            F
          </div>
          <span className="font-bold text-lg sm:text-xl text-gray-900 tracking-tight truncate">
            FlowOps
          </span>
        </Link>
        <span className="hidden sm:inline-block text-xs text-gray-400 bg-gray-100 px-2 py-0.5 rounded shrink-0">
          v2.0 MVP
        </span>
      </div>

      <div className="flex items-center gap-2 sm:gap-4 shrink-0">
        {/* Notification bell with principal-scoped unread badge */}
        <Link
          to="/notifications"
          className="p-2 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-lg relative transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          title={unreadCount > 0 ? `Thông báo (${unreadCount} chưa đọc)` : 'Thông báo'}
          aria-label={unreadCount > 0 ? `Thông báo, ${unreadCount} chưa đọc` : 'Thông báo'}
        >
          <Bell className="w-5 h-5" aria-hidden="true" />
          {unreadCount > 0 && (
            <span
              data-testid="navbar-unread-badge"
              className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center leading-none shadow-sm"
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </Link>

        {/* User profile info & logout */}
        {user && (
          <div className="flex items-center gap-2 sm:gap-3 pl-2 sm:pl-3 border-l border-gray-200">
            <div className="hidden sm:flex flex-col text-right">
              <span className="text-sm font-semibold text-gray-900 max-w-[160px] truncate">
                {user.fullName}
              </span>
              <div className="flex items-center gap-1 justify-end mt-0.5">
                {user.roles.map((r) => (
                  <Badge
                    key={r}
                    size="sm"
                    color={r === 'ROLE_ADMIN' ? 'rose' : r === 'ROLE_APPROVER' ? 'indigo' : 'blue'}
                  >
                    {r.replace('ROLE_', '')}
                  </Badge>
                ))}
              </div>
            </div>

            <span className="sm:hidden text-xs font-semibold text-gray-800 max-w-[90px] truncate">
              {user.username}
            </span>

            <button
              type="button"
              onClick={logout}
              className="p-2 text-gray-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              title="Đăng xuất"
              aria-label="Đăng xuất khỏi hệ thống"
            >
              <LogOut className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
};

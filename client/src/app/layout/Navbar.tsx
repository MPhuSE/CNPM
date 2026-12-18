import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Bell, ChevronRight, LogOut, Menu, Search, ShieldCheck } from 'lucide-react';
import { useAuth } from '../providers/AuthProvider';
import { useUnreadNotificationCount } from '@/features/notifications/hooks/useNotifications';
import { Badge } from '@/shared/ui/Badge';
import { SquircleIcon3D } from '@/shared/ui/SquircleIcon3D';
import { ThemeToggle } from '@/shared/ui/ThemeToggle';
import { resolveBreadcrumb } from './navigationConfig';

interface NavbarProps {
  isMobileMenuOpen?: boolean;
  onToggleMobileMenu?: () => void;
  onOpenCommandPalette?: () => void;
}

function getInitials(name?: string): string {
  if (!name) return 'U';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export const Navbar: React.FC<NavbarProps> = ({
  isMobileMenuOpen = false,
  onToggleMobileMenu,
  onOpenCommandPalette,
}) => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const { data: unreadCount = 0 } = useUnreadNotificationCount();
  const breadcrumb = resolveBreadcrumb(location.pathname);

  return (
    <header className="h-16 bg-white/85 dark:bg-slate-900/85 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/85 px-3 sm:px-6 flex items-center justify-between gap-2 sticky top-0 z-30 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        {onToggleMobileMenu && (
          <button
            type="button"
            onClick={onToggleMobileMenu}
            aria-label={isMobileMenuOpen ? 'Đóng menu điều hướng' : 'Mở menu điều hướng'}
            aria-expanded={isMobileMenuOpen}
            aria-controls="mobile-navigation-drawer"
            className="lg:hidden p-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </button>
        )}

        {/* Mobile Brand */}
        <Link
          to="/"
          className="flex lg:hidden items-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-xl pr-1"
        >
          <SquircleIcon3D
            icon={<ShieldCheck className="w-4 h-4" aria-hidden="true" />}
            tone="indigo"
            size="sm"
          />
          <span className="font-heading font-bold text-lg text-slate-900 dark:text-white tracking-tight truncate">
            FlowOps
          </span>
        </Link>

        {/* Desktop Dynamic Workspace Breadcrumb */}
        <nav aria-label="Vị trí hiện tại" className="hidden lg:flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-slate-100/90 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700/70">
            {breadcrumb.moduleLabel}
          </span>
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
          <span className="font-heading text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
            {breadcrumb.pageLabel}
          </span>
        </nav>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
        {onOpenCommandPalette && (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            aria-label="Mở tìm kiếm nhanh (Ctrl+K)"
            title="Tìm kiếm nhanh (Ctrl+K)"
            className="hidden md:inline-flex items-center gap-2.5 px-3 py-1.5 rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-slate-50/90 dark:bg-slate-800/80 text-xs text-slate-500 dark:text-slate-300 inset-recessed hover:border-indigo-300 dark:hover:border-indigo-500/60 hover:text-slate-800 dark:hover:text-white transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Search className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <span>Tìm nhanh...</span>
            <kbd className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
              Ctrl K
            </kbd>
          </button>
        )}

        <ThemeToggle compact className="sm:hidden" />
        <ThemeToggle className="hidden sm:inline-flex" />

        {/* Notification bell with principal-scoped unread badge */}
        <Link
          to="/notifications"
          className="p-2 text-slate-500 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-slate-100/80 dark:hover:bg-slate-800 rounded-xl relative transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          title={unreadCount > 0 ? `Thông báo (${unreadCount} chưa đọc)` : 'Thông báo'}
          aria-label={unreadCount > 0 ? `Thông báo, ${unreadCount} chưa đọc` : 'Thông báo'}
        >
          <Bell className="w-5 h-5" aria-hidden="true" />
          {unreadCount > 0 && (
            <span
              data-testid="navbar-unread-badge"
              className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center leading-none shadow-sm ring-2 ring-white dark:ring-slate-900"
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </Link>

        {/* User profile info & logout */}
        {user && (
          <div className="flex items-center gap-2 sm:gap-3 pl-2 sm:pl-3 border-l border-slate-200/85 dark:border-slate-700/80">
            <div className="hidden sm:flex flex-col text-right">
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 max-w-[160px] truncate">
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

            <div
              aria-hidden="true"
              className="hidden sm:flex w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 via-indigo-600 to-violet-600 text-white font-heading font-bold text-xs items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_4px_10px_-2px_rgba(79,70,229,0.45)] select-none shrink-0"
            >
              {getInitials(user.fullName || user.username)}
            </div>

            <span className="sm:hidden text-xs font-semibold text-slate-800 dark:text-slate-200 max-w-[85px] truncate">
              {user.username}
            </span>

            <button
              type="button"
              onClick={logout}
              className="p-2 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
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

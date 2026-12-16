import React, { useEffect, useRef } from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../providers/AuthProvider';
import { useUnreadNotificationCount } from '@/features/notifications/hooks/useNotifications';
import {
  FileText,
  Inbox,
  LayoutDashboard,
  GitBranch,
  ListChecks,
  Users,
  ShieldAlert,
  History,
  Bell,
  PlusCircle,
  X,
} from 'lucide-react';
import { cn } from '@/shared/utils/cn';

interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  role?: 'ROLE_EMPLOYEE' | 'ROLE_APPROVER' | 'ROLE_ADMIN';
  exact?: boolean;
}

interface SidebarProps {
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isMobileOpen = false,
  onCloseMobile,
}) => {
  const { hasRole } = useAuth();
  const { data: unreadCount = 0 } = useUnreadNotificationCount();
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isMobileOpen) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseMobile?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (prevFocus && typeof prevFocus.focus === 'function') {
        prevFocus.focus();
      }
    };
  }, [isMobileOpen, onCloseMobile]);

  const employeeNav: NavItem[] = [
    { to: '/my-requests', label: 'Hồ sơ của tôi', icon: <FileText className="w-4 h-4" aria-hidden="true" />, exact: true },
    { to: '/my-requests/new', label: 'Tạo hồ sơ mới', icon: <PlusCircle className="w-4 h-4" aria-hidden="true" /> },
  ];

  const approverNav: NavItem[] = [
    { to: '/inbox', label: 'Hộp thư duyệt', icon: <Inbox className="w-4 h-4" aria-hidden="true" /> },
  ];

  const adminNav: NavItem[] = [
    { to: '/dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" aria-hidden="true" /> },
    { to: '/coordination', label: 'Điều phối & Sự cố', icon: <ShieldAlert className="w-4 h-4" aria-hidden="true" /> },
    { to: '/organization', label: 'Tài khoản & Nhóm', icon: <Users className="w-4 h-4" aria-hidden="true" /> },
    { to: '/audit', label: 'Nhật ký kiểm toán', icon: <History className="w-4 h-4" aria-hidden="true" /> },
  ];

  const renderSection = (title: string, items: NavItem[], onNavigate?: () => void) => (
    <div className="mb-6">
      <div className="text-xs font-semibold uppercase text-gray-400 tracking-wider px-3 mb-2">
        {title}
      </div>
      <nav aria-label={title} className="space-y-1">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.exact}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                isActive
                  ? 'bg-indigo-50 text-indigo-700 font-semibold'
                  : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
              )
            }
          >
            {item.icon}
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );

  const renderContent = (onNavigate?: () => void) => (
    <>
      <div>
        {renderSection('Request', [
          ...(hasRole('ROLE_EMPLOYEE') ? employeeNav : []),
          ...(hasRole('ROLE_APPROVER') ? approverNav : []),
          ...(hasRole('ROLE_ADMIN') || hasRole('ROLE_APPROVER') ? [{
            to: '/request-register', label: 'Hồ sơ được xem', icon: <FileText className="w-4 h-4" aria-hidden="true" />,
          }] : []),
          { to: '/my-requests/following', label: 'Hồ sơ theo dõi', icon: <FileText className="w-4 h-4" aria-hidden="true" /> },
        ], onNavigate)}
        {renderSection('Workflow', [
          { to: '/workflow-board', label: 'Bảng giai đoạn', icon: <ListChecks className="w-4 h-4" aria-hidden="true" /> },
        ], onNavigate)}
        {renderSection('BPM', [
          { to: '/bpm', label: 'Thiết kế quy trình', icon: <GitBranch className="w-4 h-4" aria-hidden="true" />, exact: true },
          ...(hasRole('ROLE_ADMIN') ? [{
            to: '/bpm/handoffs', label: 'Lịch sử bàn giao', icon: <History className="w-4 h-4" aria-hidden="true" />,
          }] : []),
        ], onNavigate)}
        {hasRole('ROLE_ADMIN') && renderSection('Quản trị hệ thống', adminNav, onNavigate)}

        {/* Common general section */}
        <div className="mb-6">
          <div className="text-xs font-semibold uppercase text-gray-400 tracking-wider px-3 mb-2">
            Chung
          </div>
          <nav aria-label="Chung">
            <NavLink
              to="/notifications"
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'flex items-center justify-between gap-3 px-3 py-2 text-sm font-medium rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                  isActive
                    ? 'bg-indigo-50 text-indigo-700 font-semibold'
                    : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                )
              }
            >
              <span className="flex items-center gap-3">
                <Bell className="w-4 h-4" aria-hidden="true" />
                <span>Thông báo</span>
              </span>
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-rose-100 text-rose-700">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </NavLink>
          </nav>
        </div>
      </div>

    </>
  );

  return (
    <>
      {/* Desktop persistent sidebar (>= lg / 1366px) */}
      <aside
        aria-label="Thanh điều hướng chính"
        className="hidden lg:flex w-64 bg-white border-r border-gray-200 h-full overflow-y-auto p-4 flex-col justify-between shrink-0"
      >
        {renderContent()}
      </aside>

      {/* Mobile slide-over drawer (< lg / 360px) */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Menu điều hướng"
          id="mobile-navigation-drawer"
        >
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-white h-full p-4 flex flex-col justify-between overflow-y-auto shadow-2xl border-r border-gray-200">
            <div>
              <div className="flex items-center justify-between pb-3 mb-4 border-b border-gray-100">
                <span className="font-bold text-base text-gray-900">Điều hướng FlowOps</span>
                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={onCloseMobile}
                  aria-label="Đóng menu điều hướng"
                  className="p-1.5 text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
              {renderContent(onCloseMobile)}
            </div>
          </aside>
        </div>
      )}
    </>
  );
};

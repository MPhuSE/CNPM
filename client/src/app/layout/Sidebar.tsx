import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Bell, PanelLeftClose, PanelLeftOpen, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../providers/AuthProvider';
import { useUnreadNotificationCount } from '@/features/notifications/hooks/useNotifications';
import { SquircleIcon3D } from '@/shared/ui/SquircleIcon3D';
import { cn } from '@/shared/utils/cn';
import {
  WORKSPACE_MODULES,
  WORKSPACE_NAV_ITEMS,
  WorkspaceModuleId,
  filterNavItemsByRole,
  resolveActiveModule,
} from './navigationConfig';

interface SidebarProps {
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isMobileOpen = false,
  onCloseMobile,
}) => {
  const { hasRole } = useAuth();
  const location = useLocation();
  const { data: unreadCount = 0 } = useUnreadNotificationCount();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [isPanelCollapsed, setIsPanelCollapsed] = useState(false);

  const activeModule = resolveActiveModule(location.pathname);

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

  const visibleNavItems = useMemo(
    () => filterNavItemsByRole(WORKSPACE_NAV_ITEMS, hasRole),
    [hasRole]
  );

  const visibleModules = useMemo(
    () => WORKSPACE_MODULES.filter((mod) => !mod.requiredRole || hasRole(mod.requiredRole)),
    [hasRole]
  );

  const sections: Array<{ id: WorkspaceModuleId; title: string }> = [
    { id: 'request', title: 'Request' },
    { id: 'workflow', title: 'Workflow' },
    { id: 'bpm', title: 'BPM' },
    { id: 'admin', title: 'Quản trị hệ thống' },
    { id: 'general', title: 'Chung' },
  ];

  const renderSection = (
    moduleId: WorkspaceModuleId,
    title: string,
    onNavigate?: () => void
  ) => {
    const items = visibleNavItems.filter((item) => item.module === moduleId);
    if (items.length === 0) return null;

    const isModuleActive = activeModule === moduleId;

    return (
      <div
        key={moduleId}
        className={cn(
          'mb-4 rounded-xl p-1.5 transition-colors',
          isModuleActive
            ? 'bg-indigo-50/45 dark:bg-indigo-950/20 ring-1 ring-indigo-200/60 dark:ring-indigo-800/40'
            : ''
        )}
      >
        <div className="flex items-center justify-between px-2.5 mb-1.5">
          <span
            className={cn(
              'text-[11px] font-bold uppercase tracking-wider',
              isModuleActive
                ? 'text-indigo-600 dark:text-indigo-400'
                : 'text-slate-400 dark:text-slate-500'
            )}
          >
            {title}
          </span>
          {isModuleActive && (
            <span
              aria-hidden="true"
              className="w-1.5 h-1.5 rounded-full bg-indigo-500 shadow-[0_0_8px_rgba(99,102,241,0.8)]"
            />
          )}
        </div>
        <nav aria-label={title} className="space-y-1">
          {items.map((item) => {
            const ItemIcon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.exact}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    'group flex items-center justify-between gap-2.5 px-2.5 py-2 text-sm font-medium rounded-xl transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                    isActive
                      ? 'bg-white text-indigo-700 font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_2px_8px_-2px_rgba(79,70,229,0.22)] border border-indigo-200/80 dark:bg-slate-800/95 dark:text-indigo-300 dark:border-indigo-500/40 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_4px_12px_rgba(0,0,0,0.35)]'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white/80 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white border border-transparent'
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={cn(
                          'flex items-center justify-center w-6 h-6 rounded-lg shrink-0 transition-colors',
                          isActive
                            ? 'bg-indigo-600 text-white shadow-sm'
                            : 'text-slate-400 dark:text-slate-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400'
                        )}
                      >
                        <ItemIcon className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'notifications' && unreadCount > 0 && (
                      <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800/60">
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>
      </div>
    );
  };

  return (
    <>
      {/* Desktop persistent dual-layer Base.vn-style sidebar (>= lg / 1366px) */}
      <aside
        aria-label="Thanh điều hướng chính"
        className="hidden lg:flex h-full shrink-0 border-r border-slate-200/85 dark:border-slate-800/90"
      >
        {/* Layer 1: Dark 3D App Rail */}
        <div className="w-[68px] bg-gradient-to-b from-[#0F172A] via-[#11192C] to-[#0B1120] border-r border-slate-800/90 flex flex-col items-center justify-between py-3.5 px-2 shrink-0 select-none">
          <div className="flex flex-col items-center gap-3 w-full">
            <Link
              to="/"
              title="FlowOps — Trang chủ"
              aria-label="FlowOps Trang chủ"
              className="group focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded-2xl"
            >
              <SquircleIcon3D
                icon={<ShieldCheck className="w-5 h-5" aria-hidden="true" />}
                tone="indigo"
                size="md"
                className="transition-transform group-hover:scale-105"
              />
            </Link>

            <div className="w-8 h-px bg-slate-800 my-0.5" aria-hidden="true" />

            <div className="flex flex-col items-center gap-2.5 w-full">
              {visibleModules.map((mod) => {
                const isSelected = activeModule === mod.id;
                const targetPath = mod.defaultPath(hasRole);
                const ModIcon = mod.icon;
                return (
                  <Link
                    key={mod.id}
                    to={targetPath}
                    title={`${mod.label} — ${mod.description}`}
                    aria-label={mod.label}
                    className={cn(
                      'relative group flex flex-col items-center justify-center w-full py-1.5 rounded-xl transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400',
                      isSelected ? 'text-white' : 'text-slate-400 hover:text-slate-100'
                    )}
                  >
                    {isSelected && (
                      <span
                        aria-hidden="true"
                        className="absolute -left-2 top-1/2 -translate-y-1/2 w-1 h-7 rounded-r-full bg-indigo-400 shadow-[0_0_10px_rgba(129,140,248,0.9)]"
                      />
                    )}
                    <div
                      className={cn(
                        'transition-all duration-150',
                        isSelected
                          ? 'scale-105'
                          : 'opacity-75 group-hover:opacity-100 group-hover:-translate-y-0.5'
                      )}
                    >
                      <SquircleIcon3D
                        icon={<ModIcon className="w-5 h-5" aria-hidden="true" />}
                        tone={isSelected ? mod.tone : 'slate'}
                        size="md"
                      />
                    </div>
                    <span className="mt-1 text-[10px] font-medium tracking-tight truncate max-w-[60px]">
                      {mod.shortLabel}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col items-center gap-2.5 w-full">
            <Link
              to="/notifications"
              title={unreadCount > 0 ? `Thông báo (${unreadCount} chưa đọc)` : 'Thông báo'}
              aria-label="Thông báo"
              className={cn(
                'relative p-2.5 rounded-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400',
                activeModule === 'general'
                  ? 'bg-slate-800 text-amber-300'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800/80'
              )}
            >
              <Bell className="w-5 h-5" aria-hidden="true" />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center leading-none ring-2 ring-[#0F172A]">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </Link>

            <button
              type="button"
              onClick={() => setIsPanelCollapsed((prev) => !prev)}
              aria-label={isPanelCollapsed ? 'Mở rộng bảng điều hướng' : 'Thu gọn bảng điều hướng'}
              title={isPanelCollapsed ? 'Mở rộng bảng điều hướng' : 'Thu gọn bảng điều hướng'}
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              {isPanelCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Layer 2: Context Navigation Panel */}
        {!isPanelCollapsed && (
          <div className="w-60 bg-white/85 dark:bg-slate-900/90 backdrop-blur-md h-full overflow-y-auto p-3 flex flex-col justify-between">
            <div>
              <div className="px-2.5 pt-1 pb-3 mb-3 border-b border-slate-200/75 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <span className="font-heading font-bold text-sm text-slate-900 dark:text-white tracking-tight">
                    FlowOps Workspace
                  </span>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500">
                    Request · Workflow · BPM
                  </p>
                </div>
                <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200/80 dark:bg-indigo-950/70 dark:text-indigo-300 dark:border-indigo-800/60">
                  v2.0
                </span>
              </div>

              {sections.map((section) => renderSection(section.id, section.title))}
            </div>
          </div>
        )}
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
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-sm"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full p-4 flex flex-col justify-between overflow-y-auto shadow-2xl border-r border-slate-200 dark:border-slate-800">
            <div>
              <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <SquircleIcon3D
                    icon={<ShieldCheck className="w-4 h-4" aria-hidden="true" />}
                    tone="indigo"
                    size="sm"
                  />
                  <span className="font-heading font-bold text-base text-slate-900 dark:text-white">
                    Điều hướng FlowOps
                  </span>
                </div>
                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={onCloseMobile}
                  aria-label="Đóng menu điều hướng"
                  className="p-1.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
              {sections.map((section) =>
                renderSection(section.id, section.title, onCloseMobile)
              )}
            </div>
          </aside>
        </div>
      )}
    </>
  );
};

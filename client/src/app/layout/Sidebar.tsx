import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Bell, LogOut, ShieldCheck, X } from 'lucide-react';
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
  const { hasRole, logout } = useAuth();
  const location = useLocation();
  const { data: unreadCount = 0 } = useUnreadNotificationCount();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [hoveredModule, setHoveredModule] = useState<WorkspaceModuleId | null>(null);

  const activeModule = resolveActiveModule(location.pathname);
  const desktopModuleId: WorkspaceModuleId =
    hoveredModule ?? (activeModule === 'general' ? 'request' : activeModule);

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
  ];

  const activeModuleMeta = useMemo(
    () => visibleModules.find((mod) => mod.id === desktopModuleId) ?? visibleModules[0],
    [visibleModules, desktopModuleId]
  );

  const activeDesktopItems = useMemo(
    () => visibleNavItems.filter((item) => item.module === desktopModuleId),
    [visibleNavItems, desktopModuleId]
  );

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
              className="w-1.5 h-1.5 rounded-full bg-indigo-500"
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
      {/* Desktop hover-to-expand dual-layer sidebar (>= lg / 1366px) */}
      <aside
        aria-label="Thanh điều hướng chính"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => {
          setIsHovered(false);
          setHoveredModule(null);
        }}
        onFocus={() => setIsHovered(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setIsHovered(false);
            setHoveredModule(null);
          }
        }}
        className="hidden lg:flex relative z-40 h-full shrink-0 border-r border-slate-200/85 dark:border-slate-700/70"
      >
        {/* Layer 1: Dark App Rail */}
        <div className="w-[68px] bg-[#1A212E] border-r border-slate-700/60 flex flex-col items-center justify-between py-3.5 px-2 shrink-0 select-none">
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
                    onMouseEnter={() => setHoveredModule(mod.id)}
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
                        className="absolute -left-2 top-1/2 -translate-y-1/2 w-1 h-7 rounded-r-full bg-blue-500"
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

          <div className="flex flex-col items-center gap-2 w-full">
            <Link
              to="/notifications"
              title={unreadCount > 0 ? `Thông báo (${unreadCount} chưa đọc)` : 'Thông báo'}
              aria-label={unreadCount > 0 ? `Thông báo, ${unreadCount} chưa đọc` : 'Thông báo'}
              className={cn(
                'relative p-2.5 rounded-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400',
                activeModule === 'general'
                  ? 'bg-slate-700/80 text-blue-300'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
              )}
            >
              <Bell className="w-5 h-5" aria-hidden="true" />
              {unreadCount > 0 && (
                <span
                  data-testid="navbar-unread-badge"
                  className="absolute top-1 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 text-white text-[9px] font-bold flex items-center justify-center leading-none ring-2 ring-[#1A212E]"
                >
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </Link>

            <button
              type="button"
              onClick={logout}
              title="Đăng xuất"
              aria-label="Đăng xuất khỏi hệ thống"
              className="p-2.5 rounded-xl text-slate-300 hover:text-rose-300 hover:bg-rose-950/50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
            >
              <LogOut className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Layer 2: Hover Overlay Context Navigation Panel */}
        <div
          className={cn(
            'absolute left-[68px] top-0 bottom-0 w-56 bg-white dark:bg-[#232B3A] border-r border-slate-200/90 dark:border-slate-700/80 shadow-xl overflow-y-auto p-3 flex flex-col justify-between transition-all duration-200 origin-left',
            isHovered
              ? 'opacity-100 translate-x-0 pointer-events-auto'
              : 'opacity-0 -translate-x-2 pointer-events-none'
          )}
        >
          <div>
            <div className="px-2.5 pt-1 pb-3 mb-3 border-b border-slate-200/75 dark:border-slate-700/70">
              <span className="font-heading font-bold text-sm text-slate-900 dark:text-slate-100 tracking-tight block">
                {activeModuleMeta?.label ?? 'FlowOps'}
              </span>
              {activeModuleMeta?.description && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                  {activeModuleMeta.description}
                </p>
              )}
            </div>

            <nav aria-label={activeModuleMeta?.label ?? 'Điều hướng'} className="space-y-1">
              {activeDesktopItems.map((item) => {
                const ItemIcon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.exact}
                    onClick={() => {
                      setIsHovered(false);
                      setHoveredModule(null);
                    }}
                    className={({ isActive }) =>
                      cn(
                        'group flex items-center gap-2.5 px-2.5 py-2 text-sm font-medium rounded-xl transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500',
                        isActive
                          ? 'bg-blue-50/90 text-blue-700 font-semibold border border-blue-200/80 dark:bg-slate-700/80 dark:text-blue-300 dark:border-slate-600'
                          : 'text-slate-600 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-700/50 hover:text-slate-900 dark:hover:text-white border border-transparent'
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span
                          className={cn(
                            'flex items-center justify-center w-6 h-6 rounded-lg shrink-0 transition-colors',
                            isActive
                              ? 'bg-blue-600 text-white shadow-sm'
                              : 'text-slate-400 dark:text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-300'
                          )}
                        >
                          <ItemIcon className="w-4 h-4" aria-hidden="true" />
                        </span>
                        <span className="truncate">{item.label}</span>
                      </>
                    )}
                  </NavLink>
                );
              })}
            </nav>
          </div>
        </div>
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
            <div className="pt-3 mt-3 border-t border-slate-200/80 dark:border-zinc-800 space-y-1">
              <NavLink
                to="/notifications"
                onClick={onCloseMobile}
                className="flex items-center justify-between gap-2.5 px-2.5 py-2 text-sm font-medium rounded-xl text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                <span className="flex items-center gap-2.5">
                  <Bell className="w-4 h-4" aria-hidden="true" />
                  <span>Thông báo</span>
                </span>
                {unreadCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-rose-600 text-white">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </NavLink>
              <button
                type="button"
                onClick={() => {
                  onCloseMobile?.();
                  logout();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-sm font-medium rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                <span>Đăng xuất</span>
              </button>
            </div>
          </aside>
        </div>
      )}
    </>
  );
};

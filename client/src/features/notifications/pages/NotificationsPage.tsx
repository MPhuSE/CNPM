import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/app/providers/AuthProvider';
import { apiClient } from '@/shared/api/client';
import { ENDPOINTS } from '@/shared/api/endpoints';
import { requestApi } from '@/features/my-requests/api/requestApi';
import { taskApi } from '@/features/task-inbox/api/taskApi';
import {
  useMarkNotificationRead,
  useNotificationList,
  useUnreadNotificationCount,
} from '../hooks/useNotifications';
import {
  resolveNotificationTarget,
  verifyNotificationDeepLink,
} from '../utils/deepLinkGuard';
import { NotificationItem } from '@/shared/types/notification';
import { OPEN_POLICY_DECISIONS } from '@/shared/constants/sprint3Context';
import { Card } from '@/shared/ui/Card';
import { Button } from '@/shared/ui/Button';
import { Badge } from '@/shared/ui/Badge';
import { Alert } from '@/shared/ui/Alert';
import { EmptyState3D } from '@/shared/ui/EmptyState3D';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { PageHeader } from '@/shared/ui/PageHeader';
import { formatDateTime } from '@/shared/utils/formatters';
import { Bell, Check, ExternalLink, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';

type FilterTab = 'ALL' | 'UNREAD';

function getNotificationTypeMeta(type: string) {
  switch (type) {
    case 'TASK_ASSIGNED':
      return { label: 'Nhiệm vụ mới', color: 'blue' as const };
    case 'TASK_OVERDUE':
      return { label: 'Quá hạn SLA', color: 'rose' as const };
    case 'TASK_REASSIGNED':
      return { label: 'Phân công lại', color: 'indigo' as const };
    case 'TASK_CLAIMED':
      return { label: 'Đã nhận việc', color: 'blue' as const };
    case 'REQUEST_APPROVED':
      return { label: 'Đã duyệt', color: 'emerald' as const };
    case 'REQUEST_REJECTED':
      return { label: 'Từ chối', color: 'rose' as const };
    case 'CHANGES_REQUESTED':
      return { label: 'Yêu cầu bổ sung', color: 'amber' as const };
    case 'ASSIGNMENT_REQUIRED':
      return { label: 'Cần phân công', color: 'amber' as const };
    case 'ROUTING_FAILED':
    case 'ROUTING_ERROR':
      return { label: 'Lỗi điều phối', color: 'rose' as const };
    case 'ROUTING_RECOVERED':
      return { label: 'Đã xử lý sự cố điều phối', color: 'emerald' as const };
    default:
      return { label: type, color: 'gray' as const };
  }
}

export const NotificationsPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, refreshCurrentUser } = useAuth();
  const principalId = user?.id ?? null;

  const [filterTab, setFilterTab] = useState<FilterTab>('ALL');
  const [page, setPage] = useState(0);
  const pageSize = 20;

  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [deepLinkNotice, setDeepLinkNotice] = useState<{
    notificationId: string;
    message: string;
  } | null>(null);
  const [staleIds, setStaleIds] = useState<Record<string, boolean>>({});
  const [actionError, setActionError] = useState<string | null>(null);

  // Reset transient UI state whenever the active principal changes
  useEffect(() => {
    setPage(0);
    setDeepLinkNotice(null);
    setStaleIds({});
    setActionError(null);
  }, [principalId]);

  const { data: unreadCount = 0 } = useUnreadNotificationCount();
  const { data: notifications, isLoading, isError, error, refetch } = useNotificationList({
    unread: filterTab === 'UNREAD' ? true : undefined,
    page,
    size: pageSize,
  });

  const markReadMutation = useMarkNotificationRead();

  const handleMarkRead = async (id: string) => {
    setActionError(null);
    setMarkingId(id);
    try {
      await markReadMutation.mutateAsync(id);
    } catch (err: any) {
      setActionError(err?.message || 'Không thể đánh dấu thông báo đã đọc.');
    } finally {
      setMarkingId(null);
    }
  };

  const handleOpenDeepLink = async (item: NotificationItem) => {
    setDeepLinkNotice(null);
    setActionError(null);
    setVerifyingId(item.id);

    try {
      const result = await verifyNotificationDeepLink(item, {
        refreshCurrentUser,
        probeTask: (taskId) => taskApi.getTaskDetail(taskId),
        probeRequest: (requestId) => requestApi.getRequestDetail(requestId),
        probeCoordination: () => apiClient(`${ENDPOINTS.INCIDENTS}?status=OPEN&page=0&size=1`),
      });

      if (!result.allowed || !result.targetPath) {
        if (result.reasonCode === 'STALE_OR_FORBIDDEN' || result.reasonCode === 'ROLE_REVOKED') {
          setStaleIds((prev) => ({ ...prev, [item.id]: true }));
        }
        setDeepLinkNotice({
          notificationId: item.id,
          message:
            result.message ||
            'Không thể mở liên kết vì bạn không còn quyền truy cập hiện tại.',
        });
        return;
      }

      if (!item.readAt) {
        try {
          await markReadMutation.mutateAsync(item.id);
        } catch {
          // Do not block valid navigation if read-ack fails transiently
        }
      }

      navigate(result.targetPath, { state: { returnTo: '/notifications' } });
    } finally {
      setVerifyingId(null);
    }
  };

  const visibleItems = notifications?.items ?? [];

  const total = notifications?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <PageHeader
        title="Trung tâm thông báo"
        subtitle={`Thông báo in-app tách biệt theo principal (${user?.username || 'Chưa xác định'})`}
        icon={<Bell className="w-6 h-6" aria-hidden="true" />}
        tone="amber"
        badge={
          <Badge color={unreadCount > 0 ? 'indigo' : 'gray'} data-testid="notification-unread-badge">
            {unreadCount} chưa đọc
          </Badge>
        }
        actions={
          <div className="inline-flex rounded-2xl surface-3d p-1">
            <button
              type="button"
              onClick={() => {
                setFilterTab('ALL');
                setPage(0);
              }}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all ${
                filterTab === 'ALL'
                  ? 'bg-gradient-to-b from-indigo-500 to-indigo-600 text-white shadow-btn-3d-primary'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
              }`}
            >
              Tất cả
            </button>
            <button
              type="button"
              onClick={() => {
                setFilterTab('UNREAD');
                setPage(0);
              }}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all ${
                filterTab === 'UNREAD'
                  ? 'bg-gradient-to-b from-indigo-500 to-indigo-600 text-white shadow-btn-3d-primary'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
              }`}
            >
              Chưa đọc ({unreadCount})
            </button>
          </div>
        }
      />

      {/* Policy Guard Banner */}
      <Alert variant="info">
        <div className="flex items-start gap-2 text-xs">
          <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
          <div>
            Mỗi thông báo thuộc riêng người nhận và cache theo <code>principal</code>. Khi mở{' '}
            <strong>deep link</strong>, hệ thống luôn kiểm tra quyền hiện tại từ máy chủ trước khi điều hướng; lịch sử thông báo{' '}
            <strong>không tự cấp quyền truy cập</strong>.{' '}
            <Badge color="blue" size="sm" className="ml-1">
              {OPEN_POLICY_DECISIONS.TBD07.tag} TBD07
            </Badge>
          </div>
        </div>
      </Alert>

      {deepLinkNotice && (
        <Alert
          variant="warning"
          title="Không thể mở liên kết thông báo (Stale Deep Link / Mất quyền)"
          data-testid="stale-deep-link-alert"
        >
          {deepLinkNotice.message}
        </Alert>
      )}

      {actionError && <Alert variant="error">{actionError}</Alert>}

      <Card>
        {isLoading ? (
          <LoadingSpinner label="Đang tải thông báo..." />
        ) : isError ? (
          <Alert variant="error" title="Không thể tải thông báo">
            <div className="space-y-2">
              <p>{(error as any)?.message || 'Không thể tải danh sách thông báo.'}</p>
              <Button type="button" size="sm" variant="outline" onClick={() => refetch()}>
                <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                Thử tải lại
              </Button>
            </div>
          </Alert>
        ) : visibleItems.length === 0 ? (
          <EmptyState3D
            variant="inbox"
            title={
              filterTab === 'UNREAD'
                ? 'Bạn đã đọc hết tất cả thông báo.'
                : 'Bạn không có thông báo nào.'
            }
          />
        ) : (
          <div className="space-y-4">
            <div className="space-y-2.5">
              {visibleItems.map((item) => {
                const typeMeta = getNotificationTypeMeta(item.type);
                const target = resolveNotificationTarget(item);
                const isStale = Boolean(staleIds[item.id]);
                const isUnread = !item.readAt;

                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4 transition-all border ${
                      isUnread
                        ? 'bg-indigo-50/75 dark:bg-indigo-950/40 border-indigo-200/80 dark:border-indigo-800/70 shadow-sm'
                        : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/75 dark:border-slate-700/70'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {isUnread && (
                          <span
                            className="w-2 h-2 rounded-full bg-indigo-600 dark:bg-indigo-400 shrink-0"
                            title="Chưa đọc"
                          />
                        )}
                        <Badge color={typeMeta.color} size="sm" dot>
                          {typeMeta.label}
                        </Badge>
                        {isStale && (
                          <Badge color="rose" size="sm">
                            <ShieldAlert className="w-3 h-3 mr-1" />
                            Liên kết hết quyền
                          </Badge>
                        )}
                        <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                          {formatDateTime(item.createdAt)}
                        </span>
                      </div>

                      <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{item.title}</h4>
                      {item.message && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{item.message}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {target.path && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={isStale}
                          isLoading={verifyingId === item.id}
                          onClick={() => handleOpenDeepLink(item)}
                          className="text-xs"
                        >
                          <ExternalLink className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                          {isStale ? 'Hết quyền truy cập' : target.label}
                        </Button>
                      )}

                      {isUnread ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-xs text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300"
                          onClick={() => handleMarkRead(item.id)}
                          isLoading={markingId === item.id}
                        >
                          <Check className="w-4 h-4 mr-1" aria-hidden="true" />
                          Đã đọc
                        </Button>
                      ) : (
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 px-2">Đã đọc</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-3 border-t border-slate-200/75 dark:border-slate-700/70 text-xs text-slate-600 dark:text-slate-400">
                <span>
                  Trang {page + 1} / {totalPages} (Tổng {total} thông báo)
                </span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={page === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                    Trước
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={page + 1 >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Sau
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
};

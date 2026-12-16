import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { requestApi } from '../api/requestApi';
import { Card } from '@/shared/ui/Card';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { Alert } from '@/shared/ui/Alert';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { queryKeys } from '@/shared/api/queryKeys';
import { formatDateTime } from '@/shared/utils/formatters';
import { OPEN_POLICY_DECISIONS } from '@/shared/constants/sprint3Context';
import { RequestRevisionSummary, RequestTimelineEvent } from '@/shared/types/request';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  GitCommit,
  Hand,
  RotateCcw,
  Send,
  ShieldAlert,
  UserCheck,
  XCircle,
} from 'lucide-react';

interface RequestTimelineProps {
  requestId: string;
  principalId?: string | null;
  revisions?: RequestRevisionSummary[];
}

function getEventMeta(eventType: string) {
  switch (eventType) {
    case 'STEP_STARTED':
      return { label: 'Mở bước', color: 'blue' as const, icon: <GitCommit className="h-3.5 w-3.5" /> };
    case 'STAGE_RETURNED':
      return { label: 'Trả về giai đoạn trước', color: 'amber' as const, icon: <RotateCcw className="h-3.5 w-3.5" /> };
    case 'STAGE_REOPENED':
      return { label: 'Mở lần thực hiện mới', color: 'blue' as const, icon: <GitCommit className="h-3.5 w-3.5" /> };
    case 'WORK_ITEM_ASSIGNED':
      return { label: 'Phân công việc con', color: 'blue' as const, icon: <GitCommit className="h-3.5 w-3.5" /> };
    case 'STEP_COMPLETED':
    case 'WORK_COMPLETED':
    case 'WORKFLOW_COMPLETED':
      return { label: 'Hoàn thành', color: 'emerald' as const, icon: <GitCommit className="h-3.5 w-3.5" /> };
    case 'WORK_ITEM_COMPLETED':
      return { label: 'Hoàn thành việc con', color: 'emerald' as const, icon: <GitCommit className="h-3.5 w-3.5" /> };
    case 'WORK_ITEM_REOPENED':
      return { label: 'Mở lại việc con', color: 'blue' as const, icon: <GitCommit className="h-3.5 w-3.5" /> };
    case 'SUBMITTED':
      return { label: 'Gửi lần đầu', color: 'blue' as const, icon: <Send className="w-3.5 h-3.5" /> };
    case 'RESUBMITTED':
      return { label: 'Gửi lại bổ sung', color: 'indigo' as const, icon: <RotateCcw className="w-3.5 h-3.5" /> };
    case 'CLAIM':
    case 'CLAIMED':
      return { label: 'Nhận việc (Claim)', color: 'blue' as const, icon: <Hand className="w-3.5 h-3.5" /> };
    case 'APPROVE':
    case 'APPROVED':
      return { label: 'Chấp thuận', color: 'emerald' as const, icon: <CheckCircle2 className="w-3.5 h-3.5" /> };
    case 'REJECT':
    case 'REJECTED':
      return { label: 'Từ chối', color: 'rose' as const, icon: <XCircle className="w-3.5 h-3.5" /> };
    case 'REQUEST_CHANGES':
    case 'CHANGES_REQUESTED':
      return { label: 'Yêu cầu bổ sung', color: 'amber' as const, icon: <RotateCcw className="w-3.5 h-3.5" /> };
    case 'CANCELLED':
      return { label: 'Hủy hồ sơ', color: 'slate' as const, icon: <Ban className="w-3.5 h-3.5" /> };
    case 'REASSIGN':
    case 'REASSIGNED':
      return { label: 'Phân công lại', color: 'indigo' as const, icon: <UserCheck className="w-3.5 h-3.5" /> };
    case 'ASSIGNMENT_REQUIRED':
      return { label: 'Thiếu người duyệt', color: 'amber' as const, icon: <ShieldAlert className="w-3.5 h-3.5" /> };
    case 'ROUTING_FAILED':
    case 'ROUTING_ERROR':
      return { label: 'Lỗi điều phối', color: 'rose' as const, icon: <AlertTriangle className="w-3.5 h-3.5" /> };
    case 'ROUTING_RECOVERED':
    case 'INCIDENT_RESOLVED':
      return { label: 'Khắc phục sự cố', color: 'emerald' as const, icon: <CheckCircle2 className="w-3.5 h-3.5" /> };
    case 'TASK_OVERDUE':
      return { label: 'Quá hạn SLA', color: 'rose' as const, icon: <Clock className="w-3.5 h-3.5" /> };
    default:
      return { label: eventType, color: 'gray' as const, icon: <GitCommit className="w-3.5 h-3.5" /> };
  }
}

export const RequestTimeline: React.FC<RequestTimelineProps> = ({
  requestId,
  principalId,
  revisions = [],
}) => {
  const [page, setPage] = useState(0);
  const [revisionFilter, setRevisionFilter] = useState<string>('');
  const pageSize = 20;

  const { data, isLoading, isError, error } = useQuery({
    queryKey: queryKeys.requests.timeline(principalId, requestId, {
      page,
      size: pageSize,
      revisionId: revisionFilter || undefined,
    }),
    queryFn: () =>
      requestApi.getTimeline(requestId, {
        page,
        size: pageSize,
        revisionId: revisionFilter || undefined,
      }),
    enabled: !!requestId && !!principalId,
    retry: false,
  });

  const revisionNoById = new Map<string, number>();
  for (const rev of revisions) {
    revisionNoById.set(rev.id, rev.revisionNo);
  }

  // Defense-in-depth scope check: ensure timeline renders events strictly belonging to this requestId (and selected revisionId if filtered)
  const scopedEvents: RequestTimelineEvent[] = (data?.items ?? []).filter((ev) => {
    if (ev.requestId && String(ev.requestId) !== String(requestId)) return false;
    if (revisionFilter && String(ev.revisionId ?? '') !== revisionFilter) return false;
    return true;
  });

  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const errorStatus = (error as any)?.status;

  return (
    <Card
      title="Timeline theo Revision"
      subtitle="Theo dõi dòng sự kiện xử lý gắn với từng revision trong phạm vi quyền đọc hiện tại"
      action={
        revisions.length > 0 && (
          <select
            aria-label="Lọc timeline theo revision"
            className="text-xs border border-slate-300/90 dark:border-slate-700 rounded-xl px-3 py-1.5 bg-white/95 dark:bg-slate-900/90 text-slate-700 dark:text-slate-200 inset-recessed focus:outline-none focus:ring-2 focus:ring-indigo-500"
            value={revisionFilter}
            onChange={(e) => {
              setRevisionFilter(e.target.value);
              setPage(0);
            }}
          >
            <option value="">Tất cả revision</option>
            {revisions.map((rev) => (
              <option key={rev.id} value={rev.id}>
                Revision #{rev.revisionNo}
              </option>
            ))}
          </select>
        )
      }
    >
      {isLoading ? (
        <LoadingSpinner label="Đang tải timeline hồ sơ..." />
      ) : isError ? (
        <Alert
          variant={errorStatus === 403 || errorStatus === 404 ? 'warning' : 'info'}
          title={
            errorStatus === 403 || errorStatus === 404
              ? 'Không thể truy cập timeline trong phạm vi hiện tại'
              : 'Timeline chưa khả dụng từ máy chủ'
          }
        >
          <div className="space-y-1 text-xs">
            <p>
              {errorStatus === 403 || errorStatus === 404
                ? 'Hồ sơ không tồn tại hoặc bạn không còn quyền đọc timeline theo chính sách hiện tại.'
                : (error as any)?.message ||
                  'Endpoint GET /api/v1/requests/{id}/timeline đang chờ tích hợp phía backend.'}
            </p>
            <p className="text-gray-600">
              <Badge color="blue" size="sm" className="mr-1">
                {OPEN_POLICY_DECISIONS.TBD07.tag} TBD07
              </Badge>
              Phạm vi hiển thị timeline tuân thủ quyền đọc hiện hành của server; lịch sử cũ không tự cấp quyền xem.
            </p>
          </div>
        </Alert>
      ) : scopedEvents.length === 0 ? (
        <div className="text-center py-8 text-sm text-gray-500">
          Chưa có sự kiện timeline nào{revisionFilter ? ' cho revision đã chọn' : ''}.
        </div>
      ) : (
        <div className="space-y-4">
          <ol className="relative border-l-2 border-indigo-200/80 dark:border-indigo-900/80 ml-3.5 space-y-5">
            {scopedEvents.map((event) => {
              const meta = getEventMeta(event.eventType);
              const stepName = event.stepName ?? (typeof event.details?.stepKey === 'string' ? event.details.stepKey : null);
              const resolvedRevNo =
                event.revisionNo ??
                (event.revisionId ? revisionNoById.get(String(event.revisionId)) ?? null : null);

              const changedFields = Array.isArray(event.details?.changedFields)
                ? (event.details.changedFields as string[])
                : [];

              return (
                <li key={event.id || event.eventKey} className="ml-6">
                  <span className="absolute -left-[13px] flex items-center justify-center w-6 h-6 rounded-full bg-white dark:bg-slate-900 border-2 border-indigo-400/80 dark:border-indigo-500/70 text-indigo-600 dark:text-indigo-300 shadow-[0_2px_8px_rgba(79,70,229,0.22)]">
                    {meta.icon}
                  </span>

                  <div className="surface-3d p-4 rounded-2xl space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge color={meta.color} size="sm" dot>
                          {meta.label}
                        </Badge>

                        {resolvedRevNo ? (
                          <Badge color="indigo" size="sm">
                            Revision #{resolvedRevNo}
                          </Badge>
                        ) : event.revisionId ? (
                          <Badge color="indigo" size="sm">
                            Revision ID #{event.revisionId}
                          </Badge>
                        ) : (
                          <Badge color="gray" size="sm">
                            Nháp (Chưa có revision)
                          </Badge>
                        )}

                        {stepName && (
                          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                            · Bước: {stepName}
                          </span>
                        )}
                      </div>

                      <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                        {formatDateTime(event.createdAt)}
                      </span>
                    </div>

                    <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span>
                        Thực hiện:{' '}
                        <strong className="text-slate-900 dark:text-slate-100">{event.actorName || 'Hệ thống FlowOps'}</strong>
                      </span>
                      {event.taskId && (
                        <span className="font-mono text-slate-500 dark:text-slate-400">Task #{event.taskId}</span>
                      )}
                    </div>

                    {(event.oldAssigneeName || event.newAssigneeName) && (
                      <div className="text-xs text-indigo-800 dark:text-indigo-200 bg-indigo-50/80 dark:bg-indigo-950/50 border border-indigo-200/70 dark:border-indigo-800/60 rounded-xl px-3 py-2">
                        Điều phối: <strong>{event.oldAssigneeName || 'Chưa gán'}</strong> →{' '}
                        <strong>{event.newAssigneeName || 'Chưa gán'}</strong>
                      </div>
                    )}

                    {event.reason && (
                      <div className="text-xs text-slate-800 dark:text-slate-200 bg-slate-50/90 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 rounded-xl px-3 py-2">
                        <span className="font-semibold">Lý do: </span>
                        {event.reason}
                      </div>
                    )}

                    {changedFields.length > 0 && (
                      <div className="text-[11px] text-slate-600 dark:text-slate-400">
                        Trường thay đổi:{' '}
                        <span className="font-mono text-slate-800 dark:text-slate-200">{changedFields.join(', ')}</span>
                        {typeof event.details?.restartRequired === 'boolean' && (
                          <span className="ml-2 font-semibold">
                            ({event.details.restartRequired ? 'Restart từ bước đầu' : 'Continue bước trả'})
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-3 border-t border-slate-200/75 dark:border-slate-700/70 text-xs text-slate-600 dark:text-slate-400">
              <span>
                Trang {page + 1} / {totalPages} (Tổng {total} sự kiện)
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
  );
};

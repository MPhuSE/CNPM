import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, GitCompare, History, RefreshCw } from 'lucide-react';
import { useAuth } from '@/app/providers/AuthProvider';
import { ApiError, apiClient } from '@/shared/api/client';
import type { PageResponse } from '@/shared/api/types';
import type { FormSchema, WorkflowHandoff, WorkflowHandoffConfig, WorkflowSummary } from '@/shared/types/workflow';
import { Alert } from '@/shared/ui/Alert';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { Card } from '@/shared/ui/Card';
import { EmptyState3D } from '@/shared/ui/EmptyState3D';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { PageHeader } from '@/shared/ui/PageHeader';
import { formatDateTime, getRequestStatusMeta } from '@/shared/utils/formatters';

const statusLabels = { PENDING: 'Chờ bàn giao', DONE: 'Đã bàn giao', FAILED: 'Bàn giao lỗi' };
const statusColors = { PENDING: 'amber' as const, DONE: 'emerald' as const, FAILED: 'rose' as const };
const errors: Record<string, string> = {
  WORKFLOW_DISABLED: 'Mẫu Workflow đã tắt',
  MAPPED_FORM_INVALID: 'Dữ liệu bàn giao không đạt yêu cầu của mẫu Workflow',
};

export function HandoffEditor({
  schema,
  handoff,
  onChange,
  targetKind = 'WORKFLOW',
}: {
  schema: FormSchema;
  handoff?: WorkflowHandoffConfig | null;
  onChange: (value: WorkflowHandoffConfig) => void;
  targetKind?: 'REQUEST' | 'WORKFLOW';
}) {
  const { user } = useAuth();
  const targets = useQuery({
    queryKey: ['handoff-templates', user?.id, targetKind],
    queryFn: () => apiClient<WorkflowSummary[]>(`/api/v1/workflows/available?kind=${targetKind}`),
  });
  const target = targets.data?.find((item) => item.activeVersionId === handoff?.targetVersionId);
  const mapping = handoff?.fieldMapping ?? {};

  return (
    <Card
      title={targetKind === 'WORKFLOW' ? 'Bàn giao sau khi đề xuất được duyệt' : 'Gửi Request khi Workflow hoàn thành'}
      icon={<GitCompare className="w-5 h-5 text-cyan-600 dark:text-cyan-400" aria-hidden="true" />}
    >
      {targets.error && <Alert variant="error">{targets.error.message}</Alert>}
      <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
        {targetKind === 'WORKFLOW' ? 'Mẫu Workflow nhận nhiệm vụ' : 'Mẫu Request đích'}
        <select
          className="mt-1.5 block w-full rounded-xl border border-slate-300/90 dark:border-slate-700 bg-white/95 dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 inset-recessed px-3.5 py-2 text-sm focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500"
          value={handoff?.targetVersionId ?? ''}
          onChange={(event) => onChange({ targetVersionId: event.target.value || null, fieldMapping: {} })}
        >
          <option value="">Không bật bàn giao</option>
          {handoff?.targetVersionId && !target && (
            <option value={handoff.targetVersionId}>
              Phiên bản đã cấu hình #{handoff.targetVersionId}
            </option>
          )}
          {targets.data?.map((item) => (
            <option key={item.id} value={item.activeVersionId ?? ''}>
              {item.name} · v{item.activeVersionNo}
            </option>
          ))}
        </select>
      </label>
      {handoff?.targetVersionId && targets.data && !target && (
        <p className="mt-2.5 text-sm text-amber-700 dark:text-amber-300">
          Chọn phiên bản {targetKind} đang phát hành trước khi xuất bản bản nháp này.
        </p>
      )}
      {!!target?.formSchema?.fields.length && (
        <fieldset className="mt-4 space-y-2.5 pt-4 border-t border-slate-200/75 dark:border-slate-700/70">
          <legend className="text-sm font-semibold text-slate-800 dark:text-slate-100 mb-1">
            Ánh xạ dữ liệu biểu mẫu
          </legend>
          {target.formSchema.fields.map((field) => {
            const available = schema.fields.filter(
              (item) => item.type === field.type && (!field.required || item.required)
            );
            const label = field.required ? `${field.label} (bắt buộc)` : field.label;
            return (
              <div
                key={field.key}
                className="rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/75 dark:bg-slate-800/45 p-3 grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-2.5"
              >
                <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  {label}
                  <span className="ml-1.5 font-mono text-[11px] text-slate-400">({field.type})</span>
                </div>
                <ArrowLeft className="hidden sm:block w-4 h-4 text-indigo-500" aria-hidden="true" />
                <label className="block text-sm">
                  <span className="sr-only">{label}</span>
                  <select
                    aria-label={label}
                    className="block w-full rounded-xl border border-slate-300/90 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 inset-recessed px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    value={mapping[field.key] ?? ''}
                    onChange={(event) => {
                      const next = { ...mapping };
                      if (event.target.value) next[field.key] = event.target.value;
                      else delete next[field.key];
                      onChange({ targetVersionId: target.activeVersionId ?? null, fieldMapping: next });
                    }}
                  >
                    <option value="">Chọn trường nguồn</option>
                    {available.map((item) => (
                      <option key={item.key} value={item.key}>
                        {item.label || item.key}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            );
          })}
        </fieldset>
      )}
    </Card>
  );
}

export function HandoffHistoryPage() {
  const { user } = useAuth();
  const [page, setPage] = useState(0);
  const history = useQuery({
    queryKey: ['bpm-handoffs', user?.id, page],
    queryFn: () => apiClient<PageResponse<WorkflowHandoff>>(`/api/v1/bpm/handoffs?page=${page}`),
    refetchInterval: 5000,
  });
  const retry = useMutation({
    mutationFn: (id: string) => apiClient(`/api/v1/bpm/handoffs/${id}/retry`, { method: 'POST' }),
    onSuccess: () => history.refetch(),
  });
  return (
    <div className="flex flex-col flex-1 min-h-full gap-5">
      <PageHeader
        title="Lịch sử bàn giao BPM"
        subtitle="Theo dõi trạng thái chuyển tiếp tự động từ Request đã duyệt sang Workflow thực thi"
        icon={<History className="w-6 h-6" aria-hidden="true" />}
        tone="cyan"
        actions={
          <Link to="/bpm">
            <Button variant="outline" size="sm" className="gap-1.5">
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              Về thiết kế BPM
            </Button>
          </Link>
        }
      />

      <Card className="flex-1 flex flex-col">
        {(history.error || retry.error) && (
          <Alert variant="error" className="mb-4">
            {(history.error ?? retry.error)?.message}
          </Alert>
        )}
        {history.isLoading && (
          <div className="flex-1 flex items-center justify-center">
            <LoadingSpinner label="Đang tải lịch sử bàn giao..." />
          </div>
        )}
        {!history.isLoading && history.data?.items.length === 0 && (
          <div className="flex-1 flex flex-col justify-center">
            <EmptyState3D
              variant="workflow"
              title="Chưa có lượt bàn giao"
              description="Các lượt bàn giao tự động giữa Request và Workflow sẽ được ghi nhận tại đây."
              className="flex-1 flex flex-col items-center justify-center"
            />
          </div>
        )}
        {!!history.data?.items.length && (
          <ul className="space-y-3">
            {history.data.items.map((handoff) => (
              <li
                key={handoff.sourceRequestId}
                className="surface-3d-interactive rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1.5 text-sm min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      className="font-semibold text-indigo-700 dark:text-indigo-300 hover:underline"
                      to={`/my-requests/${handoff.sourceRequestId}`}
                    >
                      Đề xuất · {handoff.sourceTitle}
                    </Link>
                    {handoff.targetRequestId && (
                      <>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                        <Link
                          className="font-semibold text-cyan-700 dark:text-cyan-300 hover:underline"
                          to={`/my-requests/${handoff.targetRequestId}`}
                        >
                          Workflow · {handoff.targetTitle}
                        </Link>
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <Badge color={statusColors[handoff.status]} size="sm" dot>
                      {statusLabels[handoff.status]}
                    </Badge>
                    <span className="font-mono">{formatDateTime(handoff.updatedAt)}</span>
                  </div>
                  {handoff.errorCode && (
                    <p className="text-xs font-medium text-rose-700 dark:text-rose-400">
                      {errors[handoff.errorCode] ?? 'Không thể bàn giao nhiệm vụ'}
                    </p>
                  )}
                </div>
                {handoff.status === 'FAILED' && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={retry.isPending}
                    onClick={() => retry.mutate(handoff.sourceRequestId)}
                    className="gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Chạy lại
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {history.data && (page > 0 || history.data.total > history.data.size) && (
          <div className="mt-4 pt-3 border-t border-slate-200/75 dark:border-slate-700/70 flex justify-end gap-2">
            <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>
              Trang trước
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={(page + 1) * history.data.size >= history.data.total}
              onClick={() => setPage(page + 1)}
            >
              Trang sau
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

export function RequestHandoffPanel({ requestId }: { requestId: string }) {
  const { user } = useAuth();
  const handoff = useQuery({
    queryKey: ['request-handoff', user?.id, requestId],
    queryFn: async () =>
      (await apiClient<WorkflowHandoff | undefined>(`/api/v1/requests/${requestId}/handoff`)) ?? null,
    refetchInterval: (query) =>
      query.state.data?.targetStatus === 'PENDING' || query.state.data?.status === 'PENDING' ? 5000 : false,
    retry: false,
  });
  const value = handoff.data;
  if (handoff.error && !(handoff.error instanceof ApiError && handoff.error.status === 404)) {
    return <Alert variant="error">{handoff.error.message}</Alert>;
  }
  if (!value) return null;
  return (
    <Card title="Bàn giao BPM">
      {requestId === value.sourceRequestId ? (
        <div className="space-y-2.5 text-sm">
          <Badge color={statusColors[value.status]} dot>
            {statusLabels[value.status]}
          </Badge>
          {value.targetRequestId && (
            <div>
              <Link
                className="font-semibold text-indigo-700 dark:text-indigo-300 hover:underline inline-flex items-center gap-1"
                to={`/my-requests/${value.targetRequestId}`}
              >
                Xem nhiệm vụ Workflow
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>
          )}
          {value.targetStatus && (
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Trạng thái nhiệm vụ ·{' '}
              <strong>
                {value.targetStatus === 'APPROVED'
                  ? 'Hoàn thành'
                  : getRequestStatusMeta(value.targetStatus).label}
              </strong>
            </p>
          )}
        </div>
      ) : (
        <Link
          className="text-sm font-semibold text-indigo-700 dark:text-indigo-300 hover:underline inline-flex items-center gap-1"
          to={`/my-requests/${value.sourceRequestId}`}
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          Xem đề xuất gốc
        </Link>
      )}
    </Card>
  );
}

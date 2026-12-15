import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuth } from '@/app/providers/AuthProvider';
import { ApiError, apiClient } from '@/shared/api/client';
import type { PageResponse } from '@/shared/api/types';
import type { FormSchema, WorkflowHandoff, WorkflowHandoffConfig, WorkflowSummary } from '@/shared/types/workflow';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { Card } from '@/shared/ui/Card';
import { formatDateTime, getRequestStatusMeta } from '@/shared/utils/formatters';

const statusLabels = { PENDING: 'Chờ bàn giao', DONE: 'Đã bàn giao', FAILED: 'Bàn giao lỗi' };
const errors: Record<string, string> = {
  WORKFLOW_DISABLED: 'Mẫu Workflow đã tắt',
  MAPPED_FORM_INVALID: 'Dữ liệu bàn giao không đạt yêu cầu của mẫu Workflow',
};

export function HandoffEditor({ schema, handoff, onChange }: {
  schema: FormSchema;
  handoff?: WorkflowHandoffConfig | null;
  onChange: (value: WorkflowHandoffConfig) => void;
}) {
  const { user } = useAuth();
  const targets = useQuery({
    queryKey: ['workflow-templates', user?.id],
    queryFn: () => apiClient<WorkflowSummary[]>('/api/v1/workflows/available?kind=WORKFLOW'),
  });
  const target = targets.data?.find((item) => item.activeVersionId === handoff?.targetVersionId);
  const mapping = handoff?.fieldMapping ?? {};

  return <Card title="Bàn giao sau khi đề xuất được duyệt">
    {targets.error && <Alert variant="error">{targets.error.message}</Alert>}
    <label className="block text-sm font-medium">Mẫu Workflow nhận nhiệm vụ
      <select className="mt-1 block w-full rounded border p-2" value={handoff?.targetVersionId ?? ''}
        onChange={(event) => onChange({ targetVersionId: event.target.value || null, fieldMapping: {} })}>
        <option value="">Không bật bàn giao</option>
        {handoff?.targetVersionId && !target && <option value={handoff.targetVersionId}>
          Phiên bản đã cấu hình #{handoff.targetVersionId}
        </option>}
        {targets.data?.map((item) => <option key={item.id} value={item.activeVersionId ?? ''}>
          {item.name} · v{item.activeVersionNo}
        </option>)}
      </select>
    </label>
    {handoff?.targetVersionId && targets.data && !target && <p className="mt-2 text-sm text-amber-700">
      Chọn phiên bản Workflow đang phát hành trước khi xuất bản bản nháp này.
    </p>}
    {!!target?.formSchema?.fields.length && <fieldset className="mt-4 space-y-2">
      <legend className="text-sm font-semibold">Ánh xạ dữ liệu đề xuất</legend>
      {target.formSchema.fields.map((field) => {
        const available = schema.fields.filter((item) => item.type === field.type && (!field.required || item.required));
        const label = field.required ? `${field.label} (bắt buộc)` : field.label;
        return <label key={field.key} className="block text-sm">
          {label}
          <select aria-label={label} className="mt-1 block w-full rounded border p-2" value={mapping[field.key] ?? ''}
            onChange={(event) => {
              const next = { ...mapping };
              if (event.target.value) next[field.key] = event.target.value;
              else delete next[field.key];
              onChange({ targetVersionId: target.activeVersionId ?? null, fieldMapping: next });
            }}>
            <option value="">Chọn trường nguồn</option>
            {available.map((item) => <option key={item.key} value={item.key}>{item.label || item.key}</option>)}
          </select>
        </label>;
      })}
    </fieldset>}
  </Card>;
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
  return <Card title="Lịch sử bàn giao BPM">
    <Link to="/bpm" className="text-sm text-indigo-700 underline">Về thiết kế BPM</Link>
    {(history.error || retry.error) && <Alert variant="error">{(history.error ?? retry.error)?.message}</Alert>}
    {history.isLoading && <p className="mt-3 text-sm">Đang tải lịch sử…</p>}
    {history.data?.items.length === 0 && <p className="mt-3 text-sm">Chưa có lượt bàn giao.</p>}
    <ul className="mt-3 divide-y">
      {history.data?.items.map((handoff) => <li key={handoff.sourceRequestId} className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="space-y-1 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Link className="text-indigo-700 underline" to={`/my-requests/${handoff.sourceRequestId}`}>Đề xuất · {handoff.sourceTitle}</Link>
            {handoff.targetRequestId && <Link className="text-indigo-700 underline" to={`/my-requests/${handoff.targetRequestId}`}>
              Workflow · {handoff.targetTitle}
            </Link>}
          </div>
          <p className="text-gray-600">{statusLabels[handoff.status]} · {formatDateTime(handoff.updatedAt)}</p>
          {handoff.errorCode && <p className="text-rose-700">{errors[handoff.errorCode] ?? 'Không thể bàn giao nhiệm vụ'}</p>}
        </div>
        {handoff.status === 'FAILED' && <Button size="sm" variant="outline" disabled={retry.isPending}
          onClick={() => retry.mutate(handoff.sourceRequestId)}>Chạy lại</Button>}
      </li>)}
    </ul>
    {history.data && (page > 0 || history.data.total > history.data.size) && <div className="mt-3 flex gap-2">
      <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Trang trước</Button>
      <Button size="sm" variant="outline" disabled={(page + 1) * history.data.size >= history.data.total}
        onClick={() => setPage(page + 1)}>Trang sau</Button>
    </div>}
  </Card>;
}

export function RequestHandoffPanel({ requestId }: { requestId: string }) {
  const { user } = useAuth();
  const handoff = useQuery({
    queryKey: ['request-handoff', user?.id, requestId],
    queryFn: async () => (await apiClient<WorkflowHandoff | undefined>(`/api/v1/requests/${requestId}/handoff`)) ?? null,
    refetchInterval: (query) => query.state.data?.targetStatus === 'PENDING' || query.state.data?.status === 'PENDING' ? 5000 : false,
    retry: false,
  });
  const value = handoff.data;
  if (handoff.error && !(handoff.error instanceof ApiError && handoff.error.status === 404)) {
    return <Alert variant="error">{handoff.error.message}</Alert>;
  }
  if (!value) return null;
  return <Card title="Bàn giao BPM">
    {requestId === value.sourceRequestId
      ? <div className="space-y-2 text-sm">
        <p>{statusLabels[value.status]}</p>
        {value.targetRequestId && <Link className="font-medium text-indigo-700 underline"
          to={`/my-requests/${value.targetRequestId}`}>Xem nhiệm vụ Workflow</Link>}
        {value.targetStatus && <p>Trạng thái nhiệm vụ · {value.targetStatus === 'APPROVED'
          ? 'Hoàn thành' : getRequestStatusMeta(value.targetStatus).label}</p>}
      </div>
      : <Link className="text-sm font-medium text-indigo-700 underline"
        to={`/my-requests/${value.sourceRequestId}`}>Xem đề xuất gốc</Link>}
  </Card>;
}

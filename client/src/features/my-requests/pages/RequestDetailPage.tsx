import React, { useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Lock,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { requestApi } from '../api/requestApi';
import { DynamicFormHandle, DynamicFormRenderer } from '../components/DynamicFormRenderer';
import { extractFieldErrorsFromApiError } from '../utils/dynamicFormSchema';
import { FormFieldSchema } from '@/shared/types/workflow';
import { cn } from '@/shared/utils/cn';
import { Card } from '@/shared/ui/Card';
import { Button } from '@/shared/ui/Button';
import { Badge } from '@/shared/ui/Badge';
import { Alert } from '@/shared/ui/Alert';
import { Modal } from '@/shared/ui/Modal';
import { Input } from '@/shared/ui/Input';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import {
  formatDateTime,
  formatIsoDate,
  formatVND,
  getRequestStatusMeta,
} from '@/shared/utils/formatters';

function areFieldValuesEqual(field: FormFieldSchema, a: unknown, b: unknown): boolean {
  const isEmpty = (v: unknown) =>
    v === undefined || v === null || (typeof v === 'string' && v === '' && field.type !== 'text');
  if (isEmpty(a) && isEmpty(b)) return true;
  if (isEmpty(a) || isEmpty(b)) return false;

  if (field.type === 'vnd') {
    const sa = String(a).trim();
    const sb = String(b).trim();
    if (/^[0-9]+$/.test(sa) && /^[0-9]+$/.test(sb)) {
      return BigInt(sa) === BigInt(sb);
    }
  }
  if (field.type === 'number') {
    const na = Number(a);
    const nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb)) {
      return na === nb;
    }
  }
  return String(a) === String(b);
}

function formatFieldValueForDiff(field: FormFieldSchema, val: unknown): string {
  if (val === undefined || val === null || val === '') return '—';
  switch (field.type) {
    case 'vnd':
      return formatVND(String(val));
    case 'bool':
      return val === true ? 'Có' : val === false ? 'Không' : '—';
    case 'date':
      return typeof val === 'string' ? formatIsoDate(val) : String(val);
    case 'select': {
      const opt = field.options?.find((o) => o.value === val);
      return opt ? opt.label : String(val);
    }
    default:
      return String(val);
  }
}

export const RequestDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const formRef = useRef<DynamicFormHandle>(null);

  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [isConflict, setIsConflict] = useState(false);
  const [liveValues, setLiveValues] = useState<Record<string, unknown> | null>(null);

  const { data: request, isLoading } = useQuery({
    queryKey: ['request-detail', id],
    queryFn: () => requestApi.getRequestDetail(id!),
    enabled: !!id,
  });

  const { data: revisions } = useQuery({
    queryKey: ['request-revisions', id],
    queryFn: () => requestApi.getRevisions(id!),
    enabled: !!id && request?.status !== 'DRAFT',
    retry: false,
  });

  const isEditable = Boolean(request?.allowedActions?.includes('EDIT'));

  const handleApiError = (err: any, fallbackMessage: string) => {
    setSaveSuccess(null);

    if (err?.status === 409 || err?.code === 'CONCURRENCY_CONFLICT') {
      setIsConflict(true);
      setActionError(
        err?.message ||
          'Xung đột phiên bản dữ liệu: Hồ sơ đã được cập nhật ở nơi khác. Vui lòng tải lại dữ liệu mới nhất trước khi tiếp tục.'
      );
      return;
    }

    setIsConflict(false);
    const { fieldErrors, generalErrors } = extractFieldErrorsFromApiError(
      err,
      request?.formSchema
    );

    if (Object.keys(fieldErrors).length > 0) {
      formRef.current?.setFieldErrors(fieldErrors);
    }

    const baseMsg = err?.message || fallbackMessage;
    setActionError(
      generalErrors.length > 0 ? `${baseMsg} (${generalErrors.join('; ')})` : baseMsg
    );
  };

  const updateDraftMutation = useMutation({
    mutationFn: (formData: Record<string, unknown>) =>
      requestApi.updateDraft(id!, {
        formData,
        requestVersion: request!.requestVersion,
        editVersion: request!.editVersion ?? 0,
      }),
    onSuccess: (updated) => {
      setActionError(null);
      setIsConflict(false);
      setSaveSuccess('Đã lưu dữ liệu biểu mẫu.');
      queryClient.setQueryData(['request-detail', id], updated);
      queryClient.invalidateQueries({ queryKey: ['request-detail', id] });
    },
    onError: (err: any) => handleApiError(err, 'Lỗi khi lưu bản nháp'),
  });

  const submitMutation = useMutation({
    mutationFn: async (formData: Record<string, unknown>) => {
      let target = request!;
      if (formRef.current?.isDirty() || !target.workingCopyData) {
        target = await requestApi.updateDraft(id!, {
          formData,
          requestVersion: target.requestVersion,
          editVersion: target.editVersion ?? 0,
        });
        queryClient.setQueryData(['request-detail', id], target);
      }

      const idempotencyKey = crypto.randomUUID();
      return requestApi.submitRequest(
        id!,
        {
          requestVersion: target.requestVersion,
          editVersion: target.editVersion ?? 0,
        },
        idempotencyKey
      );
    },
    onSuccess: (updated) => {
      setActionError(null);
      setIsConflict(false);
      setSaveSuccess(null);
      queryClient.setQueryData(['request-detail', id], updated);
      queryClient.invalidateQueries({ queryKey: ['request-detail', id] });
      queryClient.invalidateQueries({ queryKey: ['my-requests'] });
    },
    onError: (err: any) => handleApiError(err, 'Lỗi khi gửi hồ sơ'),
  });

  const resubmitMutation = useMutation({
    mutationFn: async (formData: Record<string, unknown>) => {
      let target = request!;
      if (formRef.current?.isDirty() || !target.workingCopyData) {
        target = await requestApi.updateDraft(id!, {
          formData,
          requestVersion: target.requestVersion,
          editVersion: target.editVersion ?? 0,
        });
        queryClient.setQueryData(['request-detail', id], target);
      }

      const idempotencyKey = crypto.randomUUID();
      return requestApi.resubmitRequest(
        id!,
        {
          requestVersion: target.requestVersion,
          editVersion: target.editVersion ?? 0,
          baseRevisionId: target.currentRevisionId || '1',
        },
        idempotencyKey
      );
    },
    onSuccess: (updated) => {
      setActionError(null);
      setIsConflict(false);
      setSaveSuccess(null);
      queryClient.setQueryData(['request-detail', id], updated);
      queryClient.invalidateQueries({ queryKey: ['request-detail', id] });
      queryClient.invalidateQueries({ queryKey: ['my-requests'] });
    },
    onError: (err: any) => handleApiError(err, 'Lỗi khi gửi lại hồ sơ'),
  });

  const cancelMutation = useMutation({
    mutationFn: () => {
      const idempotencyKey = crypto.randomUUID();
      return requestApi.cancelRequest(
        id!,
        {
          requestVersion: request!.requestVersion,
          reason: cancelReason.trim(),
        },
        idempotencyKey
      );
    },
    onSuccess: (updated) => {
      setCancelModalOpen(false);
      setActionError(null);
      setIsConflict(false);
      queryClient.setQueryData(['request-detail', id], updated);
      queryClient.invalidateQueries({ queryKey: ['request-detail', id] });
      queryClient.invalidateQueries({ queryKey: ['my-requests'] });
    },
    onError: (err: any) => handleApiError(err, 'Lỗi khi hủy hồ sơ'),
  });

  const handleSaveDraft = async () => {
    setActionError(null);
    setSaveSuccess(null);
    const validData = await formRef.current?.validateAndGetData('draft');
    if (!validData) return;
    updateDraftMutation.mutate(validData);
  };

  const handleSubmitRequest = async () => {
    setActionError(null);
    setSaveSuccess(null);
    const validData = await formRef.current?.validateAndGetData('submit');
    if (!validData) return;
    submitMutation.mutate(validData);
  };

  const handleResubmitRequest = async () => {
    setActionError(null);
    setSaveSuccess(null);
    const validData = await formRef.current?.validateAndGetData('submit');
    if (!validData) return;
    resubmitMutation.mutate(validData);
  };

  const diffRows = useMemo(() => {
    if (!request || request.status !== 'RETURNED' || !request.formSchema?.fields) return [];
    const baseData = request.formData ?? {};
    const draftData = liveValues ?? request.workingCopyData ?? {};
    return request.formSchema.fields
      .map((field) => {
        const oldVal = baseData[field.key];
        const newVal = draftData[field.key];
        if (areFieldValuesEqual(field, oldVal, newVal)) return null;
        return {
          field,
          oldFormatted: formatFieldValueForDiff(field, oldVal),
          newFormatted: formatFieldValueForDiff(field, newVal),
          requiresRestart: field.affectsApproval !== false,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null);
  }, [request, liveValues]);

  if (isLoading || !request) {
    return <LoadingSpinner label="Đang tải chi tiết hồ sơ..." />;
  }

  const meta = getRequestStatusMeta(request.status);
  const displayValues = isEditable
    ? (request.workingCopyData ?? request.formData ?? {})
    : (request.formData ?? {});
  const formResetKey = `${request.id}:${request.requestVersion}:${request.editVersion ?? 0}:${request.status}`;
  const isBusy =
    updateDraftMutation.isPending || submitMutation.isPending || resubmitMutation.isPending;

  const isTerminal =
    request.status === 'APPROVED' ||
    request.status === 'REJECTED' ||
    request.status === 'CANCELLED';

  const steps = [
    {
      num: '1',
      title: 'Khởi tạo & Nháp',
      subtitle: request.status === 'DRAFT' ? 'Đang soạn thảo' : 'Đã nộp',
      state: request.status === 'DRAFT' ? ('active' as const) : ('done' as const),
    },
    {
      num: '2',
      title: 'Đang chờ duyệt',
      subtitle:
        request.status === 'PENDING'
          ? 'Đang xét duyệt'
          : request.status === 'RETURNED'
            ? 'Tạm dừng'
            : request.status === 'DRAFT'
              ? 'Chờ gửi'
              : 'Đã qua bước',
      state:
        request.status === 'PENDING'
          ? ('active' as const)
          : request.status === 'APPROVED' || request.status === 'REJECTED'
            ? ('done' as const)
            : request.status === 'RETURNED'
              ? ('warning' as const)
              : ('upcoming' as const),
    },
    {
      num: '3',
      title: 'Bổ sung hồ sơ',
      subtitle:
        request.status === 'RETURNED'
          ? 'Cần bổ sung'
          : (request.currentRevisionNo ?? 1) > 1
            ? `Đã gửi Rev #${request.currentRevisionNo}`
            : 'Không phát sinh',
      state:
        request.status === 'RETURNED'
          ? ('warning' as const)
          : (request.currentRevisionNo ?? 1) > 1
            ? ('done' as const)
            : ('upcoming' as const),
    },
    {
      num: '4',
      title: 'Kết thúc',
      subtitle:
        request.status === 'APPROVED'
          ? 'Đã duyệt'
          : request.status === 'REJECTED'
            ? 'Từ chối'
            : request.status === 'CANCELLED'
              ? 'Đã hủy'
              : 'Chờ xử lý',
      state: isTerminal ? ('done' as const) : ('upcoming' as const),
    },
  ];

  const stepIndexActive =
    request.status === 'DRAFT'
      ? 1
      : request.status === 'PENDING'
        ? 2
        : request.status === 'RETURNED'
          ? 3
          : 4;

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Header Card (Figma style) */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/my-requests"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200/70 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Danh sách hồ sơ
            </Link>
            <span className="font-mono text-xs font-semibold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-lg">
              {request.requestCode || 'CHƯA_CẤP'}
            </span>
            <Badge color={meta.color}>{meta.label}</Badge>
            <span className="inline-flex items-center gap-1 text-[11px] font-mono text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-100">
              Pin vId: {request.workflowVersionId}
            </span>
            {request.currentRevisionNo != null && (
              <span className="inline-flex items-center text-[11px] font-semibold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-100">
                Rev #{request.currentRevisionNo}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {request.allowedActions?.includes('CANCEL') && (
              <Button
                variant="outline"
                size="sm"
                className="border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 flex items-center gap-1.5"
                disabled={isBusy}
                onClick={() => setCancelModalOpen(true)}
              >
                <XCircle className="w-4 h-4" />
                Hủy hồ sơ
              </Button>
            )}

            {isEditable && (
              <Button
                variant="outline"
                size="sm"
                className="border-blue-200 bg-blue-50/70 text-blue-700 hover:bg-blue-100 flex items-center gap-1.5"
                onClick={handleSaveDraft}
                disabled={isBusy}
                isLoading={updateDraftMutation.isPending}
              >
                <Save className="w-4 h-4" />
                {request.status === 'RETURNED' ? 'Lưu thay đổi' : 'Lưu nháp'}
              </Button>
            )}

            {request.status === 'DRAFT' && request.allowedActions?.includes('SUBMIT') && (
              <Button
                size="sm"
                className="bg-blue-700 hover:bg-blue-800 text-white flex items-center gap-1.5"
                onClick={handleSubmitRequest}
                disabled={isBusy}
                isLoading={submitMutation.isPending}
              >
                <Play className="w-3.5 h-3.5" />
                Gửi phê duyệt
              </Button>
            )}

            {request.status === 'RETURNED' && request.allowedActions?.includes('RESUBMIT') && (
              <Button
                size="sm"
                className="bg-blue-700 hover:bg-blue-800 text-white flex items-center gap-1.5"
                onClick={handleResubmitRequest}
                disabled={isBusy}
                isLoading={resubmitMutation.isPending}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Gửi lại hồ sơ
              </Button>
            )}
          </div>
        </div>

        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">{request.title}</h1>
          <p className="text-xs text-slate-500 mt-1.5">
            Người đề xuất: <strong className="text-slate-700">{request.requesterName}</strong> · Quy
            trình: <strong className="text-slate-700">{request.workflowName}</strong> · Gửi lần đầu:{' '}
            <span className="font-mono">{formatDateTime(request.firstSubmittedAt)}</span>
          </p>
        </div>
      </div>

      {/* Sơ đồ tiến trình xử lý (Figma 4-step horizontal stepper) */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Sơ đồ tiến trình xử lý
            </span>
            <span className="text-xs font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md">
              Bước {stepIndexActive} / 4
            </span>
          </div>
          <span className="text-[11px] font-medium text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded-full">
            BR04 · Theo trạng thái hồ sơ
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {steps.map((step, idx) => (
            <div key={step.num} className="flex items-center gap-2">
              <div
                className={cn(
                  'flex-1 p-3 rounded-xl border flex items-center gap-3 transition-all',
                  step.state === 'active' && 'border-blue-600 bg-blue-50/40 ring-2 ring-blue-100',
                  step.state === 'done' && 'border-blue-200 bg-slate-50/70',
                  step.state === 'warning' && 'border-amber-400 bg-amber-50/60 ring-2 ring-amber-100',
                  step.state === 'upcoming' && 'border-slate-200 bg-slate-50/40 opacity-70'
                )}
              >
                <div
                  className={cn(
                    'w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0',
                    step.state === 'done' && 'bg-blue-700 text-white',
                    step.state === 'active' && 'bg-blue-600 text-white',
                    step.state === 'warning' && 'bg-amber-500 text-white',
                    step.state === 'upcoming' && 'bg-slate-200 text-slate-600'
                  )}
                >
                  {step.state === 'done' ? (
                    <Check className="w-4 h-4" />
                  ) : step.state === 'warning' ? (
                    '!'
                  ) : (
                    step.num
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">{step.title}</div>
                  <div className="text-[11px] text-slate-500 truncate">{step.subtitle}</div>
                </div>
              </div>
              {idx < steps.length - 1 && (
                <ArrowRight className="w-4 h-4 text-slate-300 shrink-0 hidden lg:block" />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Returned Banner */}
      {request.status === 'RETURNED' && (
        <Alert variant="warning" title="Hồ sơ đang ở trạng thái Cần bổ sung">
          Vui lòng chỉnh sửa thông tin biểu mẫu bên dưới và bấm <strong>Gửi lại hồ sơ</strong>.
          Nếu thay đổi trường có gắn nhãn <strong>Ảnh hưởng phê duyệt</strong>, hồ sơ sẽ quay lại
          duyệt từ bước đầu; nếu chỉ đổi trường bổ trợ, hồ sơ tiếp tục tại bước hiện tại.
        </Alert>
      )}

      {actionError && (
        <Alert variant="error">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{actionError}</span>
            {isConflict && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setActionError(null);
                  setIsConflict(false);
                  queryClient.invalidateQueries({ queryKey: ['request-detail', id] });
                }}
              >
                Tải lại dữ liệu
              </Button>
            )}
          </div>
        </Alert>
      )}

      {saveSuccess && !actionError && <Alert variant="success">{saveSuccess}</Alert>}

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          <Card
            title="Dữ liệu biểu mẫu"
            subtitle={
              isEditable
                ? 'Biểu mẫu được sinh động theo phiên bản quy trình đã gắn với hồ sơ'
                : 'Dữ liệu revision đã gửi (chỉ đọc)'
            }
            action={
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700">
                <Sparkles className="w-3.5 h-3.5" />
                FR05 · Pinned Schema
              </span>
            }
            className="rounded-2xl border-slate-200/90"
          >
            <DynamicFormRenderer
              ref={formRef}
              schema={request.formSchema}
              values={displayValues}
              readOnly={!isEditable}
              resetKey={formResetKey}
              onValuesChange={request.status === 'RETURNED' ? setLiveValues : undefined}
              onSubmit={
                request.status === 'DRAFT'
                  ? () => handleSubmitRequest()
                  : request.status === 'RETURNED'
                    ? () => handleResubmitRequest()
                    : undefined
              }
            />
          </Card>

          {/* So sánh thay đổi Revision (BR04) khi RETURNED */}
          {request.status === 'RETURNED' && (
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    So sánh thay đổi so với Revision #{request.currentRevisionNo || 1} (BR04)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Xem trước tác động khi gửi lại hồ sơ
                  </p>
                </div>
                {diffRows.length > 0 && (
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold',
                      diffRows.some((r) => r.requiresRestart)
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : 'bg-blue-50 text-blue-700 border border-blue-200'
                    )}
                  >
                    {diffRows.some((r) => r.requiresRestart) ? (
                      <>
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Dự kiến duyệt lại từ đầu
                      </>
                    ) : (
                      'Dự kiến giữ nguyên bước duyệt'
                    )}
                  </span>
                )}
              </div>

              {diffRows.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 italic">
                  Chưa có trường nào thay đổi so với dữ liệu revision đã gửi.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-100">
                      <tr>
                        <th className="px-5 py-3 font-semibold">Trường thay đổi</th>
                        <th className="px-5 py-3 font-semibold">Giá trị gốc</th>
                        <th className="px-5 py-3 font-semibold">Giá trị mới</th>
                        <th className="px-5 py-3 font-semibold text-right">Tác động BR04</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {diffRows.map((row) => (
                        <tr key={row.field.key}>
                          <td className="px-5 py-3 font-semibold text-slate-800">
                            {row.field.label}
                          </td>
                          <td className="px-5 py-3 text-slate-400 line-through break-all">
                            {row.oldFormatted}
                          </td>
                          <td className="px-5 py-3 text-blue-700 font-semibold break-all">
                            {row.newFormatted}
                          </td>
                          <td className="px-5 py-3 text-right">
                            <span
                              className={cn(
                                'inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold',
                                row.requiresRestart
                                  ? 'bg-rose-50 text-rose-700'
                                  : 'bg-blue-50 text-blue-700'
                              )}
                            >
                              {row.requiresRestart ? 'Duyệt lại từ đầu' : 'Giữ nguyên bước'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="space-y-6">
          <Card
            title="Thông tin quy trình"
            className="rounded-2xl border-slate-200/90"
          >
            <div className="space-y-3.5 text-sm">
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-xs text-slate-500">Trạng thái</span>
                <Badge color={meta.color}>{meta.label}</Badge>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-xs text-slate-500">Phiên bản gắn cố định</span>
                <span className="font-mono text-xs font-semibold text-slate-800">
                  #{request.workflowVersionId}
                </span>
              </div>
              <div className="py-1 border-b border-slate-100">
                <span className="text-xs text-slate-500">Gửi lần đầu</span>
                <div className="text-slate-800 font-medium mt-0.5 flex items-center gap-1.5 text-xs">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  {formatDateTime(request.firstSubmittedAt)}
                </div>
              </div>
              <div className="py-1">
                <span className="text-xs text-slate-500">Cập nhật lần cuối</span>
                <div className="text-slate-800 font-medium mt-0.5 flex items-center gap-1.5 text-xs">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  {formatDateTime(request.lastSubmittedAt)}
                </div>
              </div>
              {request.cancelReason && (
                <div className="pt-2 border-t border-slate-100">
                  <span className="text-xs text-rose-600 font-semibold">Lý do hủy</span>
                  <div className="text-rose-700 bg-rose-50 border border-rose-100 p-2.5 rounded-xl text-xs mt-1.5">
                    {request.cancelReason}
                  </div>
                </div>
              )}
            </div>
          </Card>

          {/* Revisions / Immutable Timeline Card */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Lịch sử các lần gửi (Revisions)</h3>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
                <Lock className="w-3 h-3" />
                Chỉ đọc
              </span>
            </div>
            <div className="p-5">
              {revisions && revisions.length > 0 ? (
                <div className="space-y-4">
                  {revisions.map((rev) => (
                    <div
                      key={rev.id}
                      className="relative pl-5 border-l-2 border-blue-200 pb-1 last:pb-0"
                    >
                      <span className="w-2.5 h-2.5 rounded-full bg-blue-600 absolute -left-[6px] top-1 ring-4 ring-white" />
                      <div className="flex items-center justify-between text-xs font-bold text-slate-900">
                        <span>Revision #{rev.revisionNo}</span>
                        <span className="text-[11px] text-slate-400 font-normal font-mono">
                          {formatDateTime(rev.submittedAt)}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-slate-600">
                        Người gửi: {rev.submittedByName}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <span
                          className={cn(
                            'inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full',
                            rev.restartRequired
                              ? 'text-amber-800 bg-amber-100'
                              : 'text-blue-700 bg-blue-50'
                          )}
                        >
                          {rev.restartRequired ? 'Duyệt lại từ đầu' : 'Tiếp tục bước duyệt'}
                        </span>
                        {rev.changedFields?.map((cf) => (
                          <span
                            key={cf}
                            className="inline-block text-[10px] font-mono text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded"
                          >
                            {cf}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500 italic">
                  {request.status === 'DRAFT'
                    ? 'Chưa có revision nào được gửi.'
                    : `Revision hiện tại: #${request.currentRevisionNo || 1}.`}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Cancel Modal */}
      <Modal
        isOpen={cancelModalOpen}
        onClose={() => setCancelModalOpen(false)}
        title="Xác nhận hủy hồ sơ"
        description="Sau khi hủy, hồ sơ sẽ chuyển sang trạng thái CANCELLED và không thể mở lại."
      >
        <div className="space-y-4">
          <Input
            label="Lý do hủy hồ sơ"
            required
            placeholder="Nhập lý do chi tiết..."
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
          />
          <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
            <Button variant="outline" onClick={() => setCancelModalOpen(false)}>
              Quay lại
            </Button>
            <Button
              variant="danger"
              disabled={!cancelReason.trim()}
              isLoading={cancelMutation.isPending}
              onClick={() => cancelMutation.mutate()}
            >
              Xác nhận hủy
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

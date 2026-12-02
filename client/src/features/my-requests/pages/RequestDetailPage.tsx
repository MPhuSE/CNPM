import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { apiClient, ApiError } from '@/shared/api/client';
import { ENDPOINTS } from '@/shared/api/endpoints';
import { requestApi } from '../api/requestApi';
import { DynamicFormHandle, DynamicFormRenderer } from '../components/DynamicFormRenderer';
import { extractFieldErrorsFromApiError } from '../utils/dynamicFormSchema';
import {
  analyzeDraftVersionMigration,
  canonicalJsonSignature,
  classifyRequestApiError,
  CommandKeyManager,
  DraftVersionMigrationAnalysis,
} from '../utils/commandSafety';
import { RequestRevisionSummary } from '@/shared/types/request';
import { FormFieldSchema, WorkflowSummary } from '@/shared/types/workflow';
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

interface PendingDetailMigration {
  targetVersionId: string;
  targetVersionNo?: number;
  targetWorkflowName?: string;
  analysis: DraftVersionMigrationAnalysis;
}

export const RequestDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const formRef = useRef<DynamicFormHandle>(null);
  const commandKeysRef = useRef(new CommandKeyManager());
  const inFlightLockRef = useRef(false);
  const syncedWorkingCopyRef = useRef<{
    requestVersion: number;
    editVersion: number;
    formDataSig: string;
  } | null>(null);
  const pendingRestoreValuesRef = useRef<Record<string, unknown> | null>(null);

  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [isConflict, setIsConflict] = useState(false);
  const [canRetrySafely, setCanRetrySafely] = useState(false);
  const [lastRetryAction, setLastRetryAction] = useState<'save' | 'submit' | 'resubmit' | null>(null);
  const [preservedConflictValues, setPreservedConflictValues] = useState<Record<string, unknown> | null>(null);
  const [conflictAwaitingConfirmation, setConflictAwaitingConfirmation] = useState(false);
  const [pendingMigration, setPendingMigration] = useState<PendingDetailMigration | null>(null);
  const [liveValues, setLiveValues] = useState<Record<string, unknown> | null>(null);
  const [timelinePage, setTimelinePage] = useState(0);
  const [selectedRevisionSnapshot, setSelectedRevisionSnapshot] = useState<RequestRevisionSummary | null>(null);

  const {
    data: request,
    isLoading,
    isError: isDetailError,
    error: detailError,
    refetch: refetchDetail,
  } = useQuery({
    queryKey: ['request-detail', id],
    queryFn: () => requestApi.getRequestDetail(id!),
    enabled: !!id,
  });

  const { data: availableWorkflows } = useQuery({
    queryKey: ['workflows-available'],
    queryFn: () => apiClient<WorkflowSummary[]>(ENDPOINTS.WORKFLOWS_AVAILABLE),
    enabled: request?.status === 'DRAFT',
    staleTime: 60_000,
  });

  const {
    data: revisions,
    isLoading: isRevisionsLoading,
    isError: isRevisionsError,
    error: revisionsError,
  } = useQuery({
    queryKey: ['request-revisions', id],
    queryFn: () => requestApi.getRevisions(id!),
    enabled: !!id && Boolean(request) && request?.status !== 'DRAFT',
    retry: false,
  });

  const {
    data: timelineData,
    isLoading: isTimelineLoading,
    isError: isTimelineError,
    error: timelineError,
  } = useQuery({
    queryKey: ['request-timeline', id, timelinePage],
    queryFn: () => requestApi.getTimeline(id!, { page: timelinePage, size: 10 }),
    enabled: !!id && Boolean(request),
    retry: false,
  });

  const isEditable = Boolean(request?.allowedActions?.includes('EDIT'));

  useEffect(() => {
    if (pendingRestoreValuesRef.current && request) {
      const toRestore = pendingRestoreValuesRef.current;
      pendingRestoreValuesRef.current = null;
      const timer = globalThis.setTimeout(() => {
        formRef.current?.applyValuesAsDirty(toRestore);
      }, 0);
      return () => globalThis.clearTimeout(timer);
    }
  }, [request]);

  const newerPublishedWorkflow = useMemo(() => {
    if (!request || request.status !== 'DRAFT' || !availableWorkflows) return null;
    const match =
      availableWorkflows.find((w) => request.workflowCode && w.code === request.workflowCode) ??
      availableWorkflows.find((w) => w.name === request.workflowName);
    if (!match?.activeVersionId || match.activeVersionId === request.workflowVersionId) {
      return null;
    }
    return match;
  }, [availableWorkflows, request]);

  const openMigrationModal = async (explicitTargetVersionId?: string) => {
    if (!request) return;
    const workflows = await queryClient.fetchQuery({
      queryKey: ['workflows-available'],
      queryFn: () => apiClient<WorkflowSummary[]>(ENDPOINTS.WORKFLOWS_AVAILABLE),
    });
    const matched =
      (explicitTargetVersionId && workflows.find((w) => w.activeVersionId === explicitTargetVersionId)) ||
      workflows.find((w) => request.workflowCode && w.code === request.workflowCode && w.activeVersionId) ||
      workflows.find((w) => w.name === request.workflowName && w.activeVersionId);

    const targetVersionId = explicitTargetVersionId || matched?.activeVersionId;
    if (!targetVersionId) return;

    const currentValues =
      formRef.current?.getCurrentValues() ??
      (isEditable ? (request.workingCopyData ?? request.formData ?? {}) : (request.formData ?? {}));
    const analysis = analyzeDraftVersionMigration(
      request.formSchema,
      matched?.formSchema,
      currentValues
    );

    setPendingMigration({
      targetVersionId,
      targetVersionNo: matched?.activeVersionNo ?? undefined,
      targetWorkflowName: matched?.name ?? request.workflowName,
      analysis,
    });
  };

  const handleApiError = async (
    err: any,
    fallbackMessage: string,
    retryAction: 'save' | 'submit' | 'resubmit' | null = null
  ) => {
    setSaveSuccess(null);
    const classified = classifyRequestApiError(err, fallbackMessage);

    if (classified.kind === 'VERSION_CLOSED') {
      setIsConflict(false);
      setCanRetrySafely(false);
      setLastRetryAction(null);
      setActionError(classified.message);
      await openMigrationModal(classified.targetVersionId);
      return;
    }

    if (classified.kind === 'CONFLICT_409') {
      if (isEditable && formRef.current?.isDirty()) {
        setPreservedConflictValues(formRef.current.getCurrentValues());
      }
      if (classified.code === 'IDEMPOTENCY_KEY_REUSED' && id && retryAction) {
        commandKeysRef.current.clear(`${retryAction}:${id}`);
      }
      setIsConflict(true);
      setCanRetrySafely(false);
      setLastRetryAction(null);
      setActionError(
        classified.message ||
          'Xung đột phiên bản dữ liệu: Hồ sơ đã được cập nhật ở nơi khác. Vui lòng tải lại dữ liệu mới nhất trước khi xác nhận lại.'
      );
      return;
    }

    setIsConflict(false);
    setCanRetrySafely(classified.canRetryWithSameKey);
    setLastRetryAction(classified.canRetryWithSameKey ? retryAction : null);

    const { fieldErrors, generalErrors } = extractFieldErrorsFromApiError(
      err,
      request?.formSchema
    );

    if (Object.keys(fieldErrors).length > 0) {
      formRef.current?.setFieldErrors(fieldErrors);
    }

    setActionError(
      generalErrors.length > 0 ? `${classified.message} (${generalErrors.join('; ')})` : classified.message
    );
  };

  const updateDraftMutation = useMutation({
    mutationFn: (formData: Record<string, unknown>) =>
      requestApi.updateDraft(id!, {
        formData,
        requestVersion: request!.requestVersion,
        editVersion: request!.editVersion ?? 0,
      }),
    onSuccess: (updated, formData) => {
      setActionError(null);
      setIsConflict(false);
      setCanRetrySafely(false);
      setLastRetryAction(null);
      setConflictAwaitingConfirmation(false);
      setPreservedConflictValues(null);
      setSaveSuccess('Đã lưu dữ liệu biểu mẫu.');
      syncedWorkingCopyRef.current = {
        requestVersion: updated.requestVersion,
        editVersion: updated.editVersion ?? 0,
        formDataSig: canonicalJsonSignature(formData),
      };
      queryClient.setQueryData(['request-detail', id], updated);
      queryClient.invalidateQueries({ queryKey: ['request-detail', id] });
    },
    onError: (err: any) => void handleApiError(err, 'Lỗi khi lưu bản nháp', 'save'),
    onSettled: () => {
      inFlightLockRef.current = false;
    },
  });

  const syncDraftIfNeeded = async (formData: Record<string, unknown>) => {
    let target = request!;
    const currentSig = canonicalJsonSignature(formData);
    const synced = syncedWorkingCopyRef.current;
    const alreadySyncedThisVersion =
      synced &&
      synced.requestVersion === target.requestVersion &&
      synced.editVersion === (target.editVersion ?? 0) &&
      synced.formDataSig === currentSig;

    if (!alreadySyncedThisVersion && (formRef.current?.isDirty() || !target.workingCopyData)) {
      target = await requestApi.updateDraft(id!, {
        formData,
        requestVersion: target.requestVersion,
        editVersion: target.editVersion ?? 0,
      });
      syncedWorkingCopyRef.current = {
        requestVersion: target.requestVersion,
        editVersion: target.editVersion ?? 0,
        formDataSig: currentSig,
      };
      queryClient.setQueryData(['request-detail', id], target);
    }

    return { target, currentSig };
  };

  const submitMutation = useMutation({
    mutationFn: async (formData: Record<string, unknown>) => {
      const { target, currentSig } = await syncDraftIfNeeded(formData);
      const submitPayload = {
        requestVersion: target.requestVersion,
        editVersion: target.editVersion ?? 0,
      };
      const submitSig = canonicalJsonSignature({ id, ...submitPayload, currentSig });
      const idempotencyKey = commandKeysRef.current.getOrCreateKey(`submit:${id}`, submitSig);
      return requestApi.submitRequest(id!, submitPayload, idempotencyKey);
    },
    onSuccess: (updated) => {
      commandKeysRef.current.clear();
      syncedWorkingCopyRef.current = null;
      setLiveValues(null);
      setActionError(null);
      setIsConflict(false);
      setCanRetrySafely(false);
      setLastRetryAction(null);
      setConflictAwaitingConfirmation(false);
      setPreservedConflictValues(null);
      setSaveSuccess(null);
      queryClient.setQueryData(['request-detail', id], updated);
      queryClient.invalidateQueries({ queryKey: ['request-detail', id] });
      queryClient.invalidateQueries({ queryKey: ['request-revisions', id] });
      queryClient.invalidateQueries({ queryKey: ['request-timeline', id] });
      queryClient.invalidateQueries({ queryKey: ['my-requests'] });
    },
    onError: (err: any) => void handleApiError(err, 'Lỗi khi gửi hồ sơ', 'submit'),
    onSettled: () => {
      inFlightLockRef.current = false;
    },
  });

  const resubmitMutation = useMutation({
    mutationFn: async (formData: Record<string, unknown>) => {
      const { target, currentSig } = await syncDraftIfNeeded(formData);
      const resubmitPayload = {
        requestVersion: target.requestVersion,
        editVersion: target.editVersion ?? 0,
        baseRevisionId: target.currentRevisionId || '1',
      };
      const resubmitSig = canonicalJsonSignature({ id, ...resubmitPayload, currentSig });
      const idempotencyKey = commandKeysRef.current.getOrCreateKey(`resubmit:${id}`, resubmitSig);
      return requestApi.resubmitRequest(id!, resubmitPayload, idempotencyKey);
    },
    onSuccess: (updated) => {
      commandKeysRef.current.clear();
      syncedWorkingCopyRef.current = null;
      setLiveValues(null);
      setActionError(null);
      setIsConflict(false);
      setCanRetrySafely(false);
      setLastRetryAction(null);
      setConflictAwaitingConfirmation(false);
      setPreservedConflictValues(null);
      setSaveSuccess(null);
      queryClient.setQueryData(['request-detail', id], updated);
      queryClient.invalidateQueries({ queryKey: ['request-detail', id] });
      queryClient.invalidateQueries({ queryKey: ['my-requests'] });
      queryClient.invalidateQueries({ queryKey: ['request-revisions', id] });
      queryClient.invalidateQueries({ queryKey: ['request-timeline', id] });
    },
    onError: (err: any) => void handleApiError(err, 'Lỗi khi gửi lại hồ sơ', 'resubmit'),
    onSettled: () => {
      inFlightLockRef.current = false;
    },
  });

  const migrateDraftVersionMutation = useMutation({
    mutationFn: async () => {
      if (!pendingMigration || !request) {
        throw new Error('Không có thông tin chuyển phiên bản');
      }
      const payload = {
        targetVersionId: pendingMigration.targetVersionId,
        requestVersion: request.requestVersion,
        editVersion: request.editVersion ?? 0,
      };
      const sig = canonicalJsonSignature({ id, ...payload });
      const key = commandKeysRef.current.getOrCreateKey(`draft-version:${id}`, sig);
      return requestApi.migrateDraftVersion(id!, payload, key);
    },
    onSuccess: (updated) => {
      const compatible = pendingMigration?.analysis.compatibleValues ?? {};
      pendingRestoreValuesRef.current =
        Object.keys(compatible).length > 0 ? compatible : null;
      commandKeysRef.current.clear(`draft-version:${id}`);
      commandKeysRef.current.clear(`submit:${id}`);
      syncedWorkingCopyRef.current = null;
      setPendingMigration(null);
      setActionError(null);
      setIsConflict(false);
      setCanRetrySafely(false);
      setSaveSuccess(
        'Đã cập nhật bản nháp sang phiên bản quy trình mới. Vui lòng rà soát dữ liệu và bấm Gửi phê duyệt.'
      );
      queryClient.setQueryData(['request-detail', id], updated);
      queryClient.invalidateQueries({ queryKey: ['request-detail', id] });
    },
    onError: (err: any) => {
      setPendingMigration(null);
      void handleApiError(err, 'Lỗi khi cập nhật phiên bản bản nháp', null);
    },
    onSettled: () => {
      inFlightLockRef.current = false;
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => {
      const payload = {
        requestVersion: request!.requestVersion,
        reason: cancelReason.trim(),
      };
      const cancelSig = canonicalJsonSignature({ id, ...payload });
      const idempotencyKey = commandKeysRef.current.getOrCreateKey(`cancel:${id}`, cancelSig);
      return requestApi.cancelRequest(id!, payload, idempotencyKey);
    },
    onSuccess: (updated) => {
      commandKeysRef.current.clear();
      setLiveValues(null);
      setCancelModalOpen(false);
      setActionError(null);
      setIsConflict(false);
      setCanRetrySafely(false);
      queryClient.setQueryData(['request-detail', id], updated);
      queryClient.invalidateQueries({ queryKey: ['request-detail', id] });
      queryClient.invalidateQueries({ queryKey: ['request-revisions', id] });
      queryClient.invalidateQueries({ queryKey: ['request-timeline', id] });
      queryClient.invalidateQueries({ queryKey: ['my-requests'] });
    },
    onError: (err: any) => void handleApiError(err, 'Lỗi khi hủy hồ sơ', null),
    onSettled: () => {
      inFlightLockRef.current = false;
    },
  });

  const handleSaveDraft = async () => {
    if (inFlightLockRef.current || isBusy) return;
    setActionError(null);
    setSaveSuccess(null);
    setCanRetrySafely(false);
    const validData = await formRef.current?.validateAndGetData('draft');
    if (!validData) return;
    inFlightLockRef.current = true;
    updateDraftMutation.mutate(validData);
  };

  const handleSubmitRequest = async () => {
    if (inFlightLockRef.current || isBusy) return;
    setActionError(null);
    setSaveSuccess(null);
    setCanRetrySafely(false);
    const validData = await formRef.current?.validateAndGetData('submit');
    if (!validData) return;
    inFlightLockRef.current = true;
    submitMutation.mutate(validData);
  };

  const handleResubmitRequest = async () => {
    if (inFlightLockRef.current || isBusy) return;
    setActionError(null);
    setSaveSuccess(null);
    setCanRetrySafely(false);
    const validData = await formRef.current?.validateAndGetData('submit');
    if (!validData) return;
    inFlightLockRef.current = true;
    resubmitMutation.mutate(validData);
  };

  const handleReloadAfterConflict = async () => {
    setActionError(null);
    setIsConflict(false);
    setCanRetrySafely(false);
    syncedWorkingCopyRef.current = null;
    await queryClient.refetchQueries({ queryKey: ['request-detail', id] });
    if (preservedConflictValues && Object.keys(preservedConflictValues).length > 0) {
      setConflictAwaitingConfirmation(true);
    }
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

  if (isLoading) {
    return <LoadingSpinner label="Đang tải chi tiết hồ sơ..." />;
  }

  if (isDetailError || !request) {
    const detailApiErr = detailError as Partial<ApiError> | null;
    const errStatus = detailApiErr?.status;
    if (errStatus === 403 || errStatus === 401) {
      return (
        <div
          data-testid="request-detail-no-access"
          className="max-w-xl mx-auto mt-10 bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-4 shadow-sm"
        >
          <Lock className="w-10 h-10 text-rose-500 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900">
            Bạn không có quyền xem hồ sơ này ({errStatus})
          </h2>
          <p className="text-sm text-slate-600">
            {detailApiErr?.message || 'Hồ sơ thuộc phạm vi tài khoản khác hoặc bạn không có quyền truy cập.'}
          </p>
          <Link to="/my-requests">
            <Button variant="outline">Quay lại Danh sách hồ sơ</Button>
          </Link>
        </div>
      );
    }

    if (errStatus === 404) {
      return (
        <div
          data-testid="request-detail-not-found"
          className="max-w-xl mx-auto mt-10 bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4 shadow-sm"
        >
          <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900">Không tìm thấy hồ sơ (404)</h2>
          <p className="text-sm text-slate-600">
            {detailApiErr?.message || 'Hồ sơ không tồn tại hoặc đã bị xóa.'}
          </p>
          <Link to="/my-requests">
            <Button variant="outline">Quay lại Danh sách hồ sơ</Button>
          </Link>
        </div>
      );
    }

    return (
      <div
        data-testid="request-detail-error"
        className="max-w-xl mx-auto mt-10 bg-white rounded-2xl border border-amber-200 p-8 text-center space-y-4 shadow-sm"
      >
        <AlertTriangle className="w-10 h-10 text-amber-600 mx-auto" />
        <h2 className="text-lg font-bold text-slate-900">Không thể tải chi tiết hồ sơ</h2>
        <p className="text-sm text-slate-600">
          {detailApiErr?.message || 'Lỗi kết nối máy chủ. Vui lòng thử lại.'}
        </p>
        <div className="flex justify-center gap-3">
          <Link to="/my-requests">
            <Button variant="outline">Danh sách hồ sơ</Button>
          </Link>
          <Button onClick={() => void refetchDetail()}>Thử lại</Button>
        </div>
      </div>
    );
  }

  const meta = getRequestStatusMeta(request.status);
  // Strictly bind submitted revisions to `request.formData`; never bind submitted view to `workingCopyData`.
  const isSubmittedRevisionView = !isEditable && request.status !== 'DRAFT';
  const displayValues = isSubmittedRevisionView
    ? (request.formData ?? {})
    : isEditable
      ? (request.workingCopyData ?? request.formData ?? {})
      : (request.formData ?? {});
  const formResetKey = `${request.id}:${request.requestVersion}:${request.editVersion ?? 0}:${request.status}:${request.currentRevisionId ?? 'none'}`;
  const isBusy =
    updateDraftMutation.isPending ||
    submitMutation.isPending ||
    resubmitMutation.isPending ||
    migrateDraftVersionMutation.isPending ||
    cancelMutation.isPending;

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

      {newerPublishedWorkflow && (
        <Alert variant="info" title={`Quy trình đã có phiên bản mới (v${newerPublishedWorkflow.activeVersionNo || '?'})`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>
              Bản nháp hiện đang gắn với phiên bản <strong>#{request.workflowVersionId}</strong>. Bạn có thể
              cập nhật sang phiên bản mới nhất trước khi gửi duyệt.
            </span>
            <Button
              variant="outline"
              size="sm"
              className="flex items-center gap-1.5"
              disabled={isBusy}
              onClick={() => void openMigrationModal(newerPublishedWorkflow.activeVersionId!)}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Cập nhật phiên bản bản nháp
            </Button>
          </div>
        </Alert>
      )}

      {actionError && (
        <Alert variant="error">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{actionError}</span>
            <div className="flex flex-wrap items-center gap-2">
              {canRetrySafely && lastRetryAction && (
                <Button
                  variant="outline"
                  size="sm"
                  isLoading={isBusy}
                  onClick={() => {
                    if (lastRetryAction === 'save') void handleSaveDraft();
                    if (lastRetryAction === 'submit') void handleSubmitRequest();
                    if (lastRetryAction === 'resubmit') void handleResubmitRequest();
                  }}
                >
                  Thử lại an toàn
                </Button>
              )}
              {isConflict && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void handleReloadAfterConflict()}
                >
                  Tải lại dữ liệu
                </Button>
              )}
            </div>
          </div>
        </Alert>
      )}

      {conflictAwaitingConfirmation && preservedConflictValues && isEditable && (
        <Alert variant="warning" title="Đã tải lại phiên bản mới nhất — cần xác nhận lại">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>
              Hệ thống đang giữ các thay đổi bạn đã nhập trước khi xảy ra xung đột (409). Bạn muốn
              áp dụng lại vào biểu mẫu để kiểm tra và gửi lại không?
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setPreservedConflictValues(null);
                  setConflictAwaitingConfirmation(false);
                }}
              >
                Dùng dữ liệu máy chủ
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  formRef.current?.applyValuesAsDirty(preservedConflictValues);
                  setPreservedConflictValues(null);
                  setConflictAwaitingConfirmation(false);
                  setSaveSuccess(
                    'Đã khôi phục nội dung bạn nhập trên phiên bản mới nhất. Vui lòng kiểm tra và bấm Lưu/Gửi.'
                  );
                }}
              >
                Giữ lại phần tôi đã nhập
              </Button>
            </div>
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

          {/* Revisions / Immutable Revision History Card */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Lịch sử các lần gửi (Revisions)</h3>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
                <Lock className="w-3 h-3" />
                Chỉ đọc
              </span>
            </div>
            <div className="p-5">
              {request.status === 'DRAFT' ? (
                <p className="text-xs text-slate-500 italic">Chưa có revision nào được gửi.</p>
              ) : isRevisionsLoading ? (
                <p className="text-xs text-slate-500">Đang tải lịch sử revision...</p>
              ) : isRevisionsError ? (
                <div className="text-xs space-y-1.5" data-testid="revisions-fallback">
                  {(revisionsError as Partial<ApiError>)?.status === 403 ? (
                    <p className="text-rose-600 font-medium">
                      Bạn không có quyền xem lịch sử revision (403).
                    </p>
                  ) : (
                    <>
                      <p className="text-slate-700 font-medium">
                        Revision hiện tại: #{request.currentRevisionNo || 1}
                      </p>
                      <p className="text-slate-400 italic">
                        Danh sách đầy đủ đang chờ endpoint <code>/api/v1/requests/{id}/revisions</code>.
                      </p>
                    </>
                  )}
                </div>
              ) : revisions && revisions.length > 0 ? (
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
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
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
                        {rev.formData && (
                          <button
                            type="button"
                            onClick={() => setSelectedRevisionSnapshot(rev)}
                            className="text-[10px] font-semibold text-blue-700 hover:underline ml-auto"
                          >
                            Xem snapshot
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500 italic">
                  Revision hiện tại: #{request.currentRevisionNo || 1}.
                </p>
              )}
            </div>
          </div>

          {/* Timeline Events Card (API-driven with explicit API placeholder) */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Dòng thời gian sự kiện</h3>
              <span className="text-[11px] font-mono text-slate-400">Timeline</span>
            </div>
            <div className="p-5">
              {isTimelineLoading ? (
                <p className="text-xs text-slate-500">Đang tải dòng thời gian...</p>
              ) : isTimelineError ? (
                (timelineError as Partial<ApiError>)?.status === 403 ? (
                  <p className="text-xs text-rose-600 font-medium" data-testid="timeline-no-access">
                    Bạn không có quyền xem dòng thời gian sự kiện (403).
                  </p>
                ) : (
                  <div
                    data-testid="request-timeline-placeholder"
                    className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-3.5 text-xs text-slate-500 space-y-1.5"
                  >
                    <div className="font-semibold text-slate-700">
                      Đang chờ API dòng thời gian sự kiện
                    </div>
                    <p className="leading-relaxed">
                      Frontend đã gắn endpoint{' '}
                      <code className="font-mono text-[11px] text-slate-700">
                        GET /api/v1/requests/{id}/timeline
                      </code>
                      ; lịch sử sự kiện chi tiết sẽ tự động hiển thị khi backend cung cấp API này.
                    </p>
                    {request.firstSubmittedAt && (
                      <div className="pt-1 text-[11px] text-slate-600">
                        Mốc ghi nhận sẵn: Gửi đầu {formatDateTime(request.firstSubmittedAt)}
                      </div>
                    )}
                  </div>
                )
              ) : timelineData && timelineData.items.length > 0 ? (
                <div className="space-y-3" data-testid="request-timeline-events">
                  {timelineData.items.map((ev) => (
                    <div
                      key={ev.id}
                      className="text-xs border-l-2 border-slate-200 pl-3 py-0.5 space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800">{ev.eventType}</span>
                        <span className="text-[11px] text-slate-400 font-mono">
                          {formatDateTime(ev.createdAt)}
                        </span>
                      </div>
                      <div className="text-slate-600">
                        {ev.actorName || 'Hệ thống'}
                        {ev.stepName ? ` · ${ev.stepName}` : ''}
                        {ev.revisionNo ? ` · Rev #${ev.revisionNo}` : ''}
                      </div>
                      {ev.reason && (
                        <div className="text-slate-500 italic">Lý do: {ev.reason}</div>
                      )}
                    </div>
                  ))}
                  {Number(timelineData.total || 0) > 10 && (
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px]">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={timelinePage <= 0}
                        onClick={() => setTimelinePage((p) => Math.max(0, p - 1))}
                      >
                        Trước
                      </Button>
                      <span className="text-slate-500">Trang {timelinePage + 1}</span>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={(timelinePage + 1) * 10 >= Number(timelineData.total || 0)}
                        onClick={() => setTimelinePage((p) => p + 1)}
                      >
                        Sau
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-500 italic">Chưa có sự kiện nào được ghi nhận.</p>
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
              onClick={() => {
                if (inFlightLockRef.current || cancelMutation.isPending) return;
                inFlightLockRef.current = true;
                cancelMutation.mutate();
              }}
            >
              Xác nhận hủy
            </Button>
          </div>
        </div>
      </Modal>

      {/* Draft-Version Migration Modal (WF03 draft-version) */}
      <Modal
        isOpen={Boolean(pendingMigration)}
        onClose={() => setPendingMigration(null)}
        title="Xác nhận cập nhật phiên bản cho bản nháp"
        description="Kiểm tra ảnh hưởng dữ liệu trước khi chuyển bản nháp sang phiên bản quy trình đang phát hành."
      >
        {pendingMigration && (
          <div className="space-y-4 text-sm">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
              <div>
                Phiên bản hiện tại: <strong>#{request.workflowVersionId}</strong> → Phiên bản đích:{' '}
                <strong>
                  #{pendingMigration.targetVersionId}
                  {pendingMigration.targetVersionNo ? ` (v${pendingMigration.targetVersionNo})` : ''}
                </strong>
              </div>
              <div className="text-slate-500">
                {Object.keys(pendingMigration.analysis.compatibleValues).length} trường tương thích sẽ được giữ nguyên.
              </div>
            </div>

            {pendingMigration.analysis.incompatibleFields.length > 0 && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-1.5">
                <div className="text-xs font-semibold text-amber-900">
                  Các trường không còn khớp với phiên bản mới (giá trị cũ được giữ để bạn đối chiếu):
                </div>
                <ul className="text-xs text-amber-800 list-disc pl-4 space-y-1">
                  {pendingMigration.analysis.incompatibleFields.map((item) => (
                    <li key={item.key}>
                      <strong>{item.label}</strong> (giá trị cũ: <code>{String(item.oldValue)}</code>):{' '}
                      {item.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {pendingMigration.analysis.addedRequiredFields.length > 0 && (
              <div className="rounded-xl bg-blue-50 border border-blue-200 p-3 space-y-1">
                <div className="text-xs font-semibold text-blue-900">
                  Trường bắt buộc mới cần điền thêm sau khi chuyển:
                </div>
                <div className="text-xs text-blue-800">
                  {pendingMigration.analysis.addedRequiredFields.map((f) => f.label).join(', ')}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
              <Button variant="outline" onClick={() => setPendingMigration(null)}>
                Hủy
              </Button>
              <Button
                isLoading={migrateDraftVersionMutation.isPending}
                onClick={() => {
                  if (inFlightLockRef.current || migrateDraftVersionMutation.isPending) return;
                  inFlightLockRef.current = true;
                  migrateDraftVersionMutation.mutate();
                }}
              >
                Xác nhận chuyển phiên bản
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Historical Revision Snapshot Modal (Strictly read-only) */}
      <Modal
        isOpen={Boolean(selectedRevisionSnapshot)}
        onClose={() => setSelectedRevisionSnapshot(null)}
        title={
          selectedRevisionSnapshot
            ? `Snapshot Revision #${selectedRevisionSnapshot.revisionNo} (Chỉ đọc)`
            : 'Snapshot Revision'
        }
        description="Dữ liệu bất biến tại thời điểm gửi revision, tách biệt hoàn toàn với bản đang soạn thảo (working copy)."
      >
        {selectedRevisionSnapshot && (
          <div className="space-y-4">
            <DynamicFormRenderer
              schema={request.formSchema}
              values={selectedRevisionSnapshot.formData ?? {}}
              readOnly
            />
            <div className="flex justify-end pt-2 border-t border-slate-100">
              <Button variant="outline" onClick={() => setSelectedRevisionSnapshot(null)}>
                Đóng
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

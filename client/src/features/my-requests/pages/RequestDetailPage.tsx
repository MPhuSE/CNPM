import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { requestApi } from '../api/requestApi';
import { DynamicFormRenderer } from '../components/DynamicFormRenderer';
import { AmendmentWorkspace } from '../components/AmendmentWorkspace';
import { RevisionHistoryPanel } from '../components/RevisionHistoryPanel';
import { RequestTimeline } from '../components/RequestTimeline';
import { CancelRequestModal } from '../components/CancelRequestModal';
import {
  ConflictOperation,
  ConflictRecoveryBanner,
  ConflictRecoveryState,
} from '../components/ConflictRecoveryBanner';
import { useAuth } from '@/app/providers/AuthProvider';
import { queryKeys } from '@/shared/api/queryKeys';
import { isTerminalRequestStatus, RequestDetail } from '@/shared/types/request';
import { Card } from '@/shared/ui/Card';
import { Button } from '@/shared/ui/Button';
import { Badge } from '@/shared/ui/Badge';
import { Alert } from '@/shared/ui/Alert';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { formatDateTime, getRequestStatusMeta } from '@/shared/utils/formatters';
import { ArrowLeft, Save, Send } from 'lucide-react';

export const RequestDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const principalId = user?.id ?? null;

  const [formData, setFormData] = useState<Record<string, any>>({});
  const [hasLocalEdits, setHasLocalEdits] = useState(false);
  const [amendmentReason, setAmendmentReason] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [conflictState, setConflictState] = useState<ConflictRecoveryState | null>(null);

  const lastSubmit = useRef<{ fingerprint: string; key: string } | null>(null);
  const lastResubmit = useRef<{ fingerprint: string; key: string } | null>(null);
  const lastCancel = useRef<{ fingerprint: string; key: string } | null>(null);

  const {
    data: request,
    isLoading,
    isError,
    error: requestError,
  } = useQuery({
    queryKey: queryKeys.requests.detail(principalId, id),
    queryFn: () => requestApi.getRequestDetail(id!),
    enabled: !!id && !!principalId,
    retry: false,
  });

  const { data: revisions = [] } = useQuery({
    queryKey: queryKeys.requests.revisions(principalId, id),
    queryFn: () => requestApi.getRevisions(id!),
    enabled: !!id && !!principalId && !!request && request.status !== 'DRAFT',
    retry: false,
  });

  const { data: workingCopy } = useQuery({
    queryKey: queryKeys.requests.edit(principalId, id),
    queryFn: () => requestApi.getEdit(id!),
    enabled:
      !!id &&
      !!principalId &&
      request?.status === 'RETURNED' &&
      Boolean(request?.allowedActions?.includes('EDIT')),
    retry: false,
  });

  const baseRevisionId = workingCopy?.baseRevisionId ?? request?.baseRevisionId ?? request?.currentRevisionId ?? null;

  const { data: baseRevisionDetail } = useQuery({
    queryKey: queryKeys.requests.revisionDetail(principalId, id, baseRevisionId ?? undefined),
    queryFn: () => requestApi.getRevisionDetail(id!, baseRevisionId!),
    enabled: !!id && !!principalId && request?.status === 'RETURNED' && !!baseRevisionId,
    retry: false,
  });

  // Reset local editor buffers only when navigating to a different request or switching principal
  useEffect(() => {
    setHasLocalEdits(false);
    setConflictState(null);
    setActionError(null);
    setFormErrors({});
    setAmendmentReason('');
    setCancelReason('');
    setCancelModalOpen(false);
  }, [id, principalId]);

  // Sync formData from server ONLY when user does NOT have unsaved edits or an active 409 conflict
  useEffect(() => {
    if (!request || hasLocalEdits || conflictState) return;
    if (request.status === 'RETURNED' && workingCopy?.formData) {
      setFormData(workingCopy.formData);
    } else {
      setFormData(request.workingCopyData || request.formData || {});
    }
  }, [request, workingCopy, hasLocalEdits, conflictState]);

  const invalidateAfterMutation = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.requests.detail(principalId, id) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.requests.edit(principalId, id) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.requests.revisions(principalId, id) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.requests.timeline(principalId, id) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.requests.all(principalId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all(principalId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all(principalId) }),
    ]);
  }, [queryClient, principalId, id]);

  const handleFieldChange = (key: string, value: any) => {
    setHasLocalEdits(true);
    setFormErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setFormData((prev) => ({ ...prev, [key]: value }));
  };

  const mapValidationErrors = (err: any) => {
    if (Array.isArray(err?.details) && err.details.length > 0) {
      const nextErrors: Record<string, string> = {};
      for (const detail of err.details) {
        if (detail?.field && detail?.reason) {
          nextErrors[detail.field] = detail.reason;
        }
      }
      setFormErrors(nextErrors);
    }
  };

  const handle409Conflict = async (
    operation: ConflictOperation,
    err: any,
    attemptedRequestVersion: number,
    attemptedEditVersion?: number,
    preservedReason?: string
  ) => {
    let latestServerDetail: RequestDetail | null = null;
    try {
      latestServerDetail = await requestApi.getRequestDetail(id!);
      queryClient.setQueryData(queryKeys.requests.detail(principalId, id), latestServerDetail);
    } catch {
      // Keep existing request snapshot if refresh fails
    }

    setCancelModalOpen(false);
    setActionError(null);
    setConflictState({
      operation,
      code: err?.code || 'CONCURRENCY_CONFLICT',
      message:
        err?.message ||
        'Dữ liệu hồ sơ hoặc phiên bản chỉnh sửa trên server đã thay đổi. Vui lòng kiểm tra và xác nhận lại.',
      attemptedRequestVersion,
      attemptedEditVersion,
      latestServerDetail,
      preservedReason,
      occurredAt: new Date().toISOString(),
    });
  };

  const sanitizePayloadFormData = () =>
    Object.fromEntries(Object.entries(formData).filter(([, value]) => value !== '' && value != null));

  const getEffectiveVersions = (override?: RequestDetail | null) => {
    const source = override ?? request;
    return {
      requestVersion: source!.requestVersion,
      editVersion: workingCopy?.editVersion ?? source!.editVersion ?? 0,
      baseRevisionId:
        workingCopy?.baseRevisionId ?? source?.baseRevisionId ?? source?.currentRevisionId ?? '1',
    };
  };

  // Save draft (DRAFT)
  const updateDraftMutation = useMutation({
    mutationFn: (override?: RequestDetail | null) => {
      const { requestVersion, editVersion } = getEffectiveVersions(override);
      return requestApi.updateDraft(id!, {
        formData: sanitizePayloadFormData(),
        requestVersion,
        editVersion,
      });
    },
    onSuccess: async (updated) => {
      setActionError(null);
      setFormErrors({});
      setConflictState(null);
      setHasLocalEdits(false);
      queryClient.setQueryData(queryKeys.requests.detail(principalId, id), updated);
      await invalidateAfterMutation();
    },
    onError: async (err: any) => {
      mapValidationErrors(err);
      if (err?.status === 409) {
        const { requestVersion, editVersion } = getEffectiveVersions(conflictState?.latestServerDetail);
        await handle409Conflict('SAVE_DRAFT', err, requestVersion, editVersion);
        return;
      }
      setActionError(err?.message || 'Lỗi khi lưu bản nháp');
    },
  });

  // Save working copy edit (RETURNED)
  const updateEditMutation = useMutation({
    mutationFn: async (override?: RequestDetail | null) => {
      const { requestVersion, editVersion } = getEffectiveVersions(override);
      return requestApi.updateEdit(id!, {
        formData: sanitizePayloadFormData(),
        requestVersion,
        editVersion,
      });
    },
    onSuccess: async (updated) => {
      setActionError(null);
      setFormErrors({});
      setConflictState(null);
      setHasLocalEdits(false);
      queryClient.setQueryData(queryKeys.requests.detail(principalId, id), updated);
      await invalidateAfterMutation();
    },
    onError: async (err: any) => {
      mapValidationErrors(err);
      if (err?.status === 409) {
        const { requestVersion, editVersion } = getEffectiveVersions(conflictState?.latestServerDetail);
        await handle409Conflict('SAVE_EDIT', err, requestVersion, editVersion, amendmentReason.trim() || undefined);
        return;
      }
      setActionError(err?.message || 'Lỗi khi lưu dữ liệu bổ sung');
    },
  });

  // First submit (DRAFT -> PENDING)
  const submitMutation = useMutation({
    mutationFn: (override?: RequestDetail | null) => {
      const { requestVersion, editVersion } = getEffectiveVersions(override);
      const payload = { requestVersion, editVersion };
      const fingerprint = JSON.stringify([id, payload.requestVersion, payload.editVersion]);
      if (lastSubmit.current?.fingerprint !== fingerprint) {
        lastSubmit.current = { fingerprint, key: crypto.randomUUID() };
      }
      return requestApi.submitRequest(id!, payload, lastSubmit.current.key);
    },
    onSuccess: async (submitted) => {
      setActionError(null);
      setFormErrors({});
      setConflictState(null);
      setHasLocalEdits(false);
      queryClient.setQueryData(queryKeys.requests.detail(principalId, id), submitted);
      await invalidateAfterMutation();
    },
    onError: async (err: any) => {
      mapValidationErrors(err);
      if (err?.status === 409) {
        const { requestVersion, editVersion } = getEffectiveVersions(conflictState?.latestServerDetail);
        await handle409Conflict('SUBMIT', err, requestVersion, editVersion);
        return;
      }
      setActionError(err?.message || 'Lỗi khi gửi hồ sơ');
    },
  });

  // Resubmit after amendment (RETURNED -> PENDING)
  // Note: saves working copy changes first when local edits are present so backend validates the latest formData.
  const resubmitMutation = useMutation({
    mutationFn: async (override?: RequestDetail | null) => {
      let currentSnapshot = override ?? request!;
      let { requestVersion, editVersion, baseRevisionId: resolvedBaseRevId } = getEffectiveVersions(currentSnapshot);

      if (hasLocalEdits) {
        const saved = await requestApi.updateEdit(id!, {
          formData: sanitizePayloadFormData(),
          requestVersion,
          editVersion,
        });
        currentSnapshot = saved;
        requestVersion = saved.requestVersion;
        editVersion = saved.editVersion ?? editVersion + 1;
        resolvedBaseRevId = saved.baseRevisionId ?? saved.currentRevisionId ?? resolvedBaseRevId;
      }

      const trimmedReason = amendmentReason.trim();
      const payload = {
        requestVersion,
        editVersion,
        baseRevisionId: resolvedBaseRevId,
        ...(trimmedReason ? { reason: trimmedReason } : {}),
      };
      const fingerprint = JSON.stringify([
        id,
        payload.requestVersion,
        payload.editVersion,
        payload.baseRevisionId,
        trimmedReason,
      ]);
      if (lastResubmit.current?.fingerprint !== fingerprint) {
        lastResubmit.current = { fingerprint, key: crypto.randomUUID() };
      }
      return requestApi.resubmitRequest(id!, payload, lastResubmit.current.key);
    },
    onSuccess: async (resubmitted) => {
      setActionError(null);
      setFormErrors({});
      setConflictState(null);
      setHasLocalEdits(false);
      setAmendmentReason('');
      queryClient.setQueryData(queryKeys.requests.detail(principalId, id), resubmitted);
      await invalidateAfterMutation();
    },
    onError: async (err: any) => {
      mapValidationErrors(err);
      if (err?.status === 409) {
        const { requestVersion, editVersion } = getEffectiveVersions(conflictState?.latestServerDetail);
        await handle409Conflict(
          'RESUBMIT',
          err,
          requestVersion,
          editVersion,
          amendmentReason.trim() || undefined
        );
        return;
      }
      setActionError(err?.message || 'Lỗi khi gửi lại hồ sơ');
    },
  });

  // Cancel request (DRAFT/PENDING/RETURNED -> CANCELLED)
  const cancelMutation = useMutation({
    mutationFn: (override?: RequestDetail | null) => {
      const target = override ?? request!;
      const trimmedReason = cancelReason.trim();
      const payload = {
        requestVersion: target.requestVersion,
        reason: trimmedReason,
      };
      const fingerprint = JSON.stringify([id, payload.requestVersion, payload.reason]);
      if (lastCancel.current?.fingerprint !== fingerprint) {
        lastCancel.current = { fingerprint, key: crypto.randomUUID() };
      }
      return requestApi.cancelRequest(id!, payload, lastCancel.current.key);
    },
    onSuccess: async (cancelled) => {
      setActionError(null);
      setConflictState(null);
      setCancelModalOpen(false);
      setCancelReason('');
      queryClient.setQueryData(queryKeys.requests.detail(principalId, id), cancelled);
      await invalidateAfterMutation();
    },
    onError: async (err: any) => {
      if (err?.status === 409) {
        const { requestVersion } = getEffectiveVersions(conflictState?.latestServerDetail);
        await handle409Conflict('CANCEL', err, requestVersion, undefined, cancelReason.trim());
        return;
      }
      setActionError(err?.message || 'Lỗi khi hủy hồ sơ');
    },
  });

  const handleConfirmConflictRetry = () => {
    if (!conflictState) return;
    const latest = conflictState.latestServerDetail ?? request;
    switch (conflictState.operation) {
      case 'SAVE_DRAFT':
        updateDraftMutation.mutate(latest);
        break;
      case 'SAVE_EDIT':
        updateEditMutation.mutate(latest);
        break;
      case 'SUBMIT':
        submitMutation.mutate(latest);
        break;
      case 'RESUBMIT':
        resubmitMutation.mutate(latest);
        break;
      case 'CANCEL':
        cancelMutation.mutate(latest);
        break;
    }
  };

  const handleDiscardLocalChanges = async () => {
    setConflictState(null);
    setHasLocalEdits(false);
    setAmendmentReason('');
    setCancelReason('');
    setFormErrors({});
    setActionError(null);
    await invalidateAfterMutation();
  };

  if (isLoading) {
    return <LoadingSpinner label="Đang tải chi tiết hồ sơ..." />;
  }

  if (isError || !request) {
    const errStatus = (requestError as any)?.status;
    return (
      <div className="max-w-2xl mx-auto py-10 space-y-4">
        <Alert
          variant={errStatus === 403 || errStatus === 404 ? 'warning' : 'error'}
          title={
            errStatus === 403 || errStatus === 404
              ? 'Không có quyền truy cập hoặc liên kết không còn hiệu lực'
              : 'Không thể tải chi tiết hồ sơ'
          }
        >
          {errStatus === 403 || errStatus === 404
            ? 'Hồ sơ này không tồn tại hoặc quyền truy cập hiện tại của bạn đã thay đổi. Lịch sử thông báo hoặc đường dẫn cũ không cấp quyền truy cập.'
            : (requestError as any)?.message || 'Đã xảy ra lỗi khi tải thông tin hồ sơ.'}
        </Alert>
        <Button variant="outline" size="sm" onClick={() => navigate('/my-requests')}>
          <ArrowLeft className="w-4 h-4 mr-1.5" />
          Về danh sách hồ sơ
        </Button>
      </div>
    );
  }

  const meta = getRequestStatusMeta(request.status);
  const isTerminal = isTerminalRequestStatus(request.status);
  const canEdit = !isTerminal && Boolean(request.allowedActions?.includes('EDIT'));
  const canSubmit = request.status === 'DRAFT' && Boolean(request.allowedActions?.includes('SUBMIT'));
  const canResubmit = request.status === 'RETURNED' && Boolean(request.allowedActions?.includes('RESUBMIT'));
  // AC 2.1: Terminal states MUST never display cancel action
  const canCancel = !isTerminal && Boolean(request.allowedActions?.includes('CANCEL'));
  const hasConflict = conflictState !== null;

  const isRetryingConflict =
    updateDraftMutation.isPending ||
    updateEditMutation.isPending ||
    submitMutation.isPending ||
    resubmitMutation.isPending ||
    cancelMutation.isPending;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl font-bold text-gray-900">{request.title}</h1>
            <Badge color={meta.color}>{meta.label}</Badge>
            {request.currentRevisionNo ? (
              <Badge color="indigo" size="sm">
                Revision #{request.currentRevisionNo}
              </Badge>
            ) : null}
          </div>
          <p className="text-xs text-gray-500 mt-1 font-mono">
            Mã: {request.requestCode || 'CHƯA_CẤP'} · Quy trình: {request.workflowName} · Người tạo:{' '}
            {request.requesterName} · v{request.requestVersion}
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {canCancel && (
            <Button
              variant="danger"
              size="sm"
              disabled={hasConflict}
              onClick={() => {
                setActionError(null);
                setCancelModalOpen(true);
              }}
            >
              Hủy hồ sơ
            </Button>
          )}

          {request.status === 'DRAFT' && canEdit && (
            <Button
              variant="outline"
              size="sm"
              disabled={hasConflict}
              onClick={() => updateDraftMutation.mutate(undefined)}
              isLoading={updateDraftMutation.isPending}
            >
              <Save className="w-4 h-4 mr-1.5" />
              Lưu nháp
            </Button>
          )}

          {canSubmit && (
            <Button
              size="sm"
              disabled={hasConflict}
              onClick={() => submitMutation.mutate(undefined)}
              isLoading={submitMutation.isPending}
            >
              <Send className="w-4 h-4 mr-1.5" />
              Gửi phê duyệt
            </Button>
          )}
        </div>
      </div>

      {/* 409 Conflict Recovery Banner (Preserves user input + requires re-confirmation) */}
      {conflictState && (
        <ConflictRecoveryBanner
          conflict={conflictState}
          isRetrying={isRetryingConflict}
          onConfirmRetry={handleConfirmConflictRetry}
          onDiscardLocalChanges={handleDiscardLocalChanges}
        />
      )}

      {actionError && !conflictState && (
        <Alert variant="error">{actionError}</Alert>
      )}

      {/* Main Content */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {request.status === 'RETURNED' ? (
            <AmendmentWorkspace
              request={request}
              workingCopy={workingCopy}
              baseRevision={baseRevisionDetail}
              formData={formData}
              onFormChange={handleFieldChange}
              amendmentReason={amendmentReason}
              onReasonChange={setAmendmentReason}
              formErrors={formErrors}
              canEdit={canEdit}
              canResubmit={canResubmit}
              hasConflict={hasConflict}
              isSavingEdit={updateEditMutation.isPending}
              isResubmitting={resubmitMutation.isPending}
              onSaveEdit={() => updateEditMutation.mutate(undefined)}
              onResubmit={() => resubmitMutation.mutate(undefined)}
            />
          ) : (
            <Card
              title={
                request.status === 'DRAFT'
                  ? 'Dữ liệu biểu mẫu (Bản nháp)'
                  : `Dữ liệu biểu mẫu đã gửi (Revision #${request.currentRevisionNo || 1} · Chỉ đọc)`
              }
            >
              <DynamicFormRenderer
                schema={request.formSchema}
                values={formData}
                onChange={handleFieldChange}
                readOnly={!canEdit || request.status !== 'DRAFT'}
                errors={formErrors}
              />
            </Card>
          )}

          {/* Readonly Historical Revisions Viewer */}
          {request.status !== 'DRAFT' && revisions.length > 0 && (
            <RevisionHistoryPanel
              requestId={request.id}
              principalId={principalId}
              currentRevisionId={request.currentRevisionId}
              currentFormData={request.formData}
              formSchema={request.formSchema}
              revisions={revisions}
            />
          )}

          {/* Revision-scoped Timeline */}
          <RequestTimeline
            requestId={request.id}
            principalId={principalId}
            revisions={revisions}
          />
        </div>

        {/* Right Sidebar Info */}
        <div className="space-y-6">
          <Card title="Thông tin quy trình">
            <div className="space-y-3 text-sm">
              <div>
                <span className="text-xs text-gray-500">Trạng thái:</span>
                <div className="font-semibold text-gray-900">{meta.label}</div>
              </div>
              {request.currentStepName && (
                <div>
                  <span className="text-xs text-gray-500">Bước hiện tại:</span>
                  <div className="font-medium text-gray-800">{request.currentStepName}</div>
                </div>
              )}
              <div>
                <span className="text-xs text-gray-500">Gửi lần đầu:</span>
                <div className="text-gray-800">{formatDateTime(request.firstSubmittedAt)}</div>
              </div>
              <div>
                <span className="text-xs text-gray-500">Gửi lại / cập nhật gần nhất:</span>
                <div className="text-gray-800">{formatDateTime(request.lastSubmittedAt)}</div>
              </div>
              {request.completedAt && (
                <div>
                  <span className="text-xs text-gray-500">Hoàn tất lúc:</span>
                  <div className="text-gray-800">{formatDateTime(request.completedAt)}</div>
                </div>
              )}
              {request.flags && request.flags.length > 0 && (
                <div>
                  <span className="text-xs text-gray-500">Cờ vận hành:</span>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {request.flags.map((flag) => (
                      <Badge key={flag} color="rose" size="sm">
                        {flag}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
              {request.cancelReason && (
                <div>
                  <span className="text-xs text-rose-500 font-semibold">Lý do hủy:</span>
                  <div className="text-rose-700 bg-rose-50 p-2 rounded text-xs mt-1">
                    {request.cancelReason}
                  </div>
                </div>
              )}
            </div>
          </Card>

          <Card title="Chú thích chính sách">
            <div className="space-y-2 text-xs text-gray-600">
              <p>
                • Các revision đã gửi được lưu bất biến và luôn ở chế độ <strong>readonly</strong>.
              </p>
              <p>
                • Khi server trả xung đột <strong>409</strong>, hệ thống giữ nguyên dữ liệu bạn đang nhập và yêu cầu xác nhận lại theo version mới nhất.
              </p>
              <p>
                • Quyền thao tác (<code>allowedActions</code>) và quyết định <code>restart / continue</code> được tính toán ở server.
              </p>
            </div>
          </Card>
        </div>
      </div>

      {/* Cancel Confirmation Modal (guarded against terminal states) */}
      <CancelRequestModal
        isOpen={cancelModalOpen}
        status={request.status}
        canCancel={canCancel}
        reason={cancelReason}
        onReasonChange={setCancelReason}
        onClose={() => setCancelModalOpen(false)}
        onConfirm={() => cancelMutation.mutate(undefined)}
        isSubmitting={cancelMutation.isPending}
        errorMessage={actionError}
      />
    </div>
  );
};

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { requestApi } from '../api/requestApi';
import { ControlledRequestForm } from '../components/ControlledRequestForm';
import { AmendmentWorkspace } from '../components/AmendmentWorkspace';
import { RevisionHistoryPanel } from '../components/RevisionHistoryPanel';
import { RequestTimeline } from '../components/RequestTimeline';
import { RequestCollaboration } from '../components/RequestCollaboration';
import { ExecutionStatusGraph } from '../components/ExecutionStatusGraph';
import { StageHistory } from '../components/StageHistory';
import { RequestHandoffPanel } from '@/features/workflow-builder/pages/HandoffPanel';
import { Link } from 'react-router-dom';
import { CancelRequestModal } from '../components/CancelRequestModal';
import { extractFieldErrorsFromApiError } from '../utils/dynamicFormSchema';
import {
  ConflictOperation,
  ConflictRecoveryBanner,
  ConflictRecoveryState,
} from '../components/ConflictRecoveryBanner';
import { useAuth } from '@/app/providers/AuthProvider';
import { queryKeys } from '@/shared/api/queryKeys';
import { isNetworkApiError } from '@/shared/api/client';
import { isTerminalRequestStatus, RequestDetail } from '@/shared/types/request';
import { Card } from '@/shared/ui/Card';
import { Input } from '@/shared/ui/Input';
import { Button } from '@/shared/ui/Button';
import { Badge } from '@/shared/ui/Badge';
import { Alert } from '@/shared/ui/Alert';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { formatDateTime, getRequestStatusMeta } from '@/shared/utils/formatters';
import { ArrowLeft, RefreshCw, Save, Send } from 'lucide-react';

export const RequestDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const principalId = user?.id ?? null;

  const [draftTitle, setDraftTitle] = useState('');
  const [formData, setFormData] = useState<Record<string, any>>({});
  const [hasLocalEdits, setHasLocalEdits] = useState(false);
  const [amendmentReason, setAmendmentReason] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [actionError, setActionError] = useState<{
    message: string;
    isNetwork: boolean;
    operation?: ConflictOperation;
  } | null>(null);
  const [conflictState, setConflictState] = useState<ConflictRecoveryState | null>(null);

  const lastSubmit = useRef<{ fingerprint: string; key: string } | null>(null);
  const lastResubmit = useRef<{ fingerprint: string; key: string } | null>(null);
  const lastCancel = useRef<{ fingerprint: string; key: string } | null>(null);
  const lastAttemptedVersions = useRef<{ requestVersion: number; editVersion?: number } | null>(null);

  const {
    data: request,
    isLoading,
    isError,
    error: requestError,
    refetch: refetchRequest,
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

  const baseRevisionId =
    workingCopy?.baseRevisionId ?? request?.baseRevisionId ?? request?.currentRevisionId ?? null;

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
    setDraftTitle('');
    setAmendmentReason('');
    setCancelReason('');
    setCancelModalOpen(false);
    lastAttemptedVersions.current = null;
  }, [id, principalId]);

  // Sync draftTitle & formData from server ONLY when user does NOT have unsaved edits or an active 409 conflict
  useEffect(() => {
    if (!request || hasLocalEdits || conflictState) return;
    setDraftTitle(request.title || '');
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

  const mapValidationErrors = (error: unknown) => {
    setFormErrors(extractFieldErrorsFromApiError(error, request?.formSchema).fieldErrors);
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

  const recordMutationError = (operation: ConflictOperation, err: any, fallbackMessage: string) => {
    setActionError({
      message: err?.message || fallbackMessage,
      isNetwork: isNetworkApiError(err),
      operation,
    });
  };

  // Save draft (DRAFT)
  const updateDraftMutation = useMutation({
    mutationFn: (override?: RequestDetail | null) => {
      const { requestVersion, editVersion } = getEffectiveVersions(override);
      lastAttemptedVersions.current = { requestVersion, editVersion };
      const trimmedTitle = draftTitle.trim();
      return requestApi.updateDraft(id!, {
        ...(trimmedTitle ? { title: trimmedTitle } : {}),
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
        const versions =
          lastAttemptedVersions.current ?? getEffectiveVersions(conflictState?.latestServerDetail);
        await handle409Conflict('SAVE_DRAFT', err, versions.requestVersion, versions.editVersion);
        return;
      }
      recordMutationError('SAVE_DRAFT', err, 'Lỗi khi lưu bản nháp');
    },
  });

  // Save working copy edit (RETURNED)
  const updateEditMutation = useMutation({
    mutationFn: async (override?: RequestDetail | null) => {
      const { requestVersion, editVersion } = getEffectiveVersions(override);
      lastAttemptedVersions.current = { requestVersion, editVersion };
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
        const versions =
          lastAttemptedVersions.current ?? getEffectiveVersions(conflictState?.latestServerDetail);
        await handle409Conflict(
          'SAVE_EDIT',
          err,
          versions.requestVersion,
          versions.editVersion,
          amendmentReason.trim() || undefined
        );
        return;
      }
      recordMutationError('SAVE_EDIT', err, 'Lỗi khi lưu dữ liệu bổ sung');
    },
  });

  // First submit (DRAFT -> PENDING)
  const submitMutation = useMutation({
    mutationFn: async (override?: RequestDetail | null) => {
      let currentSnapshot = override ?? request!;
      let { requestVersion, editVersion } = getEffectiveVersions(currentSnapshot);

      if (hasLocalEdits) {
        lastAttemptedVersions.current = { requestVersion, editVersion };
        const trimmedTitle = draftTitle.trim();
        const saved = await requestApi.updateDraft(id!, {
          ...(trimmedTitle ? { title: trimmedTitle } : {}),
          formData: sanitizePayloadFormData(),
          requestVersion,
          editVersion,
        });
        queryClient.setQueryData(queryKeys.requests.detail(principalId, id), saved);
        setHasLocalEdits(false);
        currentSnapshot = saved;
        requestVersion = saved.requestVersion;
        editVersion = saved.editVersion ?? editVersion + 1;
      }

      lastAttemptedVersions.current = { requestVersion, editVersion };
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
        const versions =
          lastAttemptedVersions.current ?? getEffectiveVersions(conflictState?.latestServerDetail);
        await handle409Conflict('SUBMIT', err, versions.requestVersion, versions.editVersion);
        return;
      }
      recordMutationError('SUBMIT', err, 'Lỗi khi gửi hồ sơ');
    },
  });

  // Resubmit after amendment (RETURNED -> PENDING)
  const resubmitMutation = useMutation({
    mutationFn: async (override?: RequestDetail | null) => {
      let currentSnapshot = override ?? request!;
      let {
        requestVersion,
        editVersion,
        baseRevisionId: resolvedBaseRevId,
      } = getEffectiveVersions(currentSnapshot);

      if (hasLocalEdits) {
        lastAttemptedVersions.current = { requestVersion, editVersion };
        const saved = await requestApi.updateEdit(id!, {
          formData: sanitizePayloadFormData(),
          requestVersion,
          editVersion,
        });
        queryClient.setQueryData(queryKeys.requests.detail(principalId, id), saved);
        setHasLocalEdits(false);
        currentSnapshot = saved;
        requestVersion = saved.requestVersion;
        editVersion = saved.editVersion ?? editVersion + 1;
        resolvedBaseRevId = saved.baseRevisionId ?? saved.currentRevisionId ?? resolvedBaseRevId;
      }

      lastAttemptedVersions.current = { requestVersion, editVersion };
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
        const versions =
          lastAttemptedVersions.current ?? getEffectiveVersions(conflictState?.latestServerDetail);
        await handle409Conflict(
          'RESUBMIT',
          err,
          versions.requestVersion,
          versions.editVersion,
          amendmentReason.trim() || undefined
        );
        return;
      }
      recordMutationError('RESUBMIT', err, 'Lỗi khi gửi lại hồ sơ');
    },
  });

  // Cancel request (DRAFT/PENDING/RETURNED -> CANCELLED)
  const cancelMutation = useMutation({
    mutationFn: (override?: RequestDetail | null) => {
      const target = override ?? request!;
      lastAttemptedVersions.current = { requestVersion: target.requestVersion };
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
        const versions =
          lastAttemptedVersions.current ?? getEffectiveVersions(conflictState?.latestServerDetail);
        await handle409Conflict('CANCEL', err, versions.requestVersion, undefined, cancelReason.trim());
        return;
      }
      recordMutationError('CANCEL', err, 'Lỗi khi hủy hồ sơ');
    },
  });

  const executeOperation = (op?: ConflictOperation, override?: RequestDetail | null) => {
    switch (op) {
      case 'SAVE_DRAFT':
        updateDraftMutation.mutate(override);
        break;
      case 'SAVE_EDIT':
        updateEditMutation.mutate(override);
        break;
      case 'SUBMIT':
        submitMutation.mutate(override);
        break;
      case 'RESUBMIT':
        resubmitMutation.mutate(override);
        break;
      case 'CANCEL':
        cancelMutation.mutate(override);
        break;
    }
  };

  const handleConfirmConflictRetry = () => {
    if (!conflictState) return;
    executeOperation(conflictState.operation, conflictState.latestServerDetail ?? request);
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
    const isNetErr = isNetworkApiError(requestError);
    return (
      <div className="max-w-2xl mx-auto py-8 sm:py-10 space-y-4">
        <Alert
          variant={errStatus === 403 || errStatus === 404 ? 'warning' : 'error'}
          title={
            isNetErr
              ? 'Mất kết nối mạng khi tải hồ sơ'
              : errStatus === 403 || errStatus === 404
              ? 'Không có quyền truy cập hoặc liên kết không còn hiệu lực'
              : 'Không thể tải chi tiết hồ sơ'
          }
        >
          {isNetErr
            ? (requestError as any)?.message
            : errStatus === 403 || errStatus === 404
            ? 'Hồ sơ này không tồn tại hoặc quyền truy cập hiện tại của bạn đã thay đổi. Lịch sử thông báo hoặc đường dẫn cũ không cấp quyền truy cập.'
            : (requestError as any)?.message || 'Đã xảy ra lỗi khi tải thông tin hồ sơ.'}
        </Alert>
        <div className="flex flex-wrap gap-2">
          {isNetErr && (
            <Button variant="primary" size="sm" onClick={() => refetchRequest()}>
              <RefreshCw className="w-4 h-4 mr-1.5" aria-hidden="true" />
              Thử tải lại
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => navigate('/my-requests')}>
            <ArrowLeft className="w-4 h-4 mr-1.5" aria-hidden="true" />
            Về danh sách hồ sơ
          </Button>
        </div>
      </div>
    );
  }

  const statusMeta = getRequestStatusMeta(request.status);
  const meta = request.workflowKind === 'WORKFLOW' && request.status === 'APPROVED'
    ? { ...statusMeta, label: 'Hoàn thành' }
    : request.workflowKind === 'WORKFLOW' && request.status === 'PENDING'
      ? { ...statusMeta, label: 'Đang thực hiện' }
      : statusMeta;
  const isTerminal = isTerminalRequestStatus(request.status);
  const canEdit = !isTerminal && Boolean(request.allowedActions?.includes('EDIT'));
  const canSubmit = request.status === 'DRAFT' && Boolean(request.allowedActions?.includes('SUBMIT'));
  const canResubmit = request.status === 'RETURNED' && Boolean(request.allowedActions?.includes('RESUBMIT'));
  const canCancel = !isTerminal && Boolean(request.allowedActions?.includes('CANCEL'));
  const hasConflict = conflictState !== null;

  const isMutating =
    updateDraftMutation.isPending ||
    updateEditMutation.isPending ||
    submitMutation.isPending ||
    resubmitMutation.isPending ||
    cancelMutation.isPending;

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 break-words">{request.title}</h1>
            <Badge color={meta.color} role="status" aria-label="Trạng thái hồ sơ">{meta.label}</Badge>
            {request.currentRevisionNo ? (
              <Badge color="blue" size="sm">
                Revision #{request.currentRevisionNo}
              </Badge>
            ) : null}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono break-words">
            Mã: {request.requestCode || 'CHƯA_CẤP'} · Quy trình: {request.workflowName} · Người tạo:{' '}
            {request.requesterName} · v{request.requestVersion}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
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
              <Save className="w-4 h-4 mr-1.5" aria-hidden="true" />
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
              <Send className="w-4 h-4 mr-1.5" aria-hidden="true" />
              Gửi phê duyệt
            </Button>
          )}
        </div>
      </div>

      {/* 409 Conflict Recovery Banner (Preserves user input + requires re-confirmation) */}
      {conflictState && (
        <ConflictRecoveryBanner
          conflict={conflictState}
          isRetrying={isMutating}
          onConfirmRetry={handleConfirmConflictRetry}
          onDiscardLocalChanges={handleDiscardLocalChanges}
        />
      )}

      {/* Network / Action Error Banner with Retry & Input Preservation */}
      {actionError && !conflictState && (
        <Alert
          variant="error"
          title={actionError.isNetwork ? 'Mất kết nối mạng (Dữ liệu đang nhập được giữ nguyên)' : undefined}
        >
          <div className="space-y-2">
            <p>{actionError.message}</p>
            {actionError.isNetwork && actionError.operation && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                isLoading={isMutating}
                onClick={() => executeOperation(actionError.operation, undefined)}
              >
                <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                Thử gửi lại thao tác vừa rồi
              </Button>
            )}
          </div>
        </Alert>
      )}

      {/* Main Content */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        <div className="lg:col-span-2 space-y-6 min-w-0">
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
              <div className="space-y-4">
                {request.status === 'DRAFT' && canEdit && (
                  <Input
                    id="draft-request-title"
                    label="Tiêu đề hồ sơ"
                    required
                    maxLength={250}
                    value={draftTitle}
                    onChange={(e) => {
                      setHasLocalEdits(true);
                      setDraftTitle(e.target.value);
                    }}
                  />
                )}
                <ControlledRequestForm
                  schema={request.formSchema}
                  values={formData}
                  attachments={{ requestId: request.id, revisionId: request.currentRevisionId }}
                  onChange={handleFieldChange}
                  readOnly={!canEdit || request.status !== 'DRAFT'}
                  errors={formErrors}
                />
              </div>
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
          {request.modelVersion === 2 && request.status !== 'DRAFT' && <>
            <ExecutionStatusGraph requestId={request.id} pending={request.status === 'PENDING'} />
            {request.workflowKind === 'WORKFLOW' && <StageHistory requestId={request.id} />}
            <RequestCollaboration requestId={request.id} />
          </>}
          {(request.status === 'APPROVED' || request.workflowKind === 'WORKFLOW')
            && <RequestHandoffPanel requestId={request.id} />}
          <RequestTimeline
            requestId={request.id}
            principalId={principalId}
            revisions={revisions}
          />
        </div>

        {/* Right Sidebar Info */}
        <div className="space-y-6 min-w-0">
          <Card title="Thông tin quy trình">
            <div className="space-y-3 text-sm">
              <div>
                <span className="text-xs text-slate-500 dark:text-slate-400">Trạng thái:</span>
                <div className="font-semibold text-slate-900 dark:text-slate-100">{meta.label}</div>
              </div>
              {request.amendmentOutcome && (
                <div className="rounded-lg bg-indigo-50 p-3 text-sm text-indigo-900" role="status">
                  <p>
                    {request.amendmentOutcome.restartRequired ? 'Duyệt lại từ bước ' : 'Tiếp tục tại bước '}
                    <strong>{request.amendmentOutcome.resumeStepName}</strong>
                  </p>
                  {request.amendmentOutcome.restartReason === 'COMPLEX_EXECUTION' && (
                    <p>Lịch sử quy trình có nhánh hoặc nhiều người duyệt chưa lưu đủ dữ liệu để tiếp tục.</p>
                  )}
                  {request.amendmentOutcome.restartReason === 'APPROVAL_FIELDS_CHANGED' && (
                    <p>Dữ liệu ảnh hưởng phê duyệt hoặc định tuyến đã thay đổi.</p>
                  )}
                  {request.amendmentOutcome.restartReason === 'RETURN_STEP_UNAVAILABLE' && (
                    <p>Lịch sử chưa xác định được bước yêu cầu bổ sung.</p>
                  )}
                </div>
              )}
              {request.modelVersion === 2 && !!request.activeSteps?.length && (
                <div className="space-y-1">
                  <span className="text-slate-500 dark:text-slate-400">Bước đang xử lý</span>
                  <ul className="space-y-1 text-slate-800 dark:text-slate-200">
                    {request.activeSteps.map((step) => <li key={step.id}>
                      {step.name}
                      {step.dueAt && <span className="ml-2 text-slate-500 dark:text-slate-400">{formatDateTime(step.dueAt)}</span>}
                      {step.childRequestId && <Link className="ml-2 text-blue-600 dark:text-blue-400 underline"
                        to={`/my-requests/${step.childRequestId}`}>Hồ sơ con #{step.childRequestId}</Link>}
                    </li>)}
                  </ul>
                </div>
              )}
              {request.modelVersion !== 2 && request.currentStepName && (
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400">Bước hiện tại:</span>
                  <div className="font-medium text-slate-800 dark:text-slate-200">{request.currentStepName}</div>
                </div>
              )}
              <div>
                <span className="text-xs text-slate-500 dark:text-slate-400">Gửi lần đầu:</span>
                <div className="text-slate-800 dark:text-slate-200">{formatDateTime(request.firstSubmittedAt)}</div>
              </div>
              <div>
                <span className="text-xs text-slate-500 dark:text-slate-400">Gửi lại / cập nhật gần nhất:</span>
                <div className="text-slate-800 dark:text-slate-200">{formatDateTime(request.lastSubmittedAt)}</div>
              </div>
              {request.completedAt && (
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400">Hoàn tất lúc:</span>
                  <div className="text-slate-800 dark:text-slate-200">{formatDateTime(request.completedAt)}</div>
                </div>
              )}
              {request.flags && request.flags.length > 0 && (
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400">Cờ vận hành:</span>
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
                  <span className="text-xs text-rose-500 dark:text-rose-400 font-semibold">Lý do hủy:</span>
                  <div className="text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200/70 dark:border-rose-800/60 p-2 rounded text-xs mt-1 break-words">
                    {request.cancelReason}
                  </div>
                </div>
              )}
            </div>
          </Card>

          <Card title="Chú thích chính sách">
            <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <p>
                • Các revision đã gửi được lưu bất biến và luôn ở chế độ <strong className="text-slate-800 dark:text-slate-100">readonly</strong>.
              </p>
              <p>
                • Khi server trả xung đột <strong className="text-slate-800 dark:text-slate-100">409</strong> hoặc mất kết nối mạng, hệ thống giữ nguyên dữ liệu bạn đang nhập và yêu cầu xác nhận/thử lại.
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
        errorMessage={actionError?.message ?? null}
      />
    </div>
  );
};

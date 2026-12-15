import React, { useRef, useState } from 'react';
import { useAuth } from '@/app/providers/AuthProvider';
import { queryKeys } from '@/shared/api/queryKeys';
import { useCommandKey } from '@/shared/api/useCommandKey';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { taskApi } from '../api/taskApi';
import { WorkCompletionPanel } from '../components/WorkCompletionPanel';
import { RequestCollaboration } from '@/features/my-requests/components/RequestCollaboration';
import {
  canExecuteTaskAction,
  classifyTaskCommandError,
  formatTaskFieldDisplay,
  getOrderedFormEntries,
  invalidateTaskRelatedQueries,
} from '../utils/taskDecisionSafety';
import { Card } from '@/shared/ui/Card';
import { Button } from '@/shared/ui/Button';
import { Badge } from '@/shared/ui/Badge';
import { Alert } from '@/shared/ui/Alert';
import { Modal } from '@/shared/ui/Modal';
import { Input } from '@/shared/ui/Input';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { formatDateTime, getTaskStatusMeta } from '@/shared/utils/formatters';
import { TaskAction } from '@/shared/types/task';
import { Check, X, RotateCcw, Hand, ArrowLeft, RefreshCw } from 'lucide-react';

interface ActionBannerState {
  variant: 'error' | 'warning' | 'success' | 'info';
  title?: string;
  message: string;
  canRetrySafe?: boolean;
  actionForRetry?: 'CLAIM';
  showReload?: boolean;
}

interface ModalErrorState {
  message: string;
  reasonError?: string;
  canRetrySafe?: boolean;
}

interface ConflictDraftState {
  action: TaskAction;
  reason: string;
  staleTaskVersion: number;
}

function describeActionLock(reason?: string | null) {
  return reason === 'ROUTING_ERROR'
    ? 'Tác vụ đang chờ quản trị viên xử lý sự cố điều phối.'
    : reason;
}

export const TaskDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const principalId = user?.id;
  const queryClient = useQueryClient();
  const claimKey = useCommandKey();
  const decisionKey = useCommandKey();
  const inFlightLockRef = useRef(false);

  const [decisionModalOpen, setDecisionModalOpen] = useState(false);
  const [selectedAction, setSelectedAction] = useState<TaskAction | null>(null);
  const [reason, setReason] = useState('');
  const [reasonTouched, setReasonTouched] = useState(false);
  const [modalError, setModalError] = useState<ModalErrorState | null>(null);
  const [actionBanner, setActionBanner] = useState<ActionBannerState | null>(null);
  const [conflictDraft, setConflictDraft] = useState<ConflictDraftState | null>(null);

  const handleBack = () => {
    if (location.state?.returnTo) {
      navigate(location.state.returnTo);
    } else {
      navigate('/inbox');
    }
  };

  const {
    data: task,
    isLoading,
    error: taskError,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: queryKeys.tasks.detail(principalId, id),
    queryFn: () => taskApi.getTaskDetail(id!),
    enabled: !!id,
  });

  const claimMutation = useMutation({
    mutationFn: () => {
      const payload = {
        taskVersion: task!.taskVersion,
        requestVersion: task!.requestVersion,
        revisionId: task!.revisionId,
      };
      return taskApi.claimTask(id!, payload, claimKey(`task-claim:${id!}`, payload));
    },
    onSuccess: async (updatedTask) => {
      queryClient.setQueryData(queryKeys.tasks.detail(principalId, id), updatedTask);
      setConflictDraft(null);
      setActionBanner({
        variant: 'success',
        title: 'Nhận việc thành công',
        message: 'Bạn đã nhận nhiệm vụ này và có thể thực hiện phê duyệt cho revision hiện tại.',
      });
      await invalidateTaskRelatedQueries(queryClient, principalId, id, updatedTask.requestId);
    },
    onError: (err: unknown) => {
      const classified = classifyTaskCommandError(err, 'Không thể nhận tác vụ');
      if (classified.kind === 'CONFLICT') {
        setActionBanner({
          variant: 'error',
          title: 'Xung đột dữ liệu (409)',
          message:
            classified.message ||
            'Nhiệm vụ đã được người khác nhận hoặc hồ sơ vừa cập nhật. Vui lòng tải lại nhiệm vụ (không tự gửi lại thao tác cũ).',
          showReload: true,
        });
        return;
      }

      if (classified.kind === 'RETRYABLE_TIMEOUT') {
        setActionBanner({
          variant: 'error',
          title: 'Quá thời gian chờ / Lỗi kết nối',
          message: classified.message,
          canRetrySafe: true,
          actionForRetry: 'CLAIM',
        });
        return;
      }

      setActionBanner({
        variant: 'error',
        title: classified.kind === 'FORBIDDEN' ? 'Không đủ quyền' : 'Không thể nhận tác vụ',
        message: classified.message,
      });
    },
    onSettled: () => {
      inFlightLockRef.current = false;
    },
  });

  const decisionMutation = useMutation({
    mutationFn: () => {
      const payload = {
        action: selectedAction!,
        reason: reason.trim() || null,
        taskVersion: task!.taskVersion,
        requestVersion: task!.requestVersion,
        revisionId: task!.revisionId,
      };
      return taskApi.decideTask(id!, payload, decisionKey(`task-decision:${id!}`, payload));
    },
    onSuccess: async () => {
      setDecisionModalOpen(false);
      setModalError(null);
      setActionBanner(null);
      setConflictDraft(null);
      await invalidateTaskRelatedQueries(queryClient, principalId, id, task?.requestId);
      if (location.state?.returnTo) {
        navigate(location.state.returnTo);
      } else {
        navigate('/inbox');
      }
    },
    onError: (err: unknown) => {
      const classified = classifyTaskCommandError(err, 'Không thể thực hiện quyết định');
      if (classified.kind === 'CONFLICT' && selectedAction && task) {
        setConflictDraft({
          action: selectedAction,
          reason,
          staleTaskVersion: task.taskVersion,
        });
        setDecisionModalOpen(false);
        setModalError(null);
        setActionBanner({
          variant: 'error',
          title: 'Xung đột dữ liệu (409)',
          message:
            classified.message ||
            'Quyết định chưa được ghi nhận vì nhiệm vụ hoặc hồ sơ đã có thay đổi mới. Hệ thống không tự gửi lại payload cũ; vui lòng bấm "Tải lại nhiệm vụ" để kiểm tra.',
          showReload: true,
        });
        return;
      }

      if (classified.kind === 'RETRYABLE_TIMEOUT') {
        setModalError({
          message: classified.message,
          canRetrySafe: true,
        });
        return;
      }

      setModalError({
        message: classified.message,
        reasonError: classified.reasonError,
      });
    },
    onSettled: () => {
      inFlightLockRef.current = false;
    },
  });

  const isCommandBusy = claimMutation.isPending || decisionMutation.isPending;

  const triggerClaim = () => {
    if (!task || inFlightLockRef.current || isCommandBusy) {
      return;
    }
    inFlightLockRef.current = true;
    setActionBanner(null);
    claimMutation.mutate();
  };

  const triggerDecisionSubmit = () => {
    if (!task || !selectedAction || inFlightLockRef.current || isCommandBusy) {
      return;
    }
    if (selectedAction !== 'APPROVE' && !reason.trim()) {
      setReasonTouched(true);
      setModalError({
        message: 'Vui lòng cung cấp lý do hợp lệ trước khi xác nhận.',
        reasonError: 'Lý do là bắt buộc và không được chỉ chứa khoảng trắng.',
      });
      return;
    }
    inFlightLockRef.current = true;
    setModalError(null);
    decisionMutation.mutate();
  };

  const handleReloadAfterConflict = async () => {
    const result = await refetch();
    const latest = result.data;
    if (!latest) return;

    if (!conflictDraft) {
      setActionBanner(null);
      return;
    }

    if (canExecuteTaskAction(latest, conflictDraft.action)) {
      setActionBanner({
        variant: 'info',
        title: 'Đã tải lại phiên bản mới nhất',
        message: `Đã cập nhật taskVersion ${latest.taskVersion}, requestVersion ${latest.requestVersion} (Revision #${latest.revisionNo}). Lý do bạn đã nhập được giữ lại để kiểm tra và xác nhận thủ công.`,
      });
    } else {
      setConflictDraft(null);
      setActionBanner({
        variant: 'warning',
        title: 'Nhiệm vụ đã thay đổi trạng thái',
        message:
          describeActionLock(latest.actionLockReason) ||
          'Sau khi tải lại, nhiệm vụ không còn ở trạng thái cho phép thực hiện thao tác trước đó.',
      });
    }
  };

  if (isLoading) {
    return <LoadingSpinner label="Đang tải chi tiết nhiệm vụ..." />;
  }

  if (taskError || !task) {
    const loadErr = classifyTaskCommandError(taskError);
    if (loadErr.kind === 'FORBIDDEN') {
      return (
        <div className="space-y-4">
          <Alert variant="warning" title="Không có quyền truy cập nhiệm vụ">
            {loadErr.message}
          </Alert>
          <Button variant="outline" onClick={() => navigate('/inbox')}>
            Quay về Hộp thư duyệt
          </Button>
        </div>
      );
    }

    if (loadErr.kind === 'NOT_FOUND') {
      return (
        <div className="space-y-4">
          <Alert variant="warning" title="Không tìm thấy nhiệm vụ">
            {loadErr.message}
          </Alert>
          <Button variant="outline" onClick={() => navigate('/inbox')}>
            Quay về Hộp thư duyệt
          </Button>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <Alert variant="error" title="Không thể tải chi tiết nhiệm vụ">
          {loadErr.message || 'Đã xảy ra lỗi khi tải thông tin nhiệm vụ.'}
        </Alert>
        <div className="flex items-center gap-3">
          <Button onClick={() => refetch()} isLoading={isFetching}>
            Thử lại
          </Button>
          <Button variant="outline" onClick={() => navigate('/inbox')}>
            Quay về Hộp thư duyệt
          </Button>
        </div>
      </div>
    );
  }

  const meta = getTaskStatusMeta(task.status, task.assignmentState);
  const canClaim = canExecuteTaskAction(task, 'CLAIM');
  const canApprove = canExecuteTaskAction(task, 'APPROVE');
  const canRequestChanges = canExecuteTaskAction(task, 'REQUEST_CHANGES');
  const canReject = canExecuteTaskAction(task, 'REJECT');
  const orderedFormEntries = getOrderedFormEntries(task.formData, task.formSchema);

  const openDecision = (action: TaskAction, preservedReason?: string) => {
    const nextReason =
      preservedReason !== undefined
        ? preservedReason
        : conflictDraft && conflictDraft.action === action
        ? conflictDraft.reason
        : '';
    setSelectedAction(action);
    setReason(nextReason);
    setReasonTouched(false);
    setModalError(null);
    setDecisionModalOpen(true);
  };

  const inlineReasonError =
    modalError?.reasonError ||
    (selectedAction !== 'APPROVE' && reasonTouched && !reason.trim()
      ? 'Lý do bắt buộc nhập và không được chỉ chứa khoảng trắng.'
      : undefined);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl font-bold text-gray-900">{task.requestTitle}</h1>
            <Badge color={meta.color}>{meta.label}</Badge>
          </div>
          <p className="text-xs text-gray-500 mt-1 font-mono">
            Hồ sơ: {task.requestCode || '—'} · Bước: {task.stepName} · Revision #{task.revisionNo} ·
            taskVersion {task.taskVersion} · requestVersion {task.requestVersion}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {canClaim && (
            <Button
              className="flex items-center gap-2"
              onClick={triggerClaim}
              isLoading={claimMutation.isPending}
              disabled={isCommandBusy}
            >
              <Hand className="w-4 h-4" />
              Nhận việc (Claim)
            </Button>
          )}

          {canApprove && (
            <Button
              variant="primary"
              className="bg-emerald-600 hover:bg-emerald-700 focus:ring-emerald-500 flex items-center gap-2"
              onClick={() => openDecision('APPROVE')}
              disabled={isCommandBusy}
            >
              <Check className="w-4 h-4" />
              Chấp thuận
            </Button>
          )}

          {canRequestChanges && (
            <Button
              variant="secondary"
              className="flex items-center gap-2"
              onClick={() => openDecision('REQUEST_CHANGES')}
              disabled={isCommandBusy}
            >
              <RotateCcw className="w-4 h-4" />
              Yêu cầu bổ sung
            </Button>
          )}

          {canReject && (
            <Button
              variant="danger"
              className="flex items-center gap-2"
              onClick={() => openDecision('REJECT')}
              disabled={isCommandBusy}
            >
              <X className="w-4 h-4" />
              Từ chối
            </Button>
          )}
        </div>
      </div>

      {actionBanner && (
        <Alert variant={actionBanner.variant} title={actionBanner.title} className="mb-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <span>{actionBanner.message}</span>
            <div className="flex items-center gap-2 shrink-0">
              {actionBanner.showReload && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleReloadAfterConflict}
                  isLoading={isFetching}
                  className="flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Tải lại nhiệm vụ
                </Button>
              )}
              {actionBanner.canRetrySafe && actionBanner.actionForRetry === 'CLAIM' && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={triggerClaim}
                  isLoading={claimMutation.isPending}
                  disabled={isCommandBusy}
                >
                  Thử lại an toàn
                </Button>
              )}
              {conflictDraft &&
                !actionBanner.showReload &&
                canExecuteTaskAction(task, conflictDraft.action) && (
                  <Button
                    size="sm"
                    onClick={() => openDecision(conflictDraft.action, conflictDraft.reason)}
                    disabled={isCommandBusy}
                  >
                    Mở lại với lý do đã nhập
                  </Button>
                )}
            </div>
          </div>
        </Alert>
      )}

      {task.actionLockReason && (
        <Alert variant="warning" className="mb-4">
          {describeActionLock(task.actionLockReason)}
        </Alert>
      )}

      {task.assignmentState === 'NEEDS_ASSIGNMENT' && (
        <Alert variant="warning" className="mb-4">
          Nhiệm vụ này đang ở trạng thái <strong>Cần phân công</strong> (chưa có người duyệt hợp lệ hoặc phòng ban chưa có quản lý). Quản trị viên cần phân công lại tại màn hình Điều phối trước khi có thể phê duyệt.
        </Alert>
      )}

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {task.allowedActions?.includes('COMPLETE_WORK') && <WorkCompletionPanel
            key={task.id} task={task} onRefresh={refetch} onComplete={async () => {
              await invalidateTaskRelatedQueries(queryClient, principalId, id, task.requestId);
              handleBack();
            }}
          />}
          <Card title="Nội dung hồ sơ cần xét duyệt (Revision snapshot)">
            {orderedFormEntries.length === 0 ? (
              <p className="text-sm text-gray-400 italic">Không có dữ liệu trong biểu mẫu này.</p>
            ) : (
              <div className="space-y-3">
                {orderedFormEntries.map((entry) => {
                  const formatted = formatTaskFieldDisplay(entry.value, entry.fieldType);
                  return (
                    <div key={entry.key} className="py-2 border-b border-gray-100 last:border-b-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-gray-600">{entry.label}</span>
                        {entry.label !== entry.key && (
                          <span className="text-[11px] font-mono text-gray-400">{entry.key}</span>
                        )}
                      </div>
                      <div className="mt-1 text-sm font-medium text-gray-900 break-words">
                        {formatted.url ? (
                          <a
                            href={formatted.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-indigo-600 underline"
                          >
                            {formatted.text}
                          </a>
                        ) : (
                          formatted.text
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Thông tin nhiệm vụ">
            <div className="space-y-3 text-sm">
              <div>
                <span className="text-xs text-gray-500">Người nộp hồ sơ:</span>
                <div className="font-medium text-gray-800">{task.requesterName}</div>
              </div>
              <div>
                <span className="text-xs text-gray-500">Phân công cho:</span>
                <div className="font-medium text-gray-800">
                  {task.assigneeName || task.candidateGroupName || 'Chưa nhận việc'}
                </div>
              </div>
              <div>
                <span className="text-xs text-gray-500">Phiên bản kiểm soát cạnh tranh:</span>
                <div className="font-mono text-xs text-gray-700">
                  Rev #{task.revisionNo} ({task.revisionId}) · taskVersion {task.taskVersion} · requestVersion {task.requestVersion}
                </div>
              </div>
              <div>
                <span className="text-xs text-gray-500">Thời hạn xử lý (SLA):</span>
                <div className="font-medium text-gray-800">{formatDateTime(task.dueAt)}</div>
              </div>
              <div>
                <span className="text-xs text-gray-500">Tạo lúc:</span>
                <div className="text-gray-600">{formatDateTime(task.createdAt)}</div>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Decision Modal */}
      {task.modelVersion === 2 && <RequestCollaboration requestId={task.requestId} />}
      <Modal
        isOpen={decisionModalOpen}
        onClose={() => {
          if (!isCommandBusy) {
            setDecisionModalOpen(false);
          }
        }}
        title={
          selectedAction === 'APPROVE'
            ? 'Xác nhận chấp thuận'
            : selectedAction === 'REJECT'
            ? 'Xác nhận từ chối hồ sơ'
            : 'Yêu cầu bổ sung thông tin'
        }
        description={
          selectedAction === 'APPROVE'
            ? 'Bạn đang duyệt nội dung của revision này. Hành động sẽ được ghi nhận vào nhật ký kiểm toán.'
            : 'Vui lòng cung cấp lý do cụ thể cho quyết định này.'
        }
      >
        <div className="space-y-4">
          {modalError && (
            <Alert variant="error" title={modalError.canRetrySafe ? 'Kết nối gián đoạn' : 'Không thể xử lý quyết định'}>
              <div className="space-y-2">
                <p>{modalError.message}</p>
                {modalError.canRetrySafe && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={triggerDecisionSubmit}
                    isLoading={decisionMutation.isPending}
                    disabled={isCommandBusy}
                  >
                    Thử lại an toàn
                  </Button>
                )}
              </div>
            </Alert>
          )}

          <Input
            label={selectedAction === 'APPROVE' ? 'Ghi chú phê duyệt (Không bắt buộc)' : 'Lý do bắt buộc'}
            required={selectedAction !== 'APPROVE'}
            placeholder="Nhập lý do..."
            value={reason}
            error={inlineReasonError}
            onChange={(e) => {
              setReason(e.target.value);
              setReasonTouched(true);
              if (modalError?.reasonError) {
                setModalError(null);
              }
            }}
            onBlur={() => setReasonTouched(true)}
            disabled={isCommandBusy}
          />

          <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
            <Button
              variant="outline"
              onClick={() => setDecisionModalOpen(false)}
              disabled={isCommandBusy}
            >
              Quay lại
            </Button>
            <Button
              variant={selectedAction === 'REJECT' ? 'danger' : 'primary'}
              disabled={(selectedAction !== 'APPROVE' && !reason.trim()) || isCommandBusy}
              isLoading={decisionMutation.isPending}
              onClick={triggerDecisionSubmit}
            >
              Xác nhận
            </Button>
          </div>
        </div>
      </Modal>

      {/* Floating Back Button at Bottom Right */}
      <div className="fixed bottom-6 right-6 z-40">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-zinc-900 text-zinc-50 hover:bg-zinc-800 text-xs font-semibold rounded-full shadow-elevation border border-zinc-800 transition-all duration-150 active:scale-95 group select-none cursor-pointer"
          title="Quay về trang trước"
        >
          <ArrowLeft className="w-4 h-4 text-zinc-300 group-hover:-translate-x-0.5 transition-transform" strokeWidth={2} />
          <span>Quay lại</span>
        </button>
      </div>
    </div>
  );
};

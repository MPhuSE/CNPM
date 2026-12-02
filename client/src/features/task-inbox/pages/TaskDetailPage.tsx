import React, { useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { taskApi } from '../api/taskApi';
import { ApiError } from '@/shared/api/client';
import { Card } from '@/shared/ui/Card';
import { Button } from '@/shared/ui/Button';
import { Badge } from '@/shared/ui/Badge';
import { Alert } from '@/shared/ui/Alert';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { formatDateTime, formatVND, getTaskStatusMeta } from '@/shared/utils/formatters';
import { FormSchemaField } from '@/shared/types/task';
import { ArrowLeft, Check, Hand, Lock, RotateCcw, ShieldAlert, X } from 'lucide-react';

export const TaskDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const {
    data: task,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['task-detail', id],
    queryFn: () => taskApi.getTaskDetail(id!),
    enabled: !!id,
    retry: false,
  });

  const claimMutation = useMutation({
    mutationFn: () => {
      const idempotencyKey = crypto.randomUUID();
      return taskApi.claimTask(
        id!,
        {
          taskVersion: task!.taskVersion,
          requestVersion: task!.requestVersion,
          revisionId: task!.revisionId,
        },
        idempotencyKey
      );
    },
    onSuccess: (updated) => {
      setActionError(null);
      setActionSuccess('Bạn đã nhận việc (Claim) thành công. Thời hạn SLA (dueAt) được giữ nguyên.');
      queryClient.setQueryData(['task-detail', id], updated);
      queryClient.invalidateQueries({ queryKey: ['task-inbox'] });
    },
    onError: (err: unknown) => {
      setActionSuccess(null);
      const apiErr = err instanceof ApiError ? err : null;
      if (apiErr?.status === 409) {
        setActionError(
          apiErr.message || 'Tác vụ đã được nhận bởi người khác hoặc phiên bản đã thay đổi. Dữ liệu đang được tải lại.'
        );
      } else {
        setActionError(apiErr?.message || (err as Error)?.message || 'Không thể nhận tác vụ.');
      }
      queryClient.invalidateQueries({ queryKey: ['task-detail', id] });
      queryClient.invalidateQueries({ queryKey: ['task-inbox'] });
    },
  });

  if (isLoading) {
    return <LoadingSpinner label="Đang tải chi tiết nhiệm vụ..." />;
  }

  if (isError) {
    const apiErr = error instanceof ApiError ? error : null;
    if (apiErr?.status === 403 || apiErr?.code === 'NO_ACCESS') {
      return (
        <div className="max-w-xl mx-auto mt-10">
          <Card>
            <div className="text-center py-8 px-4 space-y-4">
              <div className="mx-auto w-12 h-12 rounded-full bg-rose-100 flex items-center justify-center">
                <Lock className="w-6 h-6 text-rose-600" />
              </div>
              <h1 className="text-xl font-bold text-gray-900">Không có quyền truy cập (403 - NO_ACCESS)</h1>
              <p className="text-sm text-gray-600">
                {apiErr?.message || 'Bạn không có quyền xem hoặc xử lý tác vụ này.'}
              </p>
              <div className="pt-2">
                <Button variant="outline" onClick={() => navigate('/inbox')}>
                  Quay lại Hộp thư duyệt
                </Button>
              </div>
            </div>
          </Card>
        </div>
      );
    }

    if (apiErr?.status === 404) {
      return (
        <div className="max-w-xl mx-auto mt-10">
          <Card>
            <div className="text-center py-8 px-4 space-y-4">
              <h1 className="text-xl font-bold text-gray-900">Không tìm thấy tác vụ (404)</h1>
              <p className="text-sm text-gray-600">
                {apiErr?.message || 'Tác vụ không tồn tại hoặc đã bị xóa.'}
              </p>
              <Button variant="outline" onClick={() => navigate('/inbox')}>
                Quay lại Hộp thư duyệt
              </Button>
            </div>
          </Card>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <Alert variant="error" title="Không thể tải chi tiết tác vụ">
          {(error as Error)?.message || 'Đã xảy ra lỗi không xác định.'}
        </Alert>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => refetch()}>
            Thử lại
          </Button>
          <Button variant="outline" onClick={() => navigate('/inbox')}>
            Quay lại Hộp thư duyệt
          </Button>
        </div>
      </div>
    );
  }

  if (!task) {
    return null;
  }

  const meta = getTaskStatusMeta(task.status, task.assignmentState);
  const schemaFields: FormSchemaField[] = task.formSchema?.fields || [];
  const schemaMap = new Map<string, FormSchemaField>(schemaFields.map((f) => [f.key, f]));
  const formEntries = Object.entries(task.formData || {});

  const renderSnapshotValue = (key: string, value: unknown) => {
    const field = schemaMap.get(key);
    if (value === null || value === undefined || value === '') {
      return <span className="text-gray-400 italic">Không có dữ liệu</span>;
    }
    if (field?.type === 'vnd') {
      return <span className="font-semibold text-gray-900">{formatVND(value as string | number)}</span>;
    }
    if (field?.type === 'url' || (typeof value === 'string' && value.startsWith('http'))) {
      return (
        <a href={String(value)} target="_blank" rel="noreferrer" className="text-indigo-600 underline break-all">
          {String(value)}
        </a>
      );
    }
    if (typeof value === 'object') {
      return <pre className="text-xs bg-gray-50 p-2 rounded overflow-x-auto">{JSON.stringify(value, null, 2)}</pre>;
    }
    return <span>{String(value)}</span>;
  };

  const hasDecisionActions =
    task.allowedActions?.includes('APPROVE') ||
    task.allowedActions?.includes('REJECT') ||
    task.allowedActions?.includes('REQUEST_CHANGES');

  return (
    <div className="space-y-6">
      <div>
        <Link to="/inbox" className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800 mb-3">
          <ArrowLeft className="w-4 h-4" />
          Quay lại Hộp thư duyệt
        </Link>

        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-bold text-gray-900">{task.requestTitle}</h1>
              <Badge color={meta.color}>{meta.label}</Badge>
              <Badge color="gray">{task.assignmentState}</Badge>
            </div>
            <p className="text-xs text-gray-500 mt-1 font-mono">
              Hồ sơ: {task.requestCode || `#${task.requestId}`} · Bước: {task.stepName} · Revision #{task.revisionNo} (ID: {task.revisionId})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {task.allowedActions?.includes('CLAIM') && (
              <Button
                className="flex items-center gap-2"
                onClick={() => claimMutation.mutate()}
                isLoading={claimMutation.isPending}
              >
                <Hand className="w-4 h-4" />
                Nhận việc (Claim)
              </Button>
            )}

            {task.allowedActions?.includes('APPROVE') && (
              <Button
                variant="primary"
                disabled
                title="Chức năng ra quyết định phê duyệt thuộc phạm vi Sprint 3"
                className="bg-emerald-600 opacity-60 cursor-not-allowed flex items-center gap-2"
              >
                <Check className="w-4 h-4" />
                Chấp thuận (Sprint 3)
              </Button>
            )}

            {task.allowedActions?.includes('REQUEST_CHANGES') && (
              <Button
                variant="secondary"
                disabled
                title="Chức năng yêu cầu bổ sung thuộc phạm vi Sprint 3"
                className="opacity-60 cursor-not-allowed flex items-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                Yêu cầu bổ sung (Sprint 3)
              </Button>
            )}

            {task.allowedActions?.includes('REJECT') && (
              <Button
                variant="danger"
                disabled
                title="Chức năng từ chối thuộc phạm vi Sprint 3"
                className="opacity-60 cursor-not-allowed flex items-center gap-2"
              >
                <X className="w-4 h-4" />
                Từ chối (Sprint 3)
              </Button>
            )}
          </div>
        </div>
      </div>

      {task.assignmentState === 'NEEDS_ASSIGNMENT' && (
        <Alert variant="warning" title="Tác vụ cần điều phối (NEEDS_ASSIGNMENT)">
          <div className="flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Không tìm thấy người phê duyệt hợp lệ cho bước này (người duyệt bị vô hiệu hóa, trùng người tạo hồ sơ hoặc
              nhóm chưa có thành viên hoạt động). Vui lòng chờ Quản trị viên phân công lại.
            </span>
          </div>
        </Alert>
      )}

      {task.actionLockReason && (
        <Alert variant="info" title="Trạng thái quyền thao tác (Backend)">
          {task.actionLockReason}
        </Alert>
      )}

      {actionSuccess && <Alert variant="success">{actionSuccess}</Alert>}
      {actionError && <Alert variant="error">{actionError}</Alert>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card
            title={`Nội dung hồ sơ cần xét duyệt (Snapshot Revision #${task.revisionNo})`}
            subtitle={`Dữ liệu bất biến gắn với revisionId=${task.revisionId}, không lẫn với bản nháp đang sửa (working copy)`}
          >
            {formEntries.length === 0 ? (
              <p className="text-sm text-gray-400 italic">Không có dữ liệu trong biểu mẫu của revision này.</p>
            ) : (
              <div className="divide-y divide-gray-100">
                {formEntries.map(([key, value]) => {
                  const field = schemaMap.get(key);
                  return (
                    <div key={key} className="py-3 first:pt-0 last:pb-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-gray-500 uppercase">
                          {field?.label || key}
                        </span>
                        {field?.label && <span className="text-[11px] font-mono text-gray-400">{key}</span>}
                      </div>
                      <div className="mt-1 text-sm font-medium text-gray-900">
                        {renderSnapshotValue(key, value)}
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
                <span className="text-xs text-gray-500">Quy trình:</span>
                <div className="font-medium text-gray-800">{task.workflowName}</div>
              </div>
              <div>
                <span className="text-xs text-gray-500">Người nộp hồ sơ:</span>
                <div className="font-medium text-gray-800">{task.requesterName}</div>
              </div>
              <div>
                <span className="text-xs text-gray-500">Phân công cho:</span>
                <div className="font-medium text-gray-800">
                  {task.assigneeName || task.candidateGroupName || 'Chưa có người xử lý'}
                </div>
              </div>
              <div>
                <span className="text-xs text-gray-500">Thời hạn xử lý (SLA):</span>
                <div className={`font-medium ${task.isOverdue ? 'text-rose-600' : 'text-gray-800'}`}>
                  {formatDateTime(task.dueAt)} {task.isOverdue ? '(Quá hạn)' : ''}
                </div>
              </div>
              <div>
                <span className="text-xs text-gray-500">Tạo lúc:</span>
                <div className="text-gray-600">{formatDateTime(task.createdAt)}</div>
              </div>
            </div>
          </Card>

          <Card title="Metadata phiên bản &amp; Khóa đồng thời">
            <div className="space-y-2.5 text-sm font-mono">
              <div className="flex justify-between">
                <span className="text-xs text-gray-500 font-sans">revisionId:</span>
                <span className="text-gray-900 font-semibold">{task.revisionId}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-xs text-gray-500 font-sans">revisionNo:</span>
                <span className="text-gray-900 font-semibold">#{task.revisionNo}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-xs text-gray-500 font-sans">taskVersion (lock):</span>
                <span className="text-gray-900 font-semibold">{task.taskVersion}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-xs text-gray-500 font-sans">requestVersion (lock):</span>
                <span className="text-gray-900 font-semibold">{task.requestVersion}</span>
              </div>
            </div>
          </Card>

          <Card title="Quyền thao tác (allowedActions)">
            <div className="flex flex-wrap gap-2">
              {(task.allowedActions || []).map((action) => (
                <Badge key={action} color={action === 'CLAIM' ? 'indigo' : action === 'VIEW' ? 'gray' : 'blue'}>
                  {action}
                </Badge>
              ))}
            </div>
            {hasDecisionActions && (
              <p className="text-xs text-gray-500 mt-3">
                Lưu ý: Các thao tác ra quyết định (APPROVE / REJECT / REQUEST_CHANGES) đã được Backend mở quyền và sẽ
                tích hợp xử lý ở Sprint 3.
              </p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { useCommandKey } from '@/shared/api/useCommandKey';
import { useAuth } from '@/app/providers/AuthProvider';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/shared/ui/Modal';
import { Select } from '@/shared/ui/Select';
import { Input } from '@/shared/ui/Input';
import { Button } from '@/shared/ui/Button';
import { Alert } from '@/shared/ui/Alert';
import { Badge } from '@/shared/ui/Badge';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { ApiError } from '@/shared/api/client';
import { formatDateTime } from '@/shared/utils/formatters';
import { coordinationApi } from '../api/coordinationApi';
import { CoordinationItem } from '../types/coordination';
import { ArrowRight, Clock, ShieldAlert } from 'lucide-react';

const reassignSchema = z.object({
  newAssigneeId: z.string().min(1, 'Vui lòng chọn người duyệt hợp lệ'),
  reason: z.string().trim().min(3, 'Lý do điều phối phải có ít nhất 3 ký tự'),
});

type ReassignFormValues = z.infer<typeof reassignSchema>;

interface ReassignTaskModalProps {
  item: Pick<CoordinationItem, 'requestId' | 'requestCode' | 'requestTitle' | 'requestVersion' | 'taskId'
    | 'taskVersion' | 'assigneeName' | 'currentStepName' | 'dueAt'> | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccessMessage?: (msg: string) => void;
}

export const ReassignTaskModal: React.FC<ReassignTaskModalProps> = ({
  item,
  isOpen,
  onClose,
  onSuccessMessage,
}) => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const reassignKey = useCommandKey();
  const [apiError, setApiError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors },
  } = useForm<ReassignFormValues>({
    resolver: zodResolver(reassignSchema),
    defaultValues: { newAssigneeId: '', reason: '' },
  });

  useEffect(() => {
    if (isOpen) {
      reset({ newAssigneeId: '', reason: '' });
      setApiError(null);
    }
  }, [isOpen, item?.taskId, reset]);

  const taskId = item?.taskId || '';

  const {
    data: eligibility,
    isLoading: loadingCandidates,
    error: eligibilityError,
  } = useQuery({
    queryKey: ['eligible-assignees', user?.id, taskId],
    queryFn: () => coordinationApi.getEligibleAssignees(taskId),
    enabled: isOpen && Boolean(taskId),
  });

  const reassignMutation = useMutation({
    mutationFn: (values: ReassignFormValues) => {
      if (!item?.taskId) throw new Error('Không tìm thấy mã tác vụ');
      const payload = {
        newAssigneeId: values.newAssigneeId,
        reason: values.reason.trim(),
        taskVersion: item.taskVersion,
        requestVersion: item.requestVersion,
      };
      return coordinationApi.reassignTask(item.taskId, payload, reassignKey(item.taskId, payload));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['coordination-queue'] });
      queryClient.invalidateQueries({ queryKey: ['tasks-needs-assignment'] });
      queryClient.invalidateQueries({ queryKey: ['open-incidents'] });
      onSuccessMessage?.(`Đã phân công lại tác vụ cho hồ sơ ${item?.requestCode || item?.requestTitle}`);
      onClose();
    },
    onError: (err: unknown) => {
      if (err instanceof ApiError) {
        if (err.status === 409) {
          setApiError(
            `Xung đột dữ liệu (409 Conflict): ${err.message}. Danh sách điều phối đã được làm mới tự động.`
          );
          queryClient.invalidateQueries({ queryKey: ['coordination-queue'] });
          queryClient.invalidateQueries({ queryKey: ['eligible-assignees', user?.id, taskId] });
          queryClient.invalidateQueries({ queryKey: ['workflow-board-tasks'] });
          return;
        }
        if (err.status === 422) {
          setApiError(`Không hợp lệ theo quy tắc nghiệp vụ (422): ${err.message}`);
          return;
        }
        if (err.status === 403) {
          setApiError(`Không có quyền thực hiện (403): ${err.message}`);
          return;
        }
        setApiError(err.message);
      } else {
        setApiError('Không thể phân công lại tác vụ. Vui lòng thử lại.');
      }
    },
  });

  const selectedAssigneeId = watch('newAssigneeId');
  const selectedCandidate = eligibility?.candidates.find((c) => c.id === selectedAssigneeId);
  const oldAssigneeLabel =
    eligibility?.currentAssigneeName || item?.assigneeName || 'Chưa có người duyệt (NEEDS_ASSIGNMENT)';

  const onSubmit = (values: ReassignFormValues) => {
    setApiError(null);
    reassignMutation.mutate(values);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Chuyển giao lại tác vụ (Reassign)"
      description="Chọn ứng viên hợp lệ theo quy tắc DEC02. Thao tác này giữ nguyên hạn xử lý (SLA) của tác vụ."
    >
      {!item ? null : (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {apiError && <Alert variant="error">{apiError}</Alert>}
          {eligibilityError instanceof ApiError && (
            <Alert variant="error">{eligibilityError.message}</Alert>
          )}

          {/* Context & Old -> New Assignee preview */}
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-semibold text-gray-700">
                {item.requestCode || `#${item.requestId}`}
              </span>
              <span className="text-xs text-gray-500">
                Bước: <strong className="text-gray-800">{item.currentStepName || '—'}</strong>
              </span>
            </div>
            <p className="font-medium text-gray-900">{item.requestTitle}</p>

            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              <span className="px-2 py-1 rounded bg-white border border-gray-200 text-gray-700">
                Trước: <strong>{oldAssigneeLabel}</strong>
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-gray-400" />
              <span className="px-2 py-1 rounded bg-indigo-50 border border-indigo-200 text-indigo-800">
                Sau:{' '}
                <strong>
                  {selectedCandidate ? `${selectedCandidate.fullName} (@${selectedCandidate.username})` : 'Chưa chọn'}
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-1.5 text-xs text-gray-600 pt-1">
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              <span>
                Hạn xử lý (giữ nguyên):{' '}
                <strong>{item.dueAt ? formatDateTime(item.dueAt) : 'Không giới hạn'}</strong>
              </span>
            </div>
          </div>

          {/* DEC02 Notice */}
          {loadingCandidates ? (
            <LoadingSpinner label="Đang tải danh sách ứng viên hợp lệ theo DEC02..." />
          ) : eligibility ? (
            <>
              <div className="flex items-center justify-between text-xs">
                <span className="text-gray-600">
                  Loại phân công bước: <strong>{eligibility.assigneeType}</strong>
                  {eligibility.candidateGroupName ? ` (${eligibility.candidateGroupName})` : ''}
                </span>
                <Badge color={eligibility.dec02Status === 'ENFORCED' ? 'emerald' : 'amber'}>
                  DEC02: {eligibility.dec02Status}
                </Badge>
              </div>

              {eligibility.dec02Note && (
                <Alert variant={eligibility.dec02Status === 'OPEN' ? 'warning' : 'info'}>
                  <div className="flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{eligibility.dec02Note}</span>
                  </div>
                </Alert>
              )}

              <Select
                label="Ứng viên hợp lệ (loại trừ người tạo hồ sơ & tài khoản bị khóa)"
                required
                disabled={eligibility.candidates.length === 0}
                error={errors.newAssigneeId?.message}
                {...register('newAssigneeId')}
                options={[
                  {
                    label:
                      eligibility.candidates.length === 0
                        ? '-- Không có ứng viên hợp lệ theo DEC02 --'
                        : '-- Chọn người duyệt mới --',
                    value: '',
                  },
                  ...eligibility.candidates.map((u) => ({
                    label: `${u.fullName} (@${u.username})`,
                    value: u.id,
                  })),
                ]}
              />
            </>
          ) : null}

          <Input
            label="Lý do điều phối"
            required
            placeholder="VD: Bổ sung người duyệt hợp lệ trong nhóm Finance"
            error={errors.reason?.message}
            {...register('reason')}
          />

          <div className="text-[11px] text-gray-400">
            Lock metadata: taskVersion={item.taskVersion ?? '—'}, requestVersion={item.requestVersion}
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
            <Button type="button" variant="outline" onClick={onClose}>
              Đóng
            </Button>
            <Button
              type="submit"
              disabled={loadingCandidates || !eligibility || eligibility.candidates.length === 0}
              isLoading={reassignMutation.isPending}
            >
              Xác nhận phân công lại
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
};

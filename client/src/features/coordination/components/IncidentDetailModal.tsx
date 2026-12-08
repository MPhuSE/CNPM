import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/shared/ui/Modal';
import { Input } from '@/shared/ui/Input';
import { Button } from '@/shared/ui/Button';
import { Alert } from '@/shared/ui/Alert';
import { Badge } from '@/shared/ui/Badge';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { ApiError } from '@/shared/api/client';
import { formatDateTime } from '@/shared/utils/formatters';
import { coordinationApi } from '../api/coordinationApi';
import { RefreshCw, ShieldCheck, AlertTriangle } from 'lucide-react';

const recoverSchema = z.object({
  reason: z.string().trim().min(3, 'Vui lòng nhập lý do khôi phục (ít nhất 3 ký tự)'),
});

type RecoverFormValues = z.infer<typeof recoverSchema>;

interface IncidentDetailModalProps {
  incidentId: string | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccessMessage?: (msg: string) => void;
}

export const IncidentDetailModal: React.FC<IncidentDetailModalProps> = ({
  incidentId,
  isOpen,
  onClose,
  onSuccessMessage,
}) => {
  const queryClient = useQueryClient();
  const [apiError, setApiError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<RecoverFormValues>({
    resolver: zodResolver(recoverSchema),
    defaultValues: { reason: '' },
  });

  useEffect(() => {
    if (isOpen) {
      reset({ reason: '' });
      setApiError(null);
    }
  }, [isOpen, incidentId, reset]);

  const {
    data: detail,
    isLoading,
    error: loadError,
  } = useQuery({
    queryKey: ['incident-detail', incidentId],
    queryFn: () => coordinationApi.getIncidentDetail(incidentId!),
    enabled: isOpen && Boolean(incidentId),
  });

  const recoverMutation = useMutation({
    mutationFn: (values: RecoverFormValues) => {
      if (!detail) throw new Error('Thiếu thông tin sự cố');
      return coordinationApi.recoverIncident(detail.id, {
        reason: values.reason.trim(),
        requestVersion: detail.requestVersion,
        taskVersion: detail.taskVersion,
      });
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['coordination-queue'] });
      queryClient.invalidateQueries({ queryKey: ['open-incidents'] });
      queryClient.invalidateQueries({ queryKey: ['incident-detail', incidentId] });
      onSuccessMessage?.(
        `Đã khôi phục sự cố #${updated.id} cho hồ sơ ${updated.requestCode || `#${updated.requestId}`} (giữ nguyên phiên bản quy trình v${updated.pinnedWorkflowVersionNo}).`
      );
      onClose();
    },
    onError: (err: unknown) => {
      if (err instanceof ApiError) {
        if (err.status === 409) {
          setApiError(`Xung đột trạng thái (409): ${err.message}. Dữ liệu đã được làm mới.`);
          queryClient.invalidateQueries({ queryKey: ['coordination-queue'] });
          queryClient.invalidateQueries({ queryKey: ['incident-detail', incidentId] });
          return;
        }
        if (err.status === 422) {
          setApiError(`Chưa đủ điều kiện khôi phục (422): ${err.message}`);
          return;
        }
        if (err.status === 403) {
          setApiError(`Không có quyền (403): ${err.message}`);
          return;
        }
        setApiError(err.message);
      } else {
        setApiError('Không thể khôi phục sự cố. Vui lòng thử lại.');
      }
    },
  });

  const onSubmit = (values: RecoverFormValues) => {
    setApiError(null);
    recoverMutation.mutate(values);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Chi tiết sự cố & Khôi phục luồng (Incident Recovery)"
      description="Kiểm tra nguyên nhân sự cố và thực hiện khôi phục trên phiên bản quy trình đã ghim. Admin không duyệt thay người phê duyệt."
      maxWidth="2xl"
    >
      {isLoading ? (
        <LoadingSpinner label="Đang tải chi tiết sự cố..." />
      ) : loadError instanceof ApiError ? (
        <Alert variant="error">{loadError.message}</Alert>
      ) : !detail ? null : (
        <div className="space-y-4">
          {apiError && <Alert variant="error">{apiError}</Alert>}

          {/* Header metadata */}
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 space-y-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                <span className="font-semibold text-gray-900">Sự cố #{detail.id}</span>
                <Badge color={detail.incidentType === 'ROUTING_ERROR' ? 'rose' : 'amber'}>
                  {detail.incidentType}
                </Badge>
                <Badge color={detail.status === 'OPEN' ? 'rose' : 'emerald'}>{detail.status}</Badge>
              </div>
              <span className="font-mono text-xs text-gray-600">{detail.errorCode}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs text-gray-700">
              <div>
                Hồ sơ: <strong>{detail.requestCode || `#${detail.requestId}`}</strong> — {detail.requestTitle}
              </div>
              <div>
                Trạng thái hồ sơ: <strong>{detail.requestStatus}</strong>
              </div>
              <div>
                Quy trình đã ghim:{' '}
                <strong>
                  {detail.workflowName} (v{detail.pinnedWorkflowVersionNo})
                </strong>
              </div>
              <div>
                Bước / Revision:{' '}
                <strong>
                  {detail.stepName} (Rev #{detail.revisionNo})
                </strong>
              </div>
              <div>Mở lúc: {formatDateTime(detail.openedAt)}</div>
              {detail.closedAt && <div>Đóng lúc: {formatDateTime(detail.closedAt)}</div>}
            </div>
          </div>

          {/* Reason */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1">
              Lý do sự cố
            </h4>
            <p className="text-sm text-gray-900 bg-rose-50 border border-rose-200 rounded-md p-3">
              {detail.reason}
            </p>
          </div>

          {/* Safe Trace */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1">
              Dấu vết lỗi an toàn (Safe Trace)
            </h4>
            <pre className="text-xs font-mono bg-gray-900 text-gray-100 rounded-md p-3 overflow-x-auto whitespace-pre-wrap">
              {detail.safeTrace}
            </pre>
          </div>

          {/* Invariant notice */}
          <Alert variant="info">
            <div className="flex items-start gap-2 text-xs">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Khôi phục chỉ chạy trên phiên bản quy trình đã ghim (<strong>v{detail.pinnedWorkflowVersionNo}</strong>),
                không chỉnh sửa cấu hình đã xuất bản và <strong>không tự động duyệt hộ</strong> hồ sơ.
              </span>
            </div>
          </Alert>

          {/* Recover form */}
          {detail.status === 'OPEN' ? (
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 pt-2 border-t border-gray-100">
              <Input
                label="Lý do / Ghi chú khôi phục"
                required
                placeholder="VD: Đã kiểm tra cấu hình và dữ liệu hồ sơ, đủ điều kiện tiếp tục"
                error={errors.reason?.message}
                {...register('reason')}
              />

              <div className="flex justify-end gap-3">
                <Button type="button" variant="outline" onClick={onClose}>
                  Đóng
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  isLoading={recoverMutation.isPending}
                >
                  <RefreshCw className="w-4 h-4 mr-1.5" />
                  Khôi phục (Recover)
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex justify-end pt-2 border-t border-gray-100">
              <Button type="button" variant="outline" onClick={onClose}>
                Đóng
              </Button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};

import React from 'react';
import { Modal } from '@/shared/ui/Modal';
import { Button } from '@/shared/ui/Button';
import { Alert } from '@/shared/ui/Alert';
import { RequestStatus, isTerminalRequestStatus } from '@/shared/types/request';

interface CancelRequestModalProps {
  isOpen: boolean;
  status: RequestStatus;
  canCancel: boolean;
  reason: string;
  onReasonChange: (reason: string) => void;
  onClose: () => void;
  onConfirm: () => void;
  isSubmitting: boolean;
  errorMessage?: string | null;
}

export const CancelRequestModal: React.FC<CancelRequestModalProps> = ({
  isOpen,
  status,
  canCancel,
  reason,
  onReasonChange,
  onClose,
  onConfirm,
  isSubmitting,
  errorMessage,
}) => {
  // AC 2.1: Terminal states must never expose or execute cancel action
  if (isTerminalRequestStatus(status) || !canCancel) {
    return null;
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Xác nhận hủy hồ sơ"
      description="Sau khi hủy, hồ sơ chuyển sang trạng thái CANCELLED, đóng toàn bộ task chờ và không thể mở lại."
    >
      <div className="space-y-4">
        {errorMessage && <Alert variant="error">{errorMessage}</Alert>}

        <div>
          <label
            htmlFor="cancel-request-reason"
            className="block text-sm font-medium text-gray-700 mb-1"
          >
            Lý do hủy hồ sơ <span className="text-rose-500">*</span>
          </label>
          <textarea
            id="cancel-request-reason"
            rows={3}
            required
            placeholder="Nhập lý do chi tiết..."
            value={reason}
            onChange={(e) => onReasonChange(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
          />
          <p className="text-xs text-gray-500 mt-1">
            Lý do hủy sẽ được lưu vào lịch sử hồ sơ và timeline. Nếu xảy ra xung đột 409, lý do bạn đã nhập vẫn được giữ lại.
          </p>
        </div>

        <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            Quay lại
          </Button>
          <Button
            type="button"
            variant="danger"
            disabled={!reason.trim()}
            isLoading={isSubmitting}
            onClick={onConfirm}
          >
            Xác nhận hủy
          </Button>
        </div>
      </div>
    </Modal>
  );
};

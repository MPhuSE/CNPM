import React, { useState } from 'react';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { Badge } from '@/shared/ui/Badge';
import { RequestDetail } from '@/shared/types/request';
import { RefreshCw, AlertTriangle } from 'lucide-react';

export type ConflictOperation = 'SAVE_DRAFT' | 'SAVE_EDIT' | 'SUBMIT' | 'RESUBMIT' | 'CANCEL';

export interface ConflictRecoveryState {
  operation: ConflictOperation;
  code: string;
  message: string;
  attemptedRequestVersion: number;
  attemptedEditVersion?: number;
  latestServerDetail?: RequestDetail | null;
  preservedReason?: string;
  occurredAt: string;
}

interface ConflictRecoveryBannerProps {
  conflict: ConflictRecoveryState;
  isRetrying?: boolean;
  onConfirmRetry: () => void;
  onDiscardLocalChanges: () => void;
}

const OPERATION_LABELS: Record<ConflictOperation, string> = {
  SAVE_DRAFT: 'Lưu bản nháp',
  SAVE_EDIT: 'Lưu dữ liệu bổ sung (Working copy)',
  SUBMIT: 'Gửi phê duyệt lần đầu',
  RESUBMIT: 'Gửi lại hồ sơ bổ sung',
  CANCEL: 'Hủy hồ sơ',
};

export const ConflictRecoveryBanner: React.FC<ConflictRecoveryBannerProps> = ({
  conflict,
  isRetrying = false,
  onConfirmRetry,
  onDiscardLocalChanges,
}) => {
  const [confirmed, setConfirmed] = useState(false);

  const serverDetail = conflict.latestServerDetail;
  const isTerminalOnServer =
    serverDetail && ['APPROVED', 'REJECTED', 'CANCELLED'].includes(serverDetail.status);

  const canRetryOnServer =
    !isTerminalOnServer &&
    (!serverDetail ||
      (conflict.operation === 'CANCEL'
        ? serverDetail.allowedActions?.includes('CANCEL')
        : conflict.operation === 'RESUBMIT'
        ? serverDetail.status === 'RETURNED' && serverDetail.allowedActions?.includes('RESUBMIT')
        : conflict.operation === 'SUBMIT'
        ? serverDetail.status === 'DRAFT' && serverDetail.allowedActions?.includes('SUBMIT')
        : serverDetail.allowedActions?.includes('EDIT')));

  return (
    <Alert variant="error" title="Phát hiện xung đột phiên bản dữ liệu (HTTP 409)" className="shadow-sm">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge color="rose" size="sm">
            {conflict.code}
          </Badge>
          <span className="font-medium">Thao tác: {OPERATION_LABELS[conflict.operation]}</span>
        </div>

        <p className="text-sm text-rose-800">{conflict.message}</p>

        <div className="bg-white/80 rounded-lg border border-rose-200 p-3 text-xs text-gray-800 space-y-1.5">
          <div className="font-semibold text-gray-900 flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            Dữ liệu bạn đang nhập (nội dung biểu mẫu và lý do) đã được giữ nguyên.
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-gray-600">
            <div>
              Version khi bạn thao tác:{' '}
              <span className="font-mono font-semibold text-gray-900">
                req={conflict.attemptedRequestVersion}
                {conflict.attemptedEditVersion !== undefined ? `, edit=${conflict.attemptedEditVersion}` : ''}
              </span>
            </div>
            {serverDetail && (
              <div>
                Trạng thái mới nhất từ server:{' '}
                <span className="font-mono font-semibold text-gray-900">
                  {serverDetail.status} (req={serverDetail.requestVersion}, edit={serverDetail.editVersion ?? 0}
                  {serverDetail.currentRevisionNo ? `, rev=#${serverDetail.currentRevisionNo}` : ''})
                </span>
              </div>
            )}
          </div>
          {conflict.preservedReason && (
            <div className="pt-1 text-gray-700">
              Lý do đang giữ: <span className="italic font-medium">"{conflict.preservedReason}"</span>
            </div>
          )}
        </div>

        {isTerminalOnServer ? (
          <p className="text-xs font-medium text-rose-900">
            Hồ sơ trên server đã chuyển sang trạng thái kết thúc ({serverDetail?.status}). Bạn không thể tiếp tục thao tác này; hãy tải lại trạng thái mới nhất từ server.
          </p>
        ) : !canRetryOnServer ? (
          <p className="text-xs font-medium text-rose-900">
            Trạng thái hoặc quyền hiện tại trên server không còn cho phép thao tác "{OPERATION_LABELS[conflict.operation]}". Vui lòng kiểm tra lại bản server.
          </p>
        ) : (
          <label className="flex items-start gap-2 text-xs text-rose-950 cursor-pointer select-none pt-1">
            <input
              type="checkbox"
              className="mt-0.5 rounded border-rose-300 text-indigo-600 focus:ring-indigo-500"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            <span>
              Tôi đã xem trạng thái và phiên bản mới nhất trên server, và xác nhận muốn thực hiện lại thao tác với dữ liệu đang giữ (tạo khóa Idempotency mới).
            </span>
          </label>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {canRetryOnServer && (
            <Button
              type="button"
              size="sm"
              variant="danger"
              disabled={!confirmed}
              isLoading={isRetrying}
              onClick={onConfirmRetry}
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
              Xác nhận gửi lại trên phiên bản mới
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" onClick={onDiscardLocalChanges}>
            Dùng dữ liệu mới từ server (bỏ bản đang giữ)
          </Button>
        </div>
      </div>
    </Alert>
  );
};

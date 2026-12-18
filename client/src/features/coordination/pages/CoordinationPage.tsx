import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card } from '@/shared/ui/Card';
import { Table, TableHead, TableBody, TableRow, TableHeaderCell, TableCell } from '@/shared/ui/Table';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { Select } from '@/shared/ui/Select';
import { Alert } from '@/shared/ui/Alert';
import { EmptyState3D } from '@/shared/ui/EmptyState3D';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { PageHeader } from '@/shared/ui/PageHeader';
import { ApiError } from '@/shared/api/client';
import { formatDateTime } from '@/shared/utils/formatters';
import { coordinationApi } from '../api/coordinationApi';
import {
  CoordinationFlagFilter,
  CoordinationItem,
  OverdueFilter,
  RequestStatus,
} from '../types/coordination';
import { ReassignTaskModal } from '../components/ReassignTaskModal';
import { IncidentDetailModal } from '../components/IncidentDetailModal';
import {
  CheckCircle,
  Clock,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  Wrench,
} from 'lucide-react';

const REQUEST_STATUS_COLORS: Record<RequestStatus, 'slate' | 'blue' | 'amber' | 'emerald' | 'rose' | 'orange'> = {
  DRAFT: 'slate',
  PENDING: 'blue',
  RETURNED: 'amber',
  APPROVED: 'emerald',
  REJECTED: 'rose',
  CANCELLED: 'orange',
};

export const CoordinationPage: React.FC = () => {
  const [requestStatus, setRequestStatus] = useState<RequestStatus | ''>('');
  const [flag, setFlag] = useState<CoordinationFlagFilter>('');
  const [overdue, setOverdue] = useState<OverdueFilter>('');
  const [page, setPage] = useState(0);

  const [selectedReassignItem, setSelectedReassignItem] = useState<CoordinationItem | null>(null);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['coordination-queue', { requestStatus, flag, overdue, page }],
    queryFn: () =>
      coordinationApi.getCoordinationQueue({
        requestStatus,
        flag,
        overdue,
        page,
        size: 20,
      }),
  });

  const handleResetFilters = () => {
    setRequestStatus('');
    setFlag('');
    setOverdue('');
    setPage(0);
  };

  const items = data?.items ?? [];
  const totalItems = data?.total ?? 0;
  const totalPages = Math.ceil(totalItems / (data?.size || 20));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Điều phối Admin & Xử lý Sự cố"
        subtitle="Mỗi hồ sơ hiển thị duy nhất 01 dòng với các cờ độc lập (NEEDS_ASSIGNMENT, ROUTING_ERROR, Quá hạn SLA)."
        icon={<ShieldAlert className="w-6 h-6" aria-hidden="true" />}
        tone="amber"
        actions={
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`w-4 h-4 mr-1.5 ${isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
            Làm mới
          </Button>
        }
      />

      {successMessage && (
        <Alert variant="success">
          <div className="flex items-center justify-between gap-2">
            <span>{successMessage}</span>
            <button
              type="button"
              className="text-xs underline"
              onClick={() => setSuccessMessage(null)}
            >
              Ẩn
            </button>
          </div>
        </Alert>
      )}

      {error && (
        <Alert variant="error">
          {error instanceof ApiError
            ? `Lỗi tải hàng đợi (${error.status}): ${error.message}`
            : 'Không thể tải hàng đợi điều phối.'}
        </Alert>
      )}

      {/* Independent Filters */}
      <Card title="Bộ lọc độc lập">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <Select
            label="Trạng thái hồ sơ"
            value={requestStatus}
            onChange={(e) => {
              setRequestStatus(e.target.value as RequestStatus | '');
              setPage(0);
            }}
            options={[
              { label: 'Tất cả trạng thái', value: '' },
              { label: 'PENDING (Đang chờ duyệt)', value: 'PENDING' },
              { label: 'RETURNED (Đang bổ sung)', value: 'RETURNED' },
              { label: 'APPROVED (Đã duyệt)', value: 'APPROVED' },
              { label: 'REJECTED (Từ chối)', value: 'REJECTED' },
              { label: 'CANCELLED (Đã hủy)', value: 'CANCELLED' },
            ]}
          />

          <Select
            label="Cờ điều phối / Sự cố"
            value={flag}
            onChange={(e) => {
              setFlag(e.target.value as CoordinationFlagFilter);
              setPage(0);
            }}
            options={[
              { label: 'Tất cả cờ', value: '' },
              { label: 'NEEDS_ASSIGNMENT (Thiếu người duyệt)', value: 'NEEDS_ASSIGNMENT' },
              { label: 'ROUTING_ERROR (Lỗi định tuyến)', value: 'ROUTING_ERROR' },
            ]}
          />

          <Select
            label="Trạng thái SLA"
            value={overdue}
            onChange={(e) => {
              setOverdue(e.target.value as OverdueFilter);
              setPage(0);
            }}
            options={[
              { label: 'Tất cả SLA', value: '' },
              { label: 'Quá hạn SLA (Overdue)', value: 'true' },
              { label: 'Trong hạn SLA', value: 'false' },
            ]}
          />

          <div className="flex justify-start md:justify-end">
            <Button variant="outline" size="md" onClick={handleResetFilters}>
              Xóa bộ lọc
            </Button>
          </div>
        </div>
      </Card>

      {/* Unified Coordination Queue (1 row per request) */}
      <Card
        title="Hàng đợi điều phối hợp nhất"
        subtitle="Admin chỉ thực hiện điều phối người duyệt hợp lệ (DEC02) hoặc khôi phục sự cố (Recover), không duyệt hộ."
      >
        {isLoading ? (
          <LoadingSpinner label="Đang tải hàng đợi điều phối..." />
        ) : items.length === 0 ? (
          <EmptyState3D
            variant="inbox"
            title="Hàng đợi điều phối sạch sẽ"
            description="Không có hồ sơ nào cần điều phối hoặc đang gặp sự cố theo bộ lọc hiện tại."
            action={
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle className="w-4 h-4" aria-hidden="true" />
                Tất cả luồng đang vận hành bình thường
              </span>
            }
          />
        ) : (
          <>
            <Table>
              <TableHead>
                <TableRow>
                  <TableHeaderCell>Hồ sơ</TableHeaderCell>
                  <TableHeaderCell>Quy trình &amp; Bước</TableHeaderCell>
                  <TableHeaderCell>Trạng thái hồ sơ</TableHeaderCell>
                  <TableHeaderCell>Cờ điều phối &amp; SLA</TableHeaderCell>
                  <TableHeaderCell>Hạn xử lý (SLA)</TableHeaderCell>
                  <TableHeaderCell>Thao tác Admin</TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.requestId}>
                    <TableCell>
                      <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        {item.requestCode || `#${item.requestId}`}
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{item.requestTitle}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Người gửi: {item.requesterName}</div>
                    </TableCell>

                    <TableCell>
                      <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
                        {item.workflowName} <span className="text-xs text-slate-400">v{item.pinnedWorkflowVersionNo}</span>
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                        Bước: <strong>{item.currentStepName || '—'}</strong>
                      </div>
                      {item.candidateGroupName && (
                        <div className="text-xs text-indigo-700 dark:text-indigo-300 mt-0.5">
                          Nhóm: {item.candidateGroupName}
                        </div>
                      )}
                      {item.assigneeName && (
                        <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                          Đang giao: {item.assigneeName}
                        </div>
                      )}
                    </TableCell>

                    <TableCell>
                      <Badge color={REQUEST_STATUS_COLORS[item.requestStatus] || 'gray'} dot>
                        {item.requestStatus}
                      </Badge>
                    </TableCell>

                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        {item.needsAssignment && (
                          <Badge color="amber" dot>NEEDS_ASSIGNMENT</Badge>
                        )}
                        {item.hasRoutingError && (
                          <Badge color="rose" dot>ROUTING_ERROR</Badge>
                        )}
                        {item.overdue && (
                          <Badge color="rose" dot>Quá hạn SLA</Badge>
                        )}
                      </div>
                    </TableCell>

                    <TableCell>
                      <div className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
                        <Clock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                        <span>{item.dueAt ? formatDateTime(item.dueAt) : '—'}</span>
                      </div>
                    </TableCell>

                    <TableCell>
                      <div className="flex flex-wrap gap-2">
                        {item.taskId && item.taskStatus === 'PENDING' && (
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={item.hasRoutingError}
                            title={
                              item.hasRoutingError
                                ? 'Cần khôi phục sự cố ROUTING_ERROR trước khi phân công lại'
                                : 'Phân công lại người duyệt hợp lệ'
                            }
                            onClick={() => {
                              setSuccessMessage(null);
                              setSelectedReassignItem(item);
                            }}
                          >
                            <UserCheck className="w-3.5 h-3.5 mr-1" />
                            Phân công lại
                          </Button>
                        )}

                        {item.openIncidents.map((inc) => (
                          <Button
                            key={inc.id}
                            size="sm"
                            variant={inc.incidentType === 'ROUTING_ERROR' ? 'danger' : 'outline'}
                            onClick={() => {
                              setSuccessMessage(null);
                              setSelectedIncidentId(inc.id);
                            }}
                          >
                            {inc.incidentType === 'ROUTING_ERROR' ? (
                              <ShieldAlert className="w-3.5 h-3.5 mr-1" />
                            ) : (
                              <Wrench className="w-3.5 h-3.5 mr-1" />
                            )}
                            {inc.incidentType === 'ROUTING_ERROR' ? 'Sự cố & Recover' : 'Chi tiết sự cố'}
                          </Button>
                        ))}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-4 border-t border-slate-200/75 dark:border-slate-700/70 mt-4 text-sm text-slate-600 dark:text-slate-400">
                <span>
                  Trang {page + 1} / {totalPages} (Tổng {totalItems} hồ sơ)
                </span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                    Trước
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page + 1 >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Sau
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      <ReassignTaskModal
        item={selectedReassignItem}
        isOpen={Boolean(selectedReassignItem)}
        onClose={() => setSelectedReassignItem(null)}
        onSuccessMessage={(msg) => setSuccessMessage(msg)}
      />

      <IncidentDetailModal
        incidentId={selectedIncidentId}
        isOpen={Boolean(selectedIncidentId)}
        onClose={() => setSelectedIncidentId(null)}
        onSuccessMessage={(msg) => setSuccessMessage(msg)}
      />
    </div>
  );
};

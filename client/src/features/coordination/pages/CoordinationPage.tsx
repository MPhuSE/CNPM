import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card } from '@/shared/ui/Card';
import { Table, TableHead, TableBody, TableRow, TableHeaderCell, TableCell } from '@/shared/ui/Table';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { Select } from '@/shared/ui/Select';
import { Alert } from '@/shared/ui/Alert';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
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

const REQUEST_STATUS_COLORS: Record<RequestStatus, 'amber' | 'indigo' | 'emerald' | 'rose' | 'gray'> = {
  DRAFT: 'gray',
  PENDING: 'indigo',
  RETURNED: 'amber',
  APPROVED: 'emerald',
  REJECTED: 'rose',
  CANCELLED: 'gray',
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
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Điều phối Admin &amp; Xử lý Sự cố</h1>
          <p className="text-sm text-gray-500 mt-1">
            Mỗi hồ sơ hiển thị duy nhất 01 dòng với các cờ độc lập (NEEDS_ASSIGNMENT, ROUTING_ERROR, Quá hạn SLA).
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={`w-4 h-4 mr-1.5 ${isFetching ? 'animate-spin' : ''}`} />
          Làm mới
        </Button>
      </div>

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
          <div className="flex items-center gap-2 text-emerald-700 py-6 text-sm font-medium">
            <CheckCircle className="w-5 h-5" />
            Không có hồ sơ nào cần điều phối hoặc đang gặp sự cố theo bộ lọc hiện tại.
          </div>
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
                      <div className="font-mono text-xs text-gray-500">
                        {item.requestCode || `#${item.requestId}`}
                      </div>
                      <div className="font-medium text-gray-900">{item.requestTitle}</div>
                      <div className="text-xs text-gray-500">Người gửi: {item.requesterName}</div>
                    </TableCell>

                    <TableCell>
                      <div className="text-sm font-medium text-gray-800">
                        {item.workflowName} <span className="text-xs text-gray-400">v{item.pinnedWorkflowVersionNo}</span>
                      </div>
                      <div className="text-xs text-gray-600 mt-0.5">
                        Bước: <strong>{item.currentStepName || '—'}</strong>
                      </div>
                      {item.candidateGroupName && (
                        <div className="text-xs text-indigo-700 mt-0.5">
                          Nhóm: {item.candidateGroupName}
                        </div>
                      )}
                      {item.assigneeName && (
                        <div className="text-xs text-gray-600 mt-0.5">
                          Đang giao: {item.assigneeName}
                        </div>
                      )}
                    </TableCell>

                    <TableCell>
                      <Badge color={REQUEST_STATUS_COLORS[item.requestStatus] || 'gray'}>
                        {item.requestStatus}
                      </Badge>
                    </TableCell>

                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        {item.needsAssignment && (
                          <Badge color="amber">NEEDS_ASSIGNMENT</Badge>
                        )}
                        {item.hasRoutingError && (
                          <Badge color="rose">ROUTING_ERROR</Badge>
                        )}
                        {item.overdue && (
                          <Badge color="rose">Quá hạn SLA</Badge>
                        )}
                      </div>
                    </TableCell>

                    <TableCell>
                      <div className="flex items-center gap-1 text-xs text-gray-600">
                        <Clock className="w-3.5 h-3.5 text-gray-400" />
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
              <div className="flex items-center justify-between pt-4 border-t border-gray-100 mt-4 text-sm text-gray-600">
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

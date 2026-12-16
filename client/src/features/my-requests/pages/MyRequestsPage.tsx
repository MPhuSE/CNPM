import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  FilterX,
  Lock,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { useAuth } from '@/app/providers/AuthProvider';
import { apiClient, ApiError } from '@/shared/api/client';
import { ENDPOINTS } from '@/shared/api/endpoints';
import { WorkflowSummary } from '@/shared/types/workflow';
import { requestApi } from '../api/requestApi';
import {
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableHeaderCell,
  TableCell,
} from '@/shared/ui/Table';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { formatDateTime, getRequestStatusMeta } from '@/shared/utils/formatters';

export const MyRequestsPage: React.FC<{ visible?: boolean }> = ({ visible = false }) => {
  const { user, hasRole } = useAuth();
  const canCreate = hasRole('ROLE_EMPLOYEE');
  const canFilterWorkflow = canCreate || hasRole('ROLE_ADMIN');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [workflowFilter, setWorkflowFilter] = useState<string>('');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');

  const { data: availableWorkflows } = useQuery({
    queryKey: ['workflows-available'],
    queryFn: () => apiClient<WorkflowSummary[]>(ENDPOINTS.WORKFLOWS_AVAILABLE),
    enabled: canFilterWorkflow,
    retry: false,
    staleTime: 60_000,
  });

  const {
    data,
    isLoading,
    isError,
    error,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: [
      'my-requests',
      user?.id ?? 'anon',
      visible,
      page,
      size,
      statusFilter,
      workflowFilter,
      fromDate,
      toDate,
    ],
    queryFn: () =>
      requestApi.getMyRequests({
        scope: visible ? 'VISIBLE' : undefined,
        kind: 'REQUEST',
        page,
        size,
        status: statusFilter || undefined,
        workflow: workflowFilter || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
      }),
  });

  const hasActiveFilters = Boolean(statusFilter || workflowFilter || fromDate || toDate);

  const handleResetFilters = () => {
    setStatusFilter('');
    setWorkflowFilter('');
    setFromDate('');
    setToDate('');
    setPage(0);
  };

  const apiError = error as Partial<ApiError> | null;
  const isNoAccess = isError && (apiError?.status === 403 || apiError?.status === 401);
  const totalItems = data ? Number(data.total || 0) : 0;
  const totalPages = Math.max(1, Math.ceil(totalItems / size));

  return (
    <div className="h-full flex flex-col space-y-4 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{visible ? 'Hồ sơ được xem' : 'Hồ sơ của tôi'}</h1>
          <p className="text-sm text-gray-500 mt-1">
            Danh sách hồ sơ thuộc phạm vi tài khoản hiện tại ({user?.fullName || 'Nhân viên'})
          </p>
        </div>
        {canCreate && <Link to="/my-requests/new">
          <Button className="flex items-center gap-2">
            <PlusCircle className="w-4 h-4" />
            Tạo hồ sơ mới
          </Button>
        </Link>}
      </div>

      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden p-5 flex-1 flex flex-col min-h-0">
        {/* Server-driven Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-4 items-end shrink-0">
          <div>
            <label htmlFor="filter-status" className="block text-xs font-medium text-gray-600 mb-1">
              Trạng thái
            </label>
            <select
              id="filter-status"
              className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 bg-white"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(0);
              }}
            >
              <option value="">-- Tất cả trạng thái --</option>
              <option value="DRAFT">Bản nháp</option>
              <option value="PENDING">Đang chờ duyệt</option>
              <option value="RETURNED">Cần bổ sung</option>
              <option value="APPROVED">Đã duyệt</option>
              <option value="REJECTED">Bị từ chối</option>
              <option value="CANCELLED">Đã hủy</option>
            </select>
          </div>

          {canFilterWorkflow && <div>
            <label htmlFor="filter-workflow" className="block text-xs font-medium text-gray-600 mb-1">
              Quy trình
            </label>
            <select
              id="filter-workflow"
              className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 bg-white"
              value={workflowFilter}
              onChange={(e) => {
                setWorkflowFilter(e.target.value);
                setPage(0);
              }}
            >
              <option value="">-- Tất cả quy trình --</option>
              {(availableWorkflows ?? []).map((w) => (
                <option key={w.id} value={w.code}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>}

          <div>
            <label htmlFor="filter-from" className="block text-xs font-medium text-gray-600 mb-1">
              Từ ngày
            </label>
            <input
              id="filter-from"
              type="date"
              className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 bg-white"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(0);
              }}
            />
          </div>

          <div>
            <label htmlFor="filter-to" className="block text-xs font-medium text-gray-600 mb-1">
              Đến ngày
            </label>
            <input
              id="filter-to"
              type="date"
              className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 bg-white"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(0);
              }}
            />
          </div>

          <div className="flex items-center gap-2">
            {hasActiveFilters && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex items-center gap-1.5"
                onClick={handleResetFilters}
              >
                <FilterX className="w-3.5 h-3.5" />
                Xóa lọc
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="flex items-center gap-1.5"
              onClick={() => void refetch()}
              disabled={isFetching}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
              Làm mới
            </Button>
          </div>
        </div>

        {/* Loading / No-Access / Error / Empty / Table States */}
        {isLoading ? (
          <div className="flex-1 flex items-center justify-center">
            <LoadingSpinner label="Đang tải danh sách hồ sơ..." />
          </div>
        ) : isNoAccess ? (
          <div
            data-testid="my-requests-no-access"
            className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4 rounded-xl bg-rose-50/70 border border-rose-200 space-y-2"
          >
            <Lock className="w-8 h-8 text-rose-500 mx-auto" />
            <div className="text-sm font-semibold text-rose-900">
              Bạn không có quyền truy cập danh sách hồ sơ này (403)
            </div>
            <p className="text-xs text-rose-700">
              {apiError?.message || 'Vui lòng kiểm tra lại vai trò tài khoản hoặc đăng nhập lại.'}
            </p>
          </div>
        ) : isError ? (
          <div
            data-testid="my-requests-error"
            className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4 rounded-xl bg-amber-50/70 border border-amber-200 space-y-3"
          >
            <ShieldAlert className="w-8 h-8 text-amber-600 mx-auto" />
            <div className="text-sm font-semibold text-amber-900">
              Không thể tải danh sách hồ sơ từ máy chủ
            </div>
            <p className="text-xs text-amber-800">
              {apiError?.message || 'Đã xảy ra lỗi kết nối. Vui lòng thử lại.'}
            </p>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              Thử lại
            </Button>
          </div>
        ) : !data || data.items.length === 0 ? (
          <div
            data-testid="my-requests-empty"
            className="flex-1 flex flex-col items-center justify-center text-center py-12 text-gray-500 space-y-3"
          >
            <FileText className="w-8 h-8 text-gray-300 mx-auto" />
            <div className="text-sm font-medium text-gray-700">
              {hasActiveFilters
                ? 'Không tìm thấy hồ sơ nào khớp với bộ lọc hiện tại.'
                : visible ? 'Chưa có hồ sơ trong phạm vi bạn được xem.' : 'Bạn chưa có hồ sơ nào. Bấm "Tạo hồ sơ mới" để bắt đầu!'}
            </div>
            {hasActiveFilters && (
              <Button variant="outline" size="sm" onClick={handleResetFilters}>
                Xóa bộ lọc
              </Button>
            )}
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0 gap-3">
            <div className="flex-1 min-h-0 overflow-auto">
              <Table>
              <TableHead>
                <TableRow>
                  <TableHeaderCell>Mã hồ sơ</TableHeaderCell>
                  <TableHeaderCell>Tiêu đề</TableHeaderCell>
                  <TableHeaderCell>Quy trình</TableHeaderCell>
                  <TableHeaderCell>Trạng thái</TableHeaderCell>
                  <TableHeaderCell>Thời gian gửi đầu</TableHeaderCell>
                  <TableHeaderCell>Thao tác</TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data.items.map((req) => {
                  const meta = getRequestStatusMeta(req.status);
                  return (
                    <TableRow key={req.id}>
                      <TableCell className="font-mono font-medium text-xs text-gray-800">
                        {req.requestCode || <span className="italic text-gray-400">Chưa cấp mã</span>}
                      </TableCell>
                      <TableCell className="font-medium text-gray-900">{req.title}</TableCell>
                      <TableCell>
                        <span className="text-xs bg-gray-100 text-gray-700 px-2 py-1 rounded font-medium">
                          {req.workflowName}
                          {req.workflowVersionNo ? ` (v${req.workflowVersionNo})` : ''}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge color={meta.color}>{meta.label}</Badge>
                      </TableCell>
                      <TableCell className="text-xs text-gray-500">
                        {formatDateTime(req.firstSubmittedAt)}
                      </TableCell>
                      <TableCell>
                        <Link to={`/my-requests/${req.id}`}>
                          <Button variant="outline" size="sm">
                            Chi tiết
                          </Button>
                        </Link>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
              </Table>
            </div>

            {/* Pagination Footer */}
            <div
              data-testid="my-requests-pagination"
              className="shrink-0 flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-gray-100 text-xs text-gray-600"
            >
              <div className="flex items-center gap-3">
                <span>
                  Tổng cộng <strong>{totalItems}</strong> hồ sơ · Trang{' '}
                  <strong>{page + 1}</strong> / <strong>{totalPages}</strong>
                </span>
                <label className="inline-flex items-center gap-1.5">
                  <span>Hiển thị</span>
                  <select
                    aria-label="Số dòng mỗi trang"
                    className="border border-gray-300 rounded px-2 py-1 bg-white text-xs"
                    value={size}
                    onChange={(e) => {
                      setSize(Number(e.target.value));
                      setPage(0);
                    }}
                  >
                    <option value={10}>10</option>
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                  </select>
                </label>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 0 || isFetching}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className="flex items-center gap-1"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Trang trước
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page + 1 >= totalPages || isFetching}
                  onClick={() => setPage((p) => p + 1)}
                  className="flex items-center gap-1"
                >
                  Trang sau
                  <ChevronRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

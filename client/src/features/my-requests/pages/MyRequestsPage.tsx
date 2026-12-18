import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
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
import { EmptyState3D } from '@/shared/ui/EmptyState3D';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { PageHeader } from '@/shared/ui/PageHeader';
import { ExportButtons } from '@/shared/ui/ExportButtons';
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
  const exportFilters = new URLSearchParams({ scope: visible ? 'VISIBLE' : 'MINE', kind: 'REQUEST' });
  Object.entries({ status: statusFilter, workflow: workflowFilter, from: fromDate, to: toDate })
    .forEach(([key, value]) => { if (value) exportFilters.set(key, value); });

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
      <div className="shrink-0">
        <PageHeader
          title={visible ? 'Hồ sơ được xem' : 'Hồ sơ của tôi'}
          subtitle={`Danh sách hồ sơ thuộc phạm vi tài khoản hiện tại (${user?.fullName || 'Nhân viên'})`}
          icon={
            visible ? (
              <Eye className="w-6 h-6" aria-hidden="true" />
            ) : (
              <FileText className="w-6 h-6" aria-hidden="true" />
            )
          }
          tone={visible ? 'blue' : 'indigo'}
          actions={
            <div className="flex flex-wrap items-center gap-2">
            <ExportButtons endpoint={`/api/v1/requests?${exportFilters}`} fileName="requests" />
            {canCreate && (
              <Link to="/my-requests/new">
                <Button className="flex items-center gap-2">
                  <PlusCircle className="w-4 h-4" aria-hidden="true" />
                  Tạo hồ sơ mới
                </Button>
              </Link>
            )}
            </div>
          }
        />
      </div>

      <div className="surface-3d rounded-2xl overflow-hidden p-4 sm:p-5 flex-1 flex flex-col min-h-0">
        {/* Server-driven Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-4 items-end shrink-0 pb-4 border-b border-slate-200/75 dark:border-slate-700/70">
          <div>
            <label
              htmlFor="filter-status"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
            >
              Trạng thái
            </label>
            <select
              id="filter-status"
              className="w-full text-sm border border-slate-300/90 dark:border-slate-700 rounded-xl px-3 py-2 bg-white/95 dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 inset-recessed focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500"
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

          {canFilterWorkflow && (
            <div>
              <label
                htmlFor="filter-workflow"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                Quy trình
              </label>
              <select
                id="filter-workflow"
                className="w-full text-sm border border-slate-300/90 dark:border-slate-700 rounded-xl px-3 py-2 bg-white/95 dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 inset-recessed focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500"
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
            </div>
          )}

          <div>
            <label
              htmlFor="filter-from"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
            >
              Từ ngày
            </label>
            <input
              id="filter-from"
              type="date"
              className="w-full text-sm border border-slate-300/90 dark:border-slate-700 rounded-xl px-3 py-2 bg-white/95 dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 inset-recessed focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(0);
              }}
            />
          </div>

          <div>
            <label
              htmlFor="filter-to"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
            >
              Đến ngày
            </label>
            <input
              id="filter-to"
              type="date"
              className="w-full text-sm border border-slate-300/90 dark:border-slate-700 rounded-xl px-3 py-2 bg-white/95 dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 inset-recessed focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500"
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
                <FilterX className="w-3.5 h-3.5" aria-hidden="true" />
                Xóa lọc
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="flex items-center gap-1.5"
              onClick={() => void refetch()}
              disabled={isFetching}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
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
            className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4 rounded-2xl bg-rose-50/80 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 space-y-2"
          >
            <Lock className="w-8 h-8 text-rose-500 dark:text-rose-400 mx-auto" />
            <div className="text-sm font-semibold text-rose-900 dark:text-rose-200">
              Bạn không có quyền truy cập danh sách hồ sơ này (403)
            </div>
            <p className="text-xs text-rose-700 dark:text-rose-300">
              {apiError?.message || 'Vui lòng kiểm tra lại vai trò tài khoản hoặc đăng nhập lại.'}
            </p>
          </div>
        ) : isError ? (
          <div
            data-testid="my-requests-error"
            className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4 rounded-2xl bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 space-y-3"
          >
            <ShieldAlert className="w-8 h-8 text-amber-600 dark:text-amber-400 mx-auto" />
            <div className="text-sm font-semibold text-amber-900 dark:text-amber-200">
              Không thể tải danh sách hồ sơ từ máy chủ
            </div>
            <p className="text-xs text-amber-800 dark:text-amber-300">
              {apiError?.message || 'Đã xảy ra lỗi kết nối. Vui lòng thử lại.'}
            </p>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              Thử lại
            </Button>
          </div>
        ) : !data || data.items.length === 0 ? (
          <div data-testid="my-requests-empty" className="flex-1 flex flex-col">
            <EmptyState3D
              variant={hasActiveFilters ? 'search' : 'documents'}
              className="flex-1 w-full flex flex-col items-center justify-center"
              title={
                hasActiveFilters
                  ? 'Không tìm thấy hồ sơ phù hợp'
                  : visible
                  ? 'Chưa có hồ sơ trong phạm vi được xem'
                  : 'Bạn chưa có hồ sơ nào'
              }
              description={
                hasActiveFilters
                  ? 'Thử thay đổi điều kiện lọc trạng thái, quy trình hoặc khoảng thời gian.'
                  : visible
                  ? 'Khi có đề xuất thuộc phạm vi phân quyền của bạn, danh sách sẽ hiển thị tại đây.'
                  : 'Bấm "Tạo hồ sơ mới" để khởi tạo đề xuất đầu tiên theo quy trình đang phát hành.'
              }
              action={
                hasActiveFilters ? (
                  <Button variant="outline" size="sm" onClick={handleResetFilters}>
                    Xóa bộ lọc
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0 gap-3">
            <div className="flex-1 min-h-0 overflow-auto">
              <Table>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell className="whitespace-nowrap">Mã hồ sơ</TableHeaderCell>
                    <TableHeaderCell>Tiêu đề</TableHeaderCell>
                    <TableHeaderCell className="whitespace-nowrap">Quy trình</TableHeaderCell>
                    <TableHeaderCell className="whitespace-nowrap">Trạng thái</TableHeaderCell>
                    <TableHeaderCell className="whitespace-nowrap">Thời gian gửi đầu</TableHeaderCell>
                    <TableHeaderCell className="whitespace-nowrap">Thao tác</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {data.items.map((req) => {
                    const meta = getRequestStatusMeta(req.status);
                    return (
                      <TableRow key={req.id}>
                        <TableCell className="font-mono font-medium text-xs text-slate-800 dark:text-slate-200 whitespace-nowrap">
                          {req.requestCode || (
                            <span className="italic text-slate-400 dark:text-slate-500">Chưa cấp mã</span>
                          )}
                        </TableCell>
                        <TableCell className="font-semibold text-slate-900 dark:text-slate-100">
                          {req.title}
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center text-xs bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 px-2.5 py-1 rounded-lg font-medium">
                            {req.workflowName}
                            {req.workflowVersionNo ? ` (v${req.workflowVersionNo})` : ''}
                          </span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <Badge color={meta.color} dot>
                            {meta.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatDateTime(req.firstSubmittedAt)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <Link to={`/my-requests/${req.id}`}>
                            <Button variant="outline" size="sm" className="whitespace-nowrap">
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
              className="shrink-0 flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200/70 dark:border-slate-700/70 text-xs text-slate-600 dark:text-slate-400"
            >
              <div className="flex items-center gap-3">
                <span>
                  Tổng cộng <strong className="text-slate-900 dark:text-slate-100">{totalItems}</strong> hồ sơ · Trang{' '}
                  <strong className="text-slate-900 dark:text-slate-100">{page + 1}</strong> /{' '}
                  <strong className="text-slate-900 dark:text-slate-100">{totalPages}</strong>
                </span>
                <label className="inline-flex items-center gap-1.5">
                  <span>Hiển thị</span>
                  <select
                    aria-label="Số dòng mỗi trang"
                    className="border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-xs"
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
                  <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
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
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

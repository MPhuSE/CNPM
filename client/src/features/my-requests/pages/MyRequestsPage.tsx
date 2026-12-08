import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { requestApi } from '../api/requestApi';
import { useAuth } from '@/app/providers/AuthProvider';
import { queryKeys } from '@/shared/api/queryKeys';
import { Table, TableHead, TableBody, TableRow, TableHeaderCell, TableCell } from '@/shared/ui/Table';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { Card } from '@/shared/ui/Card';
import { Alert } from '@/shared/ui/Alert';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { formatDateTime, getRequestStatusMeta } from '@/shared/utils/formatters';
import { PlusCircle, RefreshCw } from 'lucide-react';

export const MyRequestsPage: React.FC = () => {
  const { user } = useAuth();
  const principalId = user?.id ?? null;
  const [page, setPage] = useState(0);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const pageSize = 20;

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: queryKeys.requests.list(principalId, {
      page,
      size: pageSize,
      status: statusFilter || undefined,
    }),
    queryFn: () =>
      requestApi.getMyRequests({
        page,
        size: pageSize,
        status: statusFilter || undefined,
      }),
    enabled: !!principalId,
  });

  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Hồ sơ của tôi</h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-1">
            Danh sách các yêu cầu và quy trình trong phạm vi truy cập hiện tại
          </p>
        </div>
        <Link
          to="/my-requests/new"
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 transition-colors shrink-0"
        >
          <PlusCircle className="w-4 h-4" aria-hidden="true" />
          <span>Tạo hồ sơ mới</span>
        </Link>
      </div>

      <Card>
        {/* Filters */}
        <div className="flex flex-wrap items-end gap-3 mb-4">
          <div className="w-full sm:w-64">
            <label
              htmlFor="my-requests-status-filter"
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Lọc theo trạng thái
            </label>
            <select
              id="my-requests-status-filter"
              className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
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
        </div>

        {isLoading ? (
          <LoadingSpinner label="Đang tải danh sách hồ sơ..." />
        ) : isError ? (
          <Alert variant="error" title="Không thể tải danh sách hồ sơ">
            <div className="space-y-2">
              <p>{(error as any)?.message || 'Đã xảy ra lỗi khi tải danh sách hồ sơ.'}</p>
              <Button type="button" size="sm" variant="outline" onClick={() => refetch()}>
                <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                Thử tải lại
              </Button>
            </div>
          </Alert>
        ) : !data || data.items.length === 0 ? (
          <div className="text-center py-12 text-sm text-gray-500">
            Không tìm thấy hồ sơ nào. Bấm &quot;Tạo hồ sơ mới&quot; để bắt đầu!
          </div>
        ) : (
          <div className="space-y-4">
            {/* Mobile card list (360px friendly without horizontal overflow) */}
            <div className="sm:hidden space-y-3" data-testid="my-requests-mobile-list">
              {data.items.map((req) => {
                const meta = getRequestStatusMeta(req.status);
                return (
                  <div
                    key={req.id}
                    className="p-3.5 rounded-xl border border-gray-200 bg-gray-50/60 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-gray-700 break-all">
                        {req.requestCode || <span className="italic text-gray-400">Chưa cấp mã</span>}
                      </span>
                      <Badge color={meta.color} size="sm">
                        {meta.label}
                      </Badge>
                    </div>
                    <div className="text-sm font-semibold text-gray-900 break-words">
                      {req.title}
                    </div>
                    <div className="text-xs text-gray-600 flex flex-wrap items-center gap-2">
                      <span className="bg-white border border-gray-200 px-2 py-0.5 rounded">
                        {req.workflowName}
                      </span>
                      <span>Gửi: {formatDateTime(req.firstSubmittedAt)}</span>
                    </div>
                    {req.flags && req.flags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {req.flags.map((flag) => (
                          <Badge key={flag} color="rose" size="sm">
                            {flag}
                          </Badge>
                        ))}
                      </div>
                    )}
                    <div className="pt-1">
                      <Link
                        to={`/my-requests/${req.id}`}
                        className="inline-flex items-center justify-center w-full px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        Xem chi tiết
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop table (>= sm / 1366px) */}
            <div className="hidden sm:block">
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
                        <TableCell className="font-medium text-gray-900">
                          <div>{req.title}</div>
                          {req.flags && req.flags.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {req.flags.map((flag) => (
                                <Badge key={flag} color="rose" size="sm">
                                  {flag}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          <span className="text-xs bg-gray-100 text-gray-700 px-2 py-1 rounded font-medium">
                            {req.workflowName}
                          </span>
                        </TableCell>
                        <TableCell>
                          <Badge color={meta.color}>{meta.label}</Badge>
                        </TableCell>
                        <TableCell className="text-xs text-gray-500">
                          {formatDateTime(req.firstSubmittedAt)}
                        </TableCell>
                        <TableCell>
                          <Link
                            to={`/my-requests/${req.id}`}
                            className="inline-flex items-center justify-center px-2.5 py-1.5 text-xs font-medium rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-colors"
                          >
                            Chi tiết
                          </Link>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-gray-100 text-xs text-gray-600">
                <span>
                  Trang {page + 1} / {totalPages} (Tổng {total} hồ sơ)
                </span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={page === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                    Trước
                  </Button>
                  <Button
                    type="button"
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
          </div>
        )}
      </Card>
    </div>
  );
};

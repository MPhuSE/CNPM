import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { apiClient } from '@/shared/api/client';
import { ENDPOINTS } from '@/shared/api/endpoints';
import { Table, TableHead, TableBody, TableRow, TableHeaderCell, TableCell } from '@/shared/ui/Table';
import { Badge } from '@/shared/ui/Badge';
import { Card } from '@/shared/ui/Card';
import { EmptyState3D } from '@/shared/ui/EmptyState3D';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { PageHeader } from '@/shared/ui/PageHeader';
import { formatDateTime } from '@/shared/utils/formatters';

export const AuditLogsPage: React.FC = () => {
  const { data: logs, isLoading } = useQuery({
    queryKey: ['audit-logs'],
    queryFn: () => apiClient<any>(ENDPOINTS.AUDIT_LOGS),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nhật ký kiểm toán (Audit Logs)"
        subtitle="Lưu vết bất biến (Append-only) mọi thay đổi trạng thái, quyền hạn và thao tác hệ thống"
        icon={<History className="w-6 h-6" aria-hidden="true" />}
        tone="slate"
      />

      <Card>
        {isLoading ? (
          <LoadingSpinner label="Đang tải nhật ký kiểm toán..." />
        ) : !logs || logs.items?.length === 0 ? (
          <EmptyState3D
            variant="documents"
            title="Chưa có nhật ký nào được ghi lại"
            description="Mọi thay đổi phân quyền, trạng thái và sự kiện vận hành sẽ hiển thị tại đây."
          />
        ) : (
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>Thời gian</TableHeaderCell>
                <TableHeaderCell>Người thực hiện</TableHeaderCell>
                <TableHeaderCell>Hành động</TableHeaderCell>
                <TableHeaderCell>Thực thể (Entity)</TableHeaderCell>
                <TableHeaderCell>Chi tiết (Details)</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {logs.items.map((log: any) => (
                <TableRow key={log.id}>
                  <TableCell className="text-xs text-slate-500 dark:text-slate-400 font-mono whitespace-nowrap">
                    {formatDateTime(log.createdAt)}
                  </TableCell>
                  <TableCell className="font-semibold text-slate-900 dark:text-slate-100 text-xs">
                    {log.actorName || 'Hệ thống'}
                  </TableCell>
                  <TableCell>
                    <Badge color="indigo" size="sm">
                      {log.action}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs font-mono text-slate-700 dark:text-slate-300">
                    {log.entityType}:{log.entityId}
                  </TableCell>
                  <TableCell className="text-xs text-slate-600 dark:text-slate-400 max-w-xs truncate font-mono">
                    {JSON.stringify(log.details)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
};

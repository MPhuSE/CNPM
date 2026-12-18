import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, BookmarkCheck, ChevronLeft, ChevronRight } from 'lucide-react';
import { useAuth } from '@/app/providers/AuthProvider';
import { apiClient } from '@/shared/api/client';
import { Alert } from '@/shared/ui/Alert';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { Card } from '@/shared/ui/Card';
import { EmptyState3D } from '@/shared/ui/EmptyState3D';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { PageHeader } from '@/shared/ui/PageHeader';
import { getRequestStatusMeta } from '@/shared/utils/formatters';
import type { RequestStatus } from '@/shared/types/request';

export function FollowedRequestsPage() {
  const { user } = useAuth();
  const [page, setPage] = useState(0);
  const followed = useQuery({
    queryKey: ['requests-following', user?.id, page],
    queryFn: () =>
      apiClient<{ id: string; title: string; status: RequestStatus }[]>(
        `/api/v1/requests/following?page=${page}`
      ),
  });

  return (
    <div className="flex flex-col flex-1 min-h-full gap-5">
      <PageHeader
        title="Hồ sơ đang theo dõi"
        subtitle="Theo dõi tiến độ các hồ sơ đã được chia sẻ hoặc gắn quyền theo dõi với tài khoản của bạn"
        icon={<BookmarkCheck className="w-6 h-6" aria-hidden="true" />}
        tone="indigo"
      />

      <Card className="flex-1 flex flex-col">
        {followed.error && <Alert variant="error">{followed.error.message}</Alert>}
        {followed.isLoading && (
          <div className="flex-1 flex items-center justify-center">
            <LoadingSpinner label="Đang tải hồ sơ đang theo dõi..." />
          </div>
        )}
        {!followed.isLoading && followed.data?.length === 0 && (
          <div className="flex-1 flex flex-col justify-center">
            <EmptyState3D
              variant="documents"
              title="Chưa có hồ sơ được chia sẻ với bạn"
              description="Khi có hồ sơ bạn được thêm làm người theo dõi, danh sách sẽ hiển thị tại đây."
              className="flex-1 flex flex-col items-center justify-center"
            />
          </div>
        )}

        {!!followed.data?.length && (
          <ul className="space-y-2.5">
            {followed.data.map((item) => {
              const meta = getRequestStatusMeta(item.status);
              return (
                <li
                  key={item.id}
                  className="surface-3d-interactive rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <Link
                    to={`/my-requests/${item.id}`}
                    className="font-semibold text-sm text-indigo-700 dark:text-indigo-300 hover:underline inline-flex items-center gap-1.5 min-w-0"
                  >
                    <span className="truncate">{item.title}</span>
                    <ArrowUpRight className="w-4 h-4 shrink-0 opacity-75" aria-hidden="true" />
                  </Link>
                  <Badge color={meta.color} dot>
                    {meta.label}
                  </Badge>
                </li>
              );
            })}
          </ul>
        )}

        {(page > 0 || (followed.data?.length ?? 0) === 30) && (
          <div className="mt-4 pt-3 border-t border-slate-200/75 dark:border-slate-700/70 flex items-center justify-end gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
              className="gap-1"
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Trang trước
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={(followed.data?.length ?? 0) < 30}
              onClick={() => setPage(page + 1)}
              className="gap-1"
            >
              Trang sau
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

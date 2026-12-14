import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/app/providers/AuthProvider';
import { apiClient } from '@/shared/api/client';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { Card } from '@/shared/ui/Card';
import { getRequestStatusMeta } from '@/shared/utils/formatters';
import type { RequestStatus } from '@/shared/types/request';

export function FollowedRequestsPage() {
  const { user } = useAuth();
  const [page, setPage] = useState(0);
  const followed = useQuery({
    queryKey: ['requests-following', user?.id, page],
    queryFn: () => apiClient<{ id: string; title: string; status: RequestStatus }[]>(`/api/v1/requests/following?page=${page}`),
  });
  return <Card title="Hồ sơ đang theo dõi">
    {followed.error && <Alert variant="error">{followed.error.message}</Alert>}
    {followed.isLoading && <p>Đang tải hồ sơ…</p>}
    {followed.data?.length === 0 && <p>Chưa có hồ sơ được chia sẻ với bạn.</p>}
    <ul className="divide-y">
      {followed.data?.map((item) => <li className="flex justify-between gap-3 py-3" key={item.id}>
        <Link className="font-medium text-blue-700 underline" to={`/my-requests/${item.id}`}>{item.title}</Link>
        <span className="text-sm text-gray-600">{getRequestStatusMeta(item.status).label}</span>
      </li>)}
    </ul>
    {(page > 0 || (followed.data?.length ?? 0) === 30) && <div className="mt-3 flex gap-2">
      <Button size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Trang trước</Button>
      <Button size="sm" disabled={(followed.data?.length ?? 0) < 30} onClick={() => setPage(page + 1)}>Trang sau</Button>
    </div>}
  </Card>;
}

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useAuth } from '@/app/providers/AuthProvider';
import { apiClient } from '@/shared/api/client';
import { useCommandKey } from '@/shared/api/useCommandKey';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { Card } from '@/shared/ui/Card';
import { Input } from '@/shared/ui/Input';
import { formatDateTime } from '@/shared/utils/formatters';

interface Collaboration {
  comments: { id: string; authorName: string; body: string; createdAt: string }[];
  followers: { userId: string; name: string }[];
  canComment: boolean;
  canManageFollowers: boolean;
}

export function RequestCollaboration({ requestId }: { requestId: string }) {
  const { user } = useAuth();
  const base = `/api/v1/requests/${requestId}`;
  const [page, setPage] = useState(0);
  const [body, setBody] = useState('');
  const [follower, setFollower] = useState('');
  const key = useCommandKey();
  const collaboration = useQuery({
    queryKey: ['request-collaboration', user?.id, requestId, page],
    queryFn: () => apiClient<Collaboration>(`${base}/collaboration?page=${page}`),
    retry: false,
  });
  const comment = useMutation({
    mutationFn: () => apiClient(`${base}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body: body.trim() }),
      idempotencyKey: key(requestId, { body: body.trim() }),
    }),
    onSuccess: async () => {
      setBody('');
      setPage(0);
      await collaboration.refetch();
    },
  });
  const follow = useMutation({
    mutationFn: ({ userId, enabled }: { userId: string; enabled: boolean }) =>
      apiClient(`${base}/followers/${encodeURIComponent(userId)}?enabled=${enabled}`, { method: 'PUT' }),
    onSuccess: () => collaboration.refetch(),
  });

  const data = collaboration.data;
  const error = collaboration.error ?? comment.error ?? follow.error;
  return <Card title="Trao đổi" subtitle="Bình luận và quản lý người theo dõi hồ sơ">
    <div className="space-y-4">
      {error && <Alert variant="error">{error.message}</Alert>}
      {data?.canComment && <form className="space-y-2.5" onSubmit={(event) => { event.preventDefault(); comment.mutate(); }}>
        <label htmlFor="request-comment" className="sr-only">Nội dung bình luận</label>
        <textarea id="request-comment" maxLength={2000} value={body} placeholder="Viết bình luận..."
          onChange={(event) => setBody(event.target.value)}
          className="w-full rounded-xl border border-slate-300/90 dark:border-slate-700 bg-white/95 dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 inset-recessed p-3 text-sm focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500" />
        <Button type="submit" disabled={!body.trim()} isLoading={comment.isPending}>Gửi bình luận</Button>
      </form>}
      {data?.comments.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400">Chưa có bình luận.</p>}
      <div className="space-y-2.5">
        {data?.comments.map((item) => <article key={item.id} className="rounded-xl border border-slate-200/75 dark:border-slate-700/70 bg-slate-50/75 dark:bg-slate-800/45 p-3 text-sm space-y-1">
          <div className="flex flex-wrap justify-between gap-2">
            <strong className="text-slate-900 dark:text-slate-100">{item.authorName}</strong>
            <time className="text-xs font-mono text-slate-500 dark:text-slate-400">{formatDateTime(item.createdAt)}</time>
          </div>
          <p className="whitespace-pre-wrap break-words text-slate-700 dark:text-slate-200">{item.body}</p>
        </article>)}
      </div>
      {(page > 0 || (data?.comments.length ?? 0) >= 30) && <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Mới hơn</Button>
        <Button size="sm" variant="outline" disabled={(data?.comments.length ?? 0) < 30} onClick={() => setPage(page + 1)}>Cũ hơn</Button>
      </div>}
      {data?.canManageFollowers && <div className="border-t border-slate-200/75 dark:border-slate-700/70 pt-3.5">
        <h3 className="mb-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100">Người theo dõi</h3>
        <form className="flex items-end gap-2" onSubmit={(event) => {
          event.preventDefault();
          follow.mutate({ userId: follower.trim(), enabled: true });
        }}>
          <Input label="Mã người dùng" value={follower} pattern="[0-9]+" required
            onChange={(event) => setFollower(event.target.value)} />
          <Button type="submit" disabled={follow.isPending}>Thêm</Button>
        </form>
        <ul className="mt-3 space-y-1.5">
          {data.followers.map((item) => <li key={item.userId} className="flex items-center justify-between text-sm rounded-xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 px-3 py-2">
            <span className="text-slate-800 dark:text-slate-200 font-medium">{item.name}</span>
            <Button size="sm" variant="outline" disabled={follow.isPending}
              onClick={() => follow.mutate({ userId: item.userId, enabled: false })}>Gỡ</Button>
          </li>)}
        </ul>
      </div>}
    </div>
  </Card>;
}

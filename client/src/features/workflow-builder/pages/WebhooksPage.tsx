import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useAuth } from '@/app/providers/AuthProvider';
import { apiClient } from '@/shared/api/client';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { Card } from '@/shared/ui/Card';
import { Input } from '@/shared/ui/Input';
import { formatDateTime } from '@/shared/utils/formatters';

const events = {
  REQUEST_APPROVAL_RECORDED: 'Duyệt Request',
  STAGE_COMPLETED: 'Hoàn thành giai đoạn',
  WORKFLOW_COMPLETED: 'Hoàn thành Workflow',
};
type EventType = keyof typeof events;
interface Webhook { id: string; endpoint: string; eventTypes: EventType[]; active: boolean }
interface DeliveryAttempt { eventId: string; number: number; status: string; result: string; attemptedAt: string }
const path = '/api/v1/bpm/webhooks';

export function WebhooksPage() {
  const { user } = useAuth();
  const [endpoint, setEndpoint] = useState('');
  const [selectedEvents, setSelectedEvents] = useState<EventType[]>([]);
  const [secret, setSecret] = useState('');
  const [selected, setSelected] = useState<string>();
  const [page, setPage] = useState(0);
  const list = useQuery({ queryKey: ['bpm-webhooks', user?.id], queryFn: () => apiClient<Webhook[]>(path) });
  const history = useQuery({
    queryKey: ['bpm-webhook-attempts', user?.id, selected, page],
    queryFn: () => apiClient<DeliveryAttempt[]>(`${path}/${selected}/attempts?page=${page}`),
    enabled: !!selected,
    refetchInterval: 15000,
  });
  const create = useMutation({
    mutationFn: () => apiClient<{ id: string; secret: string }>(path, { method: 'POST',
      body: JSON.stringify({ endpoint, eventTypes: selectedEvents }) }),
    onSuccess: (webhook) => {
      setSecret(webhook.secret); setEndpoint(''); setSelectedEvents([]); void list.refetch();
    },
  });
  const disable = useMutation({
    mutationFn: (id: string) => apiClient(`${path}/${id}`, { method: 'DELETE' }),
    onSuccess: () => list.refetch(),
  });
  const error = list.error ?? history.error ?? create.error ?? disable.error;
  return <div className="space-y-4">
    <Card title="Webhook">
      <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
        <Input type="url" label="Endpoint HTTPS" required maxLength={2048} value={endpoint}
          onChange={(event) => setEndpoint(event.target.value)} />
        <fieldset className="flex flex-wrap gap-3">
          <legend className="mb-1 text-sm font-medium">Sự kiện</legend>
          {(Object.keys(events) as EventType[]).map((event) => <label key={event} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={selectedEvents.includes(event)} onChange={(change) => {
              setSelectedEvents(change.target.checked ? [...selectedEvents, event] : selectedEvents.filter((item) => item !== event));
            }} />
            {events[event]}
          </label>)}
        </fieldset>
        <Button type="submit" isLoading={create.isPending} disabled={!selectedEvents.length}>Đăng ký endpoint</Button>
      </form>
      {secret && <Alert variant="success" className="mt-3">
        <p>Khóa ký hiển thị một lần. Lưu khóa để xác minh webhook.</p>
        <code className="break-all">{secret}</code>
        <Button size="sm" variant="ghost" onClick={() => setSecret('')}>Ẩn khóa</Button>
      </Alert>}
    </Card>
    {error && <Alert variant="error">{error.message}</Alert>}
    <Card title="Endpoint đã đăng ký">
      <ul className="divide-y">
        {list.data?.map((item) => <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" key={item.id}>
          <div className="break-all"><strong>{item.endpoint}</strong><p>{item.eventTypes.map((event) => events[event]).join(', ')}</p></div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => { setSelected(item.id); setPage(0); }}>Lịch sử gửi</Button>
            {item.active ? <Button size="sm" variant="outline" disabled={disable.isPending}
              onClick={() => disable.mutate(item.id)}>Tắt</Button> : 'Đã tắt'}
          </div>
        </li>)}
      </ul>
    </Card>
    {selected && <Card title="Lịch sử gửi">
      {history.data?.length === 0 && <p className="text-sm">Chưa có lần gửi.</p>}
      <ul className="divide-y text-sm">
        {history.data?.map((item) => <li className="py-2" key={`${item.eventId}:${item.number}`}>
          <strong>{item.result}</strong> · Lần {item.number} · {formatDateTime(item.attemptedAt)} · {item.eventId}
        </li>)}
      </ul>
      <div className="mt-2 flex gap-2">
        <Button size="sm" variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>Trang trước</Button>
        <Button size="sm" variant="outline" disabled={history.data?.length !== 50} onClick={() => setPage(page + 1)}>Trang sau</Button>
      </div>
    </Card>}
  </div>;
}

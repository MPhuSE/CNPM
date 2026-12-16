import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useAuth } from '@/app/providers/AuthProvider';
import { apiClient } from '@/shared/api/client';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { Card } from '@/shared/ui/Card';
import { Input } from '@/shared/ui/Input';
import { Select } from '@/shared/ui/Select';
import { formatDateTime } from '@/shared/utils/formatters';

interface Option { id: string; name: string }
interface Delegation {
  id: string; stepName: string; primaryName: string; substituteName: string; startsAt: string; endsAt: string; revoked: boolean;
}
const endpoint = '/api/v1/approval-delegations';
const initial = { stepId: '', primaryUserId: '', substituteUserId: '', startsAt: '', endsAt: '' };

export function ApprovalDelegationsPage() {
  const { user } = useAuth();
  const [form, setForm] = useState(initial);
  const list = useQuery({ queryKey: ['approval-delegations', user?.id], queryFn: () => apiClient<Delegation[]>(endpoint) });
  const choices = useQuery({ queryKey: ['approval-delegation-options', user?.id],
    queryFn: () => apiClient<{ steps: Option[]; approvers: Option[] }>(`${endpoint}/options`) });
  const create = useMutation({
    mutationFn: () => apiClient(endpoint, { method: 'POST', body: JSON.stringify({ ...form,
      startsAt: new Date(form.startsAt).toISOString(), endsAt: new Date(form.endsAt).toISOString(),
    }) }),
    onSuccess: () => { setForm(initial); void list.refetch(); },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => apiClient(`${endpoint}/${id}`, { method: 'DELETE' }),
    onSuccess: () => list.refetch(),
  });
  const fields = [
    ['stepId', 'Bước duyệt', choices.data?.steps],
    ['primaryUserId', 'Người duyệt chính', choices.data?.approvers],
    ['substituteUserId', 'Người duyệt thay thế', choices.data?.approvers],
  ] as const;
  const error = list.error ?? choices.error ?? create.error ?? revoke.error;
  return <div className="space-y-4">
    <Card title="Ủy quyền phê duyệt">
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
        {fields.map(([key, label, options]) => <Select key={key} label={label} required value={form[key]}
          options={[{ value: '', label: 'Chọn' }, ...(options ?? []).map((item) => ({ value: item.id, label: item.name }))]}
          onChange={(event) => setForm({ ...form, [key]: event.target.value })} />)}
        <Input label="Có hiệu lực từ" type="datetime-local" required value={form.startsAt}
          onChange={(event) => setForm({ ...form, startsAt: event.target.value })} />
        <Input label="Hết hiệu lực lúc" type="datetime-local" required value={form.endsAt}
          onChange={(event) => setForm({ ...form, endsAt: event.target.value })} />
        <Button type="submit" className="self-end" isLoading={create.isPending}>Lưu ủy quyền</Button>
      </form>
    </Card>
    {error && <Alert variant="error">{error.message}</Alert>}
    <Card title="Lịch ủy quyền">
      <ul className="divide-y">
        {list.data?.map((item) => <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" key={item.id}>
          <div>
            <p className="font-medium">{item.stepName} · {item.primaryName} → {item.substituteName}</p>
            <p>{formatDateTime(item.startsAt)} đến {formatDateTime(item.endsAt)}</p>
          </div>
          {item.revoked ? 'Đã thu hồi' : <Button size="sm" variant="outline"
            disabled={revoke.isPending} onClick={() => revoke.mutate(item.id)}>Thu hồi</Button>}
        </li>)}
      </ul>
    </Card>
  </div>;
}

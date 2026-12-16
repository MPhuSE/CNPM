import { useMutation, useQuery } from '@tanstack/react-query';
import { useAuth } from '@/app/providers/AuthProvider';
import { apiClient } from '@/shared/api/client';
import { useCommandKey } from '@/shared/api/useCommandKey';
import type { TaskDetail } from '@/shared/types/task';
import { Alert } from '@/shared/ui/Alert';
import { Card } from '@/shared/ui/Card';

interface Candidate { id: string; name: string }
type Change = { number: number; complete: boolean } | { number: number; assigneeId: string | null };

export function WorkItemAssignments({ task, onRefresh }: { task: TaskDetail; onRefresh: () => Promise<unknown> }) {
  const { user } = useAuth();
  const key = useCommandKey();
  const canAssign = task.allowedActions.includes('ASSIGN_WORK_ITEMS');
  const showOwnItems = !task.allowedActions.includes('COMPLETE_WORK') && task.allowedActions.includes('HANDLE_WORK_ITEMS');
  const base = `/api/v1/tasks/${task.id}`;
  const candidates = useQuery({
    queryKey: ['work-item-candidates', user?.id, task.id],
    queryFn: () => apiClient<Candidate[]>(`${base}/work-item-candidates`),
    enabled: canAssign,
  });
  const command = useMutation({
    mutationFn: ({ number, ...change }: Change) => {
      const body = { ...change, taskVersion: task.taskVersion, requestVersion: task.requestVersion };
      const url = `${base}/work-items/${number}${'assigneeId' in change ? '/assignee' : ''}`;
      return apiClient(url, { method: 'PUT', body: JSON.stringify(body), idempotencyKey: key(url, body) });
    },
    onSuccess: onRefresh,
  });
  if (!canAssign && !showOwnItems) return null;
  return <Card title={canAssign ? 'Phân công việc con' : 'Công việc con của tôi'}>
    <ul className="space-y-2">
      {task.workItems?.map((item) => <li className="flex flex-wrap items-center justify-between gap-2 text-sm" key={item.number}>
        <label className="flex items-center gap-2">
          {showOwnItems && item.assigneeId === user?.id && (
            <input type="checkbox" checked={item.complete} disabled={command.isPending}
              onChange={(event) => command.mutate({ number: item.number, complete: event.target.checked })} />
          )}
          {item.label}
        </label>
        {canAssign && !item.complete && (
          <select aria-label={`Phân công ${item.label}`} className="rounded border p-1"
            value={item.assigneeId ?? ''} disabled={command.isPending || candidates.isPending || candidates.isError}
            onChange={(event) => command.mutate({ number: item.number, assigneeId: event.target.value || null })}>
            <option value="">Người phụ trách giai đoạn</option>
            {item.assigneeId && candidates.data?.every((candidate) => candidate.id !== item.assigneeId)
              && <option value={item.assigneeId} disabled>{item.assigneeName}</option>}
            {candidates.data?.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
          </select>
        )}
      </li>)}
    </ul>
    {(command.error || candidates.error) && <Alert variant="error">{(command.error ?? candidates.error)?.message}</Alert>}
  </Card>;
}

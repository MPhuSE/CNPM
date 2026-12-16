import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Card } from '@/shared/ui/Card';
import { Button } from '@/shared/ui/Button';
import { Alert } from '@/shared/ui/Alert';
import { useCommandKey } from '@/shared/api/useCommandKey';
import { apiClient } from '@/shared/api/client';
import type { TaskDetail, WorkCompletion } from '@/shared/types/task';
import { ControlledRequestForm } from '@/features/my-requests/components/ControlledRequestForm';
import { taskApi } from '../api/taskApi';

export function WorkCompletionPanel({ task, onComplete, onRefresh }: {
  task: TaskDetail; onComplete: () => Promise<void>; onRefresh: () => Promise<unknown>;
}) {
  const [items, setItems] = useState<string[]>([]);
  const [input, setInput] = useState<Record<string, unknown>>(task.stageInput ?? {});
  const [output, setOutput] = useState<Record<string, unknown>>({});
  const [pendingItem, setPendingItem] = useState<{ number: number; complete: boolean }>();
  const key = useCommandKey();
  const checklist = task.work?.checklist ?? [];
  const completeLabel = task.workflowKind === 'WORKFLOW' ? 'Hoàn thành giai đoạn' : 'Hoàn thành công việc';
  const clean = (values: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined && value !== ''));
  const mutation = useMutation({
    mutationFn: () => {
      const work: WorkCompletion = { completedItems: checklist.filter((item) => items.includes(item)),
        input: clean(input), output: clean(output) };
      const payload = { action: 'APPROVE' as const, taskVersion: task.taskVersion, requestVersion: task.requestVersion,
        revisionId: task.revisionId, work };
      return taskApi.decideTask(task.id, payload, key(task.id, payload));
    },
    onSuccess: onComplete,
  });
  const workItem = useMutation({
    mutationFn: ({ number, complete }: { number: number; complete: boolean }) => {
      const payload = { complete, taskVersion: task.taskVersion, requestVersion: task.requestVersion };
      return apiClient(`/api/v1/tasks/${task.id}/work-items/${number}`, {
        method: 'PUT', body: JSON.stringify(payload), idempotencyKey: key(`${task.id}:${number}`, payload),
      });
    },
    onSuccess: onRefresh,
    onSettled: () => setPendingItem(undefined),
  });

  return (
    <Card title={completeLabel}>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); mutation.mutate(); }}>
        {checklist.length > 0 && <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-semibold">Danh sách kiểm tra</legend>
          {checklist.map((item) => <label key={item} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={items.includes(item)} onChange={(event) => {
              setItems(event.target.checked ? [...items, item] : items.filter((value) => value !== item));
            }} />
            {item}
          </label>)}
        </fieldset>}
        {!!task.workItems?.length && <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-semibold">Công việc con</legend>
          {task.workItems.map((item) => <label key={item.number} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={pendingItem?.number === item.number ? pendingItem.complete : item.complete}
              disabled={!!pendingItem} onChange={(event) => {
                const change = { number: item.number, complete: event.target.checked };
                setPendingItem(change);
                workItem.mutate(change);
              }} />
            {item.label}
          </label>)}
        </fieldset>}
        {task.work?.inputSchema && <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Đầu vào giai đoạn</legend>
          <ControlledRequestForm schema={task.work.inputSchema} values={input}
            onChange={(name, value) => setInput({ ...input, [name]: value })} />
        </fieldset>}
        {task.work?.outputSchema && <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Kết quả công việc</legend>
          <ControlledRequestForm schema={task.work.outputSchema} values={output}
            onChange={(name, value) => setOutput({ ...output, [name]: value })} />
        </fieldset>}
        {(mutation.error || workItem.error) && <Alert variant="error">{(mutation.error ?? workItem.error)?.message}</Alert>}
        <Button type="submit" disabled={items.length !== checklist.length || !!pendingItem
          || task.workItems?.some((item) => !item.complete)}
          isLoading={mutation.isPending}>{completeLabel}</Button>
      </form>
    </Card>
  );
}

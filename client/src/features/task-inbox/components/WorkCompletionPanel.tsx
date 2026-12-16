import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useAuth } from '@/app/providers/AuthProvider';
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
  const { user } = useAuth();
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
    <Card title={completeLabel} subtitle="Hoàn thành checklist và điền dữ liệu bàn giao giai đoạn">
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); mutation.mutate(); }}>
        {checklist.length > 0 && <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-100">Danh sách kiểm tra</legend>
          <div className="space-y-2">
            {checklist.map((item) => {
              const checked = items.includes(item);
              return (
                <label
                  key={item}
                  className={`flex items-center gap-3 text-sm rounded-xl border px-3.5 py-2.5 cursor-pointer transition-all ${
                    checked
                      ? 'bg-emerald-50/80 border-emerald-200 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-800/70 dark:text-emerald-200'
                      : 'bg-slate-50/75 border-slate-200/80 text-slate-700 hover:bg-white dark:bg-slate-800/50 dark:border-slate-700/70 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    onChange={(event) => {
                      setItems(event.target.checked ? [...items, item] : items.filter((value) => value !== item));
                    }}
                  />
                  <span className={checked ? 'line-through opacity-80' : ''}>{item}</span>
                </label>
              );
            })}
          </div>
        </fieldset>}
        {!!task.workItems?.length && <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-100">Công việc con</legend>
          <div className="space-y-2">
            {task.workItems.map((item) => {
              const isChecked = pendingItem?.number === item.number ? pendingItem.complete : item.complete;
              return (
                <label
                  key={item.number}
                  className={`flex items-center gap-3 text-sm rounded-xl border px-3.5 py-2.5 cursor-pointer transition-all ${
                    isChecked
                      ? 'bg-indigo-50/75 border-indigo-200 text-indigo-950 dark:bg-indigo-950/40 dark:border-indigo-800/70 dark:text-indigo-200'
                      : 'bg-slate-50/75 border-slate-200/80 text-slate-700 hover:bg-white dark:bg-slate-800/50 dark:border-slate-700/70 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    disabled={!!pendingItem || (!!item.assigneeId && item.assigneeId !== user?.id)}
                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    onChange={(event) => {
                      const change = { number: item.number, complete: event.target.checked };
                      setPendingItem(change);
                      workItem.mutate(change);
                    }}
                  />
                  <span>{item.label}{item.assigneeName && ` · ${item.assigneeName}`}</span>
                </label>
              );
            })}
          </div>
        </fieldset>}
        {task.work?.inputSchema && <fieldset className="space-y-2 pt-2 border-t border-slate-200/75 dark:border-slate-700/70">
          <legend className="text-sm font-semibold text-slate-800 dark:text-slate-100">Đầu vào giai đoạn</legend>
          <ControlledRequestForm schema={task.work.inputSchema} values={input}
            onChange={(name, value) => setInput({ ...input, [name]: value })} />
        </fieldset>}
        {task.work?.outputSchema && <fieldset className="space-y-2 pt-2 border-t border-slate-200/75 dark:border-slate-700/70">
          <legend className="text-sm font-semibold text-slate-800 dark:text-slate-100">Kết quả công việc</legend>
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

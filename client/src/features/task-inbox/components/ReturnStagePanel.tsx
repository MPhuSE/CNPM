import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/client';
import { useCommandKey } from '@/shared/api/useCommandKey';
import type { TaskDetail } from '@/shared/types/task';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';

export function ReturnStagePanel({ task, onReturn }: {
  task: TaskDetail;
  onReturn: (nextTask: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const key = useCommandKey();
  const command = useMutation({
    mutationFn: () => {
      const body = { reason: reason.trim(), taskVersion: task.taskVersion, requestVersion: task.requestVersion };
      return apiClient<{ taskId: string }>(`/api/v1/tasks/${task.id}/return-previous-stage`, {
        method: 'POST', body: JSON.stringify(body), idempotencyKey: key(task.id, body),
      });
    },
    onSuccess: (result) => onReturn(result.taskId),
  });
  return <details className="rounded-lg border p-4">
    <summary className="cursor-pointer font-medium">Trả về giai đoạn trước</summary>
    <form className="mt-3 space-y-3" onSubmit={(event) => { event.preventDefault(); command.mutate(); }}>
      <label className="block text-sm">Lý do trả về
        <textarea className="mt-1 block w-full rounded border p-2" required maxLength={2000}
          value={reason} onChange={(event) => setReason(event.target.value)} />
      </label>
      {command.error && <Alert variant="error">{command.error.message}</Alert>}
      <Button type="submit" disabled={!reason.trim()} isLoading={command.isPending}>Xác nhận trả về</Button>
    </form>
  </details>;
}

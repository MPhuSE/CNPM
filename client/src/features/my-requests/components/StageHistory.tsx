import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/app/providers/AuthProvider';
import { apiClient } from '@/shared/api/client';
import { Alert } from '@/shared/ui/Alert';
import { formatDateTime } from '@/shared/utils/formatters';
import { ExportButtons } from '@/shared/ui/ExportButtons';

interface Attempt {
  stepKey: string;
  stepName: string;
  attempt: number;
  status: 'ACTIVE' | 'DONE' | 'CANCELLED' | 'RETURNED';
  startedAt: string;
  completedAt: string | null;
  dueAt: string | null;
  results: { label: string; value: unknown }[];
}

const labels = { ACTIVE: 'Đang thực hiện', DONE: 'Hoàn thành', CANCELLED: 'Đã hủy', RETURNED: 'Đã trả về' };

export function StageHistory({ requestId }: { requestId: string }) {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ['stage-attempts', user?.id, requestId],
    queryFn: () => apiClient<Attempt[]>(`/api/v1/requests/${requestId}/stage-attempts`),
  });
  return <details className="rounded-lg border p-4">
    <summary className="cursor-pointer font-medium">Lịch sử giai đoạn</summary>
    <div className="mt-2"><ExportButtons endpoint={`/api/v1/requests/${requestId}/stage-attempts`}
      fileName="stage-attempts" /></div>
    {query.isPending && <p className="mt-2 text-sm">Đang tải lịch sử…</p>}
    {query.error && <Alert variant="error">{query.error.message}</Alert>}
    <ul className="mt-2 divide-y text-sm">
      {query.data?.map((row, index) => <li key={index} className="py-2">
        <p className="font-medium">{row.stepName} · Lần {row.attempt} · {labels[row.status]}</p>
        <p>Mở {formatDateTime(row.startedAt)}{row.dueAt && ` · Hạn ${formatDateTime(row.dueAt)}`}</p>
        {row.completedAt && <p>Kết thúc {formatDateTime(row.completedAt)}</p>}
        {row.results.map((result) => <p key={result.label}>{result.label} · {String(result.value)}</p>)}
      </li>)}
    </ul>
  </details>;
}

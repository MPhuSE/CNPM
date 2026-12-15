import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/app/providers/AuthProvider';
import { apiClient } from '@/shared/api/client';
import { Alert } from '@/shared/ui/Alert';
import { Card } from '@/shared/ui/Card';

interface RunStep {
  key: string;
  name: string;
  status: 'ACTIVE' | 'DONE' | 'CANCELLED' | 'NOT_STARTED';
  next: string[];
  x?: number;
  y?: number;
  results?: { label: string; value: unknown }[];
}

const states = {
  ACTIVE: ['Đang xử lý', 'border-blue-300 bg-blue-50'],
  DONE: ['Hoàn thành', 'border-emerald-300 bg-emerald-50'],
  CANCELLED: ['Đã đóng', 'border-slate-300 bg-slate-200'],
  NOT_STARTED: ['Chưa chạy', 'border-gray-200 bg-white'],
};

export function ExecutionStatusGraph({ requestId, pending }: { requestId: string; pending: boolean }) {
  const { user } = useAuth();
  const execution = useQuery({
    queryKey: ['request-execution', user?.id, requestId],
    queryFn: () => apiClient<RunStep[]>(`/api/v1/requests/${requestId}/execution`),
    refetchInterval: pending ? 5000 : false,
    retry: false,
  });
  const steps = execution.data ?? [];
  const positions = new Map(steps.map((step, index) => [step.key, {
    x: step.x ?? 16 + (index % 4) * 170,
    y: step.y ?? 20 + Math.floor(index / 4) * 82,
  }]));
  return <Card title="Sơ đồ trạng thái">
    {execution.error && <Alert variant="error">{execution.error.message}</Alert>}
    {execution.isLoading && <p className="text-sm text-gray-500">Đang tải lần chạy…</p>}
    {!!steps.length && <div className="overflow-auto rounded-lg border bg-slate-50">
      <div className="relative min-w-[720px]" style={{
        height: Math.max(160, ...Array.from(positions.values(), (point) => point.y + 75)),
      }}>
        <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
          {steps.flatMap((step) => step.next.map((next, index) => {
            const a = positions.get(step.key), b = positions.get(next);
            return a && b ? <line key={`${step.key}:${index}`} x1={a.x + 65} y1={a.y + 23}
              x2={b.x + 65} y2={b.y + 23} stroke="#94a3b8" strokeWidth={2} /> : null;
          }))}
        </svg>
        <ul aria-label="Trạng thái các bước">
          {steps.map((step) => {
            const point = positions.get(step.key)!;
            const [label, color] = states[step.status];
            return <li key={step.key} className={`absolute w-[132px] rounded-lg border p-2 text-xs ${color}`}
              style={{ left: point.x, top: point.y }}>
              <strong className="block truncate" title={step.name}>{step.name}</strong>
              {label}
            </li>;
          })}
        </ul>
      </div>
    </div>}
    {steps.filter((step) => step.results?.length).map((step) => <section
      key={step.key} className="mt-4 border-t pt-3" aria-label={`Kết quả ${step.name}`}>
      <h3 className="text-sm font-semibold">{step.name} · Kết quả</h3>
      <dl className="mt-2 grid gap-2 sm:grid-cols-2">
        {step.results?.map((result, index) => <div key={index} className="rounded border p-2 text-sm">
          <dt className="text-gray-600">{result.label}</dt>
          <dd className="break-words">{typeof result.value === 'boolean'
            ? (result.value ? 'Có' : 'Không') : String(result.value ?? '')}</dd>
        </div>)}
      </dl>
    </section>)}
  </Card>;
}

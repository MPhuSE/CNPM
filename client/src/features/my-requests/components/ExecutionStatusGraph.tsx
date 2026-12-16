import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/app/providers/AuthProvider';
import { apiClient } from '@/shared/api/client';
import { Alert } from '@/shared/ui/Alert';
import { Badge } from '@/shared/ui/Badge';
import { Card } from '@/shared/ui/Card';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { cn } from '@/shared/utils/cn';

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
  ACTIVE: {
    label: 'Đang xử lý',
    badgeColor: 'blue' as const,
    nodeClass:
      'border-blue-400/90 dark:border-blue-500/80 bg-gradient-to-b from-blue-50 to-white dark:from-blue-950/70 dark:to-slate-900 shadow-[0_8px_20px_-6px_rgba(37,99,235,0.38)] animate-flow-pulse',
    barClass: 'bg-blue-500',
  },
  DONE: {
    label: 'Hoàn thành',
    badgeColor: 'emerald' as const,
    nodeClass:
      'border-emerald-400/85 dark:border-emerald-600/70 bg-gradient-to-b from-emerald-50/90 to-white dark:from-emerald-950/50 dark:to-slate-900 shadow-[0_6px_16px_-6px_rgba(16,185,129,0.28)]',
    barClass: 'bg-emerald-500',
  },
  CANCELLED: {
    label: 'Đã đóng',
    badgeColor: 'slate' as const,
    nodeClass:
      'border-slate-300 dark:border-slate-700 bg-slate-100/90 dark:bg-slate-800/75 opacity-80',
    barClass: 'bg-slate-400',
  },
  NOT_STARTED: {
    label: 'Chưa chạy',
    badgeColor: 'gray' as const,
    nodeClass:
      'border-slate-200/90 dark:border-slate-700/80 bg-white/95 dark:bg-slate-900/90 shadow-sm opacity-85',
    barClass: 'bg-slate-300 dark:bg-slate-600',
  },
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
  const positions = new Map(
    steps.map((step, index) => [
      step.key,
      {
        x: step.x ?? 20 + (index % 4) * 180,
        y: step.y ?? 24 + Math.floor(index / 4) * 96,
      },
    ])
  );

  const canvasHeight = Math.max(190, ...Array.from(positions.values(), (point) => point.y + 92));

  return (
    <Card title="Sơ đồ trạng thái" subtitle="Theo dõi trực quan các bước thực thi quy trình theo thời gian thực">
      {execution.error && <Alert variant="error">{execution.error.message}</Alert>}
      {execution.isLoading && <LoadingSpinner label="Đang tải lần chạy..." />}
      {!!steps.length && (
        <div className="overflow-auto rounded-2xl border border-slate-200/85 dark:border-slate-700/80 bg-slate-50/90 dark:bg-slate-950/70 dot-grid-canvas inset-recessed">
          <div className="relative min-w-[740px]" style={{ height: canvasHeight }}>
            <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
              <defs>
                <marker
                  id="exec-arrow"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b" />
                </marker>
                <marker
                  id="exec-arrow-active"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#4f46e5" />
                </marker>
              </defs>
              {steps.flatMap((step) =>
                step.next.map((next, index) => {
                  const a = positions.get(step.key);
                  const b = positions.get(next);
                  if (!a || !b) return null;
                  const x1 = a.x + 144;
                  const y1 = a.y + 30;
                  const x2 = b.x;
                  const y2 = b.y + 30;
                  const dx = Math.max(36, Math.abs(x2 - x1) * 0.45);
                  const d =
                    x2 >= x1
                      ? `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
                      : `M ${a.x + 72} ${a.y + 56} C ${a.x + 72} ${a.y + 92}, ${b.x + 72} ${b.y - 34}, ${b.x + 72} ${b.y}`;
                  const isActiveFlow = step.status === 'DONE' || step.status === 'ACTIVE';
                  return (
                    <path
                      key={`${step.key}:${index}`}
                      d={d}
                      fill="none"
                      stroke={isActiveFlow ? '#6366f1' : '#94a3b8'}
                      strokeWidth={2}
                      markerEnd={isActiveFlow ? 'url(#exec-arrow-active)' : 'url(#exec-arrow)'}
                      className={step.status === 'ACTIVE' ? 'animate-flow-dash' : undefined}
                    />
                  );
                })
              )}
            </svg>
            <ul aria-label="Trạng thái các bước">
              {steps.map((step) => {
                const point = positions.get(step.key)!;
                const stateMeta = states[step.status];
                return (
                  <li
                    key={step.key}
                    className={cn(
                      'absolute w-[144px] rounded-xl border overflow-hidden transition-all',
                      stateMeta.nodeClass
                    )}
                    style={{ left: point.x, top: point.y }}
                  >
                    <div className={cn('h-1 w-full', stateMeta.barClass)} aria-hidden="true" />
                    <div className="p-2.5 text-xs space-y-1">
                      <strong className="block truncate text-slate-900 dark:text-slate-100" title={step.name}>
                        {step.name}
                      </strong>
                      <Badge color={stateMeta.badgeColor} size="sm" dot>
                        {stateMeta.label}
                      </Badge>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
      {steps
        .filter((step) => step.results?.length)
        .map((step) => (
          <section
            key={step.key}
            className="mt-4 border-t border-slate-200/75 dark:border-slate-700/70 pt-3.5"
            aria-label={`Kết quả ${step.name}`}
          >
            <h3 className="font-heading text-sm font-semibold text-slate-900 dark:text-slate-100">
              {step.name} · Kết quả
            </h3>
            <dl className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
              {step.results?.map((result, index) => (
                <div
                  key={index}
                  className="rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/80 dark:bg-slate-800/50 p-3 text-sm"
                >
                  <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">{result.label}</dt>
                  <dd className="break-words font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                    {typeof result.value === 'boolean'
                      ? result.value
                        ? 'Có'
                        : 'Không'
                      : String(result.value ?? '')}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
    </Card>
  );
}

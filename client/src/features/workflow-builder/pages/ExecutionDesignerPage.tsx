import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, GitBranch, History, Plus, Save, UploadCloud, Wrench } from 'lucide-react';
import { useAuth } from '@/app/providers/AuthProvider';
import { ApiError, apiClient } from '@/shared/api/client';
import type { FormSchema, TransitionRuleCondition, WorkflowHandoffConfig, WorkflowKind, WorkflowStep, WorkflowVersionDetail } from '@/shared/types/workflow';
import { Alert } from '@/shared/ui/Alert';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { Card } from '@/shared/ui/Card';
import { EmptyState3D } from '@/shared/ui/EmptyState3D';
import { Input } from '@/shared/ui/Input';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { PageHeader } from '@/shared/ui/PageHeader';
import { SquircleIcon3D } from '@/shared/ui/SquircleIcon3D';
import { cn } from '@/shared/utils/cn';
import { HandoffEditor } from './HandoffPanel';
import { ConditionEditor, FormSchemaEditor } from './ProcessFields';
import { SlaCalendarEditor } from './SlaCalendarEditor';
import type { PageResponse } from '@/shared/api/types';

const kinds = {
  APPROVAL: 'Phê duyệt', WORK: 'Thực hiện', CONDITION: 'Điều kiện', FORK: 'Tách nhánh',
  JOIN: 'Gộp nhánh', WAIT: 'Chờ', CHILD: 'Quy trình con', END: 'Kết thúc',
} as const;
type Kind = keyof typeof kinds;

const kindAccent: Record<Kind, string> = {
  APPROVAL: 'bg-indigo-500',
  WORK: 'bg-blue-500',
  CONDITION: 'bg-amber-500',
  FORK: 'bg-cyan-500',
  JOIN: 'bg-teal-500',
  WAIT: 'bg-violet-500',
  CHILD: 'bg-purple-500',
  END: 'bg-emerald-500',
};
interface Node {
  kind: Kind;
  edges: { to: string; when?: TransitionRuleCondition | null }[];
  x?: number;
  y?: number;
  approverIds?: string[];
  approvalMode?: 'SEQUENTIAL' | 'ALL' | 'ANY';
  checklist?: string[];
  workItems?: string[];
  inputSchema?: FormSchema;
  outputSchema?: FormSchema;
  joinKey?: string;
  waitSeconds?: number;
  childVersionId?: string;
  returnSla?: 'RECALCULATE' | 'KEEP';
}
type Version = WorkflowVersionDetail & { modelVersion?: number; graph?: { nodes: Record<string, Node> } };
interface Definition { id: string; code: string; name: string; kind: WorkflowKind; versions: Version[] }
interface Option { id: string; label: string }

async function readCatalog<T>(path: string): Promise<T[]> {
  const first = await apiClient<PageResponse<T>>(`${path}&page=0&size=100`);
  const rest = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(first.total / first.size) - 1) },
    (_, index) => apiClient<PageResponse<T>>(`${path}&page=${index + 1}&size=100`)));
  return [first, ...rest].flatMap((page) => page.items);
}

function AssigneeSelect({ label, value, options, onChange }: {
  label: string; value?: string | null; options: Option[]; onChange: (value: string) => void;
}) {
  return <label className="text-sm font-medium text-slate-700 dark:text-slate-200">{label}
    <select className="mt-1.5 block w-full rounded-xl border border-slate-300/90 dark:border-slate-700 bg-white/95 dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 inset-recessed px-3 py-2 text-sm focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500" value={value ?? ''} onChange={(event) => onChange(event.target.value)}>
      <option value="">Chọn {label.toLowerCase()}</option>
      {value && !options.some((item) => item.id === value) && <option value={value}>#{value}</option>}
      {options.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
    </select>
  </label>;
}

const defaultStep = (key: string, name: string, position: number): WorkflowStep => ({
  stepKey: key, stepName: name, displayOrder: position, assigneeType: 'REQUESTER_MANAGER', allowRequestChanges: true,
});

function initialGraph(version: Version, kind: WorkflowKind) {
  if (version.graph) return {
    steps: version.steps,
    nodes: Object.fromEntries(Object.entries(version.graph.nodes).map(([key, node]) => [key, {
      ...node, approverIds: node.approverIds?.map(String),
      childVersionId: node.childVersionId == null ? undefined : String(node.childVersionId),
    }])),
  };
  if (version.steps.length === 0) {
    return {
      steps: [defaultStep('START', kind === 'WORKFLOW' ? 'Thực hiện' : 'Phê duyệt', 1), defaultStep('END', 'Kết thúc', 2)],
      nodes: { START: { kind: kind === 'WORKFLOW' ? 'WORK' : 'APPROVAL', edges: [{ to: 'END' }] },
        END: { kind: 'END', edges: [] } } as Record<string, Node>,
    };
  }
  const steps = [...version.steps];
  const nodes: Record<string, Node> = {};
  const unused = (prefix: string) => {
    let suffix = 1;
    while (steps.some((step) => step.stepKey === `${prefix}_${suffix}`)) suffix++;
    return `${prefix}_${suffix}`;
  };
  const end = unused('END');
  steps.push(defaultStep(end, 'Kết thúc', steps.length + 1));
  nodes[end] = { kind: 'END', edges: [] };
  for (const step of version.steps) {
    const edges = version.transitions.filter((edge) => edge.fromStepKey === step.stepKey)
      .sort((a, b) => a.priority - b.priority)
      .map((edge) => ({ to: edge.toStepKey ?? end, when: edge.isDefault ? null : edge.conditionExpression }));
    if (edges.length <= 1) {
      nodes[step.stepKey] = { kind: 'APPROVAL', edges: [{ to: edges[0]?.to ?? end }] };
    } else {
      const condition = unused('RULE');
      steps.push(defaultStep(condition, `Điều kiện sau ${step.stepName}`, steps.length + 1));
      nodes[condition] = { kind: 'CONDITION', edges };
      nodes[step.stepKey] = { kind: 'APPROVAL', edges: [{ to: condition }] };
    }
  }
  return { steps, nodes };
}

export function ExecutionDesignerPage() {
  const { id } = useParams<{ id: string }>();
  const { user, hasRole } = useAuth();
  const isAdmin = hasRole('ROLE_ADMIN');
  const list = useQuery({
    queryKey: ['managed-workflows', user?.id],
    queryFn: async () => {
      const ids = await apiClient<string[]>('/api/v1/workflows/managed');
      return Promise.all(ids.map((workflow) => apiClient<Definition>(`/api/v1/workflows/${workflow}`)));
    },
    enabled: !id,
  });
  const definition = useQuery({
    queryKey: ['execution-designer', user?.id, id],
    queryFn: () => apiClient<Definition>(`/api/v1/workflows/${id}`),
    enabled: !!id,
    retry: false,
  });
  const stages = useQuery({
    queryKey: ['stage-access', user?.id],
    queryFn: () => apiClient<{ id: string; name: string }[]>('/api/v1/workflows/stage-access'),
    enabled: !id,
  });
  if (!id) return <div className="space-y-5">
    <PageHeader
      title="BPM — Thiết kế Quy trình"
      subtitle="Thiết kế lưu đồ thực thi, điều kiện rẽ nhánh và bàn giao giữa Request & Workflow"
      icon={<GitBranch className="w-6 h-6" aria-hidden="true" />}
      tone="cyan"
      actions={
        isAdmin && (
          <div className="flex flex-wrap gap-2">
            <Link to="/bpm/handoffs">
              <Button variant="outline" size="sm" className="gap-1.5">
                <History className="w-4 h-4" aria-hidden="true" />
                Lịch sử bàn giao
              </Button>
            </Link>
            <Link to="/bpm/delegations"><Button variant="outline" size="sm">Ủy quyền phê duyệt</Button></Link>
            <Link to="/bpm/webhooks"><Button variant="outline" size="sm">Webhook</Button></Link>
            <Link to="/workflows">
              <Button variant="secondary" size="sm" className="gap-1.5">
                <Wrench className="w-4 h-4" aria-hidden="true" />
                Cấu hình V1
              </Button>
            </Link>
          </div>
        )
      }
    />
    {isAdmin && <CreateProcessTemplate />}
    <Card title="Mẫu quy trình" subtitle="Chọn mẫu quy trình để thiết kế đồ thị hoặc xem giai đoạn được giao">
    {list.error && <Alert variant="error">{list.error.message}</Alert>}
    {list.isLoading && <LoadingSpinner label="Đang tải quy trình..." />}
    {!list.isLoading && list.data?.length === 0 && stages.data?.length === 0 && (
      <EmptyState3D variant="workflow" title="Bạn chưa được giao quản trị quy trình." />
    )}
    {!!list.data?.length && (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {list.data.map((workflow) => (
          <Link
            key={workflow.id}
            to={`/bpm/${workflow.id}`}
            className="surface-3d-interactive rounded-2xl p-4 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <SquircleIcon3D
                icon={<GitBranch className="w-4 h-4" aria-hidden="true" />}
                tone={workflow.kind === 'WORKFLOW' ? 'blue' : 'indigo'}
                size="md"
              />
              <div className="min-w-0">
                <span className="font-heading font-semibold text-sm text-slate-900 dark:text-slate-100 block truncate">
                  {workflow.name}
                </span>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  {workflow.code}
                </span>
              </div>
            </div>
            <Badge color={workflow.kind === 'WORKFLOW' ? 'blue' : 'indigo'} size="sm">
              {workflow.kind === 'WORKFLOW' ? 'Workflow' : 'Request'}
            </Badge>
          </Link>
        ))}
      </div>
    )}
    {!!stages.data?.length && (
      <div className="mt-4 pt-4 border-t border-slate-200/75 dark:border-slate-700/70 space-y-2">
        {stages.data.map((workflow) => (
          <Link
            key={workflow.id}
            className="surface-3d-interactive block rounded-xl px-4 py-3 text-sm font-semibold text-indigo-700 dark:text-indigo-300"
            to={`/workflow-stages/${workflow.id}`}
          >
            {workflow.name} · Giai đoạn được giao
          </Link>
        ))}
      </div>
    )}
    </Card>
  </div>;
  if (!definition.data) return definition.error
    ? <Alert variant="error">{definition.error.message}</Alert> : <LoadingSpinner label="Đang tải quy trình..." />;
  return <WorkflowEditor key={id} definition={definition.data} reload={async () => { await definition.refetch(); }} />;
}

function CreateProcessTemplate() {
  const navigate = useNavigate();
  const [kind, setKind] = useState<WorkflowKind>('REQUEST');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const create = useMutation({
    mutationFn: () => apiClient<{ id: string }>('/api/v1/workflows', {
      method: 'POST', body: JSON.stringify({ kind, code: code.trim(), name: name.trim() }),
    }),
    onSuccess: ({ id }) => navigate(`/bpm/${id}`),
  });
  return <Card title="Tạo mẫu" subtitle="Khởi tạo nhanh mẫu Request phê duyệt hoặc mẫu Workflow thực thi">
    {create.error && <Alert variant="error" className="mb-3">{create.error.message}</Alert>}
    <form className="grid gap-3 md:grid-cols-[1fr_1fr_2fr_auto] md:items-end"
      onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
      <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Loại mẫu
        <select className="mt-1.5 block w-full rounded-xl border border-slate-300/90 dark:border-slate-700 bg-white/95 dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 inset-recessed px-3 py-2 text-sm focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500" value={kind}
          onChange={(event) => setKind(event.target.value as WorkflowKind)}>
          <option value="REQUEST">Request</option><option value="WORKFLOW">Workflow</option>
        </select>
      </label>
      <Input label="Mã mẫu" required maxLength={100} value={code} onChange={(event) => setCode(event.target.value)} />
      <Input label="Tên mẫu" required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} />
      <Button type="submit" disabled={!code.trim() || !name.trim()} isLoading={create.isPending}>Tạo mẫu</Button>
    </form>
  </Card>;
}

function WorkflowEditor({ definition, reload }: { definition: Definition; reload: () => Promise<void> }) {
  const { hasRole } = useAuth();
  const draft = definition.versions.find((version) => version.status === 'DRAFT');
  const source = definition.versions.find((version) => version.status === 'PUBLISHED');
  const create = useMutation({
    mutationFn: () => apiClient(`/api/v1/workflows/${definition.id}/versions`, {
      method: 'POST', body: JSON.stringify({ cloneFromVersionId: source?.id }),
    }),
    onSuccess: reload,
  });
  return <div className="space-y-5">
    <PageHeader
      title={definition.name}
      subtitle={`Mã: ${definition.code} · Phân hệ ${definition.kind === 'WORKFLOW' ? 'Workflow' : 'Request'}`}
      icon={<GitBranch className="w-6 h-6" aria-hidden="true" />}
      tone="cyan"
      actions={
        <Link to="/bpm">
          <Button variant="outline" size="sm" className="gap-1.5">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Về danh sách BPM
          </Button>
        </Link>
      }
    />
    <StageBoard id={definition.id} />
    {hasRole('ROLE_ADMIN') && <WorkflowAccess workflowId={definition.id} />}
    {!draft && <Card title="Phiên bản">
      {source && <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">Đang phát hành v{source.versionNo} · mô hình {source.modelVersion ?? 1}</p>}
      {create.error && <Alert variant="error" className="mb-3">{create.error.message}</Alert>}
      <Button isLoading={create.isPending} onClick={() => create.mutate()}>Tạo bản nháp V2</Button>
    </Card>}
    {draft && <GraphEditor key={`${draft.id}:${draft.lockVersion}`} version={draft} kind={definition.kind} reload={reload} />}
  </div>;
}

export function StageBoardPage() {
  const { id = '' } = useParams<{ id: string }>();
  return <div className="space-y-5">
    <PageHeader
      title="Giai đoạn được giao"
      icon={<GitBranch className="w-6 h-6" aria-hidden="true" />}
      tone="cyan"
      actions={
        <Link to="/bpm">
          <Button variant="outline" size="sm" className="gap-1.5">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Về danh sách BPM
          </Button>
        </Link>
      }
    />
    <StageBoard id={id} />
  </div>;
}

function WorkflowAccess({ workflowId }: { workflowId: string }) {
  const { user } = useAuth();
  const [userId, setUserId] = useState('');
  const [stepKey, setStepKey] = useState('');
  const path = `/api/v1/workflows/${workflowId}/permissions`;
  const access = useQuery({
    queryKey: ['workflow-permissions', user?.id, workflowId],
    queryFn: () => apiClient<{ userId: string; stepKey: string }[]>(path),
  });
  const change = useMutation({
    mutationFn: (grant: { userId: string; stepKey: string; enabled: boolean }) =>
      apiClient(`${path}/${encodeURIComponent(grant.userId)}?stepKey=${encodeURIComponent(grant.stepKey)}&grant=${grant.enabled}`,
        { method: 'PUT' }),
    onSuccess: () => access.refetch(),
  });
  return <Card title="Quản trị được ủy quyền">
    {(access.error || change.error) && <Alert variant="error">{(access.error ?? change.error)?.message}</Alert>}
    <form className="grid items-end gap-2 sm:grid-cols-3" onSubmit={(event) => {
      event.preventDefault();
      change.mutate({ userId, stepKey: stepKey.trim(), enabled: true });
    }}>
      <Input label="Mã người dùng" value={userId} pattern="[0-9]+" required onChange={(e) => setUserId(e.target.value)} />
      <Input label="Mã bước" placeholder="Để trống nếu quản trị cả quy trình" value={stepKey} onChange={(e) => setStepKey(e.target.value)} />
      <Button type="submit" isLoading={change.isPending}>Cấp quyền</Button>
    </form>
    <ul className="mt-3 space-y-2">
      {access.data?.map((grant) => <li className="flex items-center justify-between text-sm" key={`${grant.userId}:${grant.stepKey}`}>
        <span>Người dùng #{grant.userId} · {grant.stepKey || 'Cả quy trình'}</span>
        <Button size="sm" variant="outline" disabled={change.isPending}
          onClick={() => change.mutate({ ...grant, enabled: false })}>Thu hồi</Button>
      </li>)}
    </ul>
  </Card>;
}

function StageBoard({ id }: { id: string }) {
  const { user } = useAuth();
  const stages = useQuery({
    queryKey: ['workflow-stages', user?.id, id],
    queryFn: () => apiClient<{ key: string; name: string; active: number; overdue: number }[]>(`/api/v1/workflows/${id}/stages`),
  });
  if (stages.error) return <Alert variant="error">{stages.error.message}</Alert>;
  if (!stages.data?.length) return null;
  return <Card title="Theo dõi giai đoạn">
    <ul className="grid gap-3 sm:grid-cols-3">
      {stages.data.map((stage) => <li className="surface-3d rounded-xl p-3.5 text-sm" key={stage.key}>
        <strong className="font-heading text-slate-900 dark:text-slate-100">{stage.name}</strong>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{stage.active} đang xử lý · {stage.overdue} quá hạn</p>
      </li>)}
    </ul>
  </Card>;
}

function GraphEditor({ version, kind, reload }: { version: Version; kind: WorkflowKind; reload: () => Promise<void> }) {
  const { user, hasRole } = useAuth();
  const isAdmin = hasRole('ROLE_ADMIN');
  const people = useQuery({
    queryKey: ['bpm-approvers', user?.id],
    queryFn: async () => (await readCatalog<{ id: string; fullName: string; username: string }>(
      '/api/v1/users?role=ROLE_APPROVER&isActive=true')).map((item) => ({
      id: item.id, label: `${item.fullName} (${item.username})`,
    })),
    enabled: isAdmin,
  });
  const groups = useQuery({
    queryKey: ['bpm-assignee-groups', user?.id],
    queryFn: async () => (await readCatalog<{ id: string; name: string }>('/api/v1/approval-groups?isActive=true'))
      .map((item) => ({ id: item.id, label: item.name })),
    enabled: isAdmin,
  });
  const [initial] = useState(() => initialGraph(version, kind));
  const [steps, setSteps] = useState(initial.steps);
  const [nodes, setNodes] = useState(initial.nodes);
  const [start, setStart] = useState(version.startStepKey ?? Object.keys(initial.nodes)[0] ?? '');
  const [selected, setSelected] = useState(start);
  const [schema, setSchema] = useState<FormSchema>(version.formSchema ?? { fields: [] });
  const [handoff, setHandoff] = useState<WorkflowHandoffConfig | undefined>();
  const [calendar, setCalendar] = useState(version.slaCalendar ?? null);
  const [draftVersion, setDraftVersion] = useState<number | null>(version.graph ? version.lockVersion : null);
  const [graphError, setGraphError] = useState<string | null>(null);
  const node = nodes[selected];
  const step = steps.find((entry) => entry.stepKey === selected);
  const update = (updateNode: Partial<Node>) => {
    setDraftVersion(null);
    setNodes((current) => ({ ...current, [selected]: { ...current[selected], ...updateNode } }));
  };
  const updateStep = (patch: Partial<WorkflowStep>) => {
    setDraftVersion(null);
    setSteps(steps.map((entry) => entry.stepKey === selected ? { ...entry, ...patch } : entry));
  };
  const save = useMutation({
    mutationFn: () => {
      const normalizedSteps = steps.map(({ id: _id, ...entry }, index) => ({ ...entry, displayOrder: index + 1 }));
      return apiClient<Version>(`/api/v1/workflow-versions/${version.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ lockVersion: draftVersion ?? version.lockVersion, formSchema: schema,
          startStepKey: start, changeNote: version.changeNote, steps: normalizedSteps, transitions: [], graph: { nodes },
          handoff: handoff ?? version.handoff, slaCalendar: calendar }),
      });
    },
    onSuccess: reload,
  });
  const publish = useMutation({
    mutationFn: () => apiClient(`/api/v1/workflow-versions/${version.id}/publish`, {
      method: 'POST', body: JSON.stringify({ lockVersion: draftVersion }),
    }),
    onSuccess: reload,
  });
  const position = (key: string, index: number) => ({ x: nodes[key].x ?? 20 + (index % 4) * 184,
    y: nodes[key].y ?? 24 + Math.floor(index / 4) * 96 });
  const keys = Object.keys(nodes);
  const canvasHeight = Math.max(260, ...keys.map((key, index) => position(key, index).y + 92));
  const error = graphError ?? save.error?.message ?? publish.error?.message;
  const apiError = save.error ?? publish.error;
  const violations = apiError instanceof ApiError ? apiError.details : undefined;
  return <div className="space-y-4">
    <Card title={`Lưu đồ bản nháp v${version.versionNo}`} subtitle="Kéo thả các khối để sắp xếp vị trí trên canvas 3D">
      <div className="mb-4 flex flex-wrap gap-2">
        <Button size="sm" onClick={() => {
          let index = 1;
          while (nodes[`STEP_${index}`]) index++;
          const key = `STEP_${index}`;
          setSteps([...steps, defaultStep(key, 'Bước mới', steps.length + 1)]);
          setNodes({ ...nodes, [key]: { kind: kind === 'WORKFLOW' ? 'WORK' : 'APPROVAL', edges: [] } });
          setSelected(key);
          setDraftVersion(null);
        }} className="gap-1.5"><Plus className="w-3.5 h-3.5" aria-hidden="true" />Thêm bước</Button>
        <Button size="sm" variant="secondary" onClick={() => save.mutate()} disabled={!!graphError} isLoading={save.isPending} className="gap-1.5">
          <Save className="w-3.5 h-3.5" aria-hidden="true" />Lưu bản nháp
        </Button>
        <Button size="sm" variant="outline" disabled={draftVersion === null || save.isPending}
          onClick={() => publish.mutate()} isLoading={publish.isPending} className="gap-1.5">
          <UploadCloud className="w-3.5 h-3.5" aria-hidden="true" />Xuất bản
        </Button>
      </div>
      {error && <Alert variant="error" className="mb-3">{error}</Alert>}
      {violations?.length ? <ul className="my-2 text-sm text-rose-700 dark:text-rose-400">
        {violations.map((detail, index) => <li key={index}>{detail.field} {detail.reason}</li>)}
      </ul> : null}
      <div className="overflow-auto rounded-2xl border border-slate-200/85 dark:border-slate-700/80 bg-slate-50/90 dark:bg-slate-950/70 dot-grid-canvas inset-recessed">
        <div className="relative min-w-[740px]" style={{ height: canvasHeight }} onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            const key = event.dataTransfer.getData('text/plain');
            if (!Object.prototype.hasOwnProperty.call(nodes, key)) return;
            const rect = event.currentTarget.getBoundingClientRect();
            setNodes({ ...nodes, [key]: { ...nodes[key], x: Math.max(0, Math.min(580, Math.round(event.clientX - rect.left - 72))),
              y: Math.max(0, Math.round(event.clientY - rect.top - 24)) } });
            setDraftVersion(null);
          }}>
          <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
            <defs>
              <marker id="bpm-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#6366f1" />
              </marker>
            </defs>
            {keys.flatMap((key, index) => nodes[key].edges.map((edge, edgeIndex) => {
              const target = keys.indexOf(edge.to);
              if (target < 0) return null;
              const a = position(key, index), b = position(edge.to, target);
              const x1 = a.x + 144, y1 = a.y + 30;
              const x2 = b.x, y2 = b.y + 30;
              const dx = Math.max(36, Math.abs(x2 - x1) * 0.45);
              const d = x2 >= x1
                ? `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
                : `M ${a.x + 72} ${a.y + 58} C ${a.x + 72} ${a.y + 92}, ${b.x + 72} ${b.y - 34}, ${b.x + 72} ${b.y}`;
              return <path key={`${key}:${edgeIndex}`} d={d} fill="none" stroke="#6366f1" strokeOpacity={0.65}
                strokeWidth={2} markerEnd="url(#bpm-arrow)" className={key === selected ? 'animate-flow-dash' : undefined} />;
            }))}
          </svg>
          {keys.map((key, index) => {
            const isSelectedNode = key === selected;
            const nodeKind = nodes[key].kind;
            return (
              <button key={key} type="button" draggable
                onDragStart={(event) => event.dataTransfer.setData('text/plain', key)}
                onClick={() => { setSelected(key); setGraphError(null); }}
                className={cn(
                  'absolute w-[144px] rounded-xl border text-left text-xs overflow-hidden transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                  isSelectedNode
                    ? 'surface-3d ring-2 ring-indigo-500 border-indigo-400 shadow-[0_12px_24px_-8px_rgba(79,70,229,0.4)] -translate-y-0.5'
                    : 'surface-3d-interactive'
                )}
                style={{ left: position(key, index).x, top: position(key, index).y }}>
                <div className={cn('h-1.5 w-full', kindAccent[nodeKind])} aria-hidden="true" />
                <div className="p-2.5">
                  <strong className="block truncate font-heading text-slate-900 dark:text-slate-100">
                    {steps.find((entry) => entry.stepKey === key)?.stepName}
                  </strong>
                  <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">
                    {kinds[nodeKind]}{key === start ? ' · Bắt đầu' : ''}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </Card>
    {node && step && <Card title={step.stepName}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Tên bước" value={step.stepName} onChange={(event) => updateStep({ stepName: event.target.value })} />
        <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Loại bước
          <select className="mt-1.5 block w-full rounded-xl border border-slate-300/90 dark:border-slate-700 bg-white/95 dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 inset-recessed px-3 py-2 text-sm" value={node.kind}
            onChange={(event) => {
              const kind = event.target.value as Kind;
              setDraftVersion(null);
              setNodes({ ...nodes, [selected]: {
                kind, x: node.x, y: node.y,
                edges: kind === 'END' ? [] : node.edges.map((edge) => ({ to: edge.to })),
              } });
            }}>
            {Object.entries(kinds).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
          </select>
        </label>
        {(node.kind === 'WORK' || node.kind === 'APPROVAL') && <>
          <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Phân công
            <select className="mt-1.5 block w-full rounded-xl border border-slate-300/90 dark:border-slate-700 bg-white/95 dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 inset-recessed px-3 py-2 text-sm" value={step.assigneeType}
              onChange={(event) => updateStep({ assigneeType: event.target.value as WorkflowStep['assigneeType'],
                assigneeUserId: null, assigneeGroupId: null })}>
              <option value="REQUESTER_MANAGER">Quản lý trực tiếp</option>
              <option value="DEPARTMENT_MANAGER">Trưởng phòng</option>
              <option value="USER">Cá nhân</option><option value="GROUP">Nhóm</option>
            </select>
          </label>
          {step.assigneeType === 'USER' && (people.data
            ? <AssigneeSelect label="Người xử lý" value={step.assigneeUserId} options={people.data}
              onChange={(value) => updateStep({ assigneeUserId: value || null })} />
            : <Input label="Mã người dùng" value={step.assigneeUserId ?? ''}
              onChange={(event) => updateStep({ assigneeUserId: event.target.value || null })} />)}
          {step.assigneeType === 'GROUP' && (groups.data
            ? <AssigneeSelect label="Nhóm xử lý" value={step.assigneeGroupId} options={groups.data}
              onChange={(value) => updateStep({ assigneeGroupId: value || null })} />
            : <Input label="Mã nhóm" value={step.assigneeGroupId ?? ''}
              onChange={(event) => updateStep({ assigneeGroupId: event.target.value || null })} />)}
          <Input label="SLA (giờ)" type="number" min={1} value={step.slaHours ?? ''}
            onChange={(event) => updateStep({ slaHours: Number(event.target.value) || null })} />
        </>}
        {node.kind === 'APPROVAL' && <>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={step.allowRequestChanges}
              onChange={(event) => updateStep({ allowRequestChanges: event.target.checked })} />
            Cho phép yêu cầu bổ sung
          </label>
          {people.data ? <div className="space-y-2 sm:col-span-2">
            <AssigneeSelect label="Thêm người duyệt vào khối" options={people.data.filter((item) => !node.approverIds?.includes(item.id))}
              onChange={(id) => { if (id) update({ approverIds: [...(node.approverIds ?? []), id],
                approvalMode: node.approvalMode ?? 'SEQUENTIAL' }); }} />
            {!!node.approverIds?.length && <ol className="list-decimal space-y-1 pl-5 text-sm">
              {node.approverIds.map((id, index) => <li key={id}>
                <span>{people.data?.find((person) => person.id === id)?.label ?? `#${id}`}</span>
                <div className="ml-2 inline-flex gap-2">
                  {index > 0 && <Button size="sm" variant="outline" onClick={() => {
                    const order = [...node.approverIds!];
                    [order[index - 1], order[index]] = [order[index], order[index - 1]];
                    update({ approverIds: order });
                  }}>Lên trước</Button>}
                  <Button size="sm" variant="outline" onClick={() => {
                    const remaining = node.approverIds?.filter((entry) => entry !== id);
                    update({ approverIds: remaining, approvalMode: remaining?.length ? node.approvalMode : undefined });
                  }}>Bỏ</Button>
                </div>
              </li>)}
            </ol>}
          </div> : <Input label="Mã người duyệt (phân cách bằng dấu phẩy)" defaultValue={node.approverIds?.join(', ') ?? ''}
            key={`${selected}:approvers`} onChange={(event) => {
              const ids = event.target.value.split(',').map((part) => part.trim()).filter(Boolean);
              update({ approverIds: ids, approvalMode: ids.length ? node.approvalMode ?? 'SEQUENTIAL' : undefined });
            }} />}
          {!!node.approverIds?.length && <label className="text-sm">Cách duyệt
            <select className="mt-1 block w-full rounded border p-2" value={node.approvalMode}
              onChange={(event) => update({ approvalMode: event.target.value as Node['approvalMode'] })}>
              <option value="SEQUENTIAL">Tuần tự</option><option value="ALL">Tất cả</option><option value="ANY">Một người</option>
            </select>
          </label>}
        </>}
        {node.kind === 'WAIT' && <Input type="number" min={1} label="Thời gian chờ (giây)" value={node.waitSeconds ?? ''}
          onChange={(event) => update({ waitSeconds: Number(event.target.value) })} />}
        {node.kind === 'CHILD' && <Input label="Mã phiên bản quy trình con" value={node.childVersionId ?? ''}
          onChange={(event) => update({ childVersionId: event.target.value })} />}
        {node.kind === 'FORK' && <label className="text-sm">Điểm gộp
          <select className="mt-1 block w-full rounded border p-2" value={node.joinKey ?? ''}
            onChange={(event) => update({ joinKey: event.target.value })}>
            <option value="">Chọn bước gộp</option>
            {keys.filter((key) => nodes[key].kind === 'JOIN').map((key) => <option key={key}>{key}</option>)}
          </select>
        </label>}
      </div>
      {node.kind === 'WORK' && <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {kind === 'WORKFLOW' && <label className="text-sm sm:col-span-2">Hạn của giai đoạn được mở lại khi trả về
          <select className="mt-1 block w-full rounded border p-2" value={node.returnSla ?? 'RECALCULATE'}
            onChange={(event) => update({ returnSla: event.target.value as Node['returnSla'] })}>
            <option value="RECALCULATE">Tính lại từ lúc mở giai đoạn</option>
            <option value="KEEP">Giữ hạn của lần thực hiện trước</option>
          </select>
        </label>}
        <label className="text-sm">Công việc con (mỗi dòng một việc)
          <textarea key={`${selected}:items`} defaultValue={node.workItems?.join('\n')}
            className="mt-1 block w-full rounded border p-2" onChange={(event) =>
              update({ workItems: event.target.value.split('\n').map((item) => item.trim()).filter(Boolean) })} />
        </label>
        <label className="text-sm">Checklist (mỗi dòng một mục)
          <textarea key={`${selected}:checks`} defaultValue={node.checklist?.join('\n')}
            className="mt-1 block w-full rounded border p-2" onChange={(event) =>
              update({ checklist: event.target.value.split('\n').map((item) => item.trim()).filter(Boolean) })} />
        </label>
        {(['inputSchema', 'outputSchema'] as const).map((field) => <details key={`${selected}:${field}`} className="text-sm sm:col-span-2">
          <summary className="mb-2 cursor-pointer font-medium">{field === 'inputSchema' ? 'Biểu mẫu đầu vào' : 'Biểu mẫu kết quả'}</summary>
          <FormSchemaEditor schema={node[field] ?? { fields: [] }} onChange={(schema) => update({ [field]: schema })} />
        </details>)}
      </div>}
      <fieldset className="mt-4 space-y-2">
        <legend className="text-sm font-semibold">Chuyển tiếp</legend>
        {node.edges.map((edge, index) => <div className="flex flex-wrap gap-2" key={`${selected}:${index}`}>
          <select aria-label={`Bước đích ${index + 1}`} value={edge.to} className="rounded border p-1 text-sm"
            onChange={(event) => update({ edges: node.edges.map((item, i) => i === index ? { ...item, to: event.target.value } : item) })}>
            <option value="">Chọn đích</option>
            {keys.filter((key) => key !== selected).map((key) => <option key={key}>{key}</option>)}
          </select>
          {node.kind === 'CONDITION' && <ConditionEditor fields={[
            ...schema.fields,
            ...Object.entries(nodes).flatMap(([sourceStep, source]) =>
              (source.outputSchema?.fields ?? []).map((field) => ({ ...field, sourceStep }))),
          ]} rule={edge.when}
            onError={setGraphError} onChange={(when) => update({
              edges: node.edges.map((item, i) => i === index ? { ...item, when } : item),
            })} />}
          <Button size="sm" variant="outline" onClick={() => update({ edges: node.edges.filter((_, i) => i !== index) })}>Xóa đường</Button>
        </div>)}
        {node.kind !== 'END' && <Button size="sm" variant="outline" onClick={() => update({ edges: [...node.edges, { to: '' }] })}>Thêm đường</Button>}
      </fieldset>
      <div className="mt-3 flex gap-2">
        <Button size="sm" variant="outline" disabled={start === selected} onClick={() => { setStart(selected); setDraftVersion(null); }}>Đặt làm bước bắt đầu</Button>
        <Button size="sm" variant="outline" disabled={start === selected} onClick={() => {
          setNodes(Object.fromEntries(Object.entries(nodes).filter(([key]) => key !== selected)
            .map(([key, value]) => [key, { ...value, edges: value.edges.filter((edge) => edge.to !== selected) }])));
          setSteps(steps.filter((entry) => entry.stepKey !== selected));
          setSelected(start);
          setDraftVersion(null);
        }}>Xóa bước</Button>
      </div>
    </Card>}
    <Card title="Biểu mẫu hồ sơ">
        <FormSchemaEditor schema={schema} classifyApproval={kind === 'REQUEST'}
          onChange={(value) => { setDraftVersion(null); setSchema(value); }} />
    </Card>
    <Card title="Hạn xử lý">
      <SlaCalendarEditor calendar={calendar} onChange={(value) => { setCalendar(value); setDraftVersion(null); }} />
    </Card>
    {hasRole('ROLE_ADMIN') && <HandoffEditor schema={schema} handoff={handoff ?? version.handoff}
      targetKind={kind === 'REQUEST' ? 'WORKFLOW' : 'REQUEST'}
      onChange={(value) => { setDraftVersion(null); setHandoff(value); }} />}
  </div>;
}

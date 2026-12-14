import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useAuth } from '@/app/providers/AuthProvider';
import { apiClient } from '@/shared/api/client';
import type { FormSchema, WorkflowStep, WorkflowVersionDetail } from '@/shared/types/workflow';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { Card } from '@/shared/ui/Card';
import { Input } from '@/shared/ui/Input';

const kinds = {
  APPROVAL: 'Phê duyệt', WORK: 'Thực hiện', CONDITION: 'Điều kiện', FORK: 'Tách nhánh',
  JOIN: 'Gộp nhánh', WAIT: 'Chờ', CHILD: 'Quy trình con', END: 'Kết thúc',
} as const;
type Kind = keyof typeof kinds;
interface Node {
  kind: Kind;
  edges: { to: string; when?: object | null }[];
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
}
type Version = WorkflowVersionDetail & { modelVersion?: number; graph?: { nodes: Record<string, Node> } };
interface Definition { id: string; code: string; name: string; versions: Version[] }

const defaultStep = (key: string, name: string, position: number): WorkflowStep => ({
  stepKey: key, stepName: name, displayOrder: position, assigneeType: 'REQUESTER_MANAGER', allowRequestChanges: true,
});

function initialGraph(version: Version) {
  if (version.graph) return { steps: version.steps, nodes: version.graph.nodes };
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
  const { user } = useAuth();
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
  if (!id) return <Card title="Quy trình V2">
    {list.error && <Alert variant="error">{list.error.message}</Alert>}
    {list.isLoading && <p>Đang tải quy trình…</p>}
    {list.data?.length === 0 && stages.data?.length === 0 && <p>Bạn chưa được giao quản trị quy trình.</p>}
    <ul className="divide-y">
      {list.data?.map((workflow) => <li key={workflow.id} className="py-3">
        <Link className="font-medium text-blue-700 underline" to={`/workflow-designer/${workflow.id}`}>{workflow.name}</Link>
      </li>)}
    </ul>
    {stages.data?.map((workflow) => <Link key={workflow.id} className="block py-3 font-medium text-blue-700 underline"
      to={`/workflow-stages/${workflow.id}`}>{workflow.name} · Giai đoạn được giao</Link>)}
  </Card>;
  if (!definition.data) return definition.error
    ? <Alert variant="error">{definition.error.message}</Alert> : <p>Đang tải quy trình…</p>;
  return <WorkflowEditor key={id} definition={definition.data} reload={async () => { await definition.refetch(); }} />;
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
  return <div className="space-y-4">
    <Link className="text-sm text-blue-700 underline" to="/workflow-designer">Về danh sách</Link>
    <h1 className="text-2xl font-semibold">{definition.name}</h1>
    <StageBoard id={definition.id} />
    {hasRole('ROLE_ADMIN') && <WorkflowAccess workflowId={definition.id} />}
    {!draft && <Card title="Phiên bản">
      {source && <p className="mb-3 text-sm">Đang phát hành v{source.versionNo} · mô hình {source.modelVersion ?? 1}</p>}
      {create.error && <Alert variant="error">{create.error.message}</Alert>}
      <Button isLoading={create.isPending} onClick={() => create.mutate()}>Tạo bản nháp V2</Button>
    </Card>}
    {draft && <GraphEditor key={`${draft.id}:${draft.lockVersion}`} version={draft} reload={reload} />}
  </div>;
}

export function StageBoardPage() {
  const { id = '' } = useParams<{ id: string }>();
  return <div className="space-y-4">
    <Link className="text-sm text-blue-700 underline" to="/workflow-designer">Về danh sách</Link>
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
    <ul className="grid gap-2 sm:grid-cols-3">
      {stages.data.map((stage) => <li className="rounded-lg border p-3 text-sm" key={stage.key}>
        <strong>{stage.name}</strong>
        <p className="text-gray-500">{stage.active} đang xử lý · {stage.overdue} quá hạn</p>
      </li>)}
    </ul>
  </Card>;
}

function GraphEditor({ version, reload }: { version: Version; reload: () => Promise<void> }) {
  const [initial] = useState(() => initialGraph(version));
  const [steps, setSteps] = useState(initial.steps);
  const [nodes, setNodes] = useState(initial.nodes);
  const [start, setStart] = useState(version.startStepKey ?? Object.keys(initial.nodes)[0] ?? '');
  const [selected, setSelected] = useState(start);
  const [schema, setSchema] = useState(JSON.stringify(version.formSchema, null, 2));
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
        body: JSON.stringify({ lockVersion: draftVersion ?? version.lockVersion, formSchema: JSON.parse(schema),
          startStepKey: start, changeNote: version.changeNote, steps: normalizedSteps, transitions: [], graph: { nodes } }),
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
  const position = (key: string, index: number) => ({ x: nodes[key].x ?? 16 + (index % 4) * 170,
    y: nodes[key].y ?? 20 + Math.floor(index / 4) * 82 });
  const keys = Object.keys(nodes);
  const canvasHeight = Math.max(240, ...keys.map((key, index) => position(key, index).y + 76));
  const error = graphError ?? save.error?.message ?? publish.error?.message;
  return <div className="space-y-4">
    <Card title={`Lưu đồ bản nháp v${version.versionNo}`}>
      <div className="mb-3 flex flex-wrap gap-2">
        <Button size="sm" onClick={() => {
          let index = 1;
          while (nodes[`STEP_${index}`]) index++;
          const key = `STEP_${index}`;
          setSteps([...steps, defaultStep(key, 'Bước mới', steps.length + 1)]);
          setNodes({ ...nodes, [key]: { kind: 'APPROVAL', edges: [] } });
          setSelected(key);
          setDraftVersion(null);
        }}>Thêm bước</Button>
        <Button size="sm" onClick={() => save.mutate()} isLoading={save.isPending}>Lưu bản nháp</Button>
        <Button size="sm" variant="outline" disabled={draftVersion === null || save.isPending}
          onClick={() => publish.mutate()} isLoading={publish.isPending}>Xuất bản</Button>
      </div>
      {error && <Alert variant="error">{error}</Alert>}
      {save.error && 'details' in save.error && Array.isArray(save.error.details) && <ul className="my-2 text-sm text-red-700">
        {save.error.details.map((detail, index) => <li key={index}>{detail.field} {detail.reason}</li>)}
      </ul>}
      <div className="overflow-auto rounded-lg border bg-slate-50">
        <div className="relative min-w-[720px]" style={{ height: canvasHeight }} onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            const key = event.dataTransfer.getData('text/plain');
            if (!Object.prototype.hasOwnProperty.call(nodes, key)) return;
            const rect = event.currentTarget.getBoundingClientRect();
            setNodes({ ...nodes, [key]: { ...nodes[key], x: Math.max(0, Math.min(560, Math.round(event.clientX - rect.left - 65))),
              y: Math.max(0, Math.round(event.clientY - rect.top - 18)) } });
            setDraftVersion(null);
          }}>
          <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
            {keys.flatMap((key, index) => nodes[key].edges.map((edge, edgeIndex) => {
              const target = keys.indexOf(edge.to);
              if (target < 0) return null;
              const a = position(key, index), b = position(edge.to, target);
              return <line key={`${key}:${edgeIndex}`} x1={a.x + 65} y1={a.y + 24}
                x2={b.x + 65} y2={b.y + 24} stroke="#94a3b8" strokeWidth={2} />;
            }))}
          </svg>
          {keys.map((key, index) => <button key={key} type="button" draggable
            onDragStart={(event) => event.dataTransfer.setData('text/plain', key)} onClick={() => setSelected(key)}
            className={`absolute w-[132px] rounded-lg border p-2 text-left text-xs shadow-sm ${key === selected ? 'border-blue-500 bg-blue-50' : 'bg-white'}`}
            style={{ left: position(key, index).x, top: position(key, index).y }}>
            <strong className="block truncate">{steps.find((entry) => entry.stepKey === key)?.stepName}</strong>
            {kinds[nodes[key].kind]}{key === start ? ' · Bắt đầu' : ''}
          </button>)}
        </div>
      </div>
    </Card>
    {node && step && <Card title={step.stepName}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Tên bước" value={step.stepName} onChange={(event) => updateStep({ stepName: event.target.value })} />
        <label className="text-sm">Loại bước
          <select className="mt-1 block w-full rounded border p-2" value={node.kind}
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
          <label className="text-sm">Phân công
            <select className="mt-1 block w-full rounded border p-2" value={step.assigneeType}
              onChange={(event) => updateStep({ assigneeType: event.target.value as WorkflowStep['assigneeType'],
                assigneeUserId: null, assigneeGroupId: null })}>
              <option value="REQUESTER_MANAGER">Quản lý trực tiếp</option>
              <option value="DEPARTMENT_MANAGER">Trưởng phòng</option>
              <option value="USER">Cá nhân</option><option value="GROUP">Nhóm</option>
            </select>
          </label>
          {step.assigneeType === 'USER' && <Input label="Mã người dùng" value={step.assigneeUserId ?? ''}
            onChange={(event) => updateStep({ assigneeUserId: event.target.value })} />}
          {step.assigneeType === 'GROUP' && <Input label="Mã nhóm" value={step.assigneeGroupId ?? ''}
            onChange={(event) => updateStep({ assigneeGroupId: event.target.value })} />}
          <Input label="SLA (giờ)" type="number" min={1} value={step.slaHours ?? ''}
            onChange={(event) => updateStep({ slaHours: Number(event.target.value) || null })} />
        </>}
        {node.kind === 'APPROVAL' && <>
          <Input label="Mã người duyệt (phân cách bằng dấu phẩy)" defaultValue={node.approverIds?.join(', ') ?? ''}
            key={`${selected}:approvers`} onChange={(event) => {
              const ids = event.target.value.split(',').map((part) => part.trim()).filter(Boolean);
              update({ approverIds: ids, approvalMode: ids.length ? node.approvalMode ?? 'SEQUENTIAL' : undefined });
            }} />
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
      {node.kind === 'WORK' && <div className="mt-3 grid gap-3 sm:grid-cols-3">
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
        {(['inputSchema', 'outputSchema'] as const).map((field) => <label key={`${selected}:${field}`} className="text-sm">
          {field === 'inputSchema' ? 'Biểu mẫu đầu vào (JSON)' : 'Biểu mẫu đầu ra (JSON)'}
          <textarea defaultValue={JSON.stringify(node[field] ?? { fields: [] }, null, 2)}
            className="mt-1 block w-full rounded border p-2 font-mono" onBlur={(event) => {
              try { update({ [field]: JSON.parse(event.target.value) }); setGraphError(null); }
              catch { setGraphError('Biểu mẫu giai đoạn phải là JSON hợp lệ.'); }
            }} />
        </label>)}
      </div>}
      <fieldset className="mt-4 space-y-2">
        <legend className="text-sm font-semibold">Chuyển tiếp</legend>
        {node.edges.map((edge, index) => <div className="flex flex-wrap gap-2" key={`${selected}:${index}`}>
          <select aria-label={`Bước đích ${index + 1}`} value={edge.to} className="rounded border p-1 text-sm"
            onChange={(event) => update({ edges: node.edges.map((item, i) => i === index ? { ...item, to: event.target.value } : item) })}>
            <option value="">Chọn đích</option>
            {keys.filter((key) => key !== selected).map((key) => <option key={key}>{key}</option>)}
          </select>
          {node.kind === 'CONDITION' && <input aria-label={`Điều kiện ${index + 1}`} placeholder="JSON (để trống làm mặc định)"
            defaultValue={edge.when ? JSON.stringify(edge.when) : ''} className="rounded border p-1 text-sm"
            onBlur={(event) => {
              try {
                const when = event.target.value ? JSON.parse(event.target.value) : null;
                update({ edges: node.edges.map((item, i) => i === index ? { ...item, when } : item) });
                setGraphError(null);
              } catch { setGraphError('Điều kiện chuyển tiếp phải là JSON hợp lệ.'); }
            }} />}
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
      <textarea aria-label="Biểu mẫu hồ sơ JSON" rows={10} value={schema} onChange={(event) => {
        setDraftVersion(null); setSchema(event.target.value);
      }} className="w-full rounded border p-2 font-mono text-sm" />
    </Card>
  </div>;
}

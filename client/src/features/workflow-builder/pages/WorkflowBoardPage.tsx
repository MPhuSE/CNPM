import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@/app/providers/AuthProvider';
import { ReassignTaskModal } from '@/features/coordination/components/ReassignTaskModal';
import { ControlledRequestForm } from '@/features/my-requests/components/ControlledRequestForm';
import { apiClient } from '@/shared/api/client';
import { useCommandKey } from '@/shared/api/useCommandKey';
import type { PageResponse } from '@/shared/api/types';
import type { WorkflowSummary } from '@/shared/types/workflow';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { Card } from '@/shared/ui/Card';
import { Input } from '@/shared/ui/Input';
import { formatDateTime } from '@/shared/utils/formatters';

interface Board { id: string; name: string }
interface Stage { key: string; name: string; active: number; overdue: number }
interface BoardTask {
  id: string;
  requestId: string;
  title: string;
  assignee: string | null;
  assignmentState: 'GROUP_OPEN' | 'ASSIGNED' | 'NEEDS_ASSIGNMENT';
  dueAt: string | null;
  canOpenTask: boolean;
  canReassign: boolean;
  taskVersion: number;
  requestVersion: number;
}

export function WorkflowBoardPage() {
  const { id } = useParams();
  const { user, hasRole } = useAuth();
  const isAdmin = hasRole('ROLE_ADMIN');
  const boards = useQuery({
    queryKey: ['workflow-boards', user?.id],
    queryFn: () => apiClient<Board[]>('/api/v1/workflows/boards'),
  });
  const current = boards.data?.find((board) => board.id === id);

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold">Workflow</h1>
      {isAdmin && <Link to="/workflow-board/new" className="text-sm font-medium text-indigo-700 underline">
        Tạo nhiệm vụ
      </Link>}
    </div>
    {boards.error && <Alert variant="error">{boards.error.message}</Alert>}
    {boards.isLoading && <p>Đang tải bảng giai đoạn…</p>}
    {boards.data?.length === 0 && <p className="text-sm text-gray-600">Bạn chưa có nhiệm vụ hoặc giai đoạn được giao.</p>}
    {!!boards.data?.length && <nav aria-label="Danh sách Workflow" className="flex flex-wrap gap-2">
      {boards.data.map((board) => <Link key={board.id} aria-current={board.id === id ? 'page' : undefined}
        to={`/workflow-board/${board.id}`}
        className={`rounded-lg border px-3 py-2 text-sm ${board.id === id ? 'border-indigo-500 bg-indigo-50' : 'bg-white'}`}>
        {board.name}
      </Link>)}
    </nav>}
    {current && <WorkflowStages key={current.id} board={current} />}
    {id && boards.data && !current && <Alert variant="warning">Bạn chưa được cấp quyền xem bảng này.</Alert>}
  </div>;
}

function WorkflowStages({ board }: { board: Board }) {
  const { user } = useAuth();
  const [selected, setSelected] = useState('');
  const [page, setPage] = useState(0);
  const [reassignId, setReassignId] = useState<string>();
  const [feedback, setFeedback] = useState('');
  const stages = useQuery({
    queryKey: ['workflow-board-stages', user?.id, board.id],
    queryFn: () => apiClient<Stage[]>(`/api/v1/workflows/${board.id}/stages`),
    refetchInterval: 5000,
  });
  const stage = stages.data?.find((item) => item.key === selected) ?? stages.data?.[0];
  const tasks = useQuery({
    queryKey: ['workflow-board-tasks', user?.id, board.id, stage?.key, page],
    queryFn: () => apiClient<PageResponse<BoardTask>>(
      `/api/v1/workflows/${board.id}/stages/${encodeURIComponent(stage!.key)}/tasks?page=${page}`),
    enabled: !!stage,
    refetchInterval: 5000,
  });
  const reassign = tasks.data?.items.find((task) => task.id === reassignId && task.canReassign);

  return <Card title={board.name}>
    {stages.error && <Alert variant="error">{stages.error.message}</Alert>}
    {feedback && <Alert variant="success">{feedback}</Alert>}
    {stages.data?.length === 0 && <p className="text-sm">Workflow chưa có giai đoạn được xuất bản.</p>}
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {stages.data?.map((item) => <button key={item.key} type="button" aria-pressed={item.key === stage?.key}
        className={`rounded-lg border p-3 text-left text-sm ${item.key === stage?.key ? 'border-indigo-500 bg-indigo-50' : ''}`}
        onClick={() => { setSelected(item.key); setPage(0); }}>
        <strong className="block">{item.name}</strong>
        <span className="text-gray-600">{item.active} đang xử lý · {item.overdue} quá hạn</span>
      </button>)}
    </div>
    {stage && <section className="mt-5" aria-label={stage.name}>
      <h2 className="font-semibold">{stage.name}</h2>
      {tasks.isLoading && <p className="text-sm">Đang tải nhiệm vụ…</p>}
      {tasks.error && <Alert variant="error">{tasks.error.message}</Alert>}
      {tasks.data?.items.length === 0 && <p className="mt-2 text-sm text-gray-600">Giai đoạn này chưa có nhiệm vụ đang xử lý.</p>}
      <ul className="mt-2 divide-y">
        {tasks.data?.items.map((task) => <li key={task.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div>
            <Link to={`/my-requests/${task.requestId}`} className="font-medium text-indigo-700 underline">{task.title}</Link>
            <p className="text-sm text-gray-600">
              {task.assignee ?? (task.assignmentState === 'GROUP_OPEN' ? 'Chờ nhóm nhận việc' : 'Chưa phân công')}
              {task.dueAt && ` · Hạn ${formatDateTime(task.dueAt)}`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {task.canOpenTask && <Link to={`/inbox/${task.id}`} state={{ returnTo: `/workflow-board/${board.id}` }}
              className="text-sm font-medium text-indigo-700 underline">Mở nhiệm vụ</Link>}
            {task.canReassign && <Button size="sm" variant="outline"
              onClick={() => setReassignId(task.id)}>Phân công</Button>}
          </div>
        </li>)}
      </ul>
      {tasks.data && (page > 0 || tasks.data.total > tasks.data.size) && <div className="mt-3 flex gap-2">
        <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Trang trước</Button>
        <Button size="sm" variant="outline" disabled={(page + 1) * tasks.data.size >= tasks.data.total}
          onClick={() => setPage(page + 1)}>Trang sau</Button>
      </div>}
    </section>}
    <ReassignTaskModal isOpen={!!reassign} item={reassign ? {
      taskId: reassign.id, taskVersion: reassign.taskVersion, requestId: reassign.requestId,
      requestTitle: reassign.title, requestVersion: reassign.requestVersion,
      currentStepName: stage?.name, assigneeName: reassign.assignee, dueAt: reassign.dueAt,
    } : null} onClose={() => setReassignId(undefined)}
    onSuccessMessage={(message) => { setFeedback(message); void tasks.refetch(); void stages.refetch(); }} />
  </Card>;
}

export function CreateWorkflowTaskPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const key = useCommandKey();
  const [versionId, setVersionId] = useState('');
  const [title, setTitle] = useState('');
  const [values, setValues] = useState<Record<string, unknown>>({});
  const templates = useQuery({
    queryKey: ['workflow-templates', user?.id],
    queryFn: () => apiClient<WorkflowSummary[]>('/api/v1/workflows/available?kind=WORKFLOW'),
  });
  const template = templates.data?.find((item) => item.activeVersionId === versionId);
  const start = useMutation({
    mutationFn: () => {
      const formData = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined && value !== ''));
      const payload = { workflowVersionId: versionId, title: title.trim(), formData };
      return apiClient<{ id: string }>('/api/v1/workflows/work-items', {
        method: 'POST', body: JSON.stringify(payload), idempotencyKey: key(versionId, payload),
      });
    },
    onSuccess: ({ id }) => navigate(`/my-requests/${id}`),
  });

  return <Card title="Tạo nhiệm vụ Workflow">
    <Link to="/workflow-board" className="text-sm text-indigo-700 underline">Về bảng Workflow</Link>
    {(templates.error || start.error) && <Alert variant="error">{(templates.error ?? start.error)?.message}</Alert>}
    {templates.data?.length === 0 && <p className="mt-3 text-sm">Chưa có mẫu Workflow đang phát hành.</p>}
    <form className="mt-4 space-y-4" onSubmit={(event) => { event.preventDefault(); start.mutate(); }}>
      <label className="block text-sm font-medium">Mẫu Workflow
        <select className="mt-1 block w-full rounded border p-2" required value={versionId}
          onChange={(event) => { setVersionId(event.target.value); setValues({}); }}>
          <option value="">Chọn mẫu</option>
          {templates.data?.map((item) => <option key={item.id} value={item.activeVersionId ?? ''}>{item.name}</option>)}
        </select>
      </label>
      <Input required maxLength={250} label="Tên nhiệm vụ" value={title} onChange={(event) => setTitle(event.target.value)} />
      {template?.formSchema && <ControlledRequestForm schema={template.formSchema} values={values}
        onChange={(field, value) => setValues((current) => ({ ...current, [field]: value }))} />}
      <Button type="submit" disabled={!template || !title.trim()} isLoading={start.isPending}>Bắt đầu nhiệm vụ</Button>
    </form>
  </Card>;
}

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Clock, ListChecks, Plus, UserCheck } from 'lucide-react';
import { useAuth } from '@/app/providers/AuthProvider';
import { ReassignTaskModal } from '@/features/coordination/components/ReassignTaskModal';
import { ControlledRequestForm } from '@/features/my-requests/components/ControlledRequestForm';
import { apiClient } from '@/shared/api/client';
import { useCommandKey } from '@/shared/api/useCommandKey';
import type { PageResponse } from '@/shared/api/types';
import type { WorkflowSummary } from '@/shared/types/workflow';
import { Alert } from '@/shared/ui/Alert';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { Card } from '@/shared/ui/Card';
import { EmptyState3D } from '@/shared/ui/EmptyState3D';
import { Input } from '@/shared/ui/Input';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { PageHeader } from '@/shared/ui/PageHeader';
import { ExportButtons } from '@/shared/ui/ExportButtons';
import { cn } from '@/shared/utils/cn';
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

  return (
    <div className="flex flex-col flex-1 min-h-full gap-5">
      <PageHeader
        title="Workflow"
        subtitle="Theo dõi và xử lý các nhiệm vụ theo từng giai đoạn công việc được phân công"
        icon={<ListChecks className="w-6 h-6" aria-hidden="true" />}
        tone="blue"
        actions={
          isAdmin ? (
            <Link to="/workflow-board/new">
              <Button size="sm" className="gap-1.5">
                <Plus className="w-4 h-4" aria-hidden="true" />
                Tạo nhiệm vụ
              </Button>
            </Link>
          ) : undefined
        }
      />

      {boards.error && <Alert variant="error">{boards.error.message}</Alert>}

      {boards.isLoading && (
        <Card className="flex-1 flex flex-col">
          <div className="flex-1 flex items-center justify-center">
            <LoadingSpinner label="Đang tải bảng giai đoạn..." />
          </div>
        </Card>
      )}

      {!boards.isLoading && boards.data?.length === 0 && (
        <Card className="flex-1 flex flex-col">
          <div className="flex-1 flex flex-col justify-center">
            <EmptyState3D
              variant="workflow"
              title="Chưa có nhiệm vụ hoặc giai đoạn được giao"
              description="Khi bạn được phân công xử lý công việc trong quy trình, bảng giai đoạn sẽ hiển thị tại đây."
              className="flex-1 flex flex-col items-center justify-center"
            />
          </div>
        </Card>
      )}

      {!!boards.data?.length && (
        <nav aria-label="Danh sách Workflow" className="flex flex-wrap gap-2">
          {boards.data.map((board) => (
            <Link
              key={board.id}
              aria-current={board.id === id ? 'page' : undefined}
              to={`/workflow-board/${board.id}`}
              className={`rounded-xl border px-3.5 py-2 text-sm font-medium transition-colors ${
                board.id === id
                  ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-600'
                  : 'bg-white dark:bg-[#273041] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-400'
              }`}
            >
              {board.name}
            </Link>
          ))}
        </nav>
      )}
      {current && <WorkflowStages key={current.id} board={current} />}
      {id && boards.data && !current && (
        <Alert variant="warning">Bạn chưa được cấp quyền xem bảng này.</Alert>
      )}
    </div>
  );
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
    queryFn: () =>
      apiClient<PageResponse<BoardTask>>(
        `/api/v1/workflows/${board.id}/stages/${encodeURIComponent(stage!.key)}/tasks?page=${page}`
      ),
    enabled: !!stage,
    refetchInterval: 5000,
  });
  const reassign = tasks.data?.items.find((task) => task.id === reassignId && task.canReassign);

  return (
    <Card title={board.name} subtitle="Chọn một giai đoạn để xem và xử lý danh sách nhiệm vụ">
      {stage && <div className="mb-4"><ExportButtons
        endpoint={`/api/v1/workflows/${board.id}/stages/${encodeURIComponent(stage.key)}/tasks`}
        fileName="workflow-tasks" /></div>}
      {stages.error && <Alert variant="error" className="mb-4">{stages.error.message}</Alert>}
      {feedback && <Alert variant="success" className="mb-4">{feedback}</Alert>}
      {stages.data?.length === 0 && (
        <EmptyState3D
          variant="workflow"
          title="Workflow chưa có giai đoạn được xuất bản"
          description="Hãy mở trình thiết kế BPM để thêm bước thực thi và xuất bản phiên bản."
        />
      )}

      {/* 3D Pipeline Stage Tiles */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {stages.data?.map((item, idx) => {
          const isSelected = item.key === stage?.key;
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={isSelected}
              className={cn(
                'rounded-xl border p-4 text-left text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 relative overflow-hidden',
                isSelected
                  ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:border-blue-600'
                  : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-[#273041] hover:border-blue-400'
              )}
              onClick={() => {
                setSelected(item.key);
                setPage(0);
              }}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  Giai đoạn {idx + 1}
                </span>
                {item.overdue > 0 && (
                  <Badge color="rose" size="sm" dot>
                    {item.overdue} quá hạn
                  </Badge>
                )}
              </div>
              <strong className="block font-heading text-base text-slate-900 dark:text-white truncate">
                {item.name}
              </strong>
              <span className="text-xs text-slate-500 dark:text-slate-400 mt-1 block">
                {item.active} đang xử lý · {item.overdue} quá hạn
              </span>
            </button>
          );
        })}
      </div>

      {stage && (
        <section className="mt-6 pt-5 border-t border-slate-200/75 dark:border-slate-700/70" aria-label={stage.name}>
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="font-heading text-base font-bold text-slate-900 dark:text-white">
              {stage.name}
            </h2>
            <Badge color="blue" size="sm">
              {stage.active} đang xử lý
            </Badge>
          </div>
          {tasks.isLoading && <LoadingSpinner label="Đang tải nhiệm vụ..." />}
          {tasks.error && <Alert variant="error">{tasks.error.message}</Alert>}
          {!tasks.isLoading && tasks.data?.items.length === 0 && (
            <EmptyState3D
              variant="inbox"
              title="Giai đoạn này chưa có nhiệm vụ đang xử lý"
            />
          )}

          <ul className="mt-2 space-y-2.5">
            {tasks.data?.items.map((task) => (
              <li
                key={task.id}
                className="surface-3d-interactive rounded-xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <Link
                    to={`/my-requests/${task.requestId}`}
                    className="font-semibold text-sm text-indigo-700 dark:text-indigo-300 hover:underline inline-flex items-center gap-1"
                  >
                    <span>{task.title}</span>
                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  </Link>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      {task.assignee ??
                        (task.assignmentState === 'GROUP_OPEN'
                          ? 'Chờ nhóm nhận việc'
                          : 'Chưa phân công')}
                    </span>
                    {task.dueAt && (
                      <span className="inline-flex items-center gap-1 font-mono">
                        · <Clock className="w-3.5 h-3.5" aria-hidden="true" /> Hạn {formatDateTime(task.dueAt)}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {task.canOpenTask && (
                    <Link
                      to={`/workflow-tasks/${task.id}`}
                      state={{ returnTo: `/workflow-board/${board.id}` }}
                    >
                      <Button size="sm" variant="primary">
                        Mở nhiệm vụ
                      </Button>
                    </Link>
                  )}
                  {task.canReassign && (
                    <Button size="sm" variant="outline" onClick={() => setReassignId(task.id)}>
                      Phân công
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>

          {tasks.data && (page > 0 || tasks.data.total > tasks.data.size) && (
            <div className="mt-4 flex justify-end gap-2">
              <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>
                Trang trước
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={(page + 1) * tasks.data.size >= tasks.data.total}
                onClick={() => setPage(page + 1)}
              >
                Trang sau
              </Button>
            </div>
          )}
        </section>
      )}

      <ReassignTaskModal
        isOpen={!!reassign}
        item={
          reassign
            ? {
                taskId: reassign.id,
                taskVersion: reassign.taskVersion,
                requestId: reassign.requestId,
                requestTitle: reassign.title,
                requestVersion: reassign.requestVersion,
                currentStepName: stage?.name,
                assigneeName: reassign.assignee,
                dueAt: reassign.dueAt,
              }
            : null
        }
        onClose={() => setReassignId(undefined)}
        onSuccessMessage={(message) => {
          setFeedback(message);
          void tasks.refetch();
          void stages.refetch();
        }}
      />
    </Card>
  );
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
      const formData = Object.fromEntries(
        Object.entries(values).filter(([, value]) => value !== undefined && value !== '')
      );
      const payload = { workflowVersionId: versionId, title: title.trim(), formData };
      return apiClient<{ id: string }>('/api/v1/workflows/work-items', {
        method: 'POST',
        body: JSON.stringify(payload),
        idempotencyKey: key(versionId, payload),
      });
    },
    onSuccess: ({ id }) => navigate(`/my-requests/${id}`),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tạo nhiệm vụ Workflow"
        subtitle="Khởi tạo công việc mới từ mẫu Workflow đang phát hành"
        icon={<Plus className="w-6 h-6" aria-hidden="true" />}
        tone="blue"
        actions={
          <Link to="/workflow-board">
            <Button variant="outline" size="sm" className="gap-1.5">
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              Về bảng Workflow
            </Button>
          </Link>
        }
      />

      <Card>
        {(templates.error || start.error) && (
          <Alert variant="error" className="mb-4">
            {(templates.error ?? start.error)?.message}
          </Alert>
        )}
        {templates.data?.length === 0 && (
          <EmptyState3D variant="workflow" title="Chưa có mẫu Workflow đang phát hành." />
        )}
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            start.mutate();
          }}
        >
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
            Mẫu Workflow
            <select
              className="mt-1.5 block w-full rounded-xl border border-slate-300/90 dark:border-slate-700 bg-white dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              required
              value={versionId}
              onChange={(event) => {
                setVersionId(event.target.value);
                setValues({});
              }}
            >
              <option value="">Chọn mẫu</option>
              {templates.data?.map((item) => (
                <option key={item.id} value={item.activeVersionId ?? ''}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <Input
            required
            maxLength={250}
            label="Tên nhiệm vụ"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          {template?.formSchema && (
            <ControlledRequestForm
              schema={template.formSchema}
              values={values}
              onChange={(field, value) => setValues((current) => ({ ...current, [field]: value }))}
            />
          )}
          <Button type="submit" disabled={!template || !title.trim()} isLoading={start.isPending}>
            Bắt đầu nhiệm vụ
          </Button>
        </form>
      </Card>
    </div>
  );
}

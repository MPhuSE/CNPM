import React, { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { taskApi } from '../api/taskApi';
import { useAuth } from '@/app/providers/AuthProvider';
import { queryKeys } from '@/shared/api/queryKeys';
import { useCommandKey } from '@/shared/api/useCommandKey';
import { TaskSummary } from '@/shared/types/task';
import {
  classifyTaskCommandError,
  invalidateTaskRelatedQueries,
} from '../utils/taskDecisionSafety';
import { Table, TableHead, TableBody, TableRow, TableHeaderCell, TableCell } from '@/shared/ui/Table';
import { Alert } from '@/shared/ui/Alert';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { Card } from '@/shared/ui/Card';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { formatDateTime, getTaskStatusMeta } from '@/shared/utils/formatters';
import { AlertTriangle, ChevronLeft, ChevronRight, Clock, Hand, RefreshCw, UserCheck, Users } from 'lucide-react';

type InboxTab = 'mine' | 'group' | 'needs_assignment';
type SlaFilter = 'all' | 'overdue' | 'ontime';

const PAGE_SIZE = 10;

export const TaskInboxPage: React.FC = () => {
  const { user, hasRole } = useAuth();
  const principalId = user?.id;
  const isAdmin = hasRole('ROLE_ADMIN');
  const queryClient = useQueryClient();
  const claimKey = useCommandKey();
  const claimLockRef = useRef(false);

  const [tab, setTab] = useState<InboxTab>('mine');
  const [slaFilter, setSlaFilter] = useState<SlaFilter>('all');
  const [page, setPage] = useState(0);
  const [claimFeedback, setClaimFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
    canRetrySafe?: boolean;
  } | null>(null);
  const [retryClaimTask, setRetryClaimTask] = useState<TaskSummary | null>(null);
  const [claimingTaskId, setClaimingTaskId] = useState<string | null>(null);

  const overdueParam = slaFilter === 'all' ? undefined : slaFilter === 'overdue';

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: [...queryKeys.tasks.all(principalId), 'list', tab, slaFilter, page],
    queryFn: () =>
      taskApi.getTasks({
        kind: 'REQUEST',
        scope: tab === 'group' ? 'group' : 'mine',
        assignmentState: tab === 'needs_assignment' ? 'NEEDS_ASSIGNMENT' : undefined,
        overdue: overdueParam,
        page,
        size: PAGE_SIZE,
      }),
  });

  const claimMutation = useMutation({
    mutationFn: (task: TaskSummary) => {
      setClaimingTaskId(task.id);
      const payload = {
        taskVersion: task.taskVersion,
        requestVersion: task.requestVersion,
        revisionId: task.revisionId,
      };
      const idempotencyKey = claimKey(`task-claim:${task.id}`, payload);
      return taskApi.claimTask(task.id, payload, idempotencyKey);
    },
    onSuccess: async (updatedTask) => {
      setRetryClaimTask(null);
      setClaimFeedback({
        type: 'success',
        message: `Đã nhận việc thành công cho hồ sơ ${updatedTask.requestCode || updatedTask.requestTitle}.`,
      });
      queryClient.setQueryData(queryKeys.tasks.detail(principalId, updatedTask.id), updatedTask);
      await invalidateTaskRelatedQueries(queryClient, principalId, updatedTask.id, updatedTask.requestId);
    },
    onError: async (err: unknown, task: TaskSummary) => {
      const classified = classifyTaskCommandError(err, 'Không thể nhận việc lúc này.');
      if (classified.kind === 'RETRYABLE_TIMEOUT') {
        setRetryClaimTask(task);
        setClaimFeedback({
          type: 'error',
          message: classified.message,
          canRetrySafe: true,
        });
        return;
      }

      setRetryClaimTask(null);
      setClaimFeedback({
        type: 'error',
        message:
          classified.kind === 'CONFLICT'
            ? classified.message
            : classified.message,
      });
      await invalidateTaskRelatedQueries(queryClient, principalId, task.id, task.requestId);
    },
    onSettled: () => {
      claimLockRef.current = false;
      setClaimingTaskId(null);
    },
  });

  const triggerClaim = (task: TaskSummary) => {
    if (claimLockRef.current || claimMutation.isPending) {
      return;
    }
    claimLockRef.current = true;
    setClaimFeedback(null);
    setRetryClaimTask(null);
    claimMutation.mutate(task);
  };

  const handleTabChange = (nextTab: InboxTab) => {
    setTab(nextTab);
    setPage(0);
    setClaimFeedback(null);
    setRetryClaimTask(null);
  };

  const handleSlaChange = (nextFilter: SlaFilter) => {
    setSlaFilter(nextFilter);
    setPage(0);
  };

  const totalElements = data?.total ?? 0;
  const totalPages = Math.ceil(totalElements / PAGE_SIZE);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Hộp thư duyệt</h1>
          <p className="text-sm text-gray-500 mt-1">
            Quản lý các nhiệm vụ cần phê duyệt cá nhân và nhóm theo đúng revision hồ sơ
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Lọc theo hạn SLA"
            value={slaFilter}
            onChange={(e) => handleSlaChange(e.target.value as SlaFilter)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="all">Tất cả hạn SLA</option>
            <option value="overdue">Quá hạn SLA</option>
            <option value="ontime">Trong hạn SLA</option>
          </select>

          <Button
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            disabled={isFetching}
            className="flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} />
            Làm mới
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap border-b border-gray-200">
        <button
          onClick={() => handleTabChange('mine')}
          className={`flex items-center gap-2 py-3 px-6 text-sm font-semibold border-b-2 transition-colors ${
            tab === 'mine'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <UserCheck className="w-4 h-4" />
          Nhiệm vụ của tôi (ASSIGNED)
        </button>

        <button
          onClick={() => handleTabChange('group')}
          className={`flex items-center gap-2 py-3 px-6 text-sm font-semibold border-b-2 transition-colors ${
            tab === 'group'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <Users className="w-4 h-4" />
          Nhiệm vụ nhóm (GROUP_OPEN)
        </button>

        {isAdmin && (
          <button
            onClick={() => handleTabChange('needs_assignment')}
            className={`flex items-center gap-2 py-3 px-6 text-sm font-semibold border-b-2 transition-colors ${
              tab === 'needs_assignment'
                ? 'border-rose-600 text-rose-600'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            <AlertTriangle className="w-4 h-4" />
            Cần phân công (NEEDS_ASSIGNMENT)
          </button>
        )}
      </div>

      {claimFeedback && (
        <Alert
          variant={claimFeedback.type === 'success' ? 'success' : 'error'}
          title={claimFeedback.type === 'success' ? 'Nhận việc thành công' : 'Không thể nhận việc'}
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <span>{claimFeedback.message}</span>
            {claimFeedback.canRetrySafe && retryClaimTask && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => triggerClaim(retryClaimTask)}
                isLoading={claimMutation.isPending}
                disabled={claimMutation.isPending}
              >
                Thử lại an toàn
              </Button>
            )}
          </div>
        </Alert>
      )}

      {isError && (() => {
        const loadError = classifyTaskCommandError(error, 'Đã xảy ra lỗi khi gọi API hộp thư duyệt.');
        if (loadError.kind === 'FORBIDDEN') {
          return (
            <Alert variant="warning" title="Không có quyền truy cập hộp thư duyệt">
              {loadError.message}
            </Alert>
          );
        }
        return (
          <Alert variant="error" title="Không thể tải danh sách tác vụ">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <span>{loadError.message}</span>
              <Button size="sm" variant="outline" onClick={() => refetch()} disabled={isFetching}>
                Thử lại
              </Button>
            </div>
          </Alert>
        );
      })()}

      <Card>
        {isLoading ? (
          <LoadingSpinner label="Đang tải danh sách tác vụ..." />
        ) : !data || data.items.length === 0 ? (
          <div className="text-center py-12 text-gray-500">
            {tab === 'mine' && 'Bạn không có nhiệm vụ cá nhân nào cần xử lý lúc này.'}
            {tab === 'group' && 'Không có nhiệm vụ nhóm nào đang mở chờ nhận việc.'}
            {tab === 'needs_assignment' && 'Không có nhiệm vụ nào đang chờ Admin phân công.'}
          </div>
        ) : (
          <>
            <Table>
              <TableHead>
                <TableRow>
                  <TableHeaderCell>Mã hồ sơ</TableHeaderCell>
                  <TableHeaderCell>Hồ sơ &amp; Quy trình</TableHeaderCell>
                  <TableHeaderCell>Bước duyệt</TableHeaderCell>
                  <TableHeaderCell>Phân công</TableHeaderCell>
                  <TableHeaderCell>Người yêu cầu</TableHeaderCell>
                  <TableHeaderCell>Hạn xử lý (SLA)</TableHeaderCell>
                  <TableHeaderCell>Trạng thái</TableHeaderCell>
                  <TableHeaderCell>Thao tác</TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data.items.map((task) => {
                  const meta = getTaskStatusMeta(task.status, task.assignmentState);
                  const isClaimingThis = claimMutation.isPending && claimingTaskId === task.id;
                  return (
                    <TableRow key={task.id}>
                      <TableCell className="font-mono font-medium text-xs text-gray-800">
                        {task.requestCode || `#${task.requestId}`}
                      </TableCell>
                      <TableCell>
                        <div className="font-medium text-gray-900">{task.requestTitle}</div>
                        <div className="text-xs text-gray-500">
                          {task.workflowName} · Rev #{task.revisionNo} (ID: {task.revisionId})
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="text-xs bg-indigo-50 text-indigo-700 px-2 py-1 rounded font-medium">
                          {task.stepName}
                        </span>
                      </TableCell>
                      <TableCell className="text-xs text-gray-700">
                        {task.assigneeName || task.candidateGroupName || 'Chưa có người xử lý'}
                      </TableCell>
                      <TableCell className="text-sm text-gray-700">{task.requesterName}</TableCell>
                      <TableCell className="text-xs text-gray-600">
                        {task.dueAt ? (
                          <div className="flex items-center gap-1.5">
                            <Clock className={`w-3.5 h-3.5 ${task.isOverdue ? 'text-rose-500' : 'text-gray-400'}`} />
                            <span className={task.isOverdue ? 'text-rose-600 font-semibold' : ''}>
                              {formatDateTime(task.dueAt)}
                            </span>
                            {task.isOverdue && <Badge color="rose">Quá hạn</Badge>}
                          </div>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1 items-start">
                          <Badge color={meta.color}>{meta.label}</Badge>
                          <span className="text-[11px] font-mono text-gray-400">{task.assignmentState}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          {tab === 'group' && task.assignmentState === 'GROUP_OPEN' && (
                            <Button
                              size="sm"
                              onClick={() => triggerClaim(task)}
                              isLoading={isClaimingThis}
                              disabled={claimMutation.isPending}
                              className="flex items-center gap-1"
                            >
                              <Hand className="w-3.5 h-3.5" />
                              Nhận việc
                            </Button>
                          )}
                          <Link to={`/inbox/${task.id}`}>
                            <Button variant="outline" size="sm">
                              Xem chi tiết
                            </Button>
                          </Link>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>

            <div className="flex items-center justify-between border-t border-gray-200 px-4 py-3 text-sm text-gray-600">
              <div>
                Tổng cộng <span className="font-semibold text-gray-900">{totalElements}</span> nhiệm vụ · Trang{' '}
                <span className="font-semibold text-gray-900">{page + 1}</span> / {Math.max(1, totalPages)}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className="flex items-center gap-1"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Trang trước
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page + 1 >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="flex items-center gap-1"
                >
                  Trang sau
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>
    </div>
  );
};

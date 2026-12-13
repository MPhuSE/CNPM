import { QueryClient } from '@tanstack/react-query';
import { ApiError, isNetworkApiError } from '@/shared/api/client';
import { queryKeys } from '@/shared/api/queryKeys';
import { TaskAction, TaskDetail } from '@/shared/types/task';
import type { FormSchema } from '@/shared/types/workflow';
import { formatIsoDate, formatVND } from '@/shared/utils/formatters';

export type TaskCommandErrorKind =
  | 'CONFLICT'
  | 'RETRYABLE_TIMEOUT'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION'
  | 'OTHER';

export interface ClassifiedTaskError {
  kind: TaskCommandErrorKind;
  status?: number;
  code?: string;
  message: string;
  reasonError?: string;
}

const CONFLICT_CODES = new Set([
  'CONCURRENCY_CONFLICT',
  'TASK_STALE',
  'REVISION_STALE',
  'TASK_ALREADY_CLAIMED',
  'REQUEST_STATE_CONFLICT',
  'IDEMPOTENCY_KEY_REUSED',
]);

const TIMEOUT_OR_TRANSIENT_STATUSES = new Set([0, 408, 502, 503, 504]);

const FORBIDDEN_CODES = new Set([
  'ACCESS_DENIED',
  'FORBIDDEN',
  'SELF_APPROVAL_FORBIDDEN',
  'CHANGES_NOT_ALLOWED',
]);

export function classifyTaskCommandError(
  err: unknown,
  fallbackMessage = 'Không thể thực hiện thao tác trên tác vụ.'
): ClassifiedTaskError {
  const apiErr = err instanceof ApiError ? err : null;
  const status = apiErr?.status ?? (err as { status?: number })?.status;
  const code = apiErr?.code ?? (err as { code?: string })?.code;
  const details = apiErr?.details ?? (err as { details?: Array<{ field?: string; reason?: string }> })?.details;
  const rawMessage = apiErr?.message || (err as Error)?.message || '';

  const reasonDetail = details?.find(
    (item) => item?.field?.toLowerCase() === 'reason' && item.reason
  )?.reason;

  if (status === 409 || (code && CONFLICT_CODES.has(code))) {
    return {
      kind: 'CONFLICT',
      status,
      code,
      message:
        rawMessage ||
        'Xung đột dữ liệu (409): Tác vụ hoặc hồ sơ vừa có thay đổi mới. Vui lòng tải lại nhiệm vụ trước khi thao tác tiếp.',
    };
  }

  if (
    isNetworkApiError(err) ||
    (typeof status === 'number' && TIMEOUT_OR_TRANSIENT_STATUSES.has(status)) ||
    code === 'REQUEST_TIMEOUT' ||
    code === 'NETWORK_ERROR'
  ) {
    return {
      kind: 'RETRYABLE_TIMEOUT',
      status,
      code,
      message:
        rawMessage ||
        'Kết nối tạm gián đoạn hoặc quá thời gian chờ phản hồi. Bạn có thể bấm "Thử lại an toàn" để giữ nguyên Idempotency-Key tránh xử lý trùng.',
    };
  }

  if (status === 401 || status === 403 || (code && FORBIDDEN_CODES.has(code))) {
    return {
      kind: 'FORBIDDEN',
      status,
      code,
      message: rawMessage || 'Bạn không có quyền thực hiện thao tác này trên nhiệm vụ.',
    };
  }

  if (status === 404 || code === 'NOT_FOUND') {
    return {
      kind: 'NOT_FOUND',
      status,
      code,
      message: rawMessage || 'Không tìm thấy nhiệm vụ hoặc nhiệm vụ không còn tồn tại.',
    };
  }

  if (
    status === 422 ||
    status === 400 ||
    code === 'REASON_REQUIRED' ||
    code === 'INVALID_INPUT' ||
    code === 'INVALID_ACTION'
  ) {
    const reasonError =
      reasonDetail ||
      (code === 'REASON_REQUIRED' ? rawMessage || 'Vui lòng nhập lý do cho quyết định này.' : undefined);
    return {
      kind: 'VALIDATION',
      status,
      code,
      message: rawMessage || 'Dữ liệu quyết định chưa hợp lệ.',
      reasonError,
    };
  }

  return {
    kind: 'OTHER',
    status,
    code,
    message: rawMessage || fallbackMessage,
  };
}

export function canExecuteTaskAction(
  task: Pick<TaskDetail, 'status' | 'assignmentState' | 'allowedActions' | 'allowRequestChanges'>,
  action: 'CLAIM' | TaskAction
): boolean {
  if (task.status !== 'PENDING') {
    return false;
  }

  const allowed = task.allowedActions ?? [];
  if (action === 'CLAIM') {
    return task.assignmentState === 'GROUP_OPEN' && allowed.includes('CLAIM');
  }

  if (task.assignmentState !== 'ASSIGNED') {
    return false;
  }

  if (action === 'REQUEST_CHANGES') {
    return task.allowRequestChanges !== false && allowed.includes('REQUEST_CHANGES');
  }

  return allowed.includes(action);
}

export interface OrderedTaskFormEntry {
  key: string;
  label: string;
  fieldType?: string;
  value: unknown;
}

export function getOrderedFormEntries(
  formData: Record<string, unknown> | null | undefined,
  formSchema?: FormSchema | null
): OrderedTaskFormEntry[] {
  const data = formData ?? {};
  const fields = formSchema?.fields ?? [];
  const entries: OrderedTaskFormEntry[] = [];
  const seenKeys = new Set<string>();

  for (const field of fields) {
    if (!field?.key) continue;
    seenKeys.add(field.key);
    if (Object.prototype.hasOwnProperty.call(data, field.key)) {
      entries.push({
        key: field.key,
        label: field.label || field.key,
        fieldType: field.type,
        value: data[field.key],
      });
    }
  }

  for (const [key, value] of Object.entries(data)) {
    if (seenKeys.has(key)) continue;
    entries.push({
      key,
      label: key,
      value,
    });
  }

  return entries;
}

export function formatTaskFieldDisplay(
  value: unknown,
  fieldType?: string
): { text: string; url?: string } {
  if (value === null || value === undefined || value === '') {
    return { text: '—' };
  }

  const normalizedType = fieldType?.toLowerCase();

  if (normalizedType === 'vnd') {
    return { text: formatVND(value as string | number) };
  }

  if (normalizedType === 'date' && typeof value === 'string') {
    return { text: formatIsoDate(value) };
  }

  if (normalizedType === 'bool' || normalizedType === 'boolean' || typeof value === 'boolean') {
    if (typeof value === 'boolean') {
      return { text: value ? 'Có' : 'Không' };
    }
    const normalizedStr = String(value).trim().toLowerCase();
    if (normalizedStr === 'true') return { text: 'Có' };
    if (normalizedStr === 'false') return { text: 'Không' };
  }

  if (typeof value === 'string' && /^https?:\/\//i.test(value.trim())) {
    return { text: value.trim(), url: value.trim() };
  }

  if (Array.isArray(value)) {
    return { text: value.map((item) => String(item)).join(', ') || '—' };
  }

  if (typeof value === 'object') {
    return { text: JSON.stringify(value) };
  }

  return { text: String(value) };
}

export async function invalidateTaskRelatedQueries(
  queryClient: QueryClient,
  principalId: string | null | undefined,
  taskId?: string,
  requestId?: string
): Promise<void> {
  const tasks: Array<Promise<unknown>> = [
    queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all(principalId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.requests.all(principalId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all(principalId) }),
    queryClient.invalidateQueries({ queryKey: ['task-inbox'] }),
  ];

  if (taskId) {
    tasks.push(queryClient.invalidateQueries({ queryKey: queryKeys.tasks.detail(principalId, taskId) }));
    tasks.push(queryClient.invalidateQueries({ queryKey: ['task-detail', taskId] }));
  }

  if (requestId) {
    tasks.push(queryClient.invalidateQueries({ queryKey: queryKeys.requests.detail(principalId, requestId) }));
    tasks.push(queryClient.invalidateQueries({ queryKey: queryKeys.requests.revisions(principalId, requestId) }));
    tasks.push(queryClient.invalidateQueries({ queryKey: queryKeys.requests.timeline(principalId, requestId) }));
  }

  await Promise.all(tasks);
}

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

/**
 * Kết quả lỗi sau khi đã được phân loại bởi classifyTaskCommandError.
 */
export interface ClassifiedTaskError {
  kind: TaskCommandErrorKind; // Nhóm lỗi đã phân loại
  status?: number;            // Mã HTTP status (có thể không có nếu rớt mạng)
  code?: string;              // Mã lỗi nghiệp vụ từ backend
  message: string;            // Thông báo lỗi hiển thị cho người dùng
  reasonError?: string;       // Thông báo lỗi riêng cho ô nhập lý do (nếu lỗi validation ở trường reason)
}

// Tập hợp các mã lỗi xung đột từ backend (cần tải lại dữ liệu mới nhất trước khi thao tác tiếp).
const CONFLICT_CODES = new Set([
  'CONCURRENCY_CONFLICT',   // Xung đột cập nhật đồng thời
  'TASK_STALE',             // Dữ liệu tác vụ đã cũ
  'REVISION_STALE',         // Phiên bản bản ghi đã cũ
  'TASK_ALREADY_CLAIMED',   // Tác vụ đã có người khác nhận xử lý trước đó
  'REQUEST_STATE_CONFLICT', // Trạng thái hồ sơ không còn phù hợp để thao tác
  'IDEMPOTENCY_KEY_REUSED', // Idempotency-Key đã bị dùng lại cho payload khác
]);

// Các mã HTTP status đại diện cho lỗi mạng hoặc lỗi tạm thời từ server
const TIMEOUT_OR_TRANSIENT_STATUSES = new Set([0, 408, 502, 503, 504]); // 0: không nhận được phản hồi, 408: quá thời gian chờ, 502: lỗi cổng trung gian, 503: dịch vụ tạm không khả dụng, 504: cổng trung gian quá thời gian chờ

// Tập hợp các mã lỗi liên quan đến quyền hạn và quy tắc phê duyệt từ backend.
const FORBIDDEN_CODES = new Set([
  'ACCESS_DENIED',           // Bị từ chối truy cập
  'FORBIDDEN',               // Không có quyền thực hiện
  'SELF_APPROVAL_FORBIDDEN', // Không được phép tự phê duyệt hồ sơ của chính mình
  'CHANGES_NOT_ALLOWED',     // Bước hiện tại không cho phép yêu cầu chỉnh sửa (request changes)
]);

/**
 * Phân loại lỗi thô trả về khi gửi lệnh thao tác trên tác vụ thành 6 nhóm chuẩn hóa,
 * đồng thời tách riêng thông báo lỗi của trường lý do nếu có.
 */
export function classifyTaskCommandError(
  err: unknown,
  fallbackMessage = 'Không thể thực hiện thao tác trên tác vụ.'
): ClassifiedTaskError {
  const apiErr = err instanceof ApiError ? err : null;  // kiểm tra thực thể
  const status = apiErr?.status ?? (err as { status?: number })?.status;
  const code = apiErr?.code ?? (err as { code?: string })?.code;
  const details = apiErr?.details ?? (err as { details?: Array<{ field?: string; reason?: string }> })?.details;
  const rawMessage = apiErr?.message || (err as Error)?.message || '';

  // Tìm chi tiết lỗi validation dành riêng cho trường 'reason' (không phân biệt chữ hoa/thường).
  const reasonDetail = details?.find(
    (item) => item?.field?.toLowerCase() === 'reason' && item.reason
  )?.reason;

  // ưu tiên kiểm tra xung đột (409) trước để nhắc người dùng tải lại dữ liệu mới nhất.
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

  // nhóm lỗi duy nhất an toàn để người dùng bấm "Thử lại an toàn" với cùng Idempotency-Key.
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
    // ưu tiên lấy lý do chi tiết từ details; nếu không có nhưng mã là REASON_REQUIRED thì fallback về thông báo nhập lý do.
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

/**
 * Kiểm tra người dùng hiện tại có được phép thực hiện một hành động (CLAIM hoặc quyết định duyệt/từ chối/yêu cầu sửa)
 * trên tác vụ hay không, dựa trên trạng thái tác vụ, trạng thái phân công và danh sách quyền từ backend.
 */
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
    // dùng !== false để mặc định cho phép nếu allowRequestChanges là undefined, chỉ chặn khi cấu hình rõ ràng là false.
    return task.allowRequestChanges !== false && allowed.includes('REQUEST_CHANGES');
  }

  return allowed.includes(action);
}

/**
 * Đại diện cho một trường dữ liệu biểu mẫu đã được sắp xếp để hiển thị trong chi tiết tác vụ.
 */
export interface OrderedTaskFormEntry {
  key: string;        // Mã định danh duy nhất của trường trong formData
  label: string;      // Nhãn hiển thị cho người dùng (lấy từ schema, fallback về key)
  fieldType?: string; // Kiểu dữ liệu của trường (vnd, date, bool...) để định dạng hiển thị
  value: unknown;     // Giá trị thực tế người dùng đã điền
}

/**
 * Sắp xếp danh sách các trường dữ liệu trong formData theo đúng thứ tự định nghĩa trong formSchema.
 * Các trường có trong formData nhưng không còn nằm trong formSchema vẫn được giữ lại ở cuối danh sách.
 */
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
    // dùng hasOwnProperty.call để tránh nhận nhầm thuộc tính từ prototype và vẫn giữ lại giá trị falsy (0, false, '').
    if (Object.prototype.hasOwnProperty.call(data, field.key)) {
      entries.push({
        key: field.key,
        label: field.label || field.key,
        fieldType: field.type,
        value: data[field.key],
      });
    }
  }

  // nối thêm các trường dư thừa/ngoài schema vào cuối để không làm ẩn mất dữ liệu cũ của hồ sơ.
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

/**
 * Định dạng giá trị của một trường dữ liệu tác vụ sang chuỗi thân thiện để hiển thị trên UI
 * (tiền VND, ngày ISO, Có/Không, liên kết URL, mảng, JSON object).
 */
export function formatTaskFieldDisplay(
  value: unknown,
  fieldType?: string
): { text: string; url?: string } {
  // Giá trị rỗng hiển thị bằng dấu gạch ngang thay vì để trống.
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

  // xử lý cả boolean thật lẫn chuỗi 'true'/'false' khi schema khai báo kiểu bool/boolean.
  if (normalizedType === 'bool' || normalizedType === 'boolean' || typeof value === 'boolean') {
    if (typeof value === 'boolean') {
      return { text: value ? 'Có' : 'Không' };
    }
    const normalizedStr = String(value).trim().toLowerCase();
    if (normalizedStr === 'true') return { text: 'Có' };
    if (normalizedStr === 'false') return { text: 'Không' };
  }

  // Nếu là đường dẫn http/https hợp lệ thì trả kèm thuộc tính url để UI render thành thẻ liên kết bấm được.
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

/**
 * Làm mới (invalidate) toàn bộ bộ nhớ đệm React Query liên quan sau khi thực hiện thao tác trên tác vụ,
 * đảm bảo danh sách tác vụ, hồ sơ, thông báo và trang chi tiết luôn đồng bộ dữ liệu mới nhất.
 */
export async function invalidateTaskRelatedQueries(
  queryClient: QueryClient,                // bộ quản lý cache của React Query
  principalId: string | null | undefined,  // ID người dùng hiện tại
  taskId?: string,
  requestId?: string                       // ID của hồ sơ liên quan
): Promise<void> {
  // luôn làm mới các danh sách tổng (tasks, requests, notifications, task-inbox) của người dùng hiện tại.
  const tasks: Array<Promise<unknown>> = [
    queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all(principalId) }),          // Toàn bộ danh sách tác vụ của người dùng
    queryClient.invalidateQueries({ queryKey: queryKeys.requests.all(principalId) }),       // Toàn bộ danh sách hồ sơ của người dùng
    queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all(principalId) }),  // Toàn bộ thông báo
    queryClient.invalidateQueries({ queryKey: ['task-inbox'] }),                            // Khóa tổng ['task-inbox'] của hộp thư tác vụ
  ];

  // Làm mới thêm chi tiết tác vụ nếu có truyền taskId.
  if (taskId) {
    tasks.push(queryClient.invalidateQueries({ queryKey: queryKeys.tasks.detail(principalId, taskId) }));
    tasks.push(queryClient.invalidateQueries({ queryKey: ['task-detail', taskId] }));
  }

  // Làm mới thêm chi tiết hồ sơ, lịch sử phiên bản và dòng thời gian nếu có truyền requestId.
  if (requestId) {
    tasks.push(queryClient.invalidateQueries({ queryKey: queryKeys.requests.detail(principalId, requestId) }));
    tasks.push(queryClient.invalidateQueries({ queryKey: queryKeys.requests.revisions(principalId, requestId) }));
    tasks.push(queryClient.invalidateQueries({ queryKey: queryKeys.requests.timeline(principalId, requestId) }));
  }

  // Chạy song song tất cả lệnh invalidate để tiết kiệm thời gian chờ.
  await Promise.all(tasks);
}

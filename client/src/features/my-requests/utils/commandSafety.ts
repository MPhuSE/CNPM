import { ApiError } from '@/shared/api/client';
import { FormFieldSchema, FormSchema } from '@/shared/types/workflow';

/**
 * Các nhóm lỗi chuẩn hóa khi gửi yêu cầu API, giúp giao diện quyết định cách xử lý phù hợp.
 */
export type RequestErrorKind =
  | 'TIMEOUT_OR_NETWORK'
  | 'VERSION_CLOSED' 
  | 'CONFLICT_409' 
  | 'VALIDATION_422' 
  | 'BAD_REQUEST_400'  
  | 'OTHER';            

/**
 * Kết quả lỗi sau khi đã được phân loại bởi classifyRequestApiError.
 */
export interface ClassifiedRequestError {
  kind: RequestErrorKind;       // Nhóm lỗi đã phân loại
  status?: number;              // Mã HTTP status (có thể không có nếu rớt mạng)
  code: string;                 // Mã lỗi nghiệp vụ từ backend (mặc định 'UNKNOWN_ERROR')
  message: string;
  canRetryWithSameKey: boolean; // Có an toàn để thử lại bằng đúng Idempotency-Key cũ hay không
  targetVersionId?: string;     // ID phiên bản workflow thay thế (chỉ có khi kind là 'VERSION_CLOSED')
}

// Tập hợp các mã lỗi xung đột từ backend (cần tải lại dữ liệu hoặc xoay key thay vì retry cùng key cũ).
const CONFLICT_CODES = new Set([
  'CONCURRENCY_CONFLICT',   // Xung đột cập nhật đồng thời
  'TASK_STALE',             // Dữ liệu tác vụ đã cũ
  'REVISION_STALE',         // Phiên bản bản ghi đã cũ
  'REQUEST_STATE_CONFLICT', // Trạng thái yêu cầu không còn phù hợp để thực hiện lệnh
  'IDEMPOTENCY_KEY_REUSED', // Idempotency-Key đã bị dùng lại cho payload khác
]);

const RETRYABLE_CODES = new Set(['REQUEST_TIMEOUT', 'NETWORK_ERROR', 'SERVICE_UNAVAILABLE']);

/**
 * Tạo "chữ ký" dạng chuỗi JSON gồm tên các trường (đã sắp xếp A -> Z) kèm giá trị của chúng.
 * để so sánh nhanh 2 payload có giống hệt nhau không để giữ nguyên Idempotency-Key khi retry,
 * hoặc đổi sang key mới nếu dữ liệu đã thay đổi.
 */
export function canonicalJsonSignature(value: unknown): string {
  // gom cả null và undefined về 'null' để tránh lệch chữ ký giữa các payload tương đương.
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonSignature(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJsonSignature(obj[k])}`).join(',')}}`;
}

/**
 * Quản lý Idempotency-Key (dạng UUID) theo từng phạm vi lệnh
 * - Cùng (commandScope, payloadSignature) sẽ giữ nguyên UUID khi retry do timeout / lỗi mạng.
 * - Khác payloadSignature hoặc sau khi gọi clear() sẽ cấp UUID mới.
 */
export class CommandKeyManager {
  private entries = new Map<string, { signature: string; key: string }>();

  /**
   * Lấy lại Idempotency-Key cũ nếu payload không đổi, hoặc tạo UUID mới nếu là lệnh mới / đã sửa payload.
   */
  getOrCreateKey(commandScope: string, payloadSignature: string): string {
    const existing = this.entries.get(commandScope);
    if (existing && existing.signature === payloadSignature) {
      return existing.key;
    }
    const nextKey = crypto.randomUUID();
    this.entries.set(commandScope, { signature: payloadSignature, key: nextKey });
    return nextKey;
  }

  /**
   * Ép buộc sinh Idempotency-Key mới cho commandScope (bỏ qua key cũ dù payload không đổi).
   */
  rotateKey(commandScope: string, payloadSignature: string): string {
    const nextKey = crypto.randomUUID();
    this.entries.set(commandScope, { signature: payloadSignature, key: nextKey });
    return nextKey;
  }

  /**
   * Xóa key đã lưu sau khi lệnh hoàn tất.
   * nếu không truyền commandScope sẽ xóa toàn bộ key của tất cả các lệnh.
   */
  clear(commandScope?: string): void {
    if (!commandScope) {
      this.entries.clear();
      return;
    }
    this.entries.delete(commandScope);
  }
}

/**
 * Phân loại lỗi thô trả về từ API thành nhóm lỗi chuẩn hóa
 * để giao diện quyết định hiển thị thông báo, cho phép retry hay mở luồng khôi phục phù hợp.
 */
export function classifyRequestApiError(error: unknown, fallbackMessage: string): ClassifiedRequestError {
  const apiErr = error as Partial<ApiError> | undefined;
  const status = typeof apiErr?.status === 'number' ? apiErr.status : undefined;
  const code = typeof apiErr?.code === 'string' ? apiErr.code : 'UNKNOWN_ERROR';
  const message =
    typeof apiErr?.message === 'string' && apiErr.message.trim() !== ''
      ? apiErr.message
      : fallbackMessage;

  // khi phiên bản workflow đã đóng, backend trả ID phiên bản thay thế trong details (field = 'targetVersionId').
  const targetVersionDetail = Array.isArray(apiErr?.details)
    ? apiErr.details.find((d) => d.field === 'targetVersionId' && d.reason)?.reason
    : undefined;

  // ưu tiên kiểm tra WORKFLOW_VERSION_CLOSED trước các mã HTTP chung (như 409/422).
  if (code === 'WORKFLOW_VERSION_CLOSED') {
    return {
      kind: 'VERSION_CLOSED',
      status,
      code,
      message,
      canRetryWithSameKey: false,
      targetVersionId: targetVersionDetail,
    };
  }

  // đây là nhóm lỗi duy nhất đặt canRetryWithSameKey = true để tránh tạo trùng dữ liệu khi mạng chập chờn.
  if (
    status === 0 ||
    status === 408 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    RETRYABLE_CODES.has(code)
  ) {
    return {
      kind: 'TIMEOUT_OR_NETWORK',
      status,
      code,
      message,
      canRetryWithSameKey: true,
    };
  }

  if (status === 409 || CONFLICT_CODES.has(code)) {
    return {
      kind: 'CONFLICT_409',
      status,
      code,
      message,
      canRetryWithSameKey: false,
    };
  }

  if (status === 422 || code === 'FORM_INVALID' || code === 'WORKFLOW_VALIDATION_FAILED') {
    return {
      kind: 'VALIDATION_422',
      status,
      code,
      message,
      canRetryWithSameKey: false,
    };
  }

  if (status === 400 || code === 'BAD_REQUEST') {
    return {
      kind: 'BAD_REQUEST_400',
      status,
      code,
      message,
      canRetryWithSameKey: false,
    };
  }

  return {
    kind: 'OTHER',
    status,
    code,
    message,
    canRetryWithSameKey: false,
  };
}

/**
 * Mô tả một trường trong bản nháp cũ không còn tương thích khi chuyển sang phiên bản workflow mới.
 */
export interface IncompatibleMigrationField {
  key: string;       // Mã định danh của trường (vd: 'department')
  label: string;     // Nhãn hiển thị của trường trên giao diện (vd: 'Phòng ban')
  oldValue: unknown; // Giá trị người dùng đã nhập ở phiên bản cũ
  reason: string;    // Lý do không tương thích (bị xóa, đổi kiểu, vượt giới hạn...)
}

/**
 * Kết quả phân tích khi chuyển đổi bản nháp từ phiên bản workflow cũ sang phiên bản mới.
 */
export interface DraftVersionMigrationAnalysis {
  compatibleValues: Record<string, unknown>;          // Các cặp key: value còn hợp lệ và được giữ lại sang bản mới
  incompatibleFields: IncompatibleMigrationField[];   // Danh sách trường bị xóa hoặc không tương thích cần cảnh báo người dùng
  addedRequiredFields: FormFieldSchema[];             // Danh sách trường bắt buộc mới xuất hiện ở phiên bản mới cần điền thêm
}

/**
 * Kiểm tra xem giá trị của 1 trường trong bản nháp cũ có tương thích với cấu hình
 * của trường đó ở phiên bản workflow mới hay không (kiểu dữ liệu, options, maxLength, min/max, số nguyên).
 */
function isValueCompatibleWithTargetField(
  oldField: FormFieldSchema | undefined,
  targetField: FormFieldSchema,
  value: unknown
): { compatible: boolean; reason?: string } {
  if (oldField && oldField.type !== targetField.type) {
    return {
      compatible: false,
      reason: `Đổi kiểu dữ liệu từ ${oldField.type} sang ${targetField.type}`,
    };
  }

  // giá trị rỗng luôn coi là tương thích vì chưa có dữ liệu cũ nào bị sai lệch.
  if (value === undefined || value === null || value === '') {
    return { compatible: true };
  }

  switch (targetField.type) {
    case 'select': {
      const allowed = new Set((targetField.options ?? []).map((o) => o.value));
      if (!allowed.has(String(value))) {
        return { compatible: false, reason: 'Giá trị đã chọn không còn trong danh sách mới' };
      }
      return { compatible: true };
    }
    case 'text': {
      const str = String(value);
      if (targetField.maxLength !== undefined && str.length > targetField.maxLength) {
        return {
          compatible: false,
          reason: `Vượt độ dài tối đa mới (${targetField.maxLength} ký tự)`,
        };
      }
      return { compatible: true };
    }
    case 'number': {
      const num = Number(value);
      if (!Number.isFinite(num)) return { compatible: false, reason: 'Không phải số hợp lệ' };
      if (targetField.integer && !Number.isInteger(num)) {
        return { compatible: false, reason: 'Yêu cầu số nguyên ở phiên bản mới' };
      }
      if (targetField.min !== undefined && num < targetField.min) {
        return { compatible: false, reason: `Nhỏ hơn tối thiểu mới (${targetField.min})` };
      }
      if (targetField.max !== undefined && num > targetField.max) {
        return { compatible: false, reason: `Lớn hơn tối đa mới (${targetField.max})` };
      }
      return { compatible: true };
    }
    default:
      // các kiểu trường khác mặc định tương thích nếu không đổi type.
      return { compatible: true };
  }
}

/**
 * Phân tích khả năng chuyển đổi dữ liệu bản nháp từ phiên bản workflow cũ sang phiên bản mới.
 * Trả về các giá trị giữ lại được, các trường bị xóa/không tương thích (để cảnh báo rõ thay vì âm thầm bỏ qua),
 * và danh sách các trường bắt buộc mới được thêm vào.
 */
export function analyzeDraftVersionMigration(
  currentSchema: FormSchema | null | undefined,
  targetSchema: FormSchema | null | undefined,
  currentValues: Record<string, unknown> | null | undefined
): DraftVersionMigrationAnalysis {
  const sourceValues = currentValues ?? {};
  const oldFieldMap = new Map((currentSchema?.fields ?? []).map((f) => [f.key, f]));
  const targetFieldMap = new Map((targetSchema?.fields ?? []).map((f) => [f.key, f]));

  const compatibleValues: Record<string, unknown> = {};
  const incompatibleFields: IncompatibleMigrationField[] = [];
  const addedRequiredFields: FormFieldSchema[] = [];

  for (const [key, val] of Object.entries(sourceValues)) {
    // chỉ cảnh báo không tương thích nếu người dùng thực sự đã nhập dữ liệu vào trường này.
    const hasMeaningfulValue = val !== undefined && val !== null && val !== '';
    const targetField = targetFieldMap.get(key);
    const oldField = oldFieldMap.get(key);

    if (!targetField) {
      if (hasMeaningfulValue) {
        incompatibleFields.push({
          key,
          label: oldField?.label || key,
          oldValue: val,
          reason: 'Trường này không còn tồn tại trong phiên bản mới',
        });
      }
      continue;
    }

    const check = isValueCompatibleWithTargetField(oldField, targetField, val);
    if (check.compatible) {
      compatibleValues[key] = val;
    } else if (hasMeaningfulValue) {
      incompatibleFields.push({
        key,
        label: targetField.label,
        oldValue: val,
        reason: check.reason || 'Giá trị không tương thích với cấu hình mới',
      });
    }
  }

  for (const targetField of targetSchema?.fields ?? []) {
    if (!oldFieldMap.has(targetField.key) && targetField.required) {
      addedRequiredFields.push(targetField);
    }
  }

  return { compatibleValues, incompatibleFields, addedRequiredFields };
}

import { ApiError } from '@/shared/api/client';
import { FormFieldSchema, FormSchema } from '@/shared/types/workflow';

export type RequestErrorKind =
  | 'TIMEOUT_OR_NETWORK'
  | 'VERSION_CLOSED'
  | 'CONFLICT_409'
  | 'VALIDATION_422'
  | 'BAD_REQUEST_400'
  | 'OTHER';

export interface ClassifiedRequestError {
  kind: RequestErrorKind;
  status?: number;
  code: string;
  message: string;
  canRetryWithSameKey: boolean;
  targetVersionId?: string;
}

const CONFLICT_CODES = new Set([
  'CONCURRENCY_CONFLICT',
  'TASK_STALE',
  'REVISION_STALE',
  'REQUEST_STATE_CONFLICT',
  'IDEMPOTENCY_KEY_REUSED',
]);

const RETRYABLE_CODES = new Set(['REQUEST_TIMEOUT', 'NETWORK_ERROR', 'SERVICE_UNAVAILABLE']);

/**
 * Compute a deterministic canonical signature for an API command payload so
 * identical retries reuse the same Idempotency-Key while modified payloads rotate.
 */
export function canonicalJsonSignature(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonSignature(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${canonicalJsonSignature(obj[k])}`)
    .join(',')}}`;
}

/**
 * Manages per-command Idempotency-Key UUIDs:
 * - Same (command, payloadSignature) keeps the same UUID across timeouts / transient retries.
 * - Different payloadSignature or post-success clear rotates to a new UUID.
 */
export class CommandKeyManager {
  private entries = new Map<string, { signature: string; key: string }>();

  getOrCreateKey(commandScope: string, payloadSignature: string): string {
    const existing = this.entries.get(commandScope);
    if (existing && existing.signature === payloadSignature) {
      return existing.key;
    }
    const nextKey = crypto.randomUUID();
    this.entries.set(commandScope, { signature: payloadSignature, key: nextKey });
    return nextKey;
  }

  rotateKey(commandScope: string, payloadSignature: string): string {
    const nextKey = crypto.randomUUID();
    this.entries.set(commandScope, { signature: payloadSignature, key: nextKey });
    return nextKey;
  }

  clear(commandScope?: string): void {
    if (!commandScope) {
      this.entries.clear();
      return;
    }
    this.entries.delete(commandScope);
  }
}

export function classifyRequestApiError(error: unknown, fallbackMessage: string): ClassifiedRequestError {
  const apiErr = error as Partial<ApiError> | undefined;
  const status = typeof apiErr?.status === 'number' ? apiErr.status : undefined;
  const code = typeof apiErr?.code === 'string' ? apiErr.code : 'UNKNOWN_ERROR';
  const message =
    typeof apiErr?.message === 'string' && apiErr.message.trim() !== ''
      ? apiErr.message
      : fallbackMessage;

  const targetVersionDetail = Array.isArray(apiErr?.details)
    ? apiErr.details.find((d) => d.field === 'targetVersionId' && d.reason)?.reason
    : undefined;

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

export interface IncompatibleMigrationField {
  key: string;
  label: string;
  oldValue: unknown;
  reason: string;
}

export interface DraftVersionMigrationAnalysis {
  compatibleValues: Record<string, unknown>;
  incompatibleFields: IncompatibleMigrationField[];
  addedRequiredFields: FormFieldSchema[];
}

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
      return { compatible: true };
  }
}

/**
 * Inspect how an existing draft's values map onto a target workflow version's schema so
 * incompatible or removed fields are surfaced explicitly rather than silently dropped.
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

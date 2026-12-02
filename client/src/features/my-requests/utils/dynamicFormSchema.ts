import { z } from 'zod';
import { FormFieldSchema, FormSchema } from '@/shared/types/workflow';
import { ApiErrorDetail } from '@/shared/api/types';
import { formatVND } from '@/shared/utils/formatters';

/**
 * Compare a non-negative integer digit string against a numeric bound without
 * coercing the digit string through IEEE-754 Number.
 */
export function comparePositiveIntToBound(digits: string, bound: number): number {
  const normA = digits.replace(/^0+/, '') || '0';
  if (!Number.isFinite(bound)) {
    return bound < 0 ? 1 : -1;
  }
  if (bound < 0) {
    return 1;
  }

  const boundStr = bound.toLocaleString('en-US', {
    useGrouping: false,
    maximumFractionDigits: 20,
  });
  const [rawIntB, rawFracB = ''] = boundStr.split('.');
  const intB = (rawIntB || '0').replace(/^0+/, '') || '0';
  const fracB = rawFracB.replace(/0+$/, '');

  if (normA.length !== intB.length) {
    return normA.length < intB.length ? -1 : 1;
  }
  if (normA !== intB) {
    return normA < intB ? -1 : 1;
  }
  return fracB.length > 0 ? -1 : 0;
}

/**
 * Validate YYYY-MM-DD and ensure it represents a real calendar date (matching java.time.LocalDate).
 */
export function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;

  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * Validate HTTPS URL with host and without userinfo (matching backend WorkflowValidator.validUrl).
 */
export function isValidHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === 'https:' &&
      Boolean(parsed.hostname) &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

function buildFieldZodSchema(field: FormFieldSchema, requireFields: boolean): z.ZodTypeAny {
  const isRequired = requireFields && Boolean(field.required);

  switch (field.type) {
    case 'text':
      return z.preprocess(
        (v) => (v === null || v === undefined ? '' : v),
        z.string({ invalid_type_error: `${field.label} phải là chuỗi ký tự` }).superRefine((val, ctx) => {
          if (isRequired && val.trim().length === 0) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `Vui lòng nhập ${field.label}`,
            });
            return;
          }
          if (val.length > 0 && field.maxLength !== undefined && val.length > field.maxLength) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `${field.label} không được vượt quá ${field.maxLength} ký tự`,
            });
          }
        })
      );

    case 'number':
      return z.preprocess(
        (v) => {
          if (v === null || v === undefined) return '';
          if (typeof v === 'number') return Number.isFinite(v) ? String(v) : String(v);
          return v;
        },
        z.string({ invalid_type_error: `${field.label} phải là số hợp lệ` }).superRefine((val, ctx) => {
          const trimmed = val.trim();
          if (trimmed === '') {
            if (isRequired) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Vui lòng nhập ${field.label}`,
              });
            }
            return;
          }
          if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `${field.label} phải là số hợp lệ`,
            });
            return;
          }
          const num = Number(trimmed);
          if (!Number.isFinite(num)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `${field.label} vượt quá giới hạn số hợp lệ`,
            });
            return;
          }
          if (field.integer && !Number.isInteger(num)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `${field.label} phải là số nguyên`,
            });
            return;
          }
          if (field.min !== undefined && num < field.min) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `${field.label} phải lớn hơn hoặc bằng ${field.min}`,
            });
          }
          if (field.max !== undefined && num > field.max) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `${field.label} phải nhỏ hơn hoặc bằng ${field.max}`,
            });
          }
        })
      );

    case 'vnd':
      return z.preprocess(
        (v) => (v === null || v === undefined ? '' : v),
        z
          .string({ invalid_type_error: `${field.label} phải là chuỗi chữ số nguyên dương` })
          .superRefine((val, ctx) => {
            if (val === '') {
              if (isRequired) {
                ctx.addIssue({
                  code: z.ZodIssueCode.custom,
                  message: `Vui lòng nhập ${field.label}`,
                });
              }
              return;
            }
            if (!/^[0-9]+$/.test(val)) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `${field.label} chỉ chấp nhận chuỗi chữ số nguyên dương`,
              });
              return;
            }
            if (BigInt(val) <= 0n) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `${field.label} phải lớn hơn 0`,
              });
              return;
            }
            if (field.min !== undefined && comparePositiveIntToBound(val, field.min) < 0) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `${field.label} tối thiểu là ${formatVND(field.min)}`,
              });
            }
            if (field.max !== undefined && comparePositiveIntToBound(val, field.max) > 0) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `${field.label} tối đa là ${formatVND(field.max)}`,
              });
            }
          })
      );

    case 'date':
      return z.preprocess(
        (v) => (v === null || v === undefined ? '' : v),
        z.string({ invalid_type_error: `${field.label} phải là chuỗi ngày hợp lệ` }).superRefine((val, ctx) => {
          if (val === '') {
            if (isRequired) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Vui lòng chọn ${field.label}`,
              });
            }
            return;
          }
          if (!isValidIsoDate(val)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `${field.label} phải là ngày hợp lệ (YYYY-MM-DD)`,
            });
          }
        })
      );

    case 'select': {
      const allowedValues = new Set((field.options ?? []).map((opt) => opt.value));
      return z.preprocess(
        (v) => (v === null || v === undefined ? '' : v),
        z.string({ invalid_type_error: `${field.label} phải là giá trị hợp lệ` }).superRefine((val, ctx) => {
          if (val === '') {
            if (isRequired) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Vui lòng chọn ${field.label}`,
              });
            }
            return;
          }
          if (!allowedValues.has(val)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `Giá trị ${field.label} không thuộc danh sách cho phép`,
            });
          }
        })
      );
    }

    case 'bool':
      return z.preprocess(
        (v) => (v === '' || v === null ? undefined : v),
        z
          .union([
            z.boolean({ invalid_type_error: `${field.label} phải là giá trị đúng/sai` }),
            z.undefined(),
          ])
          .superRefine((val, ctx) => {
            if (val === undefined && isRequired) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Vui lòng chọn ${field.label}`,
              });
            }
          })
      );

    case 'url':
      return z.preprocess(
        (v) => (v === null || v === undefined ? '' : v),
        z.string({ invalid_type_error: `${field.label} phải là chuỗi URL` }).superRefine((val, ctx) => {
          const trimmed = val.trim();
          if (trimmed === '') {
            if (isRequired) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Vui lòng nhập ${field.label}`,
              });
            }
            return;
          }
          if (!isValidHttpsUrl(trimmed)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `${field.label} phải là URL https:// hợp lệ và không chứa thông tin đăng nhập`,
            });
          }
        })
      );

    default:
      return z.unknown();
  }
}

export function buildFormZodSchema(
  schema: FormSchema | null | undefined,
  options: { requireFields?: boolean } = {}
): z.ZodObject<Record<string, z.ZodTypeAny>> {
  const requireFields = options.requireFields ?? true;
  const shape: Record<string, z.ZodTypeAny> = {};

  for (const field of schema?.fields ?? []) {
    shape[field.key] = buildFieldZodSchema(field, requireFields);
  }

  return z.object(shape);
}

/**
 * Normalize persisted formData / workingCopyData into RHF defaultValues keyed strictly by pinned schema.
 */
export function buildInitialFormValues(
  schema: FormSchema | null | undefined,
  sourceData?: Record<string, unknown> | null
): Record<string, unknown> {
  const defaults: Record<string, unknown> = {};
  const data = sourceData ?? {};

  for (const field of schema?.fields ?? []) {
    const raw = data[field.key];
    switch (field.type) {
      case 'bool':
        defaults[field.key] = typeof raw === 'boolean' ? raw : undefined;
        break;
      case 'number':
        if (typeof raw === 'number' && Number.isFinite(raw)) {
          defaults[field.key] = String(raw);
        } else if (typeof raw === 'string') {
          defaults[field.key] = raw;
        } else {
          defaults[field.key] = '';
        }
        break;
      case 'vnd':
        defaults[field.key] = typeof raw === 'string' ? raw : '';
        break;
      case 'text':
      case 'date':
      case 'select':
      case 'url':
      default:
        defaults[field.key] = typeof raw === 'string' ? raw : raw != null ? String(raw) : '';
        break;
    }
  }

  return defaults;
}

/**
 * Convert validated RHF values into the API payload format expected by RequestService & WorkflowValidator.
 * - Drops empty/unset fields and any keys not in the pinned schema.
 * - Preserves `vnd` strictly as a digit string (no Number conversion).
 * - Converts `number` to finite JSON number.
 * - Preserves `bool` false explicitly.
 */
export function serializeFormDataForApi(
  schema: FormSchema | null | undefined,
  values: Record<string, unknown>
): Record<string, unknown> {
  const payload: Record<string, unknown> = {};

  for (const field of schema?.fields ?? []) {
    const raw = values[field.key];
    switch (field.type) {
      case 'number': {
        if (typeof raw === 'number' && Number.isFinite(raw)) {
          payload[field.key] = raw;
        } else if (typeof raw === 'string') {
          const trimmed = raw.trim();
          if (trimmed !== '') {
            const parsed = Number(trimmed);
            if (Number.isFinite(parsed)) {
              payload[field.key] = parsed;
            }
          }
        }
        break;
      }
      case 'vnd': {
        if (typeof raw === 'string' && raw !== '') {
          payload[field.key] = raw;
        }
        break;
      }
      case 'bool': {
        if (typeof raw === 'boolean') {
          payload[field.key] = raw;
        }
        break;
      }
      case 'url': {
        if (typeof raw === 'string') {
          const trimmed = raw.trim();
          if (trimmed !== '') {
            payload[field.key] = trimmed;
          }
        }
        break;
      }
      case 'text':
      case 'date':
      case 'select':
      default: {
        if (typeof raw === 'string' && raw !== '') {
          payload[field.key] = raw;
        }
        break;
      }
    }
  }

  return payload;
}

/**
 * Map backend validation `details` (e.g. `{ field: "formData.amount", reason: "..." }`)
 * onto RHF field keys so the API remains the authoritative source of validation.
 */
export function extractFieldErrorsFromApiError(
  error: unknown,
  schema: FormSchema | null | undefined
): { fieldErrors: Record<string, string>; generalErrors: string[] } {
  const fieldErrors: Record<string, string> = {};
  const generalErrors: string[] = [];
  const knownKeys = new Set((schema?.fields ?? []).map((f) => f.key));

  const details = (error as { details?: ApiErrorDetail[] } | null | undefined)?.details;
  if (!Array.isArray(details)) {
    return { fieldErrors, generalErrors };
  }

  for (const detail of details) {
    const rawField = detail.field?.trim() ?? '';
    const reason = detail.reason?.trim() || 'Giá trị không hợp lệ theo quy định máy chủ';
    const key = rawField.startsWith('formData.') ? rawField.slice('formData.'.length) : rawField;

    if (key && knownKeys.has(key)) {
      fieldErrors[key] = reason;
    } else if (rawField) {
      generalErrors.push(`${rawField}: ${reason}`);
    } else {
      generalErrors.push(reason);
    }
  }

  return { fieldErrors, generalErrors };
}

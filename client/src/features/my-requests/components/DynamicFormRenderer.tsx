import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from 'react';
import { Controller, Resolver, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ExternalLink, Link2, Minus, Plus, ShieldCheck, Zap } from 'lucide-react';
import { FormFieldSchema, FormSchema } from '@/shared/types/workflow';
import { formatIsoDate, formatVND } from '@/shared/utils/formatters';
import { cn } from '@/shared/utils/cn';
import {
  buildFormZodSchema,
  buildInitialFormValues,
  isValidHttpsUrl,
  serializeFormDataForApi,
} from '../utils/dynamicFormSchema';

export type DynamicFormValidationMode = 'draft' | 'submit';

export interface DynamicFormHandle {
  validateAndGetData: (mode: DynamicFormValidationMode) => Promise<Record<string, unknown> | null>;
  setFieldErrors: (errors: Record<string, string>) => void;
  clearAllErrors: () => void;
  isDirty: () => boolean;
  resetValues: (values?: Record<string, unknown> | null) => void;
  getCurrentValues: () => Record<string, unknown>;
  applyValuesAsDirty: (values: Record<string, unknown>) => void;
}

interface DynamicFormRendererProps {
  schema: FormSchema | null | undefined;
  values?: Record<string, unknown> | null;
  readOnly?: boolean;
  compact?: boolean;
  resetKey?: string;
  onSubmit?: (data: Record<string, unknown>) => void;
  onValuesChange?: (values: Record<string, unknown>) => void;
}

function formatNumberHelper(field: FormFieldSchema): string | undefined {
  const hints: string[] = [];
  if (field.integer) hints.push('Số nguyên');
  if (field.min !== undefined) hints.push(`Tối thiểu: ${field.min}`);
  if (field.max !== undefined) hints.push(`Tối đa: ${field.max}`);
  return hints.length > 0 ? hints.join(' · ') : undefined;
}

function formatVndHelper(field: FormFieldSchema, val: unknown): string {
  if (typeof val === 'string' && /^[0-9]+$/.test(val) && BigInt(val) > 0n) {
    return `Quy đổi: ${formatVND(val)}`;
  }
  const constraints: string[] = [];
  if (field.min !== undefined) constraints.push(`tối thiểu ${formatVND(field.min)}`);
  if (field.max !== undefined) constraints.push(`tối đa ${formatVND(field.max)}`);
  const suffix = constraints.length > 0 ? ` (${constraints.join(', ')})` : '';
  return `Nhập số tiền nguyên dương (không dấu chấm/phẩy)${suffix}`;
}

function getInputClassName(hasError: boolean, extra?: string, compact = false) {
  return cn(
    'w-full border text-sm text-slate-900 dark:text-slate-100 bg-white/95 dark:bg-slate-900/90 inset-recessed transition-all',
    compact ? 'px-3 py-1.5 rounded-xl' : 'px-3.5 py-2.5 rounded-xl',
    'placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-4',
    hasError
      ? 'border-rose-300 dark:border-rose-500/70 focus:ring-rose-500/20 focus:border-rose-500'
      : 'border-slate-300/90 dark:border-slate-700 focus:ring-indigo-500/15 focus:border-indigo-500',
    extra
  );
}

const AffectsApprovalBadge: React.FC<{
  affectsApproval?: boolean;
  compact?: boolean;
}> = ({ affectsApproval, compact = false }) => {
  const impacts = affectsApproval !== false;
  return impacts ? (
    <span
      data-affects-approval="true"
      title="Thay đổi trường này khi bổ sung sẽ yêu cầu duyệt lại từ bước đầu (SRS 2.0)"
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full font-medium bg-indigo-50 text-indigo-700 border border-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/70 whitespace-nowrap',
        compact ? 'px-1.5 py-0.5 text-[10px] leading-none' : 'px-2 py-0.5 text-[11px] leading-tight'
      )}
    >
      <Zap className="w-2.5 h-2.5 shrink-0" />
      Ảnh hưởng phê duyệt
    </span>
  ) : (
    <span
      data-affects-approval="false"
      title="Chỉ sửa trường này khi bổ sung sẽ kế thừa bước đã duyệt và tiếp tục tại bước trả (SRS 2.0)"
      className={cn(
        'inline-flex items-center rounded-full font-medium bg-slate-100 text-slate-600 border border-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 whitespace-nowrap',
        compact ? 'px-1.5 py-0.5 text-[10px] leading-none' : 'px-2 py-0.5 text-[11px] leading-tight'
      )}
    >
      Không ảnh hưởng duyệt
    </span>
  );
};

const FieldHeader: React.FC<{
  field: FormFieldSchema;
  htmlFor?: string;
  compact?: boolean;
  rightExtra?: React.ReactNode;
}> = ({ field, htmlFor, compact = false, rightExtra }) => {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-1.5', compact ? 'mb-1' : 'mb-1.5')}>
      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
        <label htmlFor={htmlFor} className={cn('font-semibold text-slate-800 dark:text-slate-200', compact ? 'text-[13px]' : 'text-sm')}>
          {field.label}
          {field.type === 'vnd' ? ' (VNĐ)' : ''}
          {field.required && <span className="text-rose-500 ml-1">*</span>}
        </label>
        <AffectsApprovalBadge affectsApproval={field.affectsApproval} compact={compact} />
      </div>
      {rightExtra && <div className="flex items-center gap-2 text-[11px] text-slate-400">{rightExtra}</div>}
    </div>
  );
};

export const DynamicFormRenderer = forwardRef<DynamicFormHandle, DynamicFormRendererProps>(
  ({ schema, values, readOnly = false, compact = false, resetKey, onSubmit, onValuesChange }, ref) => {
    const validationModeRef = useRef<DynamicFormValidationMode>('submit');

    const draftZodSchema = useMemo(
      () => buildFormZodSchema(schema, { requireFields: false }),
      [schema]
    );
    const submitZodSchema = useMemo(
      () => buildFormZodSchema(schema, { requireFields: true }),
      [schema]
    );

    const resolver = useCallback<Resolver<Record<string, unknown>>>(
      (formValues, context, options) => {
        const activeSchema =
          validationModeRef.current === 'submit' ? submitZodSchema : draftZodSchema;
        return zodResolver(activeSchema)(formValues, context, options);
      },
      [draftZodSchema, submitZodSchema]
    );

    const initialValues = useMemo(
      () => buildInitialFormValues(schema, values),
      [schema, values]
    );

    const {
      control,
      handleSubmit,
      reset,
      setError,
      clearErrors,
      watch,
      getValues,
      formState,
    } = useForm<Record<string, unknown>>({
      defaultValues: initialValues,
      resolver,
      mode: 'onBlur',
      reValidateMode: 'onChange',
    });

    useEffect(() => {
      if (!onValuesChange) return;
      const subscription = watch((currentValues) => {
        onValuesChange(serializeFormDataForApi(schema, currentValues as Record<string, unknown>));
      });
      return () => subscription.unsubscribe();
    }, [watch, onValuesChange, schema]);

    const resetSignature = resetKey ?? JSON.stringify(initialValues);
    const lastResetSignatureRef = useRef<string>(resetSignature);

    useEffect(() => {
      if (lastResetSignatureRef.current !== resetSignature) {
        lastResetSignatureRef.current = resetSignature;
        reset(initialValues);
      }
    }, [resetSignature, initialValues, reset]);

    const validateAndGetData = useCallback(
      (mode: DynamicFormValidationMode): Promise<Record<string, unknown> | null> => {
        validationModeRef.current = mode;
        clearErrors();
        return new Promise((resolve) => {
          handleSubmit(
            (validValues) => {
              resolve(serializeFormDataForApi(schema, validValues));
            },
            () => {
              resolve(null);
            }
          )();
        });
      },
      [clearErrors, handleSubmit, schema]
    );

    useImperativeHandle(
      ref,
      () => ({
        validateAndGetData,
        setFieldErrors: (fieldErrors: Record<string, string>) => {
          for (const [key, message] of Object.entries(fieldErrors)) {
            setError(key, { type: 'server', message });
          }
        },
        clearAllErrors: () => clearErrors(),
        isDirty: () => formState.isDirty,
        resetValues: (nextValues?: Record<string, unknown> | null) => {
          const normalized = buildInitialFormValues(schema, nextValues ?? values);
          reset(normalized);
        },
        getCurrentValues: () => serializeFormDataForApi(schema, getValues()),
        applyValuesAsDirty: (nextValues: Record<string, unknown>) => {
          const normalized = buildInitialFormValues(schema, nextValues);
          reset(normalized, { keepDefaultValues: true });
        },
      }),
      [clearErrors, formState.isDirty, getValues, reset, schema, setError, validateAndGetData, values]
    );

    const fields = schema?.fields ?? [];
    if (fields.length === 0) {
      return (
        <p className="text-sm text-slate-500 italic">
          Quy trình không có biểu mẫu nhập liệu.
        </p>
      );
    }

    const renderReadOnlyField = (field: FormFieldSchema) => {
      const raw = (values ?? {})[field.key];
      let displayNode: React.ReactNode = <span className="text-slate-400">—</span>;

      switch (field.type) {
        case 'bool':
          if (raw === true || raw === false) {
            displayNode = (
              <span
                className={cn(
                  'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold',
                  raw ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-700'
                )}
              >
                {raw ? 'Có' : 'Không'}
              </span>
            );
          }
          break;
        case 'vnd':
          if (raw !== undefined && raw !== null && raw !== '') {
            displayNode = (
              <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                {formatVND(String(raw))}
              </span>
            );
          }
          break;
        case 'number':
          if (raw !== undefined && raw !== null && raw !== '') {
            displayNode = <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{String(raw)}</span>;
          }
          break;
        case 'date':
          if (typeof raw === 'string' && raw) {
            displayNode = <span>{formatIsoDate(raw)}</span>;
          }
          break;
        case 'select': {
          if (typeof raw === 'string' && raw !== '') {
            const matchedOption = field.options?.find((opt) => opt.value === raw);
            displayNode = (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-medium">
                {matchedOption ? matchedOption.label : raw}
              </span>
            );
          }
          break;
        }
        case 'url':
          if (typeof raw === 'string' && raw.trim() !== '') {
            const trimmed = raw.trim();
            displayNode = isValidHttpsUrl(trimmed) ? (
              <a
                href={trimmed}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-indigo-700 dark:text-indigo-300 hover:text-indigo-900 dark:hover:text-indigo-200 underline break-all"
              >
                <span>{trimmed}</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
            ) : (
              <span className="break-all text-slate-900 dark:text-slate-100">{trimmed}</span>
            );
          }
          break;
        case 'text':
        default:
          if (raw !== undefined && raw !== null && raw !== '') {
            displayNode = <span className="whitespace-pre-wrap break-words">{String(raw)}</span>;
          }
          break;
      }

      return (
        <div
          key={field.key}
          data-field-key={field.key}
          data-field-type={field.type}
          className="py-3 border-b border-slate-100 dark:border-slate-800 last:border-b-0 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
              {field.label}
            </span>
            <AffectsApprovalBadge affectsApproval={field.affectsApproval} compact />
          </div>
          <div className="text-sm font-medium text-slate-900 dark:text-slate-100 sm:text-right">{displayNode}</div>
        </div>
      );
    };

    if (readOnly) {
      return <div className="divide-y divide-slate-100 dark:divide-slate-800">{fields.map(renderReadOnlyField)}</div>;
    }

    const handleFormSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!onSubmit) return;
      const data = await validateAndGetData('submit');
      if (data) {
        onSubmit(data);
      }
    };

    const renderEditableField = (field: FormFieldSchema) => {
      const inputId = `field-${field.key}`;

      return (
        <div key={field.key} data-field-key={field.key} data-field-type={field.type}>
          <Controller
            name={field.key}
            control={control}
            render={({ field: rhfField, fieldState }) => {
                  const errorMsg = fieldState.error?.message;
                  const val = rhfField.value;

                  switch (field.type) {
                    case 'select':
                      return (
                        <div>
                          <FieldHeader field={field} htmlFor={inputId} compact={compact} />
                          <select
                            id={inputId}
                            name={rhfField.name}
                            ref={rhfField.ref}
                            value={typeof val === 'string' ? val : ''}
                            onChange={(e) => rhfField.onChange(e.target.value)}
                            onBlur={rhfField.onBlur}
                            className={getInputClassName(Boolean(errorMsg), undefined, compact)}
                          >
                            <option value="">-- Chọn giá trị --</option>
                            {(field.options ?? []).map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          {errorMsg && <p className="mt-1.5 text-xs font-medium text-rose-600">{errorMsg}</p>}
                        </div>
                      );

                    case 'bool':
                      return (
                        <div>
                          <FieldHeader field={field} htmlFor={inputId} compact={compact} />
                          <select
                            id={inputId}
                            name={rhfField.name}
                            ref={rhfField.ref}
                            value={val === true ? 'true' : val === false ? 'false' : ''}
                            onChange={(e) =>
                              rhfField.onChange(
                                e.target.value === '' ? undefined : e.target.value === 'true'
                              )
                            }
                            onBlur={rhfField.onBlur}
                            className={getInputClassName(Boolean(errorMsg), undefined, compact)}
                          >
                            <option value="">-- Chọn giá trị --</option>
                            <option value="true">Có</option>
                            <option value="false">Không</option>
                          </select>
                          {errorMsg && <p className="mt-1.5 text-xs font-medium text-rose-600">{errorMsg}</p>}
                        </div>
                      );

                    case 'number': {
                      const strVal =
                        typeof val === 'string'
                          ? val
                          : typeof val === 'number' && Number.isFinite(val)
                            ? String(val)
                            : '';
                      const helper = formatNumberHelper(field);

                      const stepBy = (delta: number) => {
                        const current = Number(strVal.trim());
                        const base = Number.isFinite(current) && strVal.trim() !== '' ? current : (field.min ?? 0) - delta;
                        const next = base + delta;
                        if (field.min !== undefined && next < field.min) return;
                        if (field.max !== undefined && next > field.max) return;
                        rhfField.onChange(String(next));
                      };

                      return (
                        <div>
                          <FieldHeader field={field} htmlFor={inputId} compact={compact} />
                          <div className="relative flex items-center">
                            {field.integer && (
                              <button
                                type="button"
                                tabIndex={-1}
                                onClick={() => stepBy(-1)}
                                className={cn(
                                  'px-3 border border-r-0 border-slate-300/90 dark:border-slate-700 bg-slate-100/90 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors',
                                  compact ? 'py-1.5 rounded-l-xl' : 'py-2.5 rounded-l-xl'
                                )}
                                aria-label={`Giảm ${field.label}`}
                              >
                                <Minus className="w-4 h-4" />
                              </button>
                            )}
                            <input
                              id={inputId}
                              name={rhfField.name}
                              ref={rhfField.ref}
                              type="text"
                              inputMode={field.integer ? 'numeric' : 'decimal'}
                              value={strVal}
                              placeholder={field.integer ? 'Nhập số nguyên' : 'Nhập số'}
                              onChange={(e) => rhfField.onChange(e.target.value)}
                              onBlur={rhfField.onBlur}
                              className={getInputClassName(
                                Boolean(errorMsg),
                                field.integer ? 'rounded-none text-center font-mono' : 'font-mono',
                                compact
                              )}
                            />
                            {field.integer && (
                              <button
                                type="button"
                                tabIndex={-1}
                                onClick={() => stepBy(1)}
                                className={cn(
                                  'px-3 border border-l-0 border-slate-300/90 dark:border-slate-700 bg-slate-100/90 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors',
                                  compact ? 'py-1.5 rounded-r-xl' : 'py-2.5 rounded-r-xl'
                                )}
                                aria-label={`Tăng ${field.label}`}
                              >
                                <Plus className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                          {errorMsg ? (
                            <p className="mt-1 text-xs font-medium text-rose-600">{errorMsg}</p>
                          ) : (
                            !compact && helper && <p className="mt-1 text-xs text-slate-500">{helper}</p>
                          )}
                        </div>
                      );
                    }

                    case 'vnd': {
                      const strVal = typeof val === 'string' ? val : '';
                      const vndHelper = formatVndHelper(field, strVal);
                      const hasValidDigits = /^[0-9]+$/.test(strVal) && BigInt(strVal) > 0n;

                      return (
                        <div>
                          <FieldHeader field={field} htmlFor={inputId} compact={compact} />
                          <div className="relative">
                            <input
                              id={inputId}
                              name={rhfField.name}
                              ref={rhfField.ref}
                              type="text"
                              inputMode="numeric"
                              value={strVal}
                              placeholder="VD: 10000000"
                              onChange={(e) => {
                                const digitsOnly = e.target.value.replace(/\D/g, '');
                                rhfField.onChange(digitsOnly);
                              }}
                              onBlur={rhfField.onBlur}
                              className={getInputClassName(Boolean(errorMsg), 'pr-12 font-mono font-semibold', compact)}
                            />
                            <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-xs font-semibold text-slate-500">
                              VNĐ
                            </span>
                          </div>
                          {errorMsg ? (
                            <p className="mt-1 text-xs font-medium text-rose-600">{errorMsg}</p>
                          ) : (
                            (!compact || hasValidDigits) && (
                              <p
                                className={cn(
                                  'mt-1 text-xs',
                                  hasValidDigits ? 'text-blue-700 font-medium font-mono' : 'text-slate-500'
                                )}
                              >
                                {vndHelper}
                              </p>
                            )
                          )}
                        </div>
                      );
                    }

                    case 'date':
                      return (
                        <div>
                          <FieldHeader field={field} htmlFor={inputId} compact={compact} />
                          <input
                            id={inputId}
                            name={rhfField.name}
                            ref={rhfField.ref}
                            type="date"
                            value={typeof val === 'string' ? val : ''}
                            onChange={(e) => rhfField.onChange(e.target.value)}
                            onBlur={rhfField.onBlur}
                            className={getInputClassName(Boolean(errorMsg), undefined, compact)}
                          />
                          {errorMsg && <p className="mt-1 text-xs font-medium text-rose-600">{errorMsg}</p>}
                        </div>
                      );

                    case 'url': {
                      const strVal = typeof val === 'string' ? val : '';
                      const trimmed = strVal.trim();
                      const validHttps = trimmed !== '' && isValidHttpsUrl(trimmed);

                      return (
                        <div>
                          <FieldHeader
                            field={field}
                            htmlFor={inputId}
                            compact={compact}
                            rightExtra={
                              validHttps ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full font-medium">
                                  <ShieldCheck className="w-3 h-3" />
                                  HTTPS Hợp lệ
                                </span>
                              ) : undefined
                            }
                          />
                          <div className="flex items-center gap-2">
                            <div className="relative flex-1">
                              <Link2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <input
                                id={inputId}
                                name={rhfField.name}
                                ref={rhfField.ref}
                                type="url"
                                value={strVal}
                                placeholder="https://..."
                                onChange={(e) => rhfField.onChange(e.target.value)}
                                onBlur={rhfField.onBlur}
                                className={getInputClassName(Boolean(errorMsg), 'pl-10', compact)}
                              />
                            </div>
                            {validHttps && (
                              <a
                                href={trimmed}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={cn(
                                  'inline-flex items-center gap-1.5 px-3 border border-slate-200 bg-white text-xs font-medium text-blue-700 hover:bg-blue-50 transition-colors shrink-0',
                                  compact ? 'py-1.5 rounded-xl' : 'py-2.5 rounded-xl'
                                )}
                              >
                                <span>Mở link</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>
                          {errorMsg ? (
                            <p className="mt-1 text-xs font-medium text-rose-600">{errorMsg}</p>
                          ) : (
                            !compact && (
                              <p className="mt-1 text-xs text-slate-500">
                                Đường dẫn chứng từ ngoài (chỉ HTTPS, không chứa user:pass)
                              </p>
                            )
                          )}
                        </div>
                      );
                    }

                    case 'text':
                    default: {
                      const strVal = typeof val === 'string' ? val : '';
                      const isLongText = (field.maxLength ?? 0) >= 300;

                      return (
                        <div>
                          <FieldHeader
                            field={field}
                            htmlFor={inputId}
                            compact={compact}
                            rightExtra={
                              field.maxLength ? (
                                <span>
                                  {strVal.length} / {field.maxLength} ký tự
                                </span>
                              ) : undefined
                            }
                          />
                          {isLongText ? (
                            <textarea
                              id={inputId}
                              name={rhfField.name}
                              ref={rhfField.ref as React.Ref<HTMLTextAreaElement>}
                              rows={compact ? 2 : 3}
                              value={strVal}
                              maxLength={field.maxLength}
                              placeholder={`Nhập ${field.label.toLowerCase()}...`}
                              onChange={(e) => rhfField.onChange(e.target.value)}
                              onBlur={rhfField.onBlur}
                              className={getInputClassName(Boolean(errorMsg), 'resize-y', compact)}
                            />
                          ) : (
                            <input
                              id={inputId}
                              name={rhfField.name}
                              ref={rhfField.ref}
                              type="text"
                              value={strVal}
                              maxLength={field.maxLength}
                              placeholder={`Nhập ${field.label.toLowerCase()}...`}
                              onChange={(e) => rhfField.onChange(e.target.value)}
                              onBlur={rhfField.onBlur}
                              className={getInputClassName(Boolean(errorMsg), undefined, compact)}
                            />
                          )}
                          {errorMsg && <p className="mt-1 text-xs font-medium text-rose-600">{errorMsg}</p>}
                        </div>
                      );
                    }
                  }
                }}
              />
            </div>
          );
    };

    const isInlinePair = (a: FormFieldSchema, b?: FormFieldSchema) =>
      Boolean(
        b &&
          ((a.type === 'number' && b.type === 'vnd') ||
            (a.type === 'vnd' && b.type === 'number'))
      );

    const renderedRows: React.ReactNode[] = [];
    for (let i = 0; i < fields.length; i++) {
      const current = fields[i];
      const next = fields[i + 1];
      if (isInlinePair(current, next)) {
        renderedRows.push(
          <div
            key={`${current.key}+${next.key}`}
            data-field-row={`${current.key}+${next.key}`}
            className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start"
          >
            {renderEditableField(current)}
            {renderEditableField(next)}
          </div>
        );
        i++;
      } else {
        renderedRows.push(renderEditableField(current));
      }
    }

    return (
      <form onSubmit={handleFormSubmit} noValidate className={compact ? 'space-y-3' : 'space-y-5'}>
        {renderedRows}
      </form>
    );
  }
);

DynamicFormRenderer.displayName = 'DynamicFormRenderer';

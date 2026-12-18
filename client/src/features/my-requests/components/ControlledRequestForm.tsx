import React from 'react';
import { FormSchema, FormFieldSchema } from '@/shared/types/workflow';
import { Input } from '@/shared/ui/Input';
import { Select } from '@/shared/ui/Select';
import { formatVND } from '@/shared/utils/formatters';
import { ExternalLink } from 'lucide-react';
import { AttachmentField, type AttachmentContext } from './AttachmentField';

interface ControlledRequestFormProps {
  schema: FormSchema;
  values: Record<string, any>;
  onChange?: (key: string, value: any) => void;
  readOnly?: boolean;
  errors?: Record<string, string>;
  attachments?: AttachmentContext;
}

export const ControlledRequestForm: React.FC<ControlledRequestFormProps> = ({
  schema,
  values,
  onChange,
  readOnly = false,
  errors = {},
  attachments,
}) => {
  if (!schema?.fields || schema.fields.length === 0) {
    return <p className="text-sm text-slate-500 dark:text-slate-400 italic">Quy trình không có biểu mẫu nhập liệu.</p>;
  }

  const renderField = (field: FormFieldSchema) => {
    const val = values[field.key] ?? '';
    const error = errors[field.key];
    const fieldId = `field-${field.key}`;
    if (field.type === 'attachment') {
      return <div key={field.key}>
        <AttachmentField fieldKey={field.key} label={field.label} value={val} context={attachments}
          onChange={readOnly ? undefined : (files) => onChange?.(field.key, files)} />
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </div>;
    }

    if (readOnly) {
      let displayVal: React.ReactNode = val;
      if (field.type === 'bool' && typeof val === 'boolean') displayVal = val ? 'Có' : 'Không';
      if (field.type === 'vnd' && val !== '') displayVal = formatVND(val);
      if (field.type === 'select' && field.options?.length && val !== '') {
        const opt = field.options.find((o) => o.value === String(val));
        if (opt) displayVal = `${opt.label} (${opt.value})`;
      }
      if (field.type === 'url' && val) {
        displayVal = (
          <div className="space-y-1">
            <a
              href={String(val)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 underline hover:text-blue-800 dark:hover:text-blue-300 break-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
            >
              <span>{String(val)}</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </a>
            <p className="text-[11px] text-amber-700 dark:text-amber-300">
              Lưu ý: Liên kết ngoài — kiểm tra kỹ nguồn trước khi mở.
            </p>
          </div>
        );
      }
      return (
        <div key={field.key} className="py-2.5 border-b border-slate-200/80 dark:border-slate-700/70 last:border-b-0">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">{field.label}</span>
          <div className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100 break-words">
            {displayVal !== '' && displayVal !== null && displayVal !== undefined ? displayVal : '—'}
          </div>
        </div>
      );
    }

    switch (field.type) {
      case 'select':
        return (
          <Select
            key={field.key}
            id={fieldId}
            label={field.label}
            required={field.required}
            value={val}
            error={error}
            options={[
              { label: '-- Chọn giá trị --', value: '' },
              ...(field.options || []),
            ]}
            onChange={(e) => onChange?.(field.key, e.target.value)}
          />
        );
      case 'bool':
        return (
          <Select
            key={field.key}
            id={fieldId}
            label={field.label}
            required={field.required}
            value={typeof val === 'boolean' ? String(val) : ''}
            error={error}
            options={[
              { label: '-- Chọn giá trị --', value: '' },
              { label: 'Có', value: 'true' },
              { label: 'Không', value: 'false' },
            ]}
            onChange={(e) =>
              onChange?.(field.key, e.target.value === '' ? undefined : e.target.value === 'true')
            }
          />
        );
      case 'number':
        return (
          <Input
            key={field.key}
            id={fieldId}
            type="number"
            label={field.label}
            required={field.required}
            value={val}
            error={error}
            min={field.min}
            max={field.max}
            step={field.integer ? 1 : 'any'}
            onChange={(e) =>
              onChange?.(field.key, e.target.value === '' ? undefined : e.target.valueAsNumber)
            }
          />
        );
      case 'vnd':
        return (
          <div key={field.key}>
            <Input
              id={fieldId}
              type="text"
              inputMode="numeric"
              label={`${field.label} (VNĐ)`}
              required={field.required}
              value={val}
              error={error}
              placeholder="VD: 10000000"
              helperText={
                val ? `Quy đổi: ${formatVND(val)}` : 'Nhập số tiền nguyên dương (không dấu chấm/phẩy)'
              }
              onChange={(e) => {
                const numericOnly = e.target.value.replace(/\D/g, '');
                onChange?.(field.key, numericOnly);
              }}
            />
          </div>
        );
      case 'date':
        return (
          <Input
            key={field.key}
            id={fieldId}
            type="date"
            label={field.label}
            required={field.required}
            value={val}
            error={error}
            onChange={(e) => onChange?.(field.key, e.target.value)}
          />
        );
      case 'url':
        return (
          <Input
            key={field.key}
            id={fieldId}
            type="url"
            label={field.label}
            required={field.required}
            value={val}
            error={error}
            placeholder="https://..."
            helperText="Đường dẫn chứng từ ngoài (chỉ chấp nhận HTTPS, không chứa user:pass trong URL)"
            onChange={(e) => onChange?.(field.key, e.target.value)}
          />
        );
      case 'text':
      default:
        return (
          <Input
            key={field.key}
            id={fieldId}
            label={field.label}
            required={field.required}
            value={val}
            error={error}
            maxLength={field.maxLength}
            onChange={(e) => onChange?.(field.key, e.target.value)}
          />
        );
    }
  };

  return <div className="space-y-4">{schema.fields.map(renderField)}</div>;
};

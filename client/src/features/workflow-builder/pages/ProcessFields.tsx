import { useId } from 'react';
import { WORKFLOW_FIELD_TYPES, type FormFieldSchema, type FormSchema, type TransitionRuleCondition, type WorkflowFieldType } from '@/shared/types/workflow';
import { Button } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';

const fieldLabels: Record<WorkflowFieldType, string> = {
  text: 'Văn bản', number: 'Số', vnd: 'Tiền VND', date: 'Ngày',
  select: 'Danh sách lựa chọn', bool: 'Có / Không', url: 'Liên kết', attachment: 'Tệp đính kèm',
};
const control = 'mt-1 block w-full rounded border border-gray-300 p-2 text-sm';

export function FormSchemaEditor({ schema, onChange, classifyApproval = false }: {
  schema: FormSchema;
  onChange: (value: FormSchema) => void;
  classifyApproval?: boolean;
}) {
  const update = (index: number, patch: Partial<FormFieldSchema>) => onChange({
    ...schema, fields: schema.fields.map((field, row) => row === index ? { ...field, ...patch } : field),
  });
  return <div className="space-y-3">
    {schema.fields.length === 0 && <p className="text-sm text-gray-500">Chưa có trường dữ liệu.</p>}
    {schema.fields.map((field, index) => <fieldset key={index} aria-label={field.label || `Trường ${index + 1}`}
      className="grid gap-2 rounded-lg border p-3 sm:grid-cols-3">
      <Input label="Nhãn" value={field.label} onChange={(event) => update(index, { label: event.target.value })} />
      <Input label="Mã trường" value={field.key} onChange={(event) => update(index, { key: event.target.value })} />
      <label className="text-sm">Loại dữ liệu
        <select className={control} value={field.type} onChange={(event) => {
          const type = event.target.value as WorkflowFieldType;
          onChange({ ...schema, fields: schema.fields.map((item, row) => row === index
            ? { key: item.key, label: item.label, required: item.required, affectsApproval: item.affectsApproval, type } : item) });
        }}>
          {WORKFLOW_FIELD_TYPES.filter((type) => classifyApproval || type !== 'attachment')
            .map((type) => <option key={type} value={type}>{fieldLabels[type]}</option>)}
        </select>
      </label>
      {field.type === 'select' && <label className="text-sm sm:col-span-3">Lựa chọn, mỗi dòng một mục
        <textarea className={control} key={`${index}:options`}
          defaultValue={field.options?.map((option) => option.value === option.label
            ? option.label : `${option.value} | ${option.label}`).join('\n')}
          onChange={(event) => update(index, { options: event.target.value.split('\n').map((line) => line.trim())
            .filter(Boolean).map((line) => {
              const [value, ...label] = line.split('|');
              return { value: value.trim(), label: label.join('|').trim() || value.trim() };
            }) })} />
      </label>}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={!!field.required} onChange={(event) => update(index, { required: event.target.checked })} />
        Bắt buộc
      </label>
      {classifyApproval && <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={field.affectsApproval !== false}
          onChange={(event) => update(index, { affectsApproval: event.target.checked })} />
        Ảnh hưởng phê duyệt
      </label>}
      <Button size="sm" variant="outline" className="justify-self-start"
        onClick={() => onChange({ ...schema, fields: schema.fields.filter((_, row) => row !== index) })}>Xóa trường</Button>
    </fieldset>)}
    <Button size="sm" variant="outline" onClick={() => {
      let index = schema.fields.length + 1;
      while (schema.fields.some((field) => field.key === `field_${index}`)) index++;
      onChange({ ...schema, fields: [...schema.fields, { key: `field_${index}`, label: '', type: 'text' }] });
    }}>Thêm trường</Button>
  </div>;
}

const operators = { EQ: 'Bằng', NE: 'Khác', GT: 'Lớn hơn', GTE: 'Lớn hơn hoặc bằng', LT: 'Nhỏ hơn', LTE: 'Nhỏ hơn hoặc bằng' } as const;
type SimpleOperator = keyof typeof operators;

function defaultValue(field: FormFieldSchema): string | number | boolean {
  if (field.type === 'bool') return true;
  if (field.type === 'number') return 0;
  if (field.type === 'select') return field.options?.[0]?.value ?? '';
  return '';
}

type ConditionField = FormFieldSchema & { sourceStep?: string };
const conditionFieldKey = (field: ConditionField) => JSON.stringify([field.sourceStep, field.key]);

export function ConditionEditor({ fields: configuredFields, rule, onChange, onError }: {
  fields: ConditionField[];
  rule: TransitionRuleCondition | null | undefined;
  onChange: (value: TransitionRuleCondition | null) => void;
  onError: (message: string | null) => void;
}) {
  const controlId = useId();
  const fields = configuredFields.filter((item) => item.type !== 'attachment');
  const field = fields.find((item) => item.key === rule?.field && item.sourceStep === rule.sourceStep);
  const advanced = !!rule && (!field || !rule.op || rule.op === 'IN' || !!rule.all || !!rule.any);
  const chooseField = (picked: ConditionField) => onChange({
    field: picked.key, sourceStep: picked.sourceStep, op: 'EQ', value: defaultValue(picked),
  });
  const options = field && ['number', 'vnd', 'date'].includes(field.type)
    ? Object.keys(operators) as SimpleOperator[]
    : ['EQ', 'NE'] as const;
  return <div className="flex flex-wrap items-start gap-2">
    <label className="text-sm">Loại nhánh
      <select className={control} value={advanced ? 'advanced' : rule ? 'condition' : 'default'}
        onChange={(event) => {
          onError(null);
          if (event.target.value === 'default') onChange(null);
          else if (event.target.value === 'condition' && fields[0]) chooseField(fields[0]);
        }}>
        <option value="default">Mặc định</option>
        <option value="condition" disabled={!fields.length}>Có điều kiện</option>
        {advanced && <option value="advanced">Nâng cao</option>}
      </select>
    </label>
    {rule && field && !advanced && <>
      <label className="text-sm">Trường dữ liệu
        <select className={control} value={conditionFieldKey(field)}
          onChange={(event) => {
            const picked = fields.find((item) => conditionFieldKey(item) === event.target.value);
            if (picked) chooseField(picked);
          }}>
          {fields.map((item) => <option key={conditionFieldKey(item)} value={conditionFieldKey(item)}>
            {item.sourceStep && `${item.sourceStep} · `}{item.label || item.key}
          </option>)}
        </select>
      </label>
      <label className="text-sm">Toán tử
        <select className={control} value={rule.op} onChange={(event) => onChange({ ...rule, op: event.target.value as SimpleOperator })}>
          {options.map((op) => <option key={op} value={op}>{operators[op]}</option>)}
        </select>
      </label>
      <label htmlFor={controlId} className="text-sm">Giá trị
        {field.type === 'bool' || field.type === 'select' ? <select id={controlId} className={control}
          value={String(rule.value ?? '')}
          onChange={(event) => onChange({ ...rule, value: field.type === 'bool' ? event.target.value === 'true' : event.target.value })}>
          {field.type === 'bool' ? <><option value="true">Có</option><option value="false">Không</option></>
            : field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select> : <input id={controlId} className={control} value={String(rule.value ?? '')}
          type={field.type === 'date' ? 'date' : field.type === 'number' ? 'number' : 'text'}
          inputMode={field.type === 'vnd' ? 'numeric' : undefined}
          onChange={(event) => onChange({ ...rule, value: field.type === 'number' && event.target.value !== ''
            ? Number(event.target.value) : event.target.value })} />}
      </label>
    </>}
    {advanced && <textarea aria-label="Điều kiện nâng cao JSON" defaultValue={JSON.stringify(rule, null, 2)}
      className={control} onChange={(event) => {
        try { onChange(JSON.parse(event.target.value)); onError(null); }
        catch { onError('Điều kiện nâng cao cần là JSON hợp lệ.'); }
      }} />}
  </div>;
}

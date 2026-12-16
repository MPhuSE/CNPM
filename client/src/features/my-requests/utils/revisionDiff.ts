import { FormFieldSchema, FormSchema } from '@/shared/types/workflow';
import { formatVND } from '@/shared/utils/formatters';

export interface FieldDiffItem {
  key: string;
  label: string;
  type: FormFieldSchema['type'] | 'unknown';
  baseValue: unknown;
  workingValue: unknown;
  changed: boolean;
  affectsApproval: boolean;
  fieldSchema?: FormFieldSchema;
}

export interface AmendmentImpactAnalysis {
  diffs: FieldDiffItem[];
  changedItems: FieldDiffItem[];
  materialChanges: FieldDiffItem[];
  nonMaterialChanges: FieldDiffItem[];
  hasChanges: boolean;
  hasMaterialChanges: boolean;
  expectedDecision: 'RESTART' | 'CONTINUE';
  headline: string;
  reasonSummary: string;
  workflowImpact: string;
}

export function normalizeComparableValue(
  field: FormFieldSchema | undefined,
  value: unknown
): string | number | boolean | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  if (field?.type === 'vnd') {
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return null;
      return String(Math.trunc(value));
    }
    const digits = String(value).replace(/\D/g, '').replace(/^0+(?=\d)/, '');
    return digits === '' ? null : digits;
  }

  if (field?.type === 'number') {
    const num = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(num) ? num : String(value);
  }

  if (field?.type === 'bool') {
    if (typeof value === 'boolean') return value;
    if (value === 'true') return true;
    if (value === 'false') return false;
    return null;
  }

  if (field?.type === 'attachment' && Array.isArray(value) && value.length === 0) return null;

  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }

  return String(value);
}

export function formatFieldValueForDiff(
  field: FormFieldSchema | undefined,
  value: unknown
): string {
  if (value === null || value === undefined || value === '') {
    return '— (Trống)';
  }

  if (field?.type === 'vnd') {
    try {
      return formatVND(value as string | number);
    } catch {
      return String(value);
    }
  }

  if (field?.type === 'bool') {
    if (value === true || value === 'true') return 'Có';
    if (value === false || value === 'false') return 'Không';
  }

  if (field?.type === 'select' && field.options?.length) {
    const matched = field.options.find((opt) => opt.value === String(value));
    if (matched) return `${matched.label} (${matched.value})`;
  }

  return String(value);
}

export function computeFormDiff(
  schema: FormSchema | undefined,
  baseData: Record<string, any> | null | undefined,
  workingData: Record<string, any> | null | undefined,
  routingFields: string[] = []
): FieldDiffItem[] {
  const safeBase = baseData ?? {};
  const safeWorking = workingData ?? {};
  const schemaFields = schema?.fields ?? [];
  const fieldByKey = new Map<string, FormFieldSchema>(schemaFields.map((f) => [f.key, f]));

  const orderedKeys: string[] = schemaFields.map((f) => f.key);
  for (const key of Object.keys(safeBase)) {
    if (!fieldByKey.has(key) && !orderedKeys.includes(key)) orderedKeys.push(key);
  }
  for (const key of Object.keys(safeWorking)) {
    if (!fieldByKey.has(key) && !orderedKeys.includes(key)) orderedKeys.push(key);
  }

  return orderedKeys.map((key) => {
    const field = fieldByKey.get(key);
    const baseValue = safeBase[key];
    const workingValue = safeWorking[key];
    const normBase = normalizeComparableValue(field, baseValue);
    const normWorking = normalizeComparableValue(field, workingValue);
    const changed = normBase !== normWorking;

    const affectsApproval = field?.affectsApproval !== false || routingFields.includes(key);

    return {
      key,
      label: field?.label || key,
      type: field?.type || 'unknown',
      baseValue,
      workingValue,
      changed,
      affectsApproval,
      fieldSchema: field,
    };
  });
}

export function analyzeAmendmentImpact(
  diffs: FieldDiffItem[],
  currentStepName?: string | null
): AmendmentImpactAnalysis {
  const changedItems = diffs.filter((d) => d.changed);
  const materialChanges = changedItems.filter((d) => d.affectsApproval);
  const nonMaterialChanges = changedItems.filter((d) => !d.affectsApproval);
  const hasChanges = changedItems.length > 0;
  const hasMaterialChanges = materialChanges.length > 0;
  const stepLabel = currentStepName ? `"${currentStepName}"` : 'bước trả lại';

  if (hasMaterialChanges) {
    const changedLabels = materialChanges.map((d) => d.label).join(', ');
    return {
      diffs,
      changedItems,
      materialChanges,
      nonMaterialChanges,
      hasChanges,
      hasMaterialChanges,
      expectedDecision: 'RESTART',
      headline: 'Dự kiến: RESTART — Duyệt lại từ bước đầu tiên',
      reasonSummary: `Bạn đang chỉnh sửa ${materialChanges.length} trường trọng yếu (material / affectsApproval=true): ${changedLabels}.`,
      workflowImpact:
        'Các phê duyệt ở revision cũ không được kế thừa sang revision mới; hồ sơ sẽ tạo revision mới và quay lại bước đầu tiên của quy trình. Quyết định chính thức do server xác định khi gửi lại.',
    };
  }

  if (hasChanges) {
    const changedLabels = nonMaterialChanges.map((d) => d.label).join(', ');
    return {
      diffs,
      changedItems,
      materialChanges,
      nonMaterialChanges,
      hasChanges,
      hasMaterialChanges,
      expectedDecision: 'CONTINUE',
      headline: 'Dự kiến tiếp tục tại bước yêu cầu bổ sung',
      reasonSummary: `Chỉ các trường được đánh dấu không ảnh hưởng phê duyệt (affectsApproval=false) thay đổi: ${changedLabels}.`,
      workflowImpact: `Hồ sơ tuyến tính tiếp tục tại ${stepLabel} và kế thừa các quyết định đã duyệt. Kết quả được xác nhận sau khi gửi lại.`,
    };
  }

  return {
    diffs,
    changedItems,
    materialChanges,
    nonMaterialChanges,
    hasChanges,
    hasMaterialChanges,
    expectedDecision: 'CONTINUE',
    headline: 'Chưa có thay đổi dữ liệu so với bản gốc',
    reasonSummary: 'Working copy hiện khớp với dữ liệu của base revision.',
    workflowImpact: `Hồ sơ tuyến tính tiếp tục tại ${stepLabel}. Kết quả được xác nhận sau khi gửi lại.`,
  };
}

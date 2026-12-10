import { FormFieldSchema, FormSchema } from '@/shared/types/workflow';
import { formatVND } from '@/shared/utils/formatters';

export type FieldClassificationSource =
  | 'POLICY_AFFECTS_APPROVAL'
  | 'POLICY_NON_MATERIAL_TBD_OPEN'
  | 'DEFAULT_MATERIAL_TBD_OPEN';

export interface FieldDiffItem {
  key: string;
  label: string;
  type: FormFieldSchema['type'] | 'unknown';
  baseValue: unknown;
  workingValue: unknown;
  changed: boolean;
  /** True when the field affects approval (material). Defaults to true while [TBD-OPEN] DEC01 is open. */
  affectsApproval: boolean;
  classificationSource: FieldClassificationSource;
  fieldSchema?: FormFieldSchema;
}

export type ExpectedAmendmentDecision = 'RESTART' | 'CONTINUE_TBD_OPEN' | 'NO_CHANGES_TBD_OPEN';

export interface AmendmentImpactAnalysis {
  diffs: FieldDiffItem[];
  changedItems: FieldDiffItem[];
  materialChanges: FieldDiffItem[];
  nonMaterialChanges: FieldDiffItem[];
  hasChanges: boolean;
  hasMaterialChanges: boolean;
  expectedDecision: ExpectedAmendmentDecision;
  headline: string;
  reasonSummary: string;
  workflowImpact: string;
  policyNote: string;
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
    const digits = String(value).replace(/\D/g, '');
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
  workingData: Record<string, any> | null | undefined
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

    // While [TBD-OPEN] DEC01 is open, unclassified or unspecified fields MUST default to affectsApproval = true.
    let affectsApproval = true;
    let classificationSource: FieldClassificationSource = 'DEFAULT_MATERIAL_TBD_OPEN';
    if (field) {
      if (field.affectsApproval === false) {
        affectsApproval = false;
        classificationSource = 'POLICY_NON_MATERIAL_TBD_OPEN';
      } else {
        affectsApproval = true;
        classificationSource = 'POLICY_AFFECTS_APPROVAL';
      }
    }

    return {
      key,
      label: field?.label || key,
      type: field?.type || 'unknown',
      baseValue,
      workingValue,
      changed,
      affectsApproval,
      classificationSource,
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
      policyNote:
        'Chính sách gốc yêu cầu duyệt lại từ đầu khi dữ liệu ảnh hưởng điều kiện rẽ nhánh hoặc thẩm quyền duyệt thay đổi.',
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
      expectedDecision: 'CONTINUE_TBD_OPEN',
      headline: 'Dự kiến: CONTINUE — Tiếp tục tại bước hiện tại [TBD-OPEN: DEC01]',
      reasonSummary: `Chỉ các trường được đánh dấu không ảnh hưởng phê duyệt (affectsApproval=false) thay đổi: ${changedLabels}.`,
      workflowImpact: `Nếu chính sách DEC01 cho phép, hồ sơ dự kiến tiếp tục tại ${stepLabel} và kế thừa các bước đã duyệt trước đó; nếu server áp dụng chính sách mặc định, server có thể yêu cầu restart.`,
      policyNote:
        '[TBD-OPEN] DEC01: Danh sách trường được phép continue chưa chốt chính thức — kết quả restart/continue cuối cùng hoàn toàn do server quyết định theo policy hiện hành.',
    };
  }

  return {
    diffs,
    changedItems,
    materialChanges,
    nonMaterialChanges,
    hasChanges,
    hasMaterialChanges,
    expectedDecision: 'NO_CHANGES_TBD_OPEN',
    headline: 'Chưa có thay đổi dữ liệu so với bản gốc [TBD-OPEN: DEC01]',
    reasonSummary: 'Working copy hiện khớp với dữ liệu của base revision.',
    workflowImpact: `Đề xuất thiết kế cho phép tiếp tục tại ${stepLabel} với diff rỗng, nhưng chính sách này vẫn đang mở [TBD-OPEN] DEC01 và do server quyết định khi gửi lại.`,
    policyNote:
      '[TBD-OPEN] DEC01: Xử lý gửi lại khi không thay đổi dữ liệu vẫn chờ xác nhận chính sách từ Owner.',
  };
}

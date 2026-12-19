import {
  AssigneeType,
  FormFieldSchema,
  TransitionRuleCondition,
  WorkflowStep,
  WorkflowSummary,
  WorkflowTransition,
} from '@/shared/types/workflow';
import { formatIsoDate, formatVND } from '@/shared/utils/formatters';

// Tóm tắt một điều kiện đi vào bước duyệt để hiển thị trên UI
export interface RoutingConditionSummary {
  label: string; // Câu mô tả điều kiện tiếng Việt
  matched: boolean; // Điều kiện có đang thỏa mãn hay không
}

// Thông tin một bước duyệt dùng để hiển thị xem trước lộ trình
export interface RoutingPreviewStep {
  step: WorkflowStep;                             // Dữ liệu gốc của bước duyệt
  active: boolean;
  isConditional: boolean;                         // Bước rẽ nhánh hoàn toàn phụ thuộc điều kiện
  statusLabel: string;                            // Bắt buộc, Đang kích hoạt,..
  assigneeLabel: string;                          // Nhãn đối tượng duyệt
  conditions: RoutingConditionSummary[];          // Danh sách điều kiện đi vào bước
}

// Kết quả trả về khi mô phỏng lộ trình phê duyệt
export interface RoutingPreviewResult {
  steps: RoutingPreviewStep[];                    // Danh sách các bước kèm trạng thái mô phỏng
  reachesEndImmediately: boolean;                 // Kết thúc phê duyệt ngay sau bước đầu tiên
}

const OP_SYMBOLS: Record<string, string> = {
  EQ: '=',
  NE: '≠',
  GT: '>',
  GTE: '≥',
  LT: '<',
  LTE: '≤',
  IN: 'thuộc',
};

/**
 * Chuyển mã loại người duyệt sang nhãn tiếng Việt.
 */
export function getAssigneeTypeLabel(assigneeType: AssigneeType): string {
  switch (assigneeType) {
    case 'REQUESTER_MANAGER':
      return 'Quản lý trực tiếp';
    case 'DEPARTMENT_MANAGER':
      return 'Trưởng bộ phận';
    case 'GROUP':
      return 'Nhóm duyệt';
    case 'USER':
      return 'Người dùng chỉ định';
    default:
      return assigneeType;
  }
}

/**
 * Kiểm tra xem một biểu thức điều kiện có rỗng (không chứa ràng buộc nào) hay không.
 */
function isEmptyCondition(condition?: TransitionRuleCondition | null): boolean {
  if (!condition) return true;
  return (
    !condition.field &&
    !condition.op &&
    (!condition.all || condition.all.length === 0) &&
    (!condition.any || condition.any.length === 0)
  );
}

/**
 * So sánh 2 giá trị tiền VNĐ dưới dạng chuỗi chữ số.
 * Trả về -1 (nhỏ hơn), 0 (bằng), 1 (lớn hơn), hoặc null nếu dữ liệu không hợp lệ.
 */
function compareVndDigits(actualRaw: unknown, expectedRaw: unknown): number | null {
  const actualStr = String(actualRaw ?? '').trim();
  const expectedStr = String(expectedRaw ?? '').trim();
  if (!/^[0-9]+$/.test(actualStr) || !/^[0-9]+$/.test(expectedStr)) return null;
  const a = BigInt(actualStr);
  const b = BigInt(expectedStr);
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * So sánh 2 giá trị (thực tế và mốc điều kiện) dựa trên kiểu dữ liệu khai báo trong schema của trường.
 * Trả về -1, 0, 1 hoặc null nếu không thể so sánh.
 */
function compareTypedValue(
  field: FormFieldSchema | undefined,
  actual: unknown,
  expected: unknown
): number | null {
  const type = field?.type;

  if (type === 'vnd') {
    return compareVndDigits(actual, expected);
  }

  if (type === 'number') {
    const a = typeof actual === 'number' ? actual : Number(String(actual).trim());
    const b = typeof expected === 'number' ? expected : Number(String(expected).trim());
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return a < b ? -1 : a > b ? 1 : 0;
  }

  if (type === 'bool') {
    if (typeof actual !== 'boolean' || typeof expected !== 'boolean') return null;
    return actual === expected ? 0 : actual ? 1 : -1;
  }

  // các kiểu còn lại (text, select, url, date ISO YYYY-MM-DD) so sánh theo thứ tự chuỗi
  const aStr = String(actual);
  const bStr = String(expected);
  return aStr === bStr ? 0 : aStr < bStr ? -1 : 1;
}

/**
 * Đánh giá đệ quy một cây điều kiện chuyển bước (hỗ trợ nhóm lồng nhau all/any và các toán tử so sánh)
 * dựa trên dữ liệu người dùng đang nhập trên form.
 */
export function evaluateTransitionCondition(
  condition: TransitionRuleCondition | null | undefined,
  values: Record<string, unknown>,
  fieldMap: Map<string, FormFieldSchema>
): boolean {
  // điều kiện rỗng mặc định luôn thỏa mãn (tương đương nhánh không có ràng buộc)
  if (isEmptyCondition(condition)) return true;
  const cond = condition!;

  if (cond.all && cond.all.length > 0) {
    return cond.all.every((child) => evaluateTransitionCondition(child, values, fieldMap));
  }

  if (cond.any && cond.any.length > 0) {
    return cond.any.some((child) => evaluateTransitionCondition(child, values, fieldMap));
  }

  if (!cond.field || !cond.op) return false;
  const actual = values[cond.field];
  // nếu người dùng chưa nhập giá trị cho trường này thì điều kiện chưa thỏa mãn
  if (actual === undefined || actual === null || actual === '') return false;

  const field = fieldMap.get(cond.field);
  if (cond.op === 'IN') {
    if (!Array.isArray(cond.value)) return false;
    return cond.value.some((candidate) => compareTypedValue(field, actual, candidate) === 0);
  }

  const cmp = compareTypedValue(field, actual, cond.value);
  if (cmp === null) return false;

  switch (cond.op) {
    case 'EQ':
      return cmp === 0;
    case 'NE':
      return cmp !== 0;
    case 'GT':
      return cmp > 0;
    case 'GTE':
      return cmp >= 0;
    case 'LT':
      return cmp < 0;
    case 'LTE':
      return cmp <= 0;
    default:
      return false;
  }
}

/**
 * Định dạng giá trị mốc trong rule thành chuỗi hiển thị thân thiện theo kiểu dữ liệu của trường (VNĐ, Có/Không, ngày, nhãn select).
 */
function formatRuleValue(field: FormFieldSchema | undefined, value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((v) => formatRuleValue(field, v)).join(', ')}]`;
  }
  if (!field) return String(value ?? '');
  switch (field.type) {
    case 'vnd':
      return formatVND(String(value ?? '0'));
    case 'bool':
      return value === true ? 'Có' : value === false ? 'Không' : String(value ?? '');
    case 'date':
      return typeof value === 'string' ? formatIsoDate(value) : String(value ?? '');
    case 'select': {
      const opt = field.options?.find((o) => o.value === value);
      return opt ? opt.label : String(value ?? '');
    }
    default:
      return String(value ?? '');
  }
}

/**
 * Chuyển cây điều kiện chuyển bước thành câu mô tả tiếng Việt hoàn chỉnh để hiển thị trên giao diện.
 */
export function formatConditionLabel(
  condition: TransitionRuleCondition | null | undefined,
  fieldMap: Map<string, FormFieldSchema>
): string {
  if (isEmptyCondition(condition)) return 'Mặc định';
  const cond = condition!;

  if (cond.all && cond.all.length > 0) {
    return cond.all.map((c) => formatConditionLabel(c, fieldMap)).join(' VÀ ');
  }
  if (cond.any && cond.any.length > 0) {
    return cond.any.map((c) => formatConditionLabel(c, fieldMap)).join(' HOẶC ');
  }
  if (!cond.field || !cond.op) return 'Điều kiện';

  const field = fieldMap.get(cond.field);
  const fieldLabel = field?.label || cond.field;
  const opSymbol = OP_SYMBOLS[cond.op] || cond.op;
  return `${fieldLabel} ${opSymbol} ${formatRuleValue(field, cond.value)}`;
}

/**
 * Mô phỏng trực tiếp lộ trình phê duyệt từ metadata của workflow (steps, transitions, formSchema)
 * và dữ liệu người dùng đang nhập mà không hardcode quy tắc nghiệp vụ.
 */
export function buildRoutingPreview(
  workflow: WorkflowSummary | null | undefined,
  liveValues: Record<string, unknown>
): RoutingPreviewResult {
  const rawSteps = workflow?.steps ?? [];
  const rawTransitions = workflow?.transitions ?? [];
  if (rawSteps.length === 0) {
    return { steps: [], reachesEndImmediately: false };
  }

  // sao chép mảng trước khi sort để không làm thay đổi dữ liệu gốc
  const orderedSteps = [...rawSteps].sort((a, b) => a.displayOrder - b.displayOrder);
  const stepByKey = new Map(orderedSteps.map((s) => [s.stepKey, s]));
  const fieldMap = new Map((workflow?.formSchema?.fields ?? []).map((f) => [f.key, f]));

  const outgoingByStep = new Map<string, WorkflowTransition[]>();
  const incomingByStep = new Map<string, WorkflowTransition[]>();

  for (const t of rawTransitions) {
    const outList = outgoingByStep.get(t.fromStepKey) ?? [];
    outList.push(t);
    outgoingByStep.set(t.fromStepKey, outList);

    if (t.targetType === 'STEP' && t.toStepKey) {
      const inList = incomingByStep.get(t.toStepKey) ?? [];
      inList.push(t);
      incomingByStep.set(t.toStepKey, inList);
    }
  }

  // sắp xếp nhánh đi ra theo độ ưu tiên tăng dần (số nhỏ hơn được ưu tiên xét trước)
  for (const list of outgoingByStep.values()) {
    list.sort((a, b) => a.priority - b.priority);
  }

  const activeStepKeys = new Set<string>();
  const startKey = workflow?.startStepKey || orderedSteps[0]?.stepKey;
  let cursor: string | null | undefined = startKey;
  let reachesEndImmediately = false;

  // kiểm tra !activeStepKeys.has(cursor) để chống vòng lặp vô hạn nếu workflow có chu trình
  while (cursor && stepByKey.has(cursor) && !activeStepKeys.has(cursor)) {
    activeStepKeys.add(cursor);
    const outgoing: WorkflowTransition[] = outgoingByStep.get(cursor) ?? [];
    const matched: WorkflowTransition | undefined = outgoing.find(
      (t: WorkflowTransition) =>
        Boolean(t.isDefault) ||
        evaluateTransitionCondition(t.conditionExpression, liveValues, fieldMap)
    );
    if (!matched || matched.targetType === 'END_APPROVED') {
      if (cursor === startKey && matched?.targetType === 'END_APPROVED') {
        reachesEndImmediately = true;
      }
      break;
    }
    cursor = matched.toStepKey;
  }

  const steps: RoutingPreviewStep[] = orderedSteps.map((step, index) => {
    const isStart = step.stepKey === startKey || index === 0;
    const active = activeStepKeys.has(step.stepKey);
    const incoming = incomingByStep.get(step.stepKey) ?? [];
    const conditionalIncoming = incoming.filter(
      (t) => !t.isDefault && !isEmptyCondition(t.conditionExpression)
    );
    // chỉ coi là bước có điều kiện khi không phải bước đầu và toàn bộ nhánh đi vào đều có điều kiện
    const isConditional = !isStart && conditionalIncoming.length > 0 && conditionalIncoming.length === incoming.length;

    const conditions: RoutingConditionSummary[] = conditionalIncoming.map((t) => ({
      label: formatConditionLabel(t.conditionExpression, fieldMap),
      matched: evaluateTransitionCondition(t.conditionExpression, liveValues, fieldMap),
    }));

    let statusLabel = 'Trong lộ trình';
    if (isStart) {
      statusLabel = 'Bắt buộc';
    } else if (isConditional) {
      statusLabel = active ? 'Đang kích hoạt' : 'Chưa kích hoạt';
    } else if (active) {
      statusLabel = 'Tiếp theo';
    }

    return {
      step,
      active,
      isConditional,
      statusLabel,
      assigneeLabel: getAssigneeTypeLabel(step.assigneeType),
      conditions,
    };
  });

  return { steps, reachesEndImmediately };
}

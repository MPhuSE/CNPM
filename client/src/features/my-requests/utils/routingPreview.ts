import {
  AssigneeType,
  FormFieldSchema,
  TransitionRuleCondition,
  WorkflowStep,
  WorkflowSummary,
  WorkflowTransition,
} from '@/shared/types/workflow';
import { formatIsoDate, formatVND } from '@/shared/utils/formatters';

export interface RoutingConditionSummary {
  label: string;
  matched: boolean;
}

export interface RoutingPreviewStep {
  step: WorkflowStep;
  active: boolean;
  isConditional: boolean;
  statusLabel: string;
  assigneeLabel: string;
  conditions: RoutingConditionSummary[];
}

export interface RoutingPreviewResult {
  steps: RoutingPreviewStep[];
  reachesEndImmediately: boolean;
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

function isEmptyCondition(condition?: TransitionRuleCondition | null): boolean {
  if (!condition) return true;
  return (
    !condition.field &&
    !condition.op &&
    (!condition.all || condition.all.length === 0) &&
    (!condition.any || condition.any.length === 0)
  );
}

function compareVndDigits(actualRaw: unknown, expectedRaw: unknown): number | null {
  const actualStr = String(actualRaw ?? '').trim();
  const expectedStr = String(expectedRaw ?? '').trim();
  if (!/^[0-9]+$/.test(actualStr) || !/^[0-9]+$/.test(expectedStr)) return null;
  const a = BigInt(actualStr);
  const b = BigInt(expectedStr);
  return a < b ? -1 : a > b ? 1 : 0;
}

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

  const aStr = String(actual);
  const bStr = String(expected);
  return aStr === bStr ? 0 : aStr < bStr ? -1 : 1;
}

export function evaluateTransitionCondition(
  condition: TransitionRuleCondition | null | undefined,
  values: Record<string, unknown>,
  fieldMap: Map<string, FormFieldSchema>
): boolean {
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
 * Evaluate live approval path from workflow metadata (steps + transitions + formSchema)
 * without hardcoding any workflow code or business rule.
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

  for (const list of outgoingByStep.values()) {
    list.sort((a, b) => a.priority - b.priority);
  }

  const activeStepKeys = new Set<string>();
  const startKey = workflow?.startStepKey || orderedSteps[0]?.stepKey;
  let cursor: string | null | undefined = startKey;
  let reachesEndImmediately = false;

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

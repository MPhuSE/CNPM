export const VERSION_STATUSES = ['DRAFT', 'PUBLISHED', 'ARCHIVED'] as const;
export type VersionStatus = (typeof VERSION_STATUSES)[number];
export type WorkflowKind = 'REQUEST' | 'WORKFLOW';

export interface WorkflowHandoffConfig {
  targetVersionId: string | null;
  fieldMapping: Record<string, string>;
}

export interface WorkflowHandoff {
  sourceRequestId: string;
  sourceTitle: string;
  targetRequestId: string | null;
  targetTitle: string | null;
  targetStatus: import('./request').RequestStatus | null;
  status: 'PENDING' | 'DONE' | 'FAILED';
  errorCode: string | null;
  updatedAt: string;
}

export const ASSIGNEE_TYPES = ['USER', 'GROUP', 'REQUESTER_MANAGER', 'DEPARTMENT_MANAGER'] as const;
export type AssigneeType = (typeof ASSIGNEE_TYPES)[number];

export const TARGET_TYPES = ['STEP', 'END_APPROVED'] as const;
export type TargetType = (typeof TARGET_TYPES)[number];

export const WORKFLOW_FIELD_TYPES = ['text', 'number', 'vnd', 'date', 'select', 'bool', 'url', 'attachment'] as const;
export type WorkflowFieldType = (typeof WORKFLOW_FIELD_TYPES)[number];

export type SlaWeekday = 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY';
export interface SlaCalendar {
  zone: string;
  opensAt: string;
  closesAt: string;
  weekends: SlaWeekday[];
  holidays: string[];
}

export interface FormFieldOption {
  label: string;
  value: string;
}

export interface FormFieldSchema {
  key: string;
  label: string;
  type: WorkflowFieldType;
  required?: boolean;
  affectsApproval?: boolean;
  maxLength?: number;
  min?: number;
  integer?: boolean;
  max?: number;
  options?: FormFieldOption[];
}

export interface FormSchema {
  fields: FormFieldSchema[];
}

export interface TransitionRuleCondition {
  sourceStep?: string;
  field?: string;
  op?: 'EQ' | 'NE' | 'GT' | 'GTE' | 'LT' | 'LTE' | 'IN';
  value?: string | number | boolean | (string | number | boolean)[];
  all?: TransitionRuleCondition[];
  any?: TransitionRuleCondition[];
}

export interface WorkflowTransition {
  id?: string;
  fromStepKey: string;
  targetType: TargetType;
  toStepKey?: string | null;
  conditionExpression: TransitionRuleCondition;
  isDefault: boolean;
  priority: number;
}

export interface WorkflowStep {
  id?: string;
  stepKey: string;
  stepName: string;
  displayOrder: number;
  assigneeType: AssigneeType;
  assigneeUserId?: string | null;
  assigneeGroupId?: string | null;
  slaHours?: number | null;
  allowRequestChanges: boolean;
}

export interface WorkflowVersionDetail {
  slaCalendar?: SlaCalendar | null;
  id: string;
  workflowDefinitionId: string;
  versionNo: number;
  status: VersionStatus;
  formSchema: FormSchema;
  startStepKey?: string | null;
  steps: WorkflowStep[];
  transitions: WorkflowTransition[];
  changeNote?: string | null;
  lockVersion: number;
  publishedAt?: string | null;
  handoff?: WorkflowHandoffConfig | null;
}

export interface WorkflowSummary {
  kind?: WorkflowKind;
  id: string;
  code: string;
  name: string;
  description?: string;
  isActive: boolean;
  activeVersionNo?: number | null;
  activeVersionId?: string | null;
  formSchema?: FormSchema | null;
  startStepKey?: string | null;
  steps?: WorkflowStep[];
  transitions?: WorkflowTransition[];
}

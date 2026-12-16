import type { FormSchema } from './workflow';

export type TaskStatus = 'PENDING' | 'COMPLETED' | 'CANCELLED';
export type AssignmentState = 'ASSIGNED' | 'GROUP_OPEN' | 'NEEDS_ASSIGNMENT';
export type TaskAction = 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES';
export interface WorkCompletion {
  completedItems: string[];
  input: Record<string, unknown>;
  output: Record<string, unknown>;
}

export interface TaskSummary {
  id: string;
  requestId: string;
  requestCode?: string | null;
  requestTitle: string;
  requesterName: string;
  workflowName: string;
  stepName: string;
  revisionId: string;
  revisionNo: number;
  status: TaskStatus;
  assignmentState: AssignmentState;
  assigneeName?: string | null;
  candidateGroupName?: string | null;
  dueAt?: string | null;
  isOverdue: boolean;
  createdAt: string;
  taskVersion: number;
  requestVersion: number;
}

export interface TaskDetail extends TaskSummary {
  workflowKind?: import('./workflow').WorkflowKind;
  modelVersion?: number;
  formData: Record<string, any>;
  formSchema?: FormSchema | null;
  allowRequestChanges: boolean;
  allowedActions: ('CLAIM' | 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES' | 'COMPLETE_WORK'
    | 'RETURN_PREVIOUS_STAGE' | 'ASSIGN_WORK_ITEMS' | 'HANDLE_WORK_ITEMS' | 'VIEW')[];
  actionLockReason?: string | null;
  work?: { checklist?: string[]; inputSchema?: FormSchema; outputSchema?: FormSchema } | null;
  stageInput?: Record<string, unknown> | null;
  workItems?: { number: number; label: string; complete: boolean; assigneeId?: string; assigneeName?: string }[];
}

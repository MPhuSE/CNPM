import { FormSchema } from './workflow';

export type RequestStatus = 'DRAFT' | 'PENDING' | 'RETURNED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export const TERMINAL_REQUEST_STATUSES: readonly RequestStatus[] = [
  'APPROVED',
  'REJECTED',
  'CANCELLED',
];

export const isTerminalRequestStatus = (status: RequestStatus): boolean =>
  TERMINAL_REQUEST_STATUSES.includes(status);

export type RequestAllowedAction = 'EDIT' | 'SUBMIT' | 'RESUBMIT' | 'CANCEL' | 'DELETE' | 'VIEW';

export interface RequestSummary {
  id: string;
  requestCode?: string | null;
  workflowName: string;
  workflowCode: string;
  workflowVersionNo: number;
  title: string;
  status: RequestStatus;
  requesterName: string;
  firstSubmittedAt?: string | null;
  lastSubmittedAt?: string | null;
  completedAt?: string | null;
  flags: string[];
}

export interface RequestRevisionApproval {
  workflowStepId: string;
  stepKey?: string | null;
  stepName?: string | null;
  sourceTaskId: string;
  isInherited: boolean;
  createdAt: string;
}

export interface RequestRevisionSummary {
  id: string;
  revisionNo: number;
  submittedAt: string;
  submittedByName: string;
  changedFields: string[];
  restartRequired: boolean;
  resumeStepId?: string | null;
  resumeStepKey?: string | null;
  resumeStepName?: string | null;
  reason?: string | null;
  formData?: Record<string, any> | null;
}

export interface RequestRevisionDetail extends RequestRevisionSummary {
  requestId?: string;
  formData: Record<string, any>;
  formSchema?: FormSchema;
  effectiveApprovals?: RequestRevisionApproval[];
}

/**
 * Working copy model aligned with CSDL 21 bảng (`request_edits`) & GET /requests/{id}/edit.
 */
export interface RequestWorkingCopy {
  requestId: string;
  baseRevisionId?: string | null;
  baseRevisionNo?: number | null;
  formData: Record<string, any>;
  editVersion: number;
  requestVersion?: number;
  updatedAt?: string | null;
  returnReason?: string | null;
  returnedByName?: string | null;
  returnedStepName?: string | null;
}

export type RequestEventType =
  | 'SUBMITTED'
  | 'RESUBMITTED'
  | 'CLAIMED'
  | 'APPROVED'
  | 'REJECTED'
  | 'CHANGES_REQUESTED'
  | 'CANCELLED'
  | 'REASSIGNED'
  | 'ASSIGNMENT_REQUIRED'
  | 'ROUTING_FAILED'
  | 'ROUTING_ERROR'
  | 'INCIDENT_RESOLVED'
  | 'TASK_OVERDUE';

/**
 * Timeline event aligned with CSDL 21 bảng (`request_events`) & GET /requests/{id}/timeline.
 */
export interface RequestTimelineEvent {
  id: string;
  eventKey: string;
  requestId: string;
  revisionId?: string | null;
  revisionNo?: number | null;
  taskId?: string | null;
  actorId?: string | null;
  actorName?: string | null;
  eventType: RequestEventType | string;
  reason?: string | null;
  oldAssigneeId?: string | null;
  oldAssigneeName?: string | null;
  newAssigneeId?: string | null;
  newAssigneeName?: string | null;
  stepName?: string | null;
  details: Record<string, any>;
  createdAt: string;
}

export interface RequestDetail {
  workflowKind?: import('./workflow').WorkflowKind;
  modelVersion?: number;
  activeSteps?: { id: string; stepKey: string; name: string; kind: string; dueAt?: string; childRequestId?: string }[];
  id: string;
  requestCode?: string | null;
  workflowVersionId: string;
  workflowName: string;
  formSchema: FormSchema;
  requesterId: string;
  requesterName: string;
  title: string;
  status: RequestStatus;
  currentRevisionId?: string | null;
  currentRevisionNo?: number | null;
  amendmentOutcome?: { restartRequired: boolean; resumeStepName: string; restartReason?: string | null } | null;
  routingFields?: string[];
  baseRevisionId?: string | null;
  currentStepId?: string | null;
  currentStepName?: string | null;
  formData: Record<string, any> | null;
  workingCopyData?: Record<string, any> | null;
  firstSubmittedAt?: string | null;
  lastSubmittedAt?: string | null;
  completedAt?: string | null;
  cancelReason?: string | null;
  returnReason?: string | null;
  requestVersion: number;
  editVersion?: number;
  flags: string[];
  allowedActions: RequestAllowedAction[];
}

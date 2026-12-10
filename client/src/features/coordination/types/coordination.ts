export type RequestStatus = 'DRAFT' | 'PENDING' | 'RETURNED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type AssignmentState = 'ASSIGNED' | 'GROUP_OPEN' | 'NEEDS_ASSIGNMENT';
export type TaskStatus = 'PENDING' | 'COMPLETED' | 'CANCELLED';
export type AssigneeType = 'USER' | 'GROUP' | 'REQUESTER_MANAGER' | 'DEPARTMENT_MANAGER';
export type CoordinationFlagFilter = '' | 'NEEDS_ASSIGNMENT' | 'ROUTING_ERROR';
export type OverdueFilter = '' | 'true' | 'false';

export interface IncidentSummary {
  id: string;
  incidentType: 'ASSIGNMENT_REQUIRED' | 'ROUTING_ERROR' | string;
  errorCode: string;
  status: 'OPEN' | 'RESOLVED' | 'CLOSED_CANCELLED' | string;
  openedAt: string;
}

export interface CoordinationItem {
  requestId: string;
  requestCode?: string | null;
  requestTitle: string;
  requestStatus: RequestStatus;
  requestVersion: number;
  requesterId: string;
  requesterName: string;
  workflowName: string;
  pinnedWorkflowVersionId: string;
  pinnedWorkflowVersionNo: number;
  currentStepName?: string | null;

  taskId?: string | null;
  taskStatus?: TaskStatus | null;
  assignmentState?: AssignmentState | null;
  assigneeType?: AssigneeType | null;
  assigneeId?: string | null;
  assigneeName?: string | null;
  candidateGroupName?: string | null;
  dueAt?: string | null;
  taskVersion?: number | null;

  needsAssignment: boolean;
  hasRoutingError: boolean;
  overdue: boolean;

  openIncidents: IncidentSummary[];
}

export interface EligibleCandidate {
  id: string;
  username: string;
  fullName: string;
  email: string;
}

export interface EligibleAssigneesResponse {
  taskId: string;
  assigneeType: AssigneeType;
  dec02Status: 'ENFORCED' | 'OPEN';
  dec02Note?: string | null;
  candidateGroupName?: string | null;
  currentAssigneeId?: string | null;
  currentAssigneeName?: string | null;
  candidates: EligibleCandidate[];
}

export interface ReassignTaskPayload {
  newAssigneeId: string;
  reason: string;
  taskVersion?: number | null;
  requestVersion?: number | null;
}

export interface IncidentDetail {
  id: string;
  requestId: string;
  requestCode?: string | null;
  requestTitle: string;
  requestStatus: RequestStatus;
  requestVersion: number;
  revisionId: string;
  revisionNo: number;
  workflowName: string;
  pinnedWorkflowVersionId: string;
  pinnedWorkflowVersionNo: number;
  stepId: string;
  stepName: string;
  taskId?: string | null;
  taskVersion?: number | null;
  incidentType: 'ASSIGNMENT_REQUIRED' | 'ROUTING_ERROR' | string;
  status: 'OPEN' | 'RESOLVED' | 'CLOSED_CANCELLED' | string;
  errorCode: string;
  reason: string;
  safeTrace: string;
  details: Record<string, unknown>;
  openedAt: string;
  closedAt?: string | null;
  resolvedByName?: string | null;
  resolutionReason?: string | null;
}

export interface RecoverIncidentPayload {
  reason: string;
  requestVersion?: number | null;
  taskVersion?: number | null;
}

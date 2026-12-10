export type DashboardMetricKey =
  | 'TOTAL_SUBMITTED'
  | 'PENDING_REQUESTS'
  | 'APPROVED_REQUESTS'
  | 'REJECTED_REQUESTS'
  | 'RETURNED_REQUESTS'
  | 'CANCELLED_REQUESTS'
  | 'PENDING_TASKS'
  | 'DUE_SOON_TASKS'
  | 'OVERDUE_TASKS'
  | 'NEEDS_ASSIGNMENT_TASKS'
  | 'OPEN_INCIDENTS'
  | 'ROUTING_ERROR_INCIDENTS';

export interface AppliedFilters {
  fromDate?: string | null;
  toDate?: string | null;
  fromUtc?: string | null;
  toExclusiveUtc?: string | null;
  workflowId?: string | null;
  timezone: string;
}

export interface DashboardMetrics {
  totalSubmittedRequests: number;
  pendingRequests: number;
  approvedRequests: number;
  rejectedRequests: number;
  returnedRequests: number;
  cancelledRequests: number;
  pendingTasks: number;
  dueSoonTasks: number;
  overdueTasks: number;
  needsAssignmentTasks: number;
  openIncidents: number;
  routingErrorIncidents: number;
  assignmentRequiredIncidents: number;
  referenceTime: string;
  appliedFilters?: AppliedFilters;
}

export interface DashboardDrillDownItem {
  requestId: string;
  requestCode?: string | null;
  requestTitle: string;
  requestStatus: string;
  workflowId?: string | null;
  workflowName?: string | null;
  workflowVersionNo?: number | null;
  requesterName?: string | null;
  firstSubmittedAt?: string | null;
  lastSubmittedAt?: string | null;
  taskId?: string | null;
  stepName?: string | null;
  assignmentState?: string | null;
  assigneeName?: string | null;
  dueAt?: string | null;
  overdue: boolean;
  dueSoon: boolean;
  needsAssignment: boolean;
  hasRoutingError: boolean;
  incidentId?: string | null;
  incidentType?: string | null;
  errorCode?: string | null;
}

export type NotificationType =
  | 'TASK_ASSIGNED'
  | 'TASK_OVERDUE'
  | 'REQUEST_APPROVED'
  | 'REQUEST_REJECTED'
  | 'CHANGES_REQUESTED'
  | 'TASK_REASSIGNED'
  | 'ASSIGNMENT_REQUIRED'
  | 'ROUTING_FAILED'
  | 'ROUTING_ERROR';

export interface NotificationItem {
  id: string;
  eventKey: string;
  type: NotificationType | string;
  title: string;
  message?: string | null;
  requestId?: string | null;
  taskId?: string | null;
  readAt?: string | null;
  createdAt: string;
}

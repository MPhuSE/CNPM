import { apiClient } from '@/shared/api/client';
import { ENDPOINTS } from '@/shared/api/endpoints';
import { authApi } from '@/features/auth/api/authApi';
import { requestApi } from '@/features/my-requests/api/requestApi';
import { taskApi } from '@/features/task-inbox/api/taskApi';
import { CurrentUser, RoleCode } from '@/shared/types/auth';
import { NotificationItem } from '@/shared/types/notification';

export type DeepLinkTargetKind = 'TASK' | 'REQUEST' | 'COORDINATION' | 'NONE';

export interface DeepLinkTarget {
  kind: DeepLinkTargetKind;
  path: string | null;
  label: string;
  requiredRole?: RoleCode;
}

export interface DeepLinkVerificationResult {
  allowed: boolean;
  targetPath: string | null;
  reasonCode?:
    | 'UNAUTHENTICATED'
    | 'NO_LINK'
    | 'ROLE_REVOKED'
    | 'STALE_OR_FORBIDDEN'
    | 'VERIFICATION_FAILED';
  httpStatus?: number;
  message?: string;
}

export function resolveNotificationTarget(item: NotificationItem): DeepLinkTarget {
  const type = String(item.type || '').toUpperCase();

  if (type === 'ASSIGNMENT_REQUIRED' || type === 'ROUTING_FAILED' || type === 'ROUTING_ERROR') {
    return {
      kind: 'COORDINATION',
      path: '/coordination',
      label: 'Mở hàng đợi điều phối',
      requiredRole: 'ROLE_ADMIN',
    };
  }

  if (
    item.taskId &&
    (type === 'TASK_ASSIGNED' || type === 'TASK_OVERDUE' || type === 'TASK_REASSIGNED')
  ) {
    return {
      kind: 'TASK',
      path: `/inbox/${item.taskId}`,
      label: `Mở nhiệm vụ #${item.taskId}`,
      requiredRole: 'ROLE_APPROVER',
    };
  }

  if (item.requestId) {
    return {
      kind: 'REQUEST',
      path: `/my-requests/${item.requestId}`,
      label: `Mở hồ sơ #${item.requestId}`,
      requiredRole: 'ROLE_EMPLOYEE',
    };
  }

  if (item.taskId) {
    return {
      kind: 'TASK',
      path: `/inbox/${item.taskId}`,
      label: `Mở nhiệm vụ #${item.taskId}`,
      requiredRole: 'ROLE_APPROVER',
    };
  }

  return {
    kind: 'NONE',
    path: null,
    label: 'Không có liên kết đích',
  };
}

export interface DeepLinkCheckerDeps {
  refreshCurrentUser: () => Promise<CurrentUser | null>;
  probeTask: (taskId: string) => Promise<unknown>;
  probeRequest: (requestId: string) => Promise<unknown>;
  probeCoordination: () => Promise<unknown>;
}

const defaultDeps: DeepLinkCheckerDeps = {
  refreshCurrentUser: () => authApi.getCurrentUser(),
  probeTask: (taskId) => taskApi.getTaskDetail(taskId),
  probeRequest: (requestId) => requestApi.getRequestDetail(requestId),
  probeCoordination: () => apiClient(`${ENDPOINTS.INCIDENTS}?status=OPEN&page=0&size=1`),
};

/**
 * Verifies live server authorization before navigating to a notification deep link.
 * Notification history NEVER grants or implies current permission (AC 3.2 & 3.3).
 */
export async function verifyNotificationDeepLink(
  item: NotificationItem,
  deps: DeepLinkCheckerDeps = defaultDeps
): Promise<DeepLinkVerificationResult> {
  const target = resolveNotificationTarget(item);
  if (target.kind === 'NONE' || !target.path) {
    return {
      allowed: false,
      targetPath: null,
      reasonCode: 'NO_LINK',
      message: 'Thông báo này không gắn liên kết điều hướng.',
    };
  }

  const currentUser = await deps.refreshCurrentUser();
  if (!currentUser) {
    return {
      allowed: false,
      targetPath: null,
      reasonCode: 'UNAUTHENTICATED',
      httpStatus: 401,
      message: 'Phiên đăng nhập không còn hiệu lực. Vui lòng đăng nhập lại.',
    };
  }

  if (target.requiredRole && !currentUser.roles?.includes(target.requiredRole)) {
    return {
      allowed: false,
      targetPath: null,
      reasonCode: 'ROLE_REVOKED',
      httpStatus: 403,
      message: `Liên kết cũ không còn hiệu lực: tài khoản hiện không có vai trò ${target.requiredRole}. Lịch sử thông báo không tự cấp quyền truy cập.`,
    };
  }

  try {
    if (target.kind === 'COORDINATION') {
      await deps.probeCoordination();
    } else if (target.kind === 'TASK' && item.taskId) {
      await deps.probeTask(item.taskId);
    } else if (target.kind === 'REQUEST' && item.requestId) {
      await deps.probeRequest(item.requestId);
    }

    return {
      allowed: true,
      targetPath: target.path,
    };
  } catch (err: any) {
    const status = err?.status;
    if (err?.isNetworkError || err?.code === 'NETWORK_ERROR' || status === 0) {
      return {
        allowed: false,
        targetPath: null,
        reasonCode: 'VERIFICATION_FAILED',
        httpStatus: 0,
        message:
          'Mất kết nối mạng: không thể xác minh quyền hiện tại từ máy chủ. Vui lòng kiểm tra kết nối và thử lại.',
      };
    }
    if (status === 401) {
      return {
        allowed: false,
        targetPath: null,
        reasonCode: 'UNAUTHENTICATED',
        httpStatus: 401,
        message: 'Phiên đăng nhập đã hết hạn hoặc bị thu hồi.',
      };
    }
    if (status === 403 || status === 404) {
      return {
        allowed: false,
        targetPath: null,
        reasonCode: 'STALE_OR_FORBIDDEN',
        httpStatus: status,
        message:
          'Liên kết thông báo (stale deep link) đã hết hiệu lực hoặc bạn không còn quyền truy cập đối tượng này theo chính sách hiện tại. Lịch sử thông báo không cấp phát quyền.',
      };
    }

    return {
      allowed: false,
      targetPath: null,
      reasonCode: 'VERIFICATION_FAILED',
      httpStatus: status,
      message: err?.message || 'Không thể xác minh quyền truy cập cho liên kết này.',
    };
  }
}

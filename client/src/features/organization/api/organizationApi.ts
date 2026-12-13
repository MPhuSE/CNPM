import { ApiError, apiClient } from '@/shared/api/client';
import { ENDPOINTS } from '@/shared/api/endpoints';
import { PageResponse } from '@/shared/api/types';
import {
  ApprovalGroupListParams,
  CreateApprovalGroupPayload,
  CreateDepartmentPayload,
  CreateUserPayload,
  DepartmentListParams,
  GroupMember,
  OrgApprovalGroup,
  OrgDepartment,
  OrgUser,
  UpdateApprovalGroupPayload,
  UpdateDepartmentPayload,
  UpdateUserPayload,
  UserListParams,
} from '../types/organization';

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      sp.set(k, String(v));
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export async function loadOrganizationOptions<T>(
  loadPage: (params: { page: number; size: number }) => Promise<PageResponse<T>>,
): Promise<T[]> {
  const size = 100;
  const items: T[] = [];
  for (let page = 0; ; page++) {
    const result = await loadPage({ page, size });
    items.push(...result.items);
    if (result.items.length < size || (page + 1) * size >= result.total) return items;
  }
}

export function extractApiErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.details && err.details.length > 0) {
      const detailText = err.details
        .map((d) => (d.field ? `${d.field}: ${d.reason || ''}` : d.reason || ''))
        .filter(Boolean)
        .join('; ');
      if (detailText) return `${err.message} (${detailText})`;
    }
    if (err.status === 401) {
      return err.message || 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
    }
    if (err.status === 403) {
      return err.message || 'Bạn không có quyền thực hiện thao tác quản trị này.';
    }
    if (err.status === 404) {
      return err.message || 'Không tìm thấy dữ liệu yêu cầu.';
    }
    if (err.status === 409) {
      return err.message || 'Dữ liệu bị trùng lặp hoặc xung đột.';
    }
    if (err.status >= 500) {
      return err.message || 'Lỗi hệ thống máy chủ (500). Vui lòng thử lại sau.';
    }
    return err.message;
  }
  if (err instanceof Error) return err.message;
  return 'Đã xảy ra lỗi không xác định';
}

export const organizationApi = {
  // Users
  getUsers: (params: UserListParams): Promise<PageResponse<OrgUser>> => {
    const qs = buildQuery({
      page: params.page,
      size: params.size,
      search: params.search?.trim(),
      departmentId: params.departmentId,
      role: params.role,
      isActive: params.isActive,
    });
    return apiClient<PageResponse<OrgUser>>(`${ENDPOINTS.USERS}${qs}`);
  },

  createUser: (payload: CreateUserPayload): Promise<OrgUser> =>
    apiClient<OrgUser>(ENDPOINTS.USERS, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateUser: (id: string, payload: UpdateUserPayload): Promise<OrgUser> =>
    apiClient<OrgUser>(`${ENDPOINTS.USERS}/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  updateUserStatus: (id: string, isActive: boolean, lockVersion: number): Promise<OrgUser> =>
    apiClient<OrgUser>(`${ENDPOINTS.USERS}/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive, lockVersion }),
    }),

  // Departments
  getDepartments: (params: DepartmentListParams): Promise<PageResponse<OrgDepartment>> => {
    const qs = buildQuery({
      page: params.page,
      size: params.size,
      search: params.search?.trim(),
      isActive: params.isActive,
    });
    return apiClient<PageResponse<OrgDepartment>>(`${ENDPOINTS.DEPARTMENTS}${qs}`);
  },

  createDepartment: (payload: CreateDepartmentPayload): Promise<OrgDepartment> =>
    apiClient<OrgDepartment>(ENDPOINTS.DEPARTMENTS, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateDepartment: (id: string, payload: UpdateDepartmentPayload): Promise<OrgDepartment> =>
    apiClient<OrgDepartment>(`${ENDPOINTS.DEPARTMENTS}/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  updateDepartmentStatus: (id: string, isActive: boolean): Promise<OrgDepartment> =>
    apiClient<OrgDepartment>(`${ENDPOINTS.DEPARTMENTS}/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    }),

  // Approval Groups
  getApprovalGroups: (params: ApprovalGroupListParams): Promise<PageResponse<OrgApprovalGroup>> => {
    const qs = buildQuery({
      page: params.page,
      size: params.size,
      search: params.search?.trim(),
      isActive: params.isActive,
    });
    return apiClient<PageResponse<OrgApprovalGroup>>(`${ENDPOINTS.APPROVAL_GROUPS}${qs}`);
  },

  createApprovalGroup: (payload: CreateApprovalGroupPayload): Promise<OrgApprovalGroup> =>
    apiClient<OrgApprovalGroup>(ENDPOINTS.APPROVAL_GROUPS, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateApprovalGroup: (id: string, payload: UpdateApprovalGroupPayload): Promise<OrgApprovalGroup> =>
    apiClient<OrgApprovalGroup>(`${ENDPOINTS.APPROVAL_GROUPS}/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  updateApprovalGroupStatus: (id: string, isActive: boolean): Promise<OrgApprovalGroup> =>
    apiClient<OrgApprovalGroup>(`${ENDPOINTS.APPROVAL_GROUPS}/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    }),

  getGroupMembers: async (groupId: string): Promise<GroupMember[]> =>
    (await apiClient<OrgApprovalGroup>(`${ENDPOINTS.APPROVAL_GROUPS}/${groupId}`)).members,

  addGroupMember: (groupId: string, userId: string): Promise<OrgApprovalGroup> =>
    updateGroupMembership(groupId, userId, true),

  removeGroupMember: (groupId: string, userId: string): Promise<OrgApprovalGroup> =>
    updateGroupMembership(groupId, userId, false),
};

async function updateGroupMembership(groupId: string, userId: string, add: boolean) {
  const path = `${ENDPOINTS.APPROVAL_GROUPS}/${groupId}`;
  const [group, user] = await Promise.all([apiClient<OrgApprovalGroup>(path), apiClient<OrgUser>(`${ENDPOINTS.USERS}/${userId}`)]);
  const members = new Set(group.members.map((member) => member.id));
  if (add) members.add(userId);
  else members.delete(userId);
  return apiClient<OrgApprovalGroup>(path, {
    method: 'PATCH',
    body: JSON.stringify({ memberIds: [...members], memberVersions: { [userId]: user.lockVersion } }),
  });
}

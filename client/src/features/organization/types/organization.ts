import { RoleCode } from '@/shared/types/auth';

export const SYSTEM_ROLES: { value: RoleCode; label: string; description: string }[] = [
  { value: 'ROLE_EMPLOYEE', label: 'Nhân viên (EMPLOYEE)', description: 'Tạo và theo dõi hồ sơ yêu cầu' },
  { value: 'ROLE_APPROVER', label: 'Người phê duyệt (APPROVER)', description: 'Nhận và xử lý tác vụ phê duyệt' },
  { value: 'ROLE_ADMIN', label: 'Quản trị viên (ADMIN)', description: 'Quản trị hệ thống, người dùng, tổ chức' },
];

export interface OrgUser {
  id: string;
  username: string;
  email: string;
  fullName: string;
  departmentId?: string | null;
  departmentName?: string | null;
  managerId?: string | null;
  managerName?: string | null;
  isActive: boolean;
  roles: RoleCode[];
  lockVersion: number;
  createdAt: string;
}

export interface UserListParams {
  page: number;
  size: number;
  search?: string;
  departmentId?: string;
  role?: RoleCode | '';
  isActive?: '' | 'true' | 'false';
}

export interface CreateUserPayload {
  username: string;
  email: string;
  password: string;
  fullName: string;
  departmentId: number | null;
  managerId: number | null;
  roles: RoleCode[];
  isActive: boolean;
}

export interface UpdateUserPayload {
  email: string;
  fullName: string;
  departmentId: number | null;
  managerId: number | null;
  roles: RoleCode[];
  lockVersion?: number;
}

export interface OrgDepartment {
  id: string;
  code: string;
  name: string;
  parentId?: string | null;
  parentName?: string | null;
  managerId?: string | null;
  managerName?: string | null;
  isActive: boolean;
}

export interface DepartmentListParams {
  page: number;
  size: number;
  search?: string;
  isActive?: '' | 'true' | 'false';
}

export interface CreateDepartmentPayload {
  code: string;
  name: string;
  parentId: number | null;
  managerId: number | null;
  isActive: boolean;
}

export interface UpdateDepartmentPayload {
  code: string;
  name: string;
  parentId: number | null;
  managerId: number | null;
}

export interface GroupMember {
  id: string;
  username: string;
  fullName: string;
}

export interface OrgApprovalGroup {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  memberCount: number;
  members: GroupMember[];
}

export interface ApprovalGroupListParams {
  page: number;
  size: number;
  search?: string;
  isActive?: '' | 'true' | 'false';
}

export interface CreateApprovalGroupPayload {
  code: string;
  name: string;
  isActive: boolean;
}

export interface UpdateApprovalGroupPayload {
  code: string;
  name: string;
}

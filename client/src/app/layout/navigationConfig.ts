import React from 'react';
import {
  Bell,
  FilePlus2,
  FileText,
  GitBranch,
  History,
  Inbox,
  LayoutDashboard,
  ListChecks,
  ShieldAlert,
  Users,
} from 'lucide-react';
import type { SquircleTone } from '@/shared/ui/SquircleIcon3D';

export type WorkspaceModuleId = 'request' | 'workflow' | 'bpm' | 'admin' | 'general';

export type RoleCode = 'ROLE_EMPLOYEE' | 'ROLE_APPROVER' | 'ROLE_ADMIN';

export type NavIconComponent = React.ComponentType<{
  className?: string;
  'aria-hidden'?: boolean | 'true' | 'false';
}>;

export interface WorkspaceNavItem {
  id: string;
  to: string;
  label: string;
  description: string;
  module: WorkspaceModuleId;
  tone: SquircleTone;
  icon: NavIconComponent;
  exact?: boolean;
  allowedRoles?: RoleCode[];
  keywords?: string[];
}

export interface WorkspaceModuleMeta {
  id: WorkspaceModuleId;
  label: string;
  shortLabel: string;
  description: string;
  tone: SquircleTone;
  icon: NavIconComponent;
  defaultPath: (hasRole: (role: RoleCode) => boolean) => string;
  requiredRole?: RoleCode;
}

export const WORKSPACE_MODULES: WorkspaceModuleMeta[] = [
  {
    id: 'request',
    label: 'Request',
    shortLabel: 'Request',
    description: 'Tiếp nhận & phê duyệt đề xuất',
    tone: 'indigo',
    icon: FileText,
    defaultPath: (hasRole) => {
      if (hasRole('ROLE_EMPLOYEE')) return '/my-requests';
      if (hasRole('ROLE_APPROVER')) return '/inbox';
      if (hasRole('ROLE_ADMIN')) return '/request-register';
      return '/my-requests/following';
    },
  },
  {
    id: 'workflow',
    label: 'Workflow',
    shortLabel: 'Workflow',
    description: 'Bảng giai đoạn & xử lý công việc',
    tone: 'blue',
    icon: ListChecks,
    defaultPath: () => '/workflow-board',
  },
  {
    id: 'bpm',
    label: 'BPM',
    shortLabel: 'BPM',
    description: 'Thiết kế quy trình & bàn giao',
    tone: 'cyan',
    icon: GitBranch,
    requiredRole: 'ROLE_ADMIN',
    defaultPath: () => '/bpm',
  },
  {
    id: 'admin',
    label: 'Quản trị hệ thống',
    shortLabel: 'Quản trị',
    description: 'Dashboard, điều phối & tổ chức',
    tone: 'violet',
    icon: LayoutDashboard,
    requiredRole: 'ROLE_ADMIN',
    defaultPath: () => '/dashboard',
  },
];

export const WORKSPACE_NAV_ITEMS: WorkspaceNavItem[] = [
  {
    id: 'my-requests',
    to: '/my-requests',
    label: 'Hồ sơ của tôi',
    description: 'Danh sách đề xuất đã tạo và đang theo dõi tiến độ',
    module: 'request',
    tone: 'indigo',
    icon: FileText,
    exact: true,
    allowedRoles: ['ROLE_EMPLOYEE'],
    keywords: ['ho so', 'de xuat', 'request', 'my requests'],
  },
  {
    id: 'create-request',
    to: '/my-requests/new',
    label: 'Tạo hồ sơ mới',
    description: 'Khởi tạo đề xuất mới theo mẫu quy trình đang phát hành',
    module: 'request',
    tone: 'indigo',
    icon: FilePlus2,
    allowedRoles: ['ROLE_EMPLOYEE'],
    keywords: ['tao moi', 'gui de xuat', 'create request'],
  },
  {
    id: 'inbox',
    to: '/inbox',
    label: 'Hộp thư duyệt',
    description: 'Phê duyệt nhiệm vụ cá nhân, nhận việc nhóm và kiểm soát SLA',
    module: 'request',
    tone: 'indigo',
    icon: Inbox,
    allowedRoles: ['ROLE_APPROVER'],
    keywords: ['duyet', 'inbox', 'claim', 'phe duyet'],
  },
  {
    id: 'request-register',
    to: '/request-register',
    label: 'Hồ sơ được xem',
    description: 'Tra cứu các đề xuất trong phạm vi phân quyền',
    module: 'request',
    tone: 'indigo',
    icon: FileText,
    allowedRoles: ['ROLE_ADMIN', 'ROLE_APPROVER'],
    keywords: ['ho so duoc xem', 'register', 'tra cuu'],
  },
  {
    id: 'following',
    to: '/my-requests/following',
    label: 'Hồ sơ theo dõi',
    description: 'Theo dõi diễn biến các hồ sơ có liên quan',
    module: 'request',
    tone: 'indigo',
    icon: FileText,
    keywords: ['theo doi', 'following'],
  },
  {
    id: 'workflow-board',
    to: '/workflow-board',
    label: 'Bảng giai đoạn',
    description: 'Theo dõi các giai đoạn thực thi công việc theo luồng',
    module: 'workflow',
    tone: 'blue',
    icon: ListChecks,
    keywords: ['workflow', 'bang giai doan', 'stage', 'kanban'],
  },
  {
    id: 'bpm-designer',
    to: '/bpm',
    label: 'Thiết kế quy trình',
    description: 'Thiết kế đồ thị node thực thi và xuất bản phiên bản BPM',
    module: 'bpm',
    tone: 'cyan',
    icon: GitBranch,
    exact: true,
    allowedRoles: ['ROLE_ADMIN'],
    keywords: ['bpm', 'thiet ke', 'designer', 'quy trinh'],
  },
  {
    id: 'bpm-handoffs',
    to: '/bpm/handoffs',
    label: 'Lịch sử bàn giao',
    description: 'Giám sát và chạy lại các lượt bàn giao từ Request sang Workflow',
    module: 'bpm',
    tone: 'cyan',
    icon: History,
    allowedRoles: ['ROLE_ADMIN'],
    keywords: ['ban giao', 'handoff', 'retry'],
  },
  {
    id: 'dashboard',
    to: '/dashboard',
    label: 'Dashboard',
    description: 'Thống kê vận hành UTC+7 và drill-down chi tiết',
    module: 'admin',
    tone: 'violet',
    icon: LayoutDashboard,
    allowedRoles: ['ROLE_ADMIN'],
    keywords: ['dashboard', 'bao cao', 'thong ke'],
  },
  {
    id: 'coordination',
    to: '/coordination',
    label: 'Điều phối & Sự cố',
    description: 'Xử lý tác vụ thiếu người duyệt và lỗi định tuyến',
    module: 'admin',
    tone: 'violet',
    icon: ShieldAlert,
    allowedRoles: ['ROLE_ADMIN'],
    keywords: ['dieu phoi', 'su co', 'incident', 'reassign'],
  },
  {
    id: 'organization',
    to: '/organization',
    label: 'Tài khoản & Nhóm',
    description: 'Quản trị phòng ban, người dùng và nhóm phê duyệt',
    module: 'admin',
    tone: 'violet',
    icon: Users,
    allowedRoles: ['ROLE_ADMIN'],
    keywords: ['tai khoan', 'nhom', 'phong ban', 'organization'],
  },
  {
    id: 'audit',
    to: '/audit',
    label: 'Nhật ký kiểm toán',
    description: 'Truy vết lịch sử thao tác và sự kiện hệ thống',
    module: 'admin',
    tone: 'violet',
    icon: History,
    allowedRoles: ['ROLE_ADMIN'],
    keywords: ['audit', 'kiem toan', 'log'],
  },
  {
    id: 'notifications',
    to: '/notifications',
    label: 'Thông báo',
    description: 'Trung tâm thông báo xử lý và nhắc hạn SLA',
    module: 'general',
    tone: 'amber',
    icon: Bell,
    keywords: ['thong bao', 'notifications', 'sla'],
  },
];

export function filterNavItemsByRole(
  items: WorkspaceNavItem[],
  hasRole: (role: RoleCode) => boolean
): WorkspaceNavItem[] {
  return items.filter(
    (item) => !item.allowedRoles || item.allowedRoles.some((role) => hasRole(role))
  );
}

export function resolveActiveModule(pathname: string): WorkspaceModuleId {
  if (
    pathname.startsWith('/workflow-board') ||
    pathname.startsWith('/workflow-stages') ||
    pathname.startsWith('/workflow-tasks')
  ) {
    return 'workflow';
  }
  if (
    pathname.startsWith('/bpm') ||
    pathname.startsWith('/workflow-designer') ||
    pathname.startsWith('/workflows')
  ) {
    return 'bpm';
  }
  if (
    pathname.startsWith('/dashboard') ||
    pathname.startsWith('/coordination') ||
    pathname.startsWith('/organization') ||
    pathname.startsWith('/audit')
  ) {
    return 'admin';
  }
  if (pathname.startsWith('/notifications')) {
    return 'general';
  }
  return 'request';
}

export function resolveBreadcrumb(pathname: string): {
  moduleLabel: string;
  pageLabel: string;
  moduleId: WorkspaceModuleId;
} {
  const moduleId = resolveActiveModule(pathname);
  const moduleMeta = WORKSPACE_MODULES.find((m) => m.id === moduleId);

  if (pathname === '/my-requests/new') {
    return { moduleId, moduleLabel: 'Request', pageLabel: 'Tạo hồ sơ mới' };
  }
  if (pathname === '/my-requests/following') {
    return { moduleId, moduleLabel: 'Request', pageLabel: 'Hồ sơ theo dõi' };
  }
  if (pathname.startsWith('/my-requests/')) {
    return { moduleId, moduleLabel: 'Request', pageLabel: 'Chi tiết hồ sơ' };
  }
  if (pathname.startsWith('/inbox/')) {
    return { moduleId, moduleLabel: 'Request', pageLabel: 'Chi tiết nhiệm vụ' };
  }
  if (pathname === '/workflow-board/new') {
    return { moduleId, moduleLabel: 'Workflow', pageLabel: 'Tạo nhiệm vụ Workflow' };
  }
  if (pathname.startsWith('/workflow-board/') || pathname.startsWith('/workflow-stages/')) {
    return { moduleId, moduleLabel: 'Workflow', pageLabel: 'Chi tiết bảng giai đoạn' };
  }
  if (pathname.startsWith('/workflow-tasks/')) {
    return { moduleId, moduleLabel: 'Workflow', pageLabel: 'Chi tiết nhiệm vụ Workflow' };
  }
  if (pathname.startsWith('/bpm/handoffs')) {
    return { moduleId, moduleLabel: 'BPM', pageLabel: 'Lịch sử bàn giao' };
  }
  if (pathname.startsWith('/bpm/') || pathname.startsWith('/workflow-designer/')) {
    return { moduleId, moduleLabel: 'BPM', pageLabel: 'Trình thiết kế thực thi' };
  }
  if (pathname.startsWith('/workflows/')) {
    return { moduleId, moduleLabel: 'BPM', pageLabel: 'Chi tiết phiên bản quy trình' };
  }
  if (pathname === '/workflows') {
    return { moduleId, moduleLabel: 'BPM', pageLabel: 'Danh sách quy trình' };
  }

  const matched = WORKSPACE_NAV_ITEMS.find((item) =>
    item.exact ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`)
  );

  return {
    moduleId,
    moduleLabel: moduleMeta?.label ?? 'Chung',
    pageLabel: matched?.label ?? 'Không gian làm việc',
  };
}

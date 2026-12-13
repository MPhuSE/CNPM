import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building, Plus, Search, Shield, Users, RefreshCw } from 'lucide-react';
import { ApiError } from '@/shared/api/client';
import { useAuth } from '@/app/providers/AuthProvider';
import { Card } from '@/shared/ui/Card';
import { Button } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { Select } from '@/shared/ui/Select';
import { Alert } from '@/shared/ui/Alert';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { RoleCode } from '@/shared/types/auth';
import { extractApiErrorMessage, loadOrganizationOptions, organizationApi } from '../api/organizationApi';
import {
  CreateApprovalGroupPayload,
  CreateDepartmentPayload,
  CreateUserPayload,
  OrgApprovalGroup,
  OrgDepartment,
  OrgUser,
  SYSTEM_ROLES,
  UpdateApprovalGroupPayload,
  UpdateDepartmentPayload,
  UpdateUserPayload,
} from '../types/organization';
import { UserTable } from '../components/UserTable';
import { UserForm } from '../components/UserForm';
import { DepartmentTable } from '../components/DepartmentTable';
import { DepartmentForm } from '../components/DepartmentForm';
import { ApprovalGroupTable } from '../components/ApprovalGroupTable';
import { ApprovalGroupForm } from '../components/ApprovalGroupForm';
import { GroupMembersDialog } from '../components/GroupMembersDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PaginationBar } from '../components/PaginationBar';

type OrgTab = 'users' | 'departments' | 'groups';

const PAGE_SIZE = 10;

export const OrganizationPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { refreshCurrentUser } = useAuth();
  const [tab, setTab] = useState<OrgTab>('users');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // User filters & pagination
  const [userSearch, setUserSearch] = useState('');
  const [userDeptFilter, setUserDeptFilter] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<RoleCode | ''>('');
  const [userStatusFilter, setUserStatusFilter] = useState<'' | 'true' | 'false'>('');
  const [userPage, setUserPage] = useState(0);

  // Department filters & pagination
  const [deptSearch, setDeptSearch] = useState('');
  const [deptStatusFilter, setDeptStatusFilter] = useState<'' | 'true' | 'false'>('');
  const [deptPage, setDeptPage] = useState(0);

  // Group filters & pagination
  const [groupSearch, setGroupSearch] = useState('');
  const [groupStatusFilter, setGroupStatusFilter] = useState<'' | 'true' | 'false'>('');
  const [groupPage, setGroupPage] = useState(0);

  // Modals state
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<OrgUser | null>(null);
  const [userFormError, setUserFormError] = useState<string | null>(null);

  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<OrgDepartment | null>(null);
  const [deptFormError, setDeptFormError] = useState<string | null>(null);

  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<OrgApprovalGroup | null>(null);
  const [groupFormError, setGroupFormError] = useState<string | null>(null);

  const [membersGroup, setMembersGroup] = useState<OrgApprovalGroup | null>(null);

  // Confirmation dialog state
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    variant: 'danger' | 'primary';
    onConfirm: () => void;
  } | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const handleAuthError = (err: unknown) => {
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      refreshCurrentUser();
    }
  };

  // Main paginated queries
  const usersQuery = useQuery({
    queryKey: ['org-users', userPage, userSearch, userDeptFilter, userRoleFilter, userStatusFilter],
    queryFn: () =>
      organizationApi.getUsers({
        page: userPage,
        size: PAGE_SIZE,
        search: userSearch,
        departmentId: userDeptFilter,
        role: userRoleFilter,
        isActive: userStatusFilter,
      }),
    enabled: tab === 'users',
  });

  const deptsQuery = useQuery({
    queryKey: ['org-departments', deptPage, deptSearch, deptStatusFilter],
    queryFn: () =>
      organizationApi.getDepartments({
        page: deptPage,
        size: PAGE_SIZE,
        search: deptSearch,
        isActive: deptStatusFilter,
      }),
    enabled: tab === 'departments',
  });

  const groupsQuery = useQuery({
    queryKey: ['org-groups', groupPage, groupSearch, groupStatusFilter],
    queryFn: () =>
      organizationApi.getApprovalGroups({
        page: groupPage,
        size: PAGE_SIZE,
        search: groupSearch,
        isActive: groupStatusFilter,
      }),
    enabled: tab === 'groups',
  });

  // Lookup lists for dropdowns (real data from API)
  const allDeptsQuery = useQuery({
    queryKey: ['org-departments-all'],
    queryFn: () => loadOrganizationOptions(organizationApi.getDepartments),
  });

  const allUsersQuery = useQuery({
    queryKey: ['org-users-all'],
    queryFn: () => loadOrganizationOptions(organizationApi.getUsers),
  });

  // Watch query errors for 401/403
  useEffect(() => {
    if (usersQuery.error) handleAuthError(usersQuery.error);
  }, [usersQuery.error]);
  useEffect(() => {
    if (deptsQuery.error) handleAuthError(deptsQuery.error);
  }, [deptsQuery.error]);
  useEffect(() => {
    if (groupsQuery.error) handleAuthError(groupsQuery.error);
  }, [groupsQuery.error]);

  const invalidateUsers = () => {
    queryClient.invalidateQueries({ queryKey: ['org-users'] });
    queryClient.invalidateQueries({ queryKey: ['org-users-all'] });
  };

  const invalidateDepartments = () => {
    queryClient.invalidateQueries({ queryKey: ['org-departments'] });
    queryClient.invalidateQueries({ queryKey: ['org-departments-all'] });
    queryClient.invalidateQueries({ queryKey: ['org-users'] });
  };

  const invalidateGroups = () => {
    queryClient.invalidateQueries({ queryKey: ['org-groups'] });
  };

  // User mutations
  const createUserMut = useMutation({
    mutationFn: (payload: CreateUserPayload) => organizationApi.createUser(payload),
    onSuccess: (created) => {
      setUserModalOpen(false);
      setUserFormError(null);
      setToast({ type: 'success', message: `Đã tạo tài khoản @${created.username} thành công.` });
      invalidateUsers();
    },
    onError: (err) => {
      handleAuthError(err);
      setUserFormError(extractApiErrorMessage(err));
    },
  });

  const updateUserMut = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateUserPayload }) =>
      organizationApi.updateUser(id, payload),
    onSuccess: (updated) => {
      setUserModalOpen(false);
      setEditingUser(null);
      setUserFormError(null);
      setToast({ type: 'success', message: `Đã cập nhật tài khoản @${updated.username}.` });
      invalidateUsers();
    },
    onError: (err) => {
      handleAuthError(err);
      setUserFormError(extractApiErrorMessage(err));
    },
  });

  const toggleUserStatusMut = useMutation({
    mutationFn: ({ id, isActive, lockVersion }: { id: string; isActive: boolean; lockVersion: number }) =>
      organizationApi.updateUserStatus(id, isActive, lockVersion),
    onSuccess: (updated) => {
      setConfirmState(null);
      setConfirmError(null);
      setToast({
        type: 'success',
        message: `Đã ${updated.isActive ? 'kích hoạt' : 'vô hiệu hóa'} tài khoản @${updated.username}.`,
      });
      invalidateUsers();
    },
    onError: (err) => {
      handleAuthError(err);
      setConfirmError(extractApiErrorMessage(err));
    },
  });

  // Department mutations
  const createDeptMut = useMutation({
    mutationFn: (payload: CreateDepartmentPayload) => organizationApi.createDepartment(payload),
    onSuccess: (created) => {
      setDeptModalOpen(false);
      setDeptFormError(null);
      setToast({ type: 'success', message: `Đã tạo phòng ban ${created.code} - ${created.name}.` });
      invalidateDepartments();
    },
    onError: (err) => {
      handleAuthError(err);
      setDeptFormError(extractApiErrorMessage(err));
    },
  });

  const updateDeptMut = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateDepartmentPayload }) =>
      organizationApi.updateDepartment(id, payload),
    onSuccess: (updated) => {
      setDeptModalOpen(false);
      setEditingDept(null);
      setDeptFormError(null);
      setToast({ type: 'success', message: `Đã cập nhật phòng ban ${updated.code}.` });
      invalidateDepartments();
    },
    onError: (err) => {
      handleAuthError(err);
      setDeptFormError(extractApiErrorMessage(err));
    },
  });

  const toggleDeptStatusMut = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      organizationApi.updateDepartmentStatus(id, isActive),
    onSuccess: (updated) => {
      setConfirmState(null);
      setConfirmError(null);
      setToast({
        type: 'success',
        message: `Đã ${updated.isActive ? 'kích hoạt' : 'vô hiệu hóa'} phòng ban ${updated.code}.`,
      });
      invalidateDepartments();
    },
    onError: (err) => {
      handleAuthError(err);
      setConfirmError(extractApiErrorMessage(err));
    },
  });

  // Approval Group mutations
  const createGroupMut = useMutation({
    mutationFn: (payload: CreateApprovalGroupPayload) => organizationApi.createApprovalGroup(payload),
    onSuccess: (created) => {
      setGroupModalOpen(false);
      setGroupFormError(null);
      setToast({ type: 'success', message: `Đã tạo nhóm phê duyệt ${created.code}.` });
      invalidateGroups();
    },
    onError: (err) => {
      handleAuthError(err);
      setGroupFormError(extractApiErrorMessage(err));
    },
  });

  const updateGroupMut = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateApprovalGroupPayload }) =>
      organizationApi.updateApprovalGroup(id, payload),
    onSuccess: (updated) => {
      setGroupModalOpen(false);
      setEditingGroup(null);
      setGroupFormError(null);
      setToast({ type: 'success', message: `Đã cập nhật nhóm phê duyệt ${updated.code}.` });
      invalidateGroups();
    },
    onError: (err) => {
      handleAuthError(err);
      setGroupFormError(extractApiErrorMessage(err));
    },
  });

  const toggleGroupStatusMut = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      organizationApi.updateApprovalGroupStatus(id, isActive),
    onSuccess: (updated) => {
      setConfirmState(null);
      setConfirmError(null);
      setToast({
        type: 'success',
        message: `Đã ${updated.isActive ? 'kích hoạt' : 'vô hiệu hóa'} nhóm ${updated.code}.`,
      });
      invalidateGroups();
    },
    onError: (err) => {
      handleAuthError(err);
      setConfirmError(extractApiErrorMessage(err));
    },
  });

  const allDepartments = allDeptsQuery.data ?? [];
  const allUsers = allUsersQuery.data ?? [];

  const handleToggleUserStatus = (u: OrgUser) => {
    setConfirmError(null);
    setConfirmState({
      title: u.isActive ? 'Xác nhận vô hiệu hóa tài khoản' : 'Xác nhận kích hoạt tài khoản',
      message: u.isActive
        ? `Bạn có chắc muốn vô hiệu hóa tài khoản @${u.username} (${u.fullName})? Người dùng sẽ bị đăng xuất và không thể truy cập hệ thống.`
        : `Bạn có chắc muốn kích hoạt lại tài khoản @${u.username} (${u.fullName})?`,
      confirmLabel: u.isActive ? 'Vô hiệu hóa' : 'Kích hoạt',
      variant: u.isActive ? 'danger' : 'primary',
      onConfirm: () => toggleUserStatusMut.mutate({ id: u.id, isActive: !u.isActive, lockVersion: u.lockVersion }),
    });
  };

  const handleToggleDeptStatus = (d: OrgDepartment) => {
    setConfirmError(null);
    setConfirmState({
      title: d.isActive ? 'Xác nhận vô hiệu hóa phòng ban' : 'Xác nhận kích hoạt phòng ban',
      message: d.isActive
        ? `Bạn có chắc muốn vô hiệu hóa phòng ban ${d.code} (${d.name})?`
        : `Bạn có chắc muốn kích hoạt lại phòng ban ${d.code} (${d.name})?`,
      confirmLabel: d.isActive ? 'Vô hiệu hóa' : 'Kích hoạt',
      variant: d.isActive ? 'danger' : 'primary',
      onConfirm: () => toggleDeptStatusMut.mutate({ id: d.id, isActive: !d.isActive }),
    });
  };

  const handleToggleGroupStatus = (g: OrgApprovalGroup) => {
    setConfirmError(null);
    setConfirmState({
      title: g.isActive ? 'Xác nhận vô hiệu hóa nhóm phê duyệt' : 'Xác nhận kích hoạt nhóm phê duyệt',
      message: g.isActive
        ? `Bạn có chắc muốn vô hiệu hóa nhóm ${g.code} (${g.name})?`
        : `Bạn có chắc muốn kích hoạt lại nhóm ${g.code} (${g.name})?`,
      confirmLabel: g.isActive ? 'Vô hiệu hóa' : 'Kích hoạt',
      variant: g.isActive ? 'danger' : 'primary',
      onConfirm: () => toggleGroupStatusMut.mutate({ id: g.id, isActive: !g.isActive }),
    });
  };

  const isConfirmLoading =
    toggleUserStatusMut.isPending || toggleDeptStatusMut.isPending || toggleGroupStatusMut.isPending;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Quản trị Tài khoản &amp; Tổ chức</h1>
          <p className="text-sm text-gray-500 mt-1">
            Quản lý người dùng, phân quyền vai trò, phòng ban và nhóm phê duyệt (Finance, Accounting, IT)
          </p>
        </div>

        <div className="flex items-center gap-2">
          {tab === 'users' && (
            <Button
              onClick={() => {
                setEditingUser(null);
                setUserFormError(null);
                setUserModalOpen(true);
              }}
              className="gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Tạo tài khoản
            </Button>
          )}
          {tab === 'departments' && (
            <Button
              onClick={() => {
                setEditingDept(null);
                setDeptFormError(null);
                setDeptModalOpen(true);
              }}
              className="gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Tạo phòng ban
            </Button>
          )}
          {tab === 'groups' && (
            <Button
              onClick={() => {
                setEditingGroup(null);
                setGroupFormError(null);
                setGroupModalOpen(true);
              }}
              className="gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Tạo nhóm phê duyệt
            </Button>
          )}
        </div>
      </div>

      {toast && (
        <Alert variant={toast.type} className="flex items-center justify-between">
          <span>{toast.message}</span>
        </Alert>
      )}

      {/* Tabs */}
      <div className="flex overflow-x-auto border-b border-gray-200">
        <button
          type="button"
          onClick={() => setTab('users')}
          className={`flex items-center gap-2 py-3 px-5 text-sm font-semibold border-b-2 whitespace-nowrap transition-colors ${
            tab === 'users'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <Users className="w-4 h-4" />
          Người dùng &amp; Vai trò
        </button>

        <button
          type="button"
          onClick={() => setTab('departments')}
          className={`flex items-center gap-2 py-3 px-5 text-sm font-semibold border-b-2 whitespace-nowrap transition-colors ${
            tab === 'departments'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <Building className="w-4 h-4" />
          Phòng ban
        </button>

        <button
          type="button"
          onClick={() => setTab('groups')}
          className={`flex items-center gap-2 py-3 px-5 text-sm font-semibold border-b-2 whitespace-nowrap transition-colors ${
            tab === 'groups'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <Shield className="w-4 h-4" />
          Nhóm phê duyệt
        </button>
      </div>

      {/* USERS TAB */}
      {tab === 'users' && (
        <Card>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={userSearch}
                onChange={(e) => {
                  setUserSearch(e.target.value);
                  setUserPage(0);
                }}
                placeholder="Tìm username, họ tên, email..."
                className="pl-9"
              />
            </div>

            <Select
              aria-label="Lọc người dùng theo phòng ban"
              value={userDeptFilter}
              onChange={(e) => {
                setUserDeptFilter(e.target.value);
                setUserPage(0);
              }}
              options={[
                { value: '', label: 'Tất cả phòng ban' },
                ...allDepartments.map((d) => ({ value: d.id, label: `${d.code} - ${d.name}` })),
              ]}
            />

            <Select
              value={userRoleFilter}
              onChange={(e) => {
                setUserRoleFilter(e.target.value as RoleCode | '');
                setUserPage(0);
              }}
              options={[
                { value: '', label: 'Tất cả vai trò' },
                ...SYSTEM_ROLES.map((r) => ({ value: r.value, label: r.label })),
              ]}
            />

            <Select
              value={userStatusFilter}
              onChange={(e) => {
                setUserStatusFilter(e.target.value as '' | 'true' | 'false');
                setUserPage(0);
              }}
              options={[
                { value: '', label: 'Tất cả trạng thái' },
                { value: 'true', label: 'Đang hoạt động' },
                { value: 'false', label: 'Đã vô hiệu hóa' },
              ]}
            />
          </div>

          {usersQuery.isLoading ? (
            <LoadingSpinner label="Đang tải danh sách người dùng..." />
          ) : usersQuery.isError ? (
            <Alert variant="error" title="Không thể tải danh sách người dùng">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                <span>{extractApiErrorMessage(usersQuery.error)}</span>
                <Button size="sm" variant="outline" onClick={() => usersQuery.refetch()} className="gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5" />
                  Thử lại
                </Button>
              </div>
            </Alert>
          ) : !usersQuery.data || usersQuery.data.items.length === 0 ? (
            <div className="py-12 text-center text-gray-500">
              <Users className="w-8 h-8 text-gray-300 mx-auto mb-2" />
              <p className="text-sm font-medium">Không tìm thấy tài khoản nào phù hợp.</p>
            </div>
          ) : (
            <>
              <UserTable
                users={usersQuery.data.items}
                onEdit={(u) => {
                  setEditingUser(u);
                  setUserFormError(null);
                  setUserModalOpen(true);
                }}
                onToggleStatus={handleToggleUserStatus}
              />
              <PaginationBar
                page={usersQuery.data.page}
                size={usersQuery.data.size}
                total={usersQuery.data.total}
                onPageChange={setUserPage}
              />
            </>
          )}
        </Card>
      )}

      {/* DEPARTMENTS TAB */}
      {tab === 'departments' && (
        <Card>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-5">
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={deptSearch}
                onChange={(e) => {
                  setDeptSearch(e.target.value);
                  setDeptPage(0);
                }}
                placeholder="Tìm mã hoặc tên phòng ban..."
                className="pl-9"
              />
            </div>

            <Select
              value={deptStatusFilter}
              onChange={(e) => {
                setDeptStatusFilter(e.target.value as '' | 'true' | 'false');
                setDeptPage(0);
              }}
              options={[
                { value: '', label: 'Tất cả trạng thái' },
                { value: 'true', label: 'Đang hoạt động' },
                { value: 'false', label: 'Đã vô hiệu hóa' },
              ]}
            />
          </div>

          {deptsQuery.isLoading ? (
            <LoadingSpinner label="Đang tải danh sách phòng ban..." />
          ) : deptsQuery.isError ? (
            <Alert variant="error" title="Không thể tải danh sách phòng ban">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                <span>{extractApiErrorMessage(deptsQuery.error)}</span>
                <Button size="sm" variant="outline" onClick={() => deptsQuery.refetch()} className="gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5" />
                  Thử lại
                </Button>
              </div>
            </Alert>
          ) : !deptsQuery.data || deptsQuery.data.items.length === 0 ? (
            <div className="py-12 text-center text-gray-500">
              <Building className="w-8 h-8 text-gray-300 mx-auto mb-2" />
              <p className="text-sm font-medium">Chưa có phòng ban nào phù hợp.</p>
            </div>
          ) : (
            <>
              <DepartmentTable
                departments={deptsQuery.data.items}
                onEdit={(d) => {
                  setEditingDept(d);
                  setDeptFormError(null);
                  setDeptModalOpen(true);
                }}
                onToggleStatus={handleToggleDeptStatus}
              />
              <PaginationBar
                page={deptsQuery.data.page}
                size={deptsQuery.data.size}
                total={deptsQuery.data.total}
                onPageChange={setDeptPage}
              />
            </>
          )}
        </Card>
      )}

      {/* APPROVAL GROUPS TAB */}
      {tab === 'groups' && (
        <Card>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-5">
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={groupSearch}
                onChange={(e) => {
                  setGroupSearch(e.target.value);
                  setGroupPage(0);
                }}
                placeholder="Tìm mã hoặc tên nhóm phê duyệt..."
                className="pl-9"
              />
            </div>

            <Select
              value={groupStatusFilter}
              onChange={(e) => {
                setGroupStatusFilter(e.target.value as '' | 'true' | 'false');
                setGroupPage(0);
              }}
              options={[
                { value: '', label: 'Tất cả trạng thái' },
                { value: 'true', label: 'Đang hoạt động' },
                { value: 'false', label: 'Đã vô hiệu hóa' },
              ]}
            />
          </div>

          {groupsQuery.isLoading ? (
            <LoadingSpinner label="Đang tải danh sách nhóm phê duyệt..." />
          ) : groupsQuery.isError ? (
            <Alert variant="error" title="Không thể tải danh sách nhóm phê duyệt">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                <span>{extractApiErrorMessage(groupsQuery.error)}</span>
                <Button size="sm" variant="outline" onClick={() => groupsQuery.refetch()} className="gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5" />
                  Thử lại
                </Button>
              </div>
            </Alert>
          ) : !groupsQuery.data || groupsQuery.data.items.length === 0 ? (
            <div className="py-12 text-center text-gray-500">
              <Shield className="w-8 h-8 text-gray-300 mx-auto mb-2" />
              <p className="text-sm font-medium">Chưa có nhóm phê duyệt nào phù hợp.</p>
            </div>
          ) : (
            <>
              <ApprovalGroupTable
                groups={groupsQuery.data.items}
                onEdit={(g) => {
                  setEditingGroup(g);
                  setGroupFormError(null);
                  setGroupModalOpen(true);
                }}
                onManageMembers={(g) => setMembersGroup(g)}
                onToggleStatus={handleToggleGroupStatus}
              />
              <PaginationBar
                page={groupsQuery.data.page}
                size={groupsQuery.data.size}
                total={groupsQuery.data.total}
                onPageChange={setGroupPage}
              />
            </>
          )}
        </Card>
      )}

      {/* Forms & Dialogs */}
      <UserForm
        isOpen={userModalOpen}
        onClose={() => {
          setUserModalOpen(false);
          setEditingUser(null);
          setUserFormError(null);
        }}
        editingUser={editingUser}
        departments={allDepartments}
        managers={allUsers}
        isSubmitting={createUserMut.isPending || updateUserMut.isPending}
        serverError={userFormError}
        onCreate={(payload) => createUserMut.mutate(payload)}
        onUpdate={(id, payload) => updateUserMut.mutate({ id, payload })}
      />

      <DepartmentForm
        isOpen={deptModalOpen}
        onClose={() => {
          setDeptModalOpen(false);
          setEditingDept(null);
          setDeptFormError(null);
        }}
        editingDepartment={editingDept}
        departments={allDepartments}
        users={allUsers}
        isSubmitting={createDeptMut.isPending || updateDeptMut.isPending}
        serverError={deptFormError}
        onCreate={(payload) => createDeptMut.mutate(payload)}
        onUpdate={(id, payload) => updateDeptMut.mutate({ id, payload })}
      />

      <ApprovalGroupForm
        isOpen={groupModalOpen}
        onClose={() => {
          setGroupModalOpen(false);
          setEditingGroup(null);
          setGroupFormError(null);
        }}
        editingGroup={editingGroup}
        isSubmitting={createGroupMut.isPending || updateGroupMut.isPending}
        serverError={groupFormError}
        onCreate={(payload) => createGroupMut.mutate(payload)}
        onUpdate={(id, payload) => updateGroupMut.mutate({ id, payload })}
      />

      <GroupMembersDialog
        group={membersGroup}
        onClose={() => setMembersGroup(null)}
        users={allUsers}
        onAuthError={handleAuthError}
      />

      <ConfirmDialog
        isOpen={Boolean(confirmState)}
        onClose={() => {
          setConfirmState(null);
          setConfirmError(null);
        }}
        onConfirm={() => confirmState?.onConfirm()}
        title={confirmState?.title ?? ''}
        message={confirmState?.message ?? ''}
        confirmLabel={confirmState?.confirmLabel}
        variant={confirmState?.variant}
        isLoading={isConfirmLoading}
        error={confirmError}
      />
    </div>
  );
};

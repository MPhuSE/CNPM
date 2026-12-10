import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/shared/ui/Modal';
import { Button } from '@/shared/ui/Button';
import { Select } from '@/shared/ui/Select';
import { Alert } from '@/shared/ui/Alert';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { UserPlus, Trash2, Users } from 'lucide-react';
import { extractApiErrorMessage, organizationApi } from '../api/organizationApi';
import { OrgApprovalGroup, OrgUser } from '../types/organization';
import { ConfirmDialog } from './ConfirmDialog';
import { GroupMember } from '../types/organization';

interface GroupMembersDialogProps {
  group: OrgApprovalGroup | null;
  onClose: () => void;
  users: OrgUser[];
  onAuthError?: (err: unknown) => void;
}

export const GroupMembersDialog: React.FC<GroupMembersDialogProps> = ({
  group,
  onClose,
  users,
  onAuthError,
}) => {
  const queryClient = useQueryClient();
  const [selectedUserId, setSelectedUserId] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [memberToRemove, setMemberToRemove] = useState<GroupMember | null>(null);

  const {
    data: members = [],
    isLoading,
    error: loadError,
  } = useQuery({
    queryKey: ['org-group-members', group?.id],
    queryFn: () => organizationApi.getGroupMembers(group!.id),
    enabled: Boolean(group),
  });

  const addMutation = useMutation({
    mutationFn: (userId: string) => organizationApi.addGroupMember(group!.id, userId),
    onSuccess: () => {
      setSelectedUserId('');
      setActionError(null);
      setSuccessMsg('Đã thêm thành viên vào nhóm.');
      queryClient.invalidateQueries({ queryKey: ['org-group-members', group?.id] });
      queryClient.invalidateQueries({ queryKey: ['org-groups'] });
    },
    onError: (err) => {
      onAuthError?.(err);
      setSuccessMsg(null);
      setActionError(extractApiErrorMessage(err));
    },
  });

  const removeMutation = useMutation({
    mutationFn: (userId: string) => organizationApi.removeGroupMember(group!.id, userId),
    onSuccess: () => {
      setMemberToRemove(null);
      setActionError(null);
      setSuccessMsg('Đã xóa thành viên khỏi nhóm.');
      queryClient.invalidateQueries({ queryKey: ['org-group-members', group?.id] });
      queryClient.invalidateQueries({ queryKey: ['org-groups'] });
    },
    onError: (err) => {
      onAuthError?.(err);
      setSuccessMsg(null);
      setActionError(extractApiErrorMessage(err));
    },
  });

  const memberIds = new Set(members.map((m) => m.id));
  const candidateOptions = [
    { value: '', label: '— Chọn người dùng để thêm —' },
    ...users
      .filter((u) => u.isActive && u.roles.includes('ROLE_APPROVER') && !memberIds.has(u.id))
      .map((u) => ({
        value: u.id,
        label: `${u.fullName} (@${u.username})${u.isActive ? '' : ' [Vô hiệu hóa]'}`,
      })),
  ];

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserId) {
      setActionError('Vui lòng chọn người dùng cần thêm.');
      return;
    }
    setActionError(null);
    addMutation.mutate(selectedUserId);
  };

  return (
    <>
      <Modal
        isOpen={Boolean(group)}
        onClose={() => {
          setActionError(null);
          setSuccessMsg(null);
          setSelectedUserId('');
          onClose();
        }}
        title={`Thành viên nhóm: ${group?.name ?? ''}`}
        description={group ? `Mã nhóm: ${group.code} • Hiện có ${members.length} thành viên` : undefined}
        maxWidth="lg"
      >
        <div className="space-y-4">
          {actionError && <Alert variant="error">{actionError}</Alert>}
          {successMsg && <Alert variant="success">{successMsg}</Alert>}
          {loadError && <Alert variant="error">{extractApiErrorMessage(loadError)}</Alert>}

          <form onSubmit={handleAdd} className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
            <div className="flex-1">
              <Select
                label="Thêm thành viên từ danh sách người dùng"
                options={candidateOptions}
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
              />
            </div>
            <Button
              type="submit"
              isLoading={addMutation.isPending}
              disabled={!selectedUserId}
              className="gap-1.5 shrink-0"
            >
              <UserPlus className="w-4 h-4" />
              Thêm thành viên
            </Button>
          </form>

          <div className="border border-gray-200 rounded-xl overflow-hidden">
            {isLoading ? (
              <LoadingSpinner label="Đang tải danh sách thành viên..." />
            ) : members.length === 0 ? (
              <div className="py-8 text-center text-sm text-gray-500 flex flex-col items-center gap-2">
                <Users className="w-6 h-6 text-gray-400" />
                <span>Nhóm phê duyệt này chưa có thành viên nào.</span>
              </div>
            ) : (
              <ul className="divide-y divide-gray-100 max-h-72 overflow-y-auto">
                {members.map((m) => (
                  <li key={m.id} className="flex items-center justify-between px-4 py-3 hover:bg-gray-50">
                    <div>
                      <div className="text-sm font-medium text-gray-900">{m.fullName}</div>
                      <div className="text-xs font-mono text-gray-500">@{m.username}</div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setMemberToRemove(m)}
                      className="text-rose-600 hover:bg-rose-50 gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Xóa
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex justify-end pt-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Đóng
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(memberToRemove)}
        onClose={() => setMemberToRemove(null)}
        onConfirm={() => memberToRemove && removeMutation.mutate(memberToRemove.id)}
        title="Xác nhận xóa thành viên"
        message={`Bạn có chắc muốn xóa "${memberToRemove?.fullName}" (@${memberToRemove?.username}) khỏi nhóm "${group?.name}"?`}
        confirmLabel="Xóa thành viên"
        isLoading={removeMutation.isPending}
      />
    </>
  );
};

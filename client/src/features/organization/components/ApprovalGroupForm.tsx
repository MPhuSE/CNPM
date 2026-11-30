import React, { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Modal } from '@/shared/ui/Modal';
import { Input } from '@/shared/ui/Input';
import { Button } from '@/shared/ui/Button';
import { Alert } from '@/shared/ui/Alert';
import {
  CreateApprovalGroupPayload,
  OrgApprovalGroup,
  UpdateApprovalGroupPayload,
} from '../types/organization';

const schema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'Mã nhóm là bắt buộc')
    .max(80, 'Mã nhóm tối đa 80 ký tự')
    .regex(/^[A-Za-z0-9_-]+$/, 'Chỉ cho phép chữ cái, số, gạch dưới hoặc gạch ngang'),
  name: z
    .string()
    .trim()
    .min(1, 'Tên nhóm là bắt buộc')
    .max(150, 'Tên nhóm tối đa 150 ký tự'),
});

type ApprovalGroupFormValues = z.infer<typeof schema>;

interface ApprovalGroupFormProps {
  isOpen: boolean;
  onClose: () => void;
  editingGroup: OrgApprovalGroup | null;
  isSubmitting: boolean;
  serverError: string | null;
  onCreate: (payload: CreateApprovalGroupPayload) => void;
  onUpdate: (id: string, payload: UpdateApprovalGroupPayload) => void;
}

export const ApprovalGroupForm: React.FC<ApprovalGroupFormProps> = ({
  isOpen,
  onClose,
  editingGroup,
  isSubmitting,
  serverError,
  onCreate,
  onUpdate,
}) => {
  const isEdit = Boolean(editingGroup);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ApprovalGroupFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { code: '', name: '' },
  });

  useEffect(() => {
    if (!isOpen) return;
    if (editingGroup) {
      reset({ code: editingGroup.code, name: editingGroup.name });
    } else {
      reset({ code: '', name: '' });
    }
  }, [isOpen, editingGroup, reset]);

  const onSubmit = (values: ApprovalGroupFormValues) => {
    if (editingGroup) {
      onUpdate(editingGroup.id, {
        code: values.code.trim().toUpperCase(),
        name: values.name.trim(),
      });
    } else {
      onCreate({
        code: values.code.trim().toUpperCase(),
        name: values.name.trim(),
        isActive: true,
      });
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEdit ? `Chỉnh sửa nhóm ${editingGroup?.code}` : 'Tạo nhóm phê duyệt mới'}
      description="Quản lý các nhóm chuyên trách như Finance, Accounting, IT Support"
      maxWidth="md"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {serverError && <Alert variant="error">{serverError}</Alert>}

        <Input
          label="Mã nhóm"
          required
          placeholder="vd: FINANCE, ACCOUNTING, IT_SUPPORT"
          error={errors.code?.message}
          {...register('code')}
        />

        <Input
          label="Tên nhóm phê duyệt"
          required
          placeholder="vd: Ban Tài chính"
          error={errors.name?.message}
          {...register('name')}
        />

        <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            Hủy
          </Button>
          <Button type="submit" isLoading={isSubmitting}>
            {isEdit ? 'Lưu thay đổi' : 'Tạo nhóm'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

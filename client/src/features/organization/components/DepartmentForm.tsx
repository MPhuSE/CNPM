import React, { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Modal } from '@/shared/ui/Modal';
import { Input } from '@/shared/ui/Input';
import { Select } from '@/shared/ui/Select';
import { Button } from '@/shared/ui/Button';
import { Alert } from '@/shared/ui/Alert';
import {
  CreateDepartmentPayload,
  OrgDepartment,
  OrgUser,
  UpdateDepartmentPayload,
} from '../types/organization';

const schema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'Mã phòng ban là bắt buộc')
    .max(50, 'Mã phòng ban tối đa 50 ký tự')
    .regex(/^[A-Za-z0-9_-]+$/, 'Chỉ cho phép chữ cái, số, gạch dưới hoặc gạch ngang'),
  name: z
    .string()
    .trim()
    .min(1, 'Tên phòng ban là bắt buộc')
    .max(150, 'Tên phòng ban tối đa 150 ký tự'),
  parentId: z.string().optional(),
  managerId: z.string().optional(),
});

type DepartmentFormValues = z.infer<typeof schema>;

interface DepartmentFormProps {
  isOpen: boolean;
  onClose: () => void;
  editingDepartment: OrgDepartment | null;
  departments: OrgDepartment[];
  users: OrgUser[];
  isSubmitting: boolean;
  serverError: string | null;
  onCreate: (payload: CreateDepartmentPayload) => void;
  onUpdate: (id: string, payload: UpdateDepartmentPayload) => void;
}

export const DepartmentForm: React.FC<DepartmentFormProps> = ({
  isOpen,
  onClose,
  editingDepartment,
  departments,
  users,
  isSubmitting,
  serverError,
  onCreate,
  onUpdate,
}) => {
  const isEdit = Boolean(editingDepartment);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<DepartmentFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      code: '',
      name: '',
      parentId: '',
      managerId: '',
    },
  });

  useEffect(() => {
    if (!isOpen) return;
    if (editingDepartment) {
      reset({
        code: editingDepartment.code,
        name: editingDepartment.name,
        parentId: editingDepartment.parentId ?? '',
        managerId: editingDepartment.managerId ?? '',
      });
    } else {
      reset({ code: '', name: '', parentId: '', managerId: '' });
    }
  }, [isOpen, editingDepartment, reset]);

  const onSubmit = (values: DepartmentFormValues) => {
    const parentId = values.parentId ? Number(values.parentId) : null;
    const managerId = values.managerId ? Number(values.managerId) : null;
    if (editingDepartment) {
      onUpdate(editingDepartment.id, {
        code: values.code.trim().toUpperCase(),
        name: values.name.trim(),
        parentId,
        managerId,
      });
    } else {
      onCreate({
        code: values.code.trim().toUpperCase(),
        name: values.name.trim(),
        parentId,
        managerId,
        isActive: true,
      });
    }
  };

  const parentOptions = [
    { value: '', label: '— Không có phòng ban cha —' },
    ...departments
      .filter((d) => !editingDepartment || d.id !== editingDepartment.id)
      .map((d) => ({ value: d.id, label: `${d.code} - ${d.name}` })),
  ];

  const managerOptions = [
    { value: '', label: '— Chưa chỉ định trưởng bộ phận —' },
    ...users.map((u) => ({
      value: u.id,
      label: `${u.fullName} (@${u.username})${u.isActive ? '' : ' [Vô hiệu hóa]'}`,
    })),
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEdit ? `Chỉnh sửa phòng ban ${editingDepartment?.code}` : 'Tạo phòng ban mới'}
      description="Thiết lập mã phòng ban, cơ cấu cha/con và trưởng bộ phận"
      maxWidth="md"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {serverError && <Alert variant="error">{serverError}</Alert>}

        <Input
          label="Mã phòng ban"
          required
          placeholder="vd: FIN, IT, SALES"
          error={errors.code?.message}
          {...register('code')}
        />

        <Input
          label="Tên phòng ban"
          required
          placeholder="vd: Phòng Tài chính - Kế toán"
          error={errors.name?.message}
          {...register('name')}
        />

        <Select
          label="Phòng ban cha"
          options={parentOptions}
          error={errors.parentId?.message}
          {...register('parentId')}
        />

        <Select
          label="Trưởng bộ phận (Manager)"
          options={managerOptions}
          error={errors.managerId?.message}
          {...register('managerId')}
        />

        <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            Hủy
          </Button>
          <Button type="submit" isLoading={isSubmitting}>
            {isEdit ? 'Lưu thay đổi' : 'Tạo phòng ban'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

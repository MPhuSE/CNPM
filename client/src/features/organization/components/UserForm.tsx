import React, { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Modal } from '@/shared/ui/Modal';
import { Input } from '@/shared/ui/Input';
import { Select } from '@/shared/ui/Select';
import { Button } from '@/shared/ui/Button';
import { Alert } from '@/shared/ui/Alert';
import { RoleCode } from '@/shared/types/auth';
import { validateNewPassword } from '@/shared/utils/passwordPolicy';
import {
  CreateUserPayload,
  OrgDepartment,
  OrgUser,
  SYSTEM_ROLES,
  UpdateUserPayload,
} from '../types/organization';

const createSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'Tên đăng nhập tối thiểu 3 ký tự')
    .max(100, 'Tên đăng nhập tối đa 100 ký tự')
    .regex(/^[a-zA-Z0-9._-]+$/, 'Chỉ cho phép chữ cái, số, dấu chấm, gạch dưới, gạch ngang'),
  email: z.string().trim().min(1, 'Email là bắt buộc').email('Định dạng email không hợp lệ'),
  password: z.string().superRefine((val, ctx) => {
    const err = validateNewPassword(val);
    if (err) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: err });
    }
  }),
  fullName: z.string().trim().min(1, 'Họ và tên là bắt buộc').max(200, 'Họ và tên tối đa 200 ký tự'),
  departmentId: z.string().optional(),
  managerId: z.string().optional(),
  roles: z.array(z.enum(['ROLE_EMPLOYEE', 'ROLE_APPROVER', 'ROLE_ADMIN'])).min(1, 'Chọn ít nhất một vai trò'),
});

const editSchema = createSchema.omit({ username: true, password: true }).extend({
  username: z.string().optional(),
  password: z.string().optional(),
});

type UserFormValues = z.infer<typeof createSchema>;

interface UserFormProps {
  isOpen: boolean;
  onClose: () => void;
  editingUser: OrgUser | null;
  departments: OrgDepartment[];
  managers: OrgUser[];
  isSubmitting: boolean;
  serverError: string | null;
  onCreate: (payload: CreateUserPayload) => void;
  onUpdate: (id: string, payload: UpdateUserPayload) => void;
}

export const UserForm: React.FC<UserFormProps> = ({
  isOpen,
  onClose,
  editingUser,
  departments,
  managers,
  isSubmitting,
  serverError,
  onCreate,
  onUpdate,
}) => {
  const isEdit = Boolean(editingUser);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<UserFormValues>({
    resolver: zodResolver(isEdit ? editSchema : createSchema) as any,
    defaultValues: {
      username: '',
      email: '',
      password: '',
      fullName: '',
      departmentId: '',
      managerId: '',
      roles: ['ROLE_EMPLOYEE'],
    },
  });

  useEffect(() => {
    if (!isOpen) return;
    if (editingUser) {
      reset({
        username: editingUser.username,
        email: editingUser.email,
        password: '',
        fullName: editingUser.fullName,
        departmentId: editingUser.departmentId ?? '',
        managerId: editingUser.managerId ?? '',
        roles: editingUser.roles.length > 0 ? editingUser.roles : ['ROLE_EMPLOYEE'],
      });
    } else {
      reset({
        username: '',
        email: '',
        password: '',
        fullName: '',
        departmentId: '',
        managerId: '',
        roles: ['ROLE_EMPLOYEE'],
      });
    }
  }, [isOpen, editingUser, reset]);

  const selectedRoles = watch('roles') || [];

  const toggleRole = (role: RoleCode) => {
    const next = selectedRoles.includes(role)
      ? selectedRoles.filter((r) => r !== role)
      : [...selectedRoles, role];
    setValue('roles', next, { shouldValidate: true });
  };

  const onSubmit = (values: UserFormValues) => {
    const deptId = values.departmentId ? Number(values.departmentId) : null;
    const mgrId = values.managerId ? Number(values.managerId) : null;
    if (editingUser) {
      onUpdate(editingUser.id, {
        email: values.email.trim(),
        fullName: values.fullName.trim(),
        departmentId: deptId,
        managerId: mgrId,
        roles: values.roles,
        lockVersion: editingUser.lockVersion,
      });
    } else {
      onCreate({
        username: values.username.trim(),
        email: values.email.trim(),
        password: values.password,
        fullName: values.fullName.trim(),
        departmentId: deptId,
        managerId: mgrId,
        roles: values.roles,
        isActive: true,
      });
    }
  };

  const deptOptions = [
    { value: '', label: '— Không thuộc phòng ban —' },
    ...departments.map((d) => ({ value: d.id, label: `${d.code} - ${d.name}` })),
  ];

  const managerOptions = [
    { value: '', label: '— Không có quản lý trực tiếp —' },
    ...managers
      .filter((m) => !editingUser || m.id !== editingUser.id)
      .map((m) => ({
        value: m.id,
        label: `${m.fullName} (@${m.username})${m.isActive ? '' : ' [Vô hiệu hóa]'}`,
      })),
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEdit ? `Chỉnh sửa tài khoản @${editingUser?.username}` : 'Tạo tài khoản mới'}
      description="Chỉ sử dụng 3 vai trò hệ thống: EMPLOYEE, APPROVER, ADMIN"
      maxWidth="lg"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {serverError && <Alert variant="error">{serverError}</Alert>}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Tên đăng nhập"
            required={!isEdit}
            disabled={isEdit}
            placeholder="vd: nguyen.vana"
            error={errors.username?.message}
            {...register('username')}
          />
          <Input
            label="Họ và tên"
            required
            placeholder="vd: Nguyễn Văn A"
            error={errors.fullName?.message}
            {...register('fullName')}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Email"
            type="email"
            required
            placeholder="vd: user@flowops.local"
            error={errors.email?.message}
            {...register('email')}
          />
          {!isEdit && (
            <Input
              label="Mật khẩu khởi tạo"
              type="password"
              required
              placeholder="Tối thiểu 15 ký tự (tối đa 72 byte UTF-8)"
              error={errors.password?.message}
              {...register('password')}
            />
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Select
            label="Phòng ban"
            options={deptOptions}
            error={errors.departmentId?.message}
            {...register('departmentId')}
          />
          <Select
            label="Quản lý trực tiếp"
            options={managerOptions}
            error={errors.managerId?.message}
            {...register('managerId')}
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Vai trò hệ thống <span className="text-rose-500">*</span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {SYSTEM_ROLES.map((role) => {
              const checked = selectedRoles.includes(role.value);
              return (
                <label
                  key={role.value}
                  className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer transition-colors ${
                    checked ? 'border-indigo-500 bg-indigo-50/70' : 'border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleRole(role.value)}
                    className="mt-0.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <div>
                    <div className="text-xs font-semibold text-gray-900">{role.label}</div>
                    <div className="text-[11px] text-gray-500">{role.description}</div>
                  </div>
                </label>
              );
            })}
          </div>
          {errors.roles?.message && (
            <p className="mt-1 text-xs text-rose-600">{errors.roles.message}</p>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            Hủy
          </Button>
          <Button type="submit" isLoading={isSubmitting}>
            {isEdit ? 'Lưu thay đổi' : 'Tạo tài khoản'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

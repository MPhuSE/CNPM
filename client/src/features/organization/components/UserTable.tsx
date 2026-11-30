import React from 'react';
import { OrgUser } from '../types/organization';
import { Table, TableHead, TableBody, TableRow, TableHeaderCell, TableCell } from '@/shared/ui/Table';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { Edit, Power, PowerOff } from 'lucide-react';

interface UserTableProps {
  users: OrgUser[];
  onEdit: (user: OrgUser) => void;
  onToggleStatus: (user: OrgUser) => void;
}

export const UserTable: React.FC<UserTableProps> = ({ users, onEdit, onToggleStatus }) => {
  return (
    <Table>
      <TableHead>
        <TableRow>
          <TableHeaderCell>Tài khoản</TableHeaderCell>
          <TableHeaderCell>Họ và tên</TableHeaderCell>
          <TableHeaderCell>Email</TableHeaderCell>
          <TableHeaderCell>Phòng ban</TableHeaderCell>
          <TableHeaderCell>Quản lý trực tiếp</TableHeaderCell>
          <TableHeaderCell>Vai trò</TableHeaderCell>
          <TableHeaderCell>Trạng thái</TableHeaderCell>
          <TableHeaderCell className="text-right">Thao tác</TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {users.map((u) => (
          <TableRow key={u.id}>
            <TableCell className="font-mono text-xs font-semibold text-gray-800">
              @{u.username}
            </TableCell>
            <TableCell className="font-medium text-gray-900">{u.fullName}</TableCell>
            <TableCell className="text-xs text-gray-600">{u.email}</TableCell>
            <TableCell className="text-xs text-gray-700">{u.departmentName || '—'}</TableCell>
            <TableCell className="text-xs text-gray-700">{u.managerName || '—'}</TableCell>
            <TableCell>
              <div className="flex flex-wrap gap-1">
                {u.roles?.map((r) => (
                  <Badge
                    key={r}
                    size="sm"
                    color={r === 'ROLE_ADMIN' ? 'rose' : r === 'ROLE_APPROVER' ? 'indigo' : 'blue'}
                  >
                    {r.replace('ROLE_', '')}
                  </Badge>
                ))}
              </div>
            </TableCell>
            <TableCell>
              <Badge color={u.isActive ? 'emerald' : 'gray'}>
                {u.isActive ? 'Hoạt động' : 'Vô hiệu hóa'}
              </Badge>
            </TableCell>
            <TableCell className="text-right">
              <div className="inline-flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onEdit(u)}
                  className="gap-1"
                >
                  <Edit className="w-3.5 h-3.5" />
                  Sửa
                </Button>
                <Button
                  type="button"
                  variant={u.isActive ? 'ghost' : 'secondary'}
                  size="sm"
                  onClick={() => onToggleStatus(u)}
                  className={u.isActive ? 'text-rose-600 hover:bg-rose-50 gap-1' : 'text-emerald-700 gap-1'}
                >
                  {u.isActive ? (
                    <>
                      <PowerOff className="w-3.5 h-3.5" />
                      Khóa
                    </>
                  ) : (
                    <>
                      <Power className="w-3.5 h-3.5" />
                      Mở
                    </>
                  )}
                </Button>
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
};

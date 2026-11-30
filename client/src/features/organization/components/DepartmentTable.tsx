import React from 'react';
import { OrgDepartment } from '../types/organization';
import { Table, TableHead, TableBody, TableRow, TableHeaderCell, TableCell } from '@/shared/ui/Table';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { Edit, Power, PowerOff } from 'lucide-react';

interface DepartmentTableProps {
  departments: OrgDepartment[];
  onEdit: (department: OrgDepartment) => void;
  onToggleStatus: (department: OrgDepartment) => void;
}

export const DepartmentTable: React.FC<DepartmentTableProps> = ({
  departments,
  onEdit,
  onToggleStatus,
}) => {
  return (
    <Table>
      <TableHead>
        <TableRow>
          <TableHeaderCell>Mã phòng ban</TableHeaderCell>
          <TableHeaderCell>Tên phòng ban</TableHeaderCell>
          <TableHeaderCell>Phòng ban cha</TableHeaderCell>
          <TableHeaderCell>Trưởng bộ phận</TableHeaderCell>
          <TableHeaderCell>Trạng thái</TableHeaderCell>
          <TableHeaderCell className="text-right">Thao tác</TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {departments.map((d) => (
          <TableRow key={d.id}>
            <TableCell className="font-mono text-xs font-semibold text-indigo-700">{d.code}</TableCell>
            <TableCell className="font-medium text-gray-900">{d.name}</TableCell>
            <TableCell className="text-xs text-gray-600">{d.parentName || '— (Cấp cao nhất)'}</TableCell>
            <TableCell className="text-xs text-gray-700">{d.managerName || '—'}</TableCell>
            <TableCell>
              <Badge color={d.isActive ? 'emerald' : 'gray'}>
                {d.isActive ? 'Hoạt động' : 'Vô hiệu hóa'}
              </Badge>
            </TableCell>
            <TableCell className="text-right">
              <div className="inline-flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onEdit(d)}
                  className="gap-1"
                >
                  <Edit className="w-3.5 h-3.5" />
                  Sửa
                </Button>
                <Button
                  type="button"
                  variant={d.isActive ? 'ghost' : 'secondary'}
                  size="sm"
                  onClick={() => onToggleStatus(d)}
                  className={d.isActive ? 'text-rose-600 hover:bg-rose-50 gap-1' : 'text-emerald-700 gap-1'}
                >
                  {d.isActive ? (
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

import React from 'react';
import { OrgApprovalGroup } from '../types/organization';
import { Table, TableHead, TableBody, TableRow, TableHeaderCell, TableCell } from '@/shared/ui/Table';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { Edit, Power, PowerOff, Users } from 'lucide-react';

interface ApprovalGroupTableProps {
  groups: OrgApprovalGroup[];
  onEdit: (group: OrgApprovalGroup) => void;
  onManageMembers: (group: OrgApprovalGroup) => void;
  onToggleStatus: (group: OrgApprovalGroup) => void;
}

export const ApprovalGroupTable: React.FC<ApprovalGroupTableProps> = ({
  groups,
  onEdit,
  onManageMembers,
  onToggleStatus,
}) => {
  return (
    <Table>
      <TableHead>
        <TableRow>
          <TableHeaderCell>Mã nhóm</TableHeaderCell>
          <TableHeaderCell>Tên nhóm phê duyệt</TableHeaderCell>
          <TableHeaderCell>Số thành viên</TableHeaderCell>
          <TableHeaderCell>Trạng thái</TableHeaderCell>
          <TableHeaderCell className="text-right">Thao tác</TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {groups.map((g) => (
          <TableRow key={g.id}>
            <TableCell className="font-mono text-xs font-semibold text-indigo-700">{g.code}</TableCell>
            <TableCell className="font-medium text-gray-900">{g.name}</TableCell>
            <TableCell className="text-xs">
              <button
                type="button"
                onClick={() => onManageMembers(g)}
                className="inline-flex items-center gap-1.5 text-indigo-600 hover:text-indigo-800 font-medium"
              >
                <Users className="w-3.5 h-3.5" />
                {g.memberCount} thành viên
              </button>
            </TableCell>
            <TableCell>
              <Badge color={g.isActive ? 'emerald' : 'gray'}>
                {g.isActive ? 'Hoạt động' : 'Vô hiệu hóa'}
              </Badge>
            </TableCell>
            <TableCell className="text-right">
              <div className="inline-flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onManageMembers(g)}
                  className="gap-1"
                >
                  <Users className="w-3.5 h-3.5" />
                  Thành viên
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onEdit(g)}
                  className="gap-1"
                >
                  <Edit className="w-3.5 h-3.5" />
                  Sửa
                </Button>
                <Button
                  type="button"
                  variant={g.isActive ? 'ghost' : 'secondary'}
                  size="sm"
                  onClick={() => onToggleStatus(g)}
                  className={g.isActive ? 'text-rose-600 hover:bg-rose-50 gap-1' : 'text-emerald-700 gap-1'}
                >
                  {g.isActive ? (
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

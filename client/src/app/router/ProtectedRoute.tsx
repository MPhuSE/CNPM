import { Outlet } from 'react-router-dom';
import { RoleGuard } from '@/shared/guards/RoleGuard';
import type { RoleCode } from '@/shared/types/auth';

interface ProtectedRouteProps {
  allowedRoles: RoleCode[];
}

export function ProtectedRoute({ allowedRoles }: ProtectedRouteProps) {
  return (
    <RoleGuard allowedRoles={allowedRoles}>
      <Outlet />
    </RoleGuard>
  );
}

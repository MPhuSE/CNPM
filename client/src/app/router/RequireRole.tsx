import React from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ShieldAlert, ArrowLeft } from 'lucide-react';
import { useAuth } from '../providers/AuthProvider';
import { RoleCode } from '@/shared/types/auth';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { Button } from '@/shared/ui/Button';
import { Card } from '@/shared/ui/Card';

interface RequireRoleProps {
  allowedRoles: RoleCode[];
  children: React.ReactNode;
}

export const RequireRole: React.FC<RequireRoleProps> = ({ allowedRoles, children }) => {
  const { isAuthenticated, isLoading, hasRole } = useAuth();
  const navigate = useNavigate();

  if (isLoading) {
    return <LoadingSpinner label="Đang kiểm tra quyền truy cập..." />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  const authorized = allowedRoles.some((role) => hasRole(role));
  if (!authorized) {
    return (
      <div className="max-w-lg mx-auto mt-12">
        <Card>
          <div className="text-center py-6 space-y-4">
            <div className="w-14 h-14 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-7 h-7" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-gray-900">403 — Không có quyền truy cập</h2>
              <p className="text-sm text-gray-500 mt-1.5 leading-relaxed">
                Khu vực này chỉ dành cho Quản trị viên (ROLE_ADMIN). Tài khoản của bạn không có quyền
                truy cập hoặc quyền quản trị đã bị thu hồi.
              </p>
            </div>
            <div className="pt-2">
              <Button variant="outline" onClick={() => navigate('/my-requests', { replace: true })} className="gap-2">
                <ArrowLeft className="w-4 h-4" />
                Quay về trang chính
              </Button>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
};

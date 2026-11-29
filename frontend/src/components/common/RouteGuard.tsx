import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { UserRole } from '../../types';
import { ErrorState } from './ErrorState';

interface RouteGuardProps {
  allowedRoles?: UserRole[];
  requiredPermission?: string;
  requiredModule?: string;
  allowGuest?: boolean;
}

/**
 * RouteGuard bảo vệ các trang yêu cầu đăng nhập, vai trò hoặc quyền chức năng RBAC động.
 */
export const ProtectedRoute: React.FC<RouteGuardProps> = ({
  allowedRoles,
  requiredPermission,
  requiredModule,
  allowGuest = false,
}) => {
  const { user, role, isAuthenticated, isLoading, hasPermission, hasModuleAccess } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-brand-primary border-t-transparent rounded-full animate-spin" />
          <span className="text-xs text-text-muted">Đang xác thực thông tin...</span>
        </div>
      </div>
    );
  }

  if (!allowGuest && (!isAuthenticated || !user)) {
    return <Navigate to="/auth/login" state={{ from: location }} replace />;
  }

  if (requiredModule && !hasModuleAccess(requiredModule)) {
    return (
      <div className="max-w-2xl mx-auto py-12">
        <ErrorState
          code={403}
          title="Truy cập bị từ chối"
          message={`Bạn chưa được cấp quyền truy cập chức năng [${requiredModule}]. Vai trò hiện tại: [${role}].`}
        />
      </div>
    );
  }

  if (requiredPermission && !hasPermission(requiredPermission)) {
    return (
      <div className="max-w-2xl mx-auto py-12">
        <ErrorState
          code={403}
          title="Truy cập bị từ chối"
          message={`Bạn chưa được cấp quyền [${requiredPermission}] để truy cập trang này. Vai trò hiện tại: [${role}].`}
        />
      </div>
    );
  }

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(role)) {
    return (
      <div className="max-w-2xl mx-auto py-12">
        <ErrorState
          code={403}
          title="Truy cập bị từ chối"
          message={`Trang này yêu cầu quyền [${allowedRoles.join(' hoặc ')}]. Vai trò hiện tại của bạn là [${role}].`}
        />
      </div>
    );
  }

  return <Outlet />;
};

export default ProtectedRoute;

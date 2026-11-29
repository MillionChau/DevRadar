import React, { createContext, useContext, useState, useEffect } from 'react';
import { User, UserRole } from '../types';
import { authApi } from '../api';
import { recordActivity } from '../utils/activityLogger';
import { getSafeAvatarUrl } from '../utils/avatarHelper';
import { resolveUserRole } from '../utils/roleHelper';

interface AuthContextType {
  user: User | null;
  role: UserRole;
  permissions: string[];
  hasPermission: (code: string) => boolean;
  hasModuleAccess: (moduleCode: string) => boolean;
  hasAnyAdminAccess: boolean;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<boolean>;
  logout: () => void;
  updateUser: (partial: Partial<User>) => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function parseUserFromToken(token: string): Partial<User> | null {
  try {
    const base64Url = token.split('.')[1];
    if (!base64Url) return null;
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    const parsed = JSON.parse(jsonPayload);
    const rolesClaim =
      parsed.roles ||
      parsed.role ||
      parsed['http://schemas.microsoft.com/ws/2008/06/identity/claims/role'];
    const role = resolveUserRole(rolesClaim);
    const permClaim = parsed.permission;
    const permissions = Array.isArray(permClaim)
      ? permClaim.map(String)
      : permClaim
      ? [String(permClaim)]
      : [];

    return {
      id: parsed.sub || parsed.user_id,
      userName: parsed.preferred_username || parsed['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name'] || parsed.name,
      displayName: parsed.name || parsed.preferred_username,
      email: parsed.email || parsed['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress'],
      role,
      permissions,
    };
  } catch {
    return null;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    const token = localStorage.getItem('devradar_access_token');
    const saved = localStorage.getItem('devradar_user');
    // Nếu không có token đăng nhập thực tế, xóa dữ liệu rác và đặt trạng thái là khách
    if (!token) {
      if (saved) localStorage.removeItem('devradar_user');
      return null;
    }
    if (!saved) return null;
    try {
      const parsed = JSON.parse(saved);
      // Xóa dữ liệu tài khoản demo cũ nếu có
      if (parsed.id === 'usr-demo') {
        localStorage.removeItem('devradar_user');
        return null;
      }
      return parsed;
    } catch {
      localStorage.removeItem('devradar_user');
      return null;
    }
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Khởi tạo: kiểm tra phiên đăng nhập từ API Gateway qua Token
  useEffect(() => {
    const token = localStorage.getItem('devradar_access_token');
    if (token) {
      authApi
        .getCurrentUser()
        .then((liveUser) => {
          setUser(liveUser);
          localStorage.setItem('devradar_user', JSON.stringify(liveUser));
        })
        .catch((err) => {
          console.warn('Phiên đăng nhập đã hết hạn hoặc không hợp lệ:', err);
          authApi.logout();
          setUser(null);
          localStorage.removeItem('devradar_user');
        })
        .finally(() => setIsLoading(false));
    } else {
      setUser(null);
      localStorage.removeItem('devradar_user');
      setIsLoading(false);
    }
  }, []);

  const role: UserRole = user ? user.role : 'Guest';
  const permissions: string[] = user?.permissions || [];
  const isAuthenticated = user !== null && role !== 'Guest';

  const GUEST_PUBLIC_PERMISSIONS = [
    'SOCIAL_NEWSFEED.VIEW',
    'SOCIAL_NEWSFEED.SHARE',
    'SOCIAL_ANALYTICS.VIEW',
    'SOCIAL_PROFILE.VIEW_PROFILE',
  ];

  const hasPermission = (code: string): boolean => {
    const activePerms = isAuthenticated ? permissions : GUEST_PUBLIC_PERMISSIONS;
    return activePerms.some((p) => p.toLowerCase() === code.toLowerCase());
  };

  const hasModuleAccess = (moduleCode: string): boolean => {
    const activePerms = isAuthenticated ? permissions : GUEST_PUBLIC_PERMISSIONS;
    const normalized = moduleCode.toUpperCase();
    return activePerms.some(
      (p) => p.toUpperCase() === normalized || p.toUpperCase().startsWith(`${normalized}.`)
    );
  };

  const hasAnyAdminAccess =
    isAuthenticated &&
    (role === 'Admin' ||
      role === 'Moderator' ||
      permissions.some((p) => /^(USER_|SYS_|CONTENT_)/i.test(p)));

  const refreshUser = async () => {
    try {
      const liveUser = await authApi.getCurrentUser();
      setUser(liveUser);
      localStorage.setItem('devradar_user', JSON.stringify(liveUser));
    } catch {
      // ignore
    }
  };

  const login = async (email: string, password: string): Promise<boolean> => {
    const authRes = await authApi.login({ userNameOrEmail: email, password });
    if (!authRes || !authRes.accessToken) {
      throw new Error('Đăng nhập không thành công, vui lòng kiểm tra lại thông tin.');
    }

    try {
      const liveUser = await authApi.getCurrentUser();
      setUser(liveUser);
      localStorage.setItem('devradar_user', JSON.stringify(liveUser));
      return true;
    } catch (err) {
      console.warn('Lỗi lấy thông tin qua /me, giải mã thông tin và role từ JWT Token:', err);
      const tokenUser = parseUserFromToken(authRes.accessToken);
      const resUser = (authRes as any).user;
      const userRole = resolveUserRole(resUser?.roles || resUser?.role, tokenUser?.role || 'Member');

      const uname = resUser?.userName || tokenUser?.userName || email.split('@')[0];
      const dname = resUser?.fullName || tokenUser?.displayName || resUser?.userName || email.split('@')[0];
      const u: User = {
        id: resUser?.id || tokenUser?.id || 'usr-live',
        userName: uname,
        email: resUser?.email || tokenUser?.email || email,
        displayName: dname,
        avatarUrl: getSafeAvatarUrl(resUser?.avatarUrl || tokenUser?.avatarUrl, uname || dname, userRole),
        bio: resUser?.bio || 'Thành viên DevRadar Community',
        role: userRole,
        reputationPoints: resUser?.reputationPoints ?? 1200,
        createdAt: resUser?.createdAt || new Date().toISOString(),
      };
      setUser(u);
      localStorage.setItem('devradar_user', JSON.stringify(u));
      return true;
    }
  };

  const logout = () => {
    if (user) {
      recordActivity({
        action: 'AUTH_LOGOUT',
        action_label: `Đăng xuất khỏi hệ thống (${user.userName})`,
        category: 'AUTH',
        target_type: 'AUTH',
        target_name: `Tài khoản: @${user.userName}`,
        status: 'SUCCESS',
        customUser: {
          username: user.userName,
          displayName: user.displayName,
          role: user.role
        }
      });
    }
    authApi.logout();
    localStorage.removeItem('devradar_user');
    setUser(null);
  };

  const updateUser = (partial: Partial<User>) => {
    setUser((prev) => {
      if (!prev) return null;
      const updated = { ...prev, ...partial };
      localStorage.setItem('devradar_user', JSON.stringify(updated));
      return updated;
    });
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        role,
        permissions,
        hasPermission,
        hasModuleAccess,
        hasAnyAdminAccess,
        isAuthenticated,
        isLoading,
        login,
        logout,
        updateUser,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export default AuthContext;

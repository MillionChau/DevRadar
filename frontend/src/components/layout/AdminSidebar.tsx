import React from 'react';
import { NavLink } from 'react-router-dom';
import { AppIcon, IconName } from '../common/Icon';
import { useAuth } from '../../context/AuthContext';

interface AdminMenuItem {
  label: string;
  path: string;
  icon: IconName;
  moduleCode: string;
}

interface AdminMenuGroup {
  title: string;
  items: AdminMenuItem[];
}

export const AdminSidebar: React.FC = () => {
  const { hasModuleAccess } = useAuth();

  const menuGroups: AdminMenuGroup[] = [
    {
      title: 'QUẢN TRỊ NGƯỜI DÙNG',
      items: [
        { label: 'Nhóm người dùng', path: '/admin/roles', icon: 'shield', moduleCode: 'USER_GROUPS' },
        { label: 'Chức năng người dùng', path: '/admin/functions', icon: 'layers', moduleCode: 'USER_FUNCTIONS' },
        { label: 'Thao tác người dùng', path: '/admin/actions', icon: 'sliders', moduleCode: 'USER_ACTIONS' },
        { label: 'Người dùng', path: '/admin/users', icon: 'user', moduleCode: 'USER_LIST' },
        { label: 'Nhật ký hoạt động', path: '/admin/activity-logs', icon: 'activity', moduleCode: 'USER_ACTIVITY_LOGS' },
      ],
    },
    {
      title: 'QUẢN TRỊ HỆ THỐNG',
      items: [
        { label: 'Dashboard thống kê', path: '/admin/dashboard', icon: 'barChart', moduleCode: 'SYS_DASHBOARD' },
        { label: 'Quản trị Services', path: '/admin/services', icon: 'terminal', moduleCode: 'SYS_SERVICES' },
        { label: 'Quản trị GitHub Crawler', path: '/admin/crawler', icon: 'cpu', moduleCode: 'SYS_CRAWLER' },
      ],
    },
    {
      title: 'QUẢN TRỊ BÀI VIẾT',
      items: [
        { label: 'Quản lý TechZone', path: '/admin/techzones', icon: 'layers', moduleCode: 'CONTENT_TECHZONES' },
        { label: 'Quản lý nội dung', path: '/admin/posts', icon: 'fileText', moduleCode: 'CONTENT_POSTS' },
        { label: 'Quản lý báo cáo công nghệ', path: '/admin/tech-reports', icon: 'barChart', moduleCode: 'CONTENT_TECH_REPORTS' },
        { label: 'Quản lý báo cáo người dùng', path: '/admin/reports', icon: 'shield', moduleCode: 'CONTENT_USER_REPORTS' },
      ],
    },
  ];

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium rounded-btn transition-colors ${
      isActive
        ? 'bg-brand-primary text-white font-semibold shadow-sm'
        : 'text-text-muted hover:bg-surface-elevated hover:text-text-main'
    }`;

  return (
    <aside className="w-64 flex-shrink-0 hidden md:flex flex-col gap-5 py-6 px-4 bg-surface-card border border-surface-border rounded-card h-fit sticky top-[95px]">
      <div className="flex items-center gap-2.5 px-3">
        <div className="w-7 h-7 rounded-btn bg-brand-primary/20 text-brand-secondary flex items-center justify-center">
          <AppIcon name="shield" size={16} />
        </div>
        <div>
          <h4 className="text-xs font-bold text-text-main">ADMIN CONSOLE</h4>
          <span className="text-[10px] text-text-subtle font-mono">DevRadar RBAC</span>
        </div>
      </div>

      {menuGroups.map((group) => {
        const visibleItems = group.items.filter((item) => hasModuleAccess(item.moduleCode));
        if (visibleItems.length === 0) return null;

        return (
          <React.Fragment key={group.title}>
            <div className="h-[1px] bg-surface-border" />
            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-bold text-text-subtle tracking-wider uppercase px-3 mb-1 select-none">
                {group.title}
              </span>
              {visibleItems.map((item) => (
                <NavLink key={item.path} to={item.path} className={navClass}>
                  <AppIcon name={item.icon} size={15} />
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </div>
          </React.Fragment>
        );
      })}

      <div className="h-[1px] bg-surface-border" />

      <NavLink
        to="/"
        className="flex items-center gap-2 px-3 py-2 text-xs text-text-subtle hover:text-text-main transition-colors"
      >
        <AppIcon name="arrowRight" size={14} className="rotate-180" />
        <span>Quay lại Bảng tin</span>
      </NavLink>
    </aside>
  );
};

export default AdminSidebar;

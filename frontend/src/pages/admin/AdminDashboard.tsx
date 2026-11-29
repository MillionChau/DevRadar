import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { AppIcon } from '../../components/common/Icon';
import { RoleBadge } from '../../components/common/Badge';
import { adminApi, communityApi } from '../../api';
import { ALL_RBAC_ROLES, getRoleLabel, resolveUserRole } from '../../utils/roleHelper';

interface DashboardStats {
  totalUsers: number;
  activeUsers: number;
  lockedUsers: number;
  roleDistribution: Record<string, number>;
  totalPosts: number;
  publishedPosts: number;
  hiddenPosts: number;
  totalTechZones: number;
  totalRepositories: number;
  totalLanguages: number;
  totalCrawlSessions: number;
  rateLimitRemaining: number;
  rateLimitTotal: number;
  recentActivities: any[];
  systemLogCounts: { info: number; warning: number; error: number };
}

export const AdminDashboard: React.FC = () => {
  const [isLoading, setIsLoading] = useState(true);
  const [stats, setStats] = useState<DashboardStats>({
    totalUsers: 0,
    activeUsers: 0,
    lockedUsers: 0,
    roleDistribution: {},
    totalPosts: 0,
    publishedPosts: 0,
    hiddenPosts: 0,
    totalTechZones: 0,
    totalRepositories: 0,
    totalLanguages: 0,
    totalCrawlSessions: 0,
    rateLimitRemaining: 5000,
    rateLimitTotal: 5000,
    recentActivities: [],
    systemLogCounts: { info: 0, warning: 0, error: 0 },
  });

  const loadStats = async () => {
    setIsLoading(true);
    const [usersRes, postsRes, zonesRes, overviewRes, crawlRes, actLogsRes, sysLogsRes] =
      await Promise.allSettled([
        adminApi.getUsers(1, 1000),
        adminApi.getPosts({ pageNumber: 1, pageSize: 1000 }),
        communityApi.getTechZones(),
        adminApi.getSystemOverview(),
        adminApi.getCrawlerHistory(1, 50),
        adminApi.getUserActivityLogs({ limit: 6 }),
        adminApi.getSystemLogs({ limit: 200 }),
      ]);

    const next: DashboardStats = {
      totalUsers: 0,
      activeUsers: 0,
      lockedUsers: 0,
      roleDistribution: {},
      totalPosts: 0,
      publishedPosts: 0,
      hiddenPosts: 0,
      totalTechZones: 0,
      totalRepositories: 0,
      totalLanguages: 0,
      totalCrawlSessions: 0,
      rateLimitRemaining: 5000,
      rateLimitTotal: 5000,
      recentActivities: [],
      systemLogCounts: { info: 0, warning: 0, error: 0 },
    };

    if (usersRes.status === 'fulfilled') {
      const raw = Array.isArray(usersRes.value)
        ? usersRes.value
        : usersRes.value?.items || usersRes.value?.data || [];
      if (Array.isArray(raw)) {
        next.totalUsers = raw.length;
        raw.forEach((u: any) => {
          if (u.status === 2) next.lockedUsers += 1;
          else next.activeUsers += 1;
          const r = resolveUserRole(u.roles || u.role);
          next.roleDistribution[r] = (next.roleDistribution[r] || 0) + 1;
        });
      }
    }

    if (postsRes.status === 'fulfilled') {
      const data = postsRes.value?.data || postsRes.value;
      const items = data?.items || (Array.isArray(data) ? data : []);
      next.totalPosts = data?.totalCount ?? items.length;
      if (Array.isArray(items)) {
        next.publishedPosts = items.filter((p: any) => p.status === 1 || p.status === 'Published').length;
        next.hiddenPosts = items.filter((p: any) => p.status === 2 || p.status === 'Hidden').length;
      }
    }

    if (zonesRes.status === 'fulfilled') {
      const zones = Array.isArray(zonesRes.value) ? zonesRes.value : [];
      next.totalTechZones = zones.length;
    }

    if (overviewRes.status === 'fulfilled') {
      const ov = overviewRes.value?.data || overviewRes.value || {};
      next.totalRepositories = ov.total_repositories ?? ov.totalRepositories ?? 0;
      next.totalLanguages = ov.total_languages ?? ov.totalLanguages ?? 0;
      next.rateLimitRemaining = ov.rate_limit_remaining ?? ov.rateLimitRemaining ?? 5000;
      next.rateLimitTotal = ov.rate_limit_total ?? ov.rateLimitTotal ?? 5000;
    }

    if (crawlRes.status === 'fulfilled') {
      const cData = crawlRes.value?.data || crawlRes.value;
      const list = cData?.history || cData?.items || (Array.isArray(cData) ? cData : []);
      next.totalCrawlSessions = cData?.total ?? list.length;
    }

    if (actLogsRes.status === 'fulfilled') {
      const lData = actLogsRes.value?.items || actLogsRes.value?.data?.items || actLogsRes.value?.logs || actLogsRes.value?.data?.logs || [];
      next.recentActivities = Array.isArray(lData) ? lData.slice(0, 6) : [];
    }

    if (sysLogsRes.status === 'fulfilled') {
      const sLogs = sysLogsRes.value?.items || sysLogsRes.value?.data?.items || sysLogsRes.value?.logs || sysLogsRes.value?.data?.logs || [];
      if (Array.isArray(sLogs)) {
        sLogs.forEach((l: any) => {
          const lv = String(l.level || '').toUpperCase();
          if (lv === 'ERROR') next.systemLogCounts.error += 1;
          else if (lv === 'WARNING') next.systemLogCounts.warning += 1;
          else next.systemLogCounts.info += 1;
        });
      }
    }

    setStats(next);
    setIsLoading(false);
  };

  useEffect(() => {
    loadStats();
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-surface-border">
        <div>
          <h1 className="text-2xl font-bold text-text-main flex items-center gap-2">
            <AppIcon name="barChart" size={24} className="text-brand-primary" />
            Dashboard Thống Kê Hệ Thống
          </h1>
          <p className="text-sm text-text-muted mt-1">
            Tổng quan số liệu người dùng 5 nhóm RBAC, bài viết cộng đồng, dữ liệu GitHub Crawler và nhật ký vận hành.
          </p>
        </div>
        <Button variant="outline" size="sm" icon="RefreshCw" onClick={loadStats} isLoading={isLoading}>
          Làm mới số liệu
        </Button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card variant="surface" className="border-surface-border">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">Người dùng</span>
            <AppIcon name="users" size={18} className="text-brand-primary" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-text-main">{stats.totalUsers}</div>
          <div className="text-xs text-text-muted mt-1">
            <span className="text-status-success font-medium">{stats.activeUsers} hoạt động</span> -{' '}
            <span className="text-status-danger font-medium">{stats.lockedUsers} bị khóa</span>
          </div>
        </Card>

        <Card variant="surface" className="border-surface-border">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">Bài viết &amp; TechZone</span>
            <AppIcon name="fileText" size={18} className="text-brand-secondary" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-text-main">{stats.totalPosts}</div>
          <div className="text-xs text-text-muted mt-1">
            {stats.publishedPosts} hiển thị - {stats.hiddenPosts} ẩn - {stats.totalTechZones} TechZones
          </div>
        </Card>

        <Card variant="surface" className="border-surface-border">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">Kho GitHub Crawler</span>
            <AppIcon name="database" size={18} className="text-status-success" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-text-main">
            {stats.totalRepositories.toLocaleString()}
          </div>
          <div className="text-xs text-text-muted mt-1">
            {stats.totalLanguages} ngôn ngữ - {stats.totalCrawlSessions} phiên cào
          </div>
        </Card>

        <Card variant="surface" className="border-surface-border">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">GitHub Token Quota</span>
            <AppIcon name="github" size={18} className="text-text-main" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-text-main">
            {stats.rateLimitRemaining.toLocaleString()} / {stats.rateLimitTotal.toLocaleString()}
          </div>
          <div className="text-xs text-text-muted mt-1">
            Logs: <span className="text-status-danger">{stats.systemLogCounts.error} err</span> -{' '}
            <span className="text-status-warning">{stats.systemLogCounts.warning} warn</span>
          </div>
        </Card>
      </div>

      {/* Phân bổ 5 nhóm RBAC & Hoạt động gần đây */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card variant="surface" className="border-surface-border space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-text-main flex items-center gap-2">
              <AppIcon name="shield" size={16} className="text-brand-primary" />
              Phân bổ người dùng theo 5 nhóm RBAC
            </h2>
            <Link to="/admin/roles" className="text-xs text-brand-secondary hover:underline">
              Quản lý nhóm &rarr;
            </Link>
          </div>
          <div className="space-y-3">
            {ALL_RBAC_ROLES.map((r) => {
              const count = stats.roleDistribution[r] || 0;
              const pct = stats.totalUsers > 0 ? Math.round((count / stats.totalUsers) * 100) : 0;
              return (
                <div key={r} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <RoleBadge role={r} />
                      <span className="text-text-muted">{getRoleLabel(r)}</span>
                    </div>
                    <span className="font-mono font-semibold text-text-main">
                      {count} ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2 bg-surface-elevated rounded-full overflow-hidden">
                    <div
                      className="h-full bg-brand-primary rounded-full transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        <Card variant="surface" className="border-surface-border space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-text-main flex items-center gap-2">
              <AppIcon name="activity" size={16} className="text-brand-secondary" />
              Nhật ký hoạt động gần đây
            </h2>
            <Link to="/admin/activity-logs" className="text-xs text-brand-secondary hover:underline">
              Xem tất cả &rarr;
            </Link>
          </div>
          <div className="divide-y divide-surface-border/60">
            {stats.recentActivities.length === 0 ? (
              <div className="py-8 text-center text-xs text-text-muted">Chưa có nhật ký hoạt động gần đây.</div>
            ) : (
              stats.recentActivities.map((act: any, idx: number) => (
                <div key={act.id || idx} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-text-main truncate">{act.action_label}</div>
                    <div className="text-text-subtle">
                      @{act.username} - {act.timestamp ? new Date(act.timestamp).toLocaleString('vi-VN') : 'Vừa xong'}
                    </div>
                  </div>
                  <RoleBadge role={act.role || 'Member'} />
                </div>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
};

export default AdminDashboard;

import React, { useEffect, useState } from 'react';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { AppIcon } from '../../components/common/Icon';
import { RoleBadge } from '../../components/common/Badge';
import { Pagination } from '../../components/common/Pagination';
import { adminApi } from '../../api';
import { useToast } from '../../context/ToastContext';

interface ActivityLogItem {
  id: string;
  timestamp: string;
  username: string;
  display_name?: string;
  role: string;
  action: string;
  action_label: string;
  category?: string;
  target_name?: string;
  status: string;
}

export const AdminActivityLogs: React.FC = () => {
  const { showToast } = useToast();
  const [logs, setLogs] = useState<ActivityLogItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const loadLogs = async () => {
    setIsLoading(true);
    try {
      const res: any = await adminApi.getUserActivityLogs({
        role: roleFilter === 'ALL' ? undefined : roleFilter,
        search: searchQuery || undefined,
        limit: 200,
      });
      const list = res?.items || res?.data?.items || res?.logs || res?.data?.logs || (Array.isArray(res) ? res : []);
      setLogs(Array.isArray(list) ? list : []);
    } catch {
      showToast('error', 'Không thể tải nhật ký hoạt động người dùng.');
      setLogs([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, [roleFilter]);

  const filtered = logs.filter(
    (l) =>
      !searchQuery ||
      l.username.toLowerCase().includes(searchQuery.toLowerCase()) ||
      l.action_label.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (l.target_name || '').toLowerCase().includes(searchQuery.toLowerCase())
  );
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-surface-border">
        <div>
          <h1 className="text-2xl font-bold text-text-main flex items-center gap-2">
            <AppIcon name="activity" size={24} className="text-brand-primary" />
            Nhật ký hoạt động người dùng
          </h1>
          <p className="text-sm text-text-muted mt-1">
            Ghi nhận và kiểm toán toàn bộ thao tác phân quyền, đăng nhập, quản lý nội dung và tương tác của người dùng.
          </p>
        </div>
        <Button variant="outline" size="sm" icon="RefreshCw" onClick={loadLogs}>
          Làm mới
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="md:col-span-2">
          <Input
            placeholder="Tìm theo username, hành động hoặc đối tượng..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            leftIcon="Search"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="bg-surface-elevated border border-surface-border rounded-lg px-3 py-2 text-sm text-text-main"
        >
          <option value="ALL">Tất cả vai trò</option>
          <option value="Admin">Admin</option>
          <option value="Moderator">Moderator</option>
          <option value="GithubDeveloper">GithubDeveloper</option>
          <option value="Member">Member</option>
          <option value="Guest">Guest</option>
        </select>
      </div>

      <Card variant="surface" padding="none" className="overflow-hidden border border-surface-border">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead className="bg-surface-elevated border-b border-surface-border text-text-muted text-xs uppercase font-semibold">
              <tr>
                <th className="py-3 px-4">Thời gian</th>
                <th className="py-3 px-4">Người thực hiện</th>
                <th className="py-3 px-4">Vai trò</th>
                <th className="py-3 px-4">Hành động</th>
                <th className="py-3 px-4">Đối tượng</th>
                <th className="py-3 px-4">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border/60">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-text-muted">Đang tải nhật ký hoạt động...</td>
                </tr>
              ) : paged.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-text-muted">Chưa có nhật ký hoạt động nào.</td>
                </tr>
              ) : (
                paged.map((item, idx) => (
                  <tr key={item.id || idx} className="hover:bg-surface-elevated/40">
                    <td className="py-3 px-4 text-xs text-text-subtle whitespace-nowrap">
                      {item.timestamp ? new Date(item.timestamp).toLocaleString('vi-VN') : '—'}
                    </td>
                    <td className="py-3 px-4 font-medium text-text-main">@{item.username}</td>
                    <td className="py-3 px-4"><RoleBadge role={item.role || 'Member'} /></td>
                    <td className="py-3 px-4 text-xs text-text-main">{item.action_label}</td>
                    <td className="py-3 px-4 text-xs text-text-muted">{item.target_name || '—'}</td>
                    <td className="py-3 px-4">
                      <span className="text-xs px-2 py-0.5 rounded-full bg-status-success/15 text-status-success font-semibold">
                        {item.status || 'SUCCESS'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Pagination
        currentPage={page}
        totalPages={Math.max(1, Math.ceil(filtered.length / pageSize))}
        totalCount={filtered.length}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={(sz) => {
          setPageSize(sz);
          setPage(1);
        }}
      />
    </div>
  );
};

export default AdminActivityLogs;

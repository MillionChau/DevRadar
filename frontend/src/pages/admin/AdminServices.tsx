import React, { useEffect, useState } from 'react';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { AppIcon } from '../../components/common/Icon';
import { Pagination } from '../../components/common/Pagination';
import { adminApi } from '../../api';

interface ServiceNode {
  name: string;
  port: number;
  type: string;
  status: 'ONLINE' | 'DEGRADED' | 'OFFLINE';
}

interface SystemLogItem {
  id: string;
  timestamp: string;
  service: string;
  level: 'INFO' | 'WARNING' | 'ERROR' | 'SUCCESS';
  category: string;
  message: string;
  method?: string;
  path?: string;
  status_code?: number;
  elapsed_ms?: number;
}

export const AdminServices: React.FC = () => {
  const [services] = useState<ServiceNode[]>([
    { name: 'GatewayService', port: 5000, type: '.NET 10 YARP', status: 'ONLINE' },
    { name: 'IdentityService', port: 5002, type: '.NET 10', status: 'ONLINE' },
    { name: 'CommunityService', port: 5145, type: '.NET 10', status: 'ONLINE' },
    { name: 'NotificationService', port: 5003, type: '.NET 10', status: 'ONLINE' },
    { name: 'CrawlerGithubService', port: 8000, type: 'FastAPI', status: 'ONLINE' },
    { name: 'QualityService', port: 8001, type: 'FastAPI AI', status: 'ONLINE' },
  ]);

  const [logs, setLogs] = useState<SystemLogItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [serviceFilter, setServiceFilter] = useState('ALL');
  const [levelFilter, setLevelFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const loadLogs = async () => {
    setIsLoading(true);
    try {
      const res: any = await adminApi.getSystemLogs({
        service: serviceFilter === 'ALL' ? undefined : serviceFilter,
        level: levelFilter === 'ALL' ? undefined : levelFilter,
        search: searchQuery || undefined,
        limit: 200,
      });
      const list = res?.items || res?.data?.items || res?.logs || res?.data?.logs || (Array.isArray(res) ? res : []);
      setLogs(Array.isArray(list) ? list : []);
    } catch {
      setLogs([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, [serviceFilter, levelFilter]);

  const filtered = logs.filter(
    (l) =>
      !searchQuery ||
      l.message.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (l.path || '').toLowerCase().includes(searchQuery.toLowerCase())
  );
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-surface-border">
        <div>
          <h1 className="text-2xl font-bold text-text-main flex items-center gap-2">
            <AppIcon name="terminal" size={24} className="text-brand-primary" />
            Quản trị Services &amp; System Logs
          </h1>
          <p className="text-sm text-text-muted mt-1">
            Giám sát tình trạng hoạt động và nhật ký vận hành thời gian thực của toàn bộ Microservices.
          </p>
        </div>
        <Button variant="outline" size="sm" icon="RefreshCw" onClick={loadLogs}>
          Làm mới log
        </Button>
      </div>

      {/* Tình trạng các Services */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {services.map((svc) => (
          <Card key={svc.name} variant="surface" className="border-surface-border">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-bold text-sm text-text-main">{svc.name}</div>
                <div className="text-xs text-text-subtle font-mono">{svc.type} • :{svc.port}</div>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-status-success/15 text-status-success border border-status-success/30">
                <span className="w-2 h-2 rounded-full bg-status-success animate-pulse" />
                {svc.status}
              </span>
            </div>
          </Card>
        ))}
      </div>

      {/* Bộ lọc Log */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="md:col-span-2">
          <Input
            placeholder="Tìm kiếm theo message hoặc endpoint path..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            leftIcon="Search"
          />
        </div>
        <select
          value={serviceFilter}
          onChange={(e) => setServiceFilter(e.target.value)}
          className="bg-surface-elevated border border-surface-border rounded-lg px-3 py-2 text-sm text-text-main"
        >
          <option value="ALL">Tất cả Services</option>
          {services.map((s) => (
            <option key={s.name} value={s.name}>{s.name}</option>
          ))}
        </select>
        <select
          value={levelFilter}
          onChange={(e) => setLevelFilter(e.target.value)}
          className="bg-surface-elevated border border-surface-border rounded-lg px-3 py-2 text-sm text-text-main"
        >
          <option value="ALL">Tất cả mức độ</option>
          <option value="INFO">INFO</option>
          <option value="SUCCESS">SUCCESS</option>
          <option value="WARNING">WARNING</option>
          <option value="ERROR">ERROR</option>
        </select>
      </div>

      {/* Bảng System Logs */}
      <Card variant="surface" padding="none" className="overflow-hidden border border-surface-border">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-surface-elevated border-b border-surface-border text-text-muted uppercase font-semibold">
              <tr>
                <th className="py-3 px-4">Thời gian</th>
                <th className="py-3 px-4">Service</th>
                <th className="py-3 px-4">Mức độ</th>
                <th className="py-3 px-4">Nội dung</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border/60 font-mono">
              {isLoading ? (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-text-muted">Đang tải nhật ký services...</td>
                </tr>
              ) : paged.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-text-muted">Không có log nào phù hợp.</td>
                </tr>
              ) : (
                paged.map((log, idx) => (
                  <tr key={log.id || idx} className="hover:bg-surface-elevated/40">
                    <td className="py-2.5 px-4 text-text-subtle whitespace-nowrap">
                      {log.timestamp ? new Date(log.timestamp).toLocaleString('vi-VN') : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-brand-secondary font-semibold">{log.service}</td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`px-2 py-0.5 rounded font-bold ${
                          log.level === 'ERROR'
                            ? 'bg-status-danger/15 text-status-danger'
                            : log.level === 'WARNING'
                            ? 'bg-status-warning/15 text-status-warning'
                            : 'bg-status-success/15 text-status-success'
                        }`}
                      >
                        {log.level}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-text-main break-all">
                      {log.method && log.path ? `[${log.method}] ${log.path} (${log.status_code ?? 200}) — ` : ''}
                      {log.message}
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

export default AdminServices;

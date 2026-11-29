import React, { useState } from 'react';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { AppIcon } from '../../components/common/Icon';
import { useToast } from '../../context/ToastContext';

interface MockUserReport {
  id: string;
  targetType: 'post' | 'comment';
  targetTitle: string;
  targetExcerpt: string;
  reporterUsername: string;
  reportedUsername: string;
  reason: string;
  aiToxicityScore: number;
  status: 'pending' | 'approved' | 'dismissed';
  createdAt: string;
  reviewNote?: string;
}

const INITIAL_MOCK_REPORTS: MockUserReport[] = [
  {
    id: 'RPT-2026-001',
    targetType: 'post',
    targetTitle: 'Cấu hình Docker Swarm Production cho .NET 10',
    targetExcerpt: 'Bài viết chứa liên kết quảng cáo dịch vụ ngoài luồng không liên quan đến kỹ thuật...',
    reporterUsername: 'chautantan',
    reportedUsername: 'spam_dev_99',
    reason: 'Spam / Quảng cáo trái phép (UC-23)',
    aiToxicityScore: 0.78,
    status: 'pending',
    createdAt: '26/11/2026 09:15',
  },
  {
    id: 'RPT-2026-002',
    targetType: 'comment',
    targetTitle: 'Bình luận trên bài: So sánh React 19 và Vue 3.5',
    targetExcerpt: 'Ngôn từ công kích cá nhân tác giả trong chuỗi thảo luận đa tầng...',
    reporterUsername: 'minh_frontend',
    reportedUsername: 'toxic_coder',
    reason: 'Ngôn từ xúc phạm / Quấy rối (UC-29)',
    aiToxicityScore: 0.92,
    status: 'pending',
    createdAt: '26/11/2026 10:40',
  },
  {
    id: 'RPT-2026-003',
    targetType: 'post',
    targetTitle: 'Hướng dẫn tối ưu PostgreSQL Index cho hệ thống lớn',
    targetExcerpt: 'Nội dung kỹ thuật chuẩn xác, báo cáo nhầm từ người dùng.',
    reporterUsername: 'guest_user_01',
    reportedUsername: 'postgres_master',
    reason: 'Nội dung sai lệch kỹ thuật',
    aiToxicityScore: 0.08,
    status: 'dismissed',
    createdAt: '25/11/2026 16:20',
    reviewNote: 'Nội dung hợp lệ, bác bỏ báo cáo (UC-62).',
  },
];

export const AdminReports: React.FC = () => {
  const { showToast } = useToast();
  const [reports, setReports] = useState<MockUserReport[]>(INITIAL_MOCK_REPORTS);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'dismissed'>('pending');

  const handleReview = (id: string, approve: boolean) => {
    setReports((prev) =>
      prev.map((r) =>
        r.id === id
          ? {
              ...r,
              status: approve ? 'approved' : 'dismissed',
              reviewNote: approve ? 'Đã phê duyệt ẩn nội dung vi phạm & ghi nhận cảnh báo.' : 'Đã bác bỏ báo cáo vi phạm.',
            }
          : r
      )
    );
    showToast(
      approve ? 'warning' : 'info',
      approve ? `Đã duyệt ẩn nội dung cho báo cáo ${id}.` : `Đã bác bỏ báo cáo ${id}.`
    );
  };

  const filtered = reports.filter((r) => statusFilter === 'all' || r.status === statusFilter);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-surface-border">
        <div>
          <h1 className="text-2xl font-bold text-text-main flex items-center gap-2">
            <AppIcon name="shield" size={24} className="text-brand-primary" />
            Quản lý báo cáo người dùng (Mock - Phụ lục 1)
          </h1>
          <p className="text-sm text-text-muted mt-1">
            Hàng chờ tiếp nhận &amp; xử lý báo cáo vi phạm bài viết/bình luận từ người dùng (UC-62, UC-63 - dữ liệu mô phỏng theo Phụ lục tài liệu).
          </p>
        </div>
        <div className="flex items-center gap-2">
          {(['pending', 'approved', 'dismissed', 'all'] as const).map((st) => (
            <Button
              key={st}
              variant={statusFilter === st ? 'primary' : 'outline'}
              size="sm"
              onClick={() => setStatusFilter(st)}
            >
              {st === 'pending' ? 'Chờ duyệt' : st === 'approved' ? 'Đã duyệt ẩn' : st === 'dismissed' ? 'Đã bác bỏ' : 'Tất cả'}
            </Button>
          ))}
        </div>
      </div>

      <div className="space-y-4">
        {filtered.length === 0 ? (
          <Card variant="surface" className="py-12 text-center text-text-muted text-sm">
            Không có báo cáo nào trong trạng thái này.
          </Card>
        ) : (
          filtered.map((rpt) => (
            <Card key={rpt.id} variant="surface" className="border-surface-border space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-surface-elevated border border-surface-border text-brand-secondary">
                    {rpt.id}
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded bg-brand-primary/10 text-brand-primary font-semibold">
                    {rpt.targetType === 'post' ? 'Bài viết' : 'Bình luận'}
                  </span>
                  <span className="text-xs text-text-subtle">{rpt.createdAt}</span>
                </div>
                <span
                  className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                    rpt.aiToxicityScore >= 0.7
                      ? 'bg-status-danger/15 text-status-danger'
                      : 'bg-status-success/15 text-status-success'
                  }`}
                >
                  AI Toxicity: {(rpt.aiToxicityScore * 100).toFixed(0)}%
                </span>
              </div>

              <div>
                <h3 className="font-bold text-sm text-text-main">{rpt.targetTitle}</h3>
                <p className="text-xs text-text-muted mt-1">{rpt.targetExcerpt}</p>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-text-muted bg-surface-elevated/60 p-2.5 rounded-lg">
                <span>Người báo cáo: <strong className="text-text-main">@{rpt.reporterUsername}</strong></span>
                <span>Tác giả bị báo cáo: <strong className="text-status-danger">@{rpt.reportedUsername}</strong></span>
                <span>Lý do: <strong className="text-text-main">{rpt.reason}</strong></span>
              </div>

              {rpt.status === 'pending' ? (
                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button variant="outline" size="sm" onClick={() => handleReview(rpt.id, false)}>
                    Bác bỏ báo cáo
                  </Button>
                  <Button variant="danger" size="sm" onClick={() => handleReview(rpt.id, true)}>
                    Duyệt ẩn nội dung
                  </Button>
                </div>
              ) : (
                <div className="text-xs text-text-subtle italic pt-1">
                  Kết quả xử lý: {rpt.reviewNote}
                </div>
              )}
            </Card>
          ))
        )}
      </div>
    </div>
  );
};

export default AdminReports;

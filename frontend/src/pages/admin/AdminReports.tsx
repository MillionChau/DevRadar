import React, { useEffect, useState, useCallback } from 'react';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { AppIcon } from '../../components/common/Icon';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../api/admin.api';

interface ReportItem {
  id: string;
  targetType: 'post' | 'comment';
  targetTitle: string;
  targetExcerpt: string;
  reporterUsername: string;
  reportedUsername: string;
  reason: string;
  status: 'pending' | 'approved' | 'dismissed';
  createdAt: string;
  reviewNote?: string;
}

const mapStatus = (rawStatus: any): 'pending' | 'approved' | 'dismissed' => {
  if (rawStatus === 1 || String(rawStatus).toLowerCase() === 'approved') return 'approved';
  if (rawStatus === 2 || String(rawStatus).toLowerCase() === 'rejected' || String(rawStatus).toLowerCase() === 'dismissed') return 'dismissed';
  return 'pending';
};

export const AdminReports: React.FC = () => {
  const { showToast } = useToast();
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'dismissed'>('pending');

  const fetchReports = useCallback(async () => {
    setIsLoading(true);
    try {
      const [postRes, commentRes] = await Promise.allSettled([
        adminApi.getReports('Pending'),
        adminApi.getCommentReports(1, 50),
      ]);

      const merged: ReportItem[] = [];

      if (postRes.status === 'fulfilled' && Array.isArray(postRes.value)) {
        postRes.value.forEach((r: any) => {
          merged.push({
            id: String(r.id),
            targetType: 'post',
            targetTitle: r.postTitle || `Bài viết #${String(r.postId || r.id).substring(0, 8)}`,
            targetExcerpt: r.postContent || r.content || r.description || '',
            reporterUsername: r.reporterUsername || r.reporterName || (r.reporterId ? `Dev_${String(r.reporterId).substring(0, 6)}` : 'Thành viên'),
            reportedUsername: r.reportedUsername || r.postAuthorUsername || (r.postAuthorId ? `Dev_${String(r.postAuthorId).substring(0, 6)}` : 'Tác giả'),
            reason: r.reason || 'Báo cáo vi phạm nội dung',
            status: mapStatus(r.status),
            createdAt: r.createdDate ? new Date(r.createdDate).toLocaleString('vi-VN') : '',
            reviewNote: r.reviewNote,
          });
        });
      }

      if (commentRes.status === 'fulfilled') {
        const rawComments = Array.isArray(commentRes.value)
          ? commentRes.value
          : commentRes.value?.items || commentRes.value?.data || [];
        rawComments.forEach((r: any) => {
          merged.push({
            id: String(r.id),
            targetType: 'comment',
            targetTitle: `Bình luận trên bài #${String(r.postId || r.commentId || r.id).substring(0, 8)}`,
            targetExcerpt: r.commentContent || r.content || r.description || '',
            reporterUsername: r.reporterUsername || r.reporterName || (r.reporterId ? `Dev_${String(r.reporterId).substring(0, 6)}` : 'Thành viên'),
            reportedUsername: r.reportedUsername || r.commentAuthorUsername || (r.commentAuthorId ? `Dev_${String(r.commentAuthorId).substring(0, 6)}` : 'Tác giả'),
            reason: r.reason || 'Báo cáo bình luận vi phạm',
            status: mapStatus(r.status),
            createdAt: r.createdDate ? new Date(r.createdDate).toLocaleString('vi-VN') : '',
            reviewNote: r.reviewNote,
          });
        });
      }

      setReports(merged);
    } catch (err) {
      console.warn('Could not load moderation reports:', err);
      setReports([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  const handleReview = async (rpt: ReportItem, approve: boolean) => {
    setProcessingId(rpt.id);
    try {
      const note = approve ? 'Phê duyệt ẩn nội dung vi phạm' : 'Bác bỏ báo cáo';
      if (rpt.targetType === 'comment') {
        await adminApi.reviewCommentReport(rpt.id, approve, note);
      } else {
        await adminApi.resolveReport(rpt.id, approve, note);
      }

      setReports((prev) =>
        prev.map((r) =>
          r.id === rpt.id
            ? {
                ...r,
                status: approve ? 'approved' : 'dismissed',
                reviewNote: note,
              }
            : r
        )
      );
      showToast(
        approve ? 'warning' : 'info',
        approve ? 'Đã phê duyệt ẩn nội dung vi phạm.' : 'Đã bác bỏ báo cáo.'
      );
    } catch (err: any) {
      showToast('error', err?.message || 'Không thể xử lý báo cáo.');
    } finally {
      setProcessingId(null);
    }
  };

  const filtered = reports.filter((r) => statusFilter === 'all' || r.status === statusFilter);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-surface-border">
        <div>
          <h1 className="text-2xl font-bold text-text-main flex items-center gap-2">
            <AppIcon name="shield" size={24} className="text-brand-primary" />
            Quản lý báo cáo người dùng
          </h1>
          <p className="text-sm text-text-muted mt-1">
            Hàng chờ tiếp nhận &amp; xử lý báo cáo vi phạm bài viết/bình luận từ người dùng.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
        {isLoading ? (
          <Card variant="surface" className="py-12 text-center text-text-muted text-sm">
            Đang tải danh sách báo cáo từ hệ thống...
          </Card>
        ) : filtered.length === 0 ? (
          <Card variant="surface" className="py-12 text-center text-text-muted text-sm">
            Không có báo cáo nào trong trạng thái này.
          </Card>
        ) : (
          filtered.map((rpt) => (
            <Card key={`${rpt.targetType}-${rpt.id}`} variant="surface" className="border-surface-border space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-surface-elevated border border-surface-border text-brand-secondary">
                    {rpt.id.substring(0, 8)}
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded bg-brand-primary/10 text-brand-primary font-semibold">
                    {rpt.targetType === 'post' ? 'Bài viết' : 'Bình luận'}
                  </span>
                  {rpt.createdAt && <span className="text-xs text-text-subtle">{rpt.createdAt}</span>}
                </div>
              </div>

              <div>
                <h3 className="font-bold text-sm text-text-main">{rpt.targetTitle}</h3>
                {rpt.targetExcerpt && <p className="text-xs text-text-muted mt-1 line-clamp-3">{rpt.targetExcerpt}</p>}
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-text-muted bg-surface-elevated/60 p-2.5 rounded-lg">
                <span>Người báo cáo: <strong className="text-text-main">@{rpt.reporterUsername}</strong></span>
                <span>Tác giả bị báo cáo: <strong className="text-status-danger">@{rpt.reportedUsername}</strong></span>
                <span>Lý do: <strong className="text-text-main">{rpt.reason}</strong></span>
              </div>

              {rpt.status === 'pending' ? (
                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={processingId === rpt.id}
                    onClick={() => handleReview(rpt, false)}
                  >
                    Bác bỏ báo cáo
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={processingId === rpt.id}
                    onClick={() => handleReview(rpt, true)}
                  >
                    Duyệt ẩn nội dung
                  </Button>
                </div>
              ) : (
                <div className="text-xs text-text-subtle italic pt-1">
                  Kết quả xử lý: {rpt.reviewNote || 'Đã xử lý'}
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

import React, { useEffect, useState } from 'react';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Modal } from '../../components/common/Modal';
import { AppIcon } from '../../components/common/Icon';
import { RoleBadge } from '../../components/common/Badge';
import { useConfirm } from '../../context/ConfirmContext';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../api';

export interface RoleItem {
  id: string;
  name: string;
  description?: string;
  isDefault: boolean;
  usersCount: number;
  permissionsCount: number;
}

const CORE_SYSTEM_ROLES = new Set(['Admin', 'Moderator', 'GithubDeveloper', 'Member', 'Guest']);

export const AdminRoles: React.FC = () => {
  const { confirm } = useConfirm();
  const { showToast } = useToast();
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleItem | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const loadRoles = async () => {
    setIsLoading(true);
    try {
      const data = await adminApi.getRoles();
      setRoles(Array.isArray(data) ? data : []);
    } catch (err: any) {
      showToast('error', err?.response?.data?.message || 'Không thể tải danh sách nhóm người dùng.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadRoles();
  }, []);

  const openCreateModal = () => {
    setEditingRole(null);
    setNameInput('');
    setDescInput('');
    setIsModalOpen(true);
  };

  const openEditModal = (role: RoleItem) => {
    setEditingRole(role);
    setNameInput(role.name);
    setDescInput(role.description || '');
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameInput.trim()) {
      showToast('warning', 'Vui lòng nhập tên nhóm người dùng.');
      return;
    }

    setIsSaving(true);
    try {
      if (editingRole) {
        await adminApi.updateRole(editingRole.id, { name: nameInput.trim(), description: descInput.trim() });
        showToast('success', 'Cập nhật nhóm người dùng thành công.');
      } else {
        await adminApi.createRole({ name: nameInput.trim(), description: descInput.trim() });
        showToast('success', 'Tạo nhóm người dùng mới thành công.');
      }
      setIsModalOpen(false);
      await loadRoles();
    } catch (err: any) {
      showToast('error', err?.response?.data?.message || 'Không thể lưu nhóm người dùng.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (role: RoleItem) => {
    if (CORE_SYSTEM_ROLES.has(role.name)) {
      showToast('warning', `Không thể xóa nhóm mặc định '${role.name}' của hệ thống.`);
      return;
    }
    if (role.usersCount > 0) {
      showToast('warning', `Nhóm '${role.name}' đang có ${role.usersCount} người dùng, không thể xóa.`);
      return;
    }

    const ok = await confirm({
      title: 'Xóa nhóm người dùng',
      message: `Bạn có chắc chắn muốn xóa nhóm "${role.name}"?`,
      confirmText: 'Xóa nhóm',
      cancelText: 'Hủy',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await adminApi.deleteRole(role.id);
      showToast('success', `Đã xóa nhóm "${role.name}".`);
      await loadRoles();
    } catch (err: any) {
      showToast('error', err?.response?.data?.message || 'Không thể xóa nhóm người dùng.');
    }
  };

  const filtered = roles.filter(
    (r) =>
      r.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (r.description || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-surface-border">
        <div>
          <h1 className="text-2xl font-bold text-text-main flex items-center gap-2">
            <AppIcon name="shield" size={24} className="text-brand-primary" />
            Nhóm người dùng (RBAC Roles)
          </h1>
          <p className="text-sm text-text-muted mt-1">
            Quản lý 5 nhóm người dùng chuẩn của hệ thống và các nhóm phân quyền mở rộng. Chỉ được xóa nhóm khi chưa có người dùng nào thuộc nhóm đó.
          </p>
        </div>
        <Button variant="primary" size="sm" icon="Plus" onClick={openCreateModal}>
          Thêm nhóm người dùng
        </Button>
      </div>

      <Input
        placeholder="Tìm kiếm theo tên nhóm hoặc mô tả..."
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        leftIcon="Search"
      />

      <Card variant="surface" padding="none" className="overflow-hidden border border-surface-border">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead className="bg-surface-elevated border-b border-surface-border text-text-muted text-xs uppercase font-semibold">
              <tr>
                <th className="py-3 px-4">Nhóm người dùng</th>
                <th className="py-3 px-4">Mô tả</th>
                <th className="py-3 px-4 text-center">Số người dùng</th>
                <th className="py-3 px-4 text-center">Số quyền</th>
                <th className="py-3 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border/60">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-text-muted">Đang tải danh sách nhóm người dùng...</td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-text-muted">Không có nhóm người dùng phù hợp.</td>
                </tr>
              ) : (
                filtered.map((role) => {
                  const isCore = CORE_SYSTEM_ROLES.has(role.name);
                  const canDelete = !isCore && role.usersCount === 0;
                  return (
                    <tr key={role.id} className="hover:bg-surface-elevated/40 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <RoleBadge role={role.name} />
                          {isCore && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-elevated text-text-subtle border border-surface-border">
                              Mặc định hệ thống
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-text-muted text-xs max-w-md">{role.description || '-'}</td>
                      <td className="py-3 px-4 text-center font-mono text-xs">{role.usersCount}</td>
                      <td className="py-3 px-4 text-center font-mono text-xs">{role.permissionsCount}</td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <Button variant="ghost" size="sm" icon="Edit" onClick={() => openEditModal(role)}>
                            Sửa
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            icon="Trash2"
                            disabled={!canDelete}
                            className={canDelete ? 'text-status-danger hover:bg-status-danger/10' : 'opacity-40 cursor-not-allowed'}
                            onClick={() => handleDelete(role)}
                            title={
                              isCore
                                ? 'Không thể xóa nhóm mặc định hệ thống'
                                : role.usersCount > 0
                                ? `Đang có ${role.usersCount} người dùng`
                                : 'Xóa nhóm'
                            }
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingRole ? `Cập nhật nhóm: ${editingRole.name}` : 'Thêm nhóm người dùng mới'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <Input
            label="Tên nhóm người dùng"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            disabled={Boolean(editingRole && CORE_SYSTEM_ROLES.has(editingRole.name))}
            placeholder="Ví dụ: TechReviewer"
          />
          <div>
            <label className="block text-xs font-medium text-text-muted mb-1">Mô tả vai trò</label>
            <textarea
              value={descInput}
              onChange={(e) => setDescInput(e.target.value)}
              rows={3}
              className="w-full bg-surface-elevated border border-surface-border rounded-lg px-3 py-2 text-sm text-text-main focus:outline-none focus:border-brand-primary"
              placeholder="Mô tả phạm vi chức năng của nhóm..."
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setIsModalOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" variant="primary" isLoading={isSaving}>
              {editingRole ? 'Lưu thay đổi' : 'Tạo nhóm'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default AdminRoles;

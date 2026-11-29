import React, { useEffect, useState } from 'react';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Modal } from '../../components/common/Modal';
import { AppIcon } from '../../components/common/Icon';
import { RoleBadge } from '../../components/common/Badge';
import { useConfirm } from '../../context/ConfirmContext';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { adminApi } from '../../api';
import { RoleItem } from './AdminRoles';

export interface MenuActionItem {
  id: string;
  code: string;
  name: string;
  description?: string;
  menuId?: string;
}

export interface MenuNodeItem {
  id: string;
  code: string;
  name: string;
  path?: string;
  icon?: string;
  parentId?: string;
  order: number;
  requiredPermission?: string;
  isActive: boolean;
  children: MenuNodeItem[];
  actions: MenuActionItem[];
}

const CORE_SYSTEM_ROLES = new Set(['Admin', 'Moderator', 'GithubDeveloper', 'Member', 'Guest']);

export const AdminFunctions: React.FC = () => {
  const { confirm } = useConfirm();
  const { showToast } = useToast();
  const { refreshUser } = useAuth();

  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState<string>('');
  const [menuTree, setMenuTree] = useState<MenuNodeItem[]>([]);
  const [selectedPermissionIds, setSelectedPermissionIds] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [isSavingPerms, setIsSavingPerms] = useState(false);

  // Modal thêm nhóm nhanh tại màn Chức năng người dùng
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');

  // Modal thêm/sửa chức năng
  const [isMenuModalOpen, setIsMenuModalOpen] = useState(false);
  const [editingMenu, setEditingMenu] = useState<MenuNodeItem | null>(null);
  const [menuForm, setMenuForm] = useState({ code: '', name: '', path: '', icon: 'layers', parentId: '', order: 1 });

  const loadData = async (keepRoleId?: string) => {
    setIsLoading(true);
    try {
      const [rolesData, treeData] = await Promise.all([adminApi.getRoles(), adminApi.getMenuTree()]);
      const roleList: RoleItem[] = Array.isArray(rolesData) ? rolesData : [];
      const treeList: MenuNodeItem[] = Array.isArray(treeData) ? treeData : [];
      setRoles(roleList);
      setMenuTree(treeList);

      const targetRoleId = keepRoleId || selectedRoleId || roleList[0]?.id || '';
      if (targetRoleId) {
        setSelectedRoleId(targetRoleId);
        const permIds = await adminApi.getRolePermissions(targetRoleId);
        setSelectedPermissionIds(new Set(permIds));
      }
    } catch (err: any) {
      showToast('error', err?.response?.data?.message || 'Không thể tải dữ liệu phân quyền chức năng.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSelectRole = async (roleId: string) => {
    setSelectedRoleId(roleId);
    try {
      const permIds = await adminApi.getRolePermissions(roleId);
      setSelectedPermissionIds(new Set(permIds));
    } catch {
      setSelectedPermissionIds(new Set());
    }
  };

  const togglePermission = (permId: string) => {
    setSelectedPermissionIds((prev) => {
      const next = new Set(prev);
      if (next.has(permId)) next.delete(permId);
      else next.add(permId);
      return next;
    });
  };

  const handleSavePermissions = async () => {
    if (!selectedRoleId) return;
    setIsSavingPerms(true);
    try {
      await adminApi.updateRolePermissions(selectedRoleId, Array.from(selectedPermissionIds));
      showToast('success', 'Đã lưu cấu hình chức năng cho nhóm người dùng.');
      await refreshUser();
      await loadData(selectedRoleId);
    } catch (err: any) {
      showToast('error', err?.response?.data?.message || 'Không thể lưu cấu hình phân quyền.');
    } finally {
      setIsSavingPerms(false);
    }
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoleName.trim()) return;
    try {
      const created = await adminApi.createRole({ name: newRoleName.trim(), description: newRoleDesc.trim() });
      showToast('success', `Đã thêm nhóm "${created.name}".`);
      setIsRoleModalOpen(false);
      setNewRoleName('');
      setNewRoleDesc('');
      await loadData(created.id);
    } catch (err: any) {
      showToast('error', err?.response?.data?.message || 'Không thể tạo nhóm mới.');
    }
  };

  const handleDeleteSelectedRole = async () => {
    const role = roles.find((r) => r.id === selectedRoleId);
    if (!role) return;
    if (CORE_SYSTEM_ROLES.has(role.name)) {
      showToast('warning', `Không thể xóa nhóm mặc định '${role.name}'.`);
      return;
    }
    if (role.usersCount > 0) {
      showToast('warning', `Nhóm '${role.name}' đang có ${role.usersCount} người dùng, không thể xóa.`);
      return;
    }

    const ok = await confirm({
      title: 'Xóa nhóm người dùng',
      message: `Xác nhận xóa nhóm "${role.name}" (hiện có 0 người dùng)?`,
      confirmText: 'Xóa nhóm',
      cancelText: 'Hủy',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await adminApi.deleteRole(role.id);
      showToast('success', `Đã xóa nhóm "${role.name}".`);
      await loadData();
    } catch (err: any) {
      showToast('error', err?.response?.data?.message || 'Không thể xóa nhóm.');
    }
  };

  const handleSaveMenu = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingMenu) {
        await adminApi.updateMenu(editingMenu.id, {
          name: menuForm.name,
          path: menuForm.path || undefined,
          icon: menuForm.icon || undefined,
          parentId: menuForm.parentId || null,
          order: Number(menuForm.order) || 1,
          isActive: true,
        });
        showToast('success', 'Cập nhật chức năng thành công.');
      } else {
        await adminApi.createMenu({
          code: menuForm.code,
          name: menuForm.name,
          path: menuForm.path || undefined,
          icon: menuForm.icon || undefined,
          parentId: menuForm.parentId || null,
          order: Number(menuForm.order) || 1,
          isActive: true,
        });
        showToast('success', 'Thêm chức năng mới thành công.');
      }
      setIsMenuModalOpen(false);
      await loadData(selectedRoleId);
    } catch (err: any) {
      showToast('error', err?.response?.data?.message || 'Không thể lưu chức năng.');
    }
  };

  const selectedRole = roles.find((r) => r.id === selectedRoleId);
  const canDeleteSelectedRole =
    selectedRole && !CORE_SYSTEM_ROLES.has(selectedRole.name) && selectedRole.usersCount === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-surface-border">
        <div>
          <h1 className="text-2xl font-bold text-text-main flex items-center gap-2">
            <AppIcon name="layers" size={24} className="text-brand-primary" />
            Chức năng người dùng &amp; Phân quyền nhóm
          </h1>
          <p className="text-sm text-text-muted mt-1">
            Cấu hình quyền truy cập từng chức năng và thao tác con cho mỗi nhóm người dùng. Hỗ trợ thêm nhóm mới hoặc xóa nhóm chưa có thành viên.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" icon="Plus" onClick={() => setIsRoleModalOpen(true)}>
            Thêm nhóm
          </Button>
          <Button
            variant="outline"
            size="sm"
            icon="Plus"
            onClick={() => {
              setEditingMenu(null);
              setMenuForm({ code: '', name: '', path: '', icon: 'layers', parentId: menuTree[0]?.id || '', order: 1 });
              setIsMenuModalOpen(true);
            }}
          >
            Thêm chức năng
          </Button>
          <Button variant="primary" size="sm" icon="Check" isLoading={isSavingPerms} onClick={handleSavePermissions}>
            Lưu phân quyền
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Cột trái: Danh sách Nhóm người dùng */}
        <Card variant="surface" className="border-surface-border lg:col-span-1 h-fit space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-text-muted">Chọn nhóm người dùng</h3>
            {selectedRole && (
              <Button
                variant="ghost"
                size="sm"
                icon="Trash2"
                disabled={!canDeleteSelectedRole}
                onClick={handleDeleteSelectedRole}
                className={canDeleteSelectedRole ? 'text-status-danger' : 'opacity-30 cursor-not-allowed'}
                title={
                  CORE_SYSTEM_ROLES.has(selectedRole.name)
                    ? 'Không thể xóa nhóm mặc định'
                    : selectedRole.usersCount > 0
                    ? 'Chỉ xóa được khi chưa có người dùng trong nhóm'
                    : 'Xóa nhóm này'
                }
              />
            )}
          </div>
          <div className="space-y-1.5">
            {roles.map((r) => (
              <button
                key={r.id}
                onClick={() => handleSelectRole(r.id)}
                className={`w-full flex items-center justify-between p-2.5 rounded-lg border text-left transition-colors ${
                  selectedRoleId === r.id
                    ? 'bg-brand-primary/15 border-brand-primary text-text-main font-semibold'
                    : 'bg-surface-elevated border-surface-border text-text-muted hover:text-text-main'
                }`}
              >
                <div className="flex items-center gap-2">
                  <RoleBadge role={r.name} />
                </div>
                <span className="text-[11px] font-mono text-text-subtle">{r.usersCount} user</span>
              </button>
            ))}
          </div>
        </Card>

        {/* Cột phải: Cây Chức năng & Thao tác con */}
        <Card variant="surface" className="border-surface-border lg:col-span-3 space-y-5">
          {isLoading ? (
            <div className="py-12 text-center text-text-muted text-sm">Đang tải cây chức năng RBAC...</div>
          ) : (
            menuTree.map((root) => (
              <div key={root.id} className="border border-surface-border rounded-lg overflow-hidden">
                <div className="bg-surface-elevated px-4 py-2.5 flex items-center justify-between border-b border-surface-border">
                  <div className="flex items-center gap-2 font-bold text-sm text-text-main">
                    <AppIcon name="folder" size={16} className="text-brand-primary" />
                    <span>{root.name}</span>
                    <span className="text-[11px] font-mono text-text-subtle">({root.code})</span>
                  </div>
                </div>
                <div className="divide-y divide-surface-border/60">
                  {root.children.map((fn) => (
                    <div key={fn.id} className="p-4 flex flex-col gap-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="font-semibold text-sm text-text-main">{fn.name}</span>
                          <span className="ml-2 text-xs font-mono text-text-subtle">{fn.path || fn.code}</span>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          icon="Edit"
                          onClick={() => {
                            setEditingMenu(fn);
                            setMenuForm({
                              code: fn.code,
                              name: fn.name,
                              path: fn.path || '',
                              icon: fn.icon || 'layers',
                              parentId: fn.parentId || root.id,
                              order: fn.order,
                            });
                            setIsMenuModalOpen(true);
                          }}
                        >
                          Sửa
                        </Button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {fn.actions.length === 0 ? (
                          <span className="text-xs text-text-subtle italic">Chưa có thao tác con</span>
                        ) : (
                          fn.actions.map((act) => {
                            const checked = selectedPermissionIds.has(act.id);
                            return (
                              <label
                                key={act.id}
                                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                                  checked
                                    ? 'bg-brand-primary/15 border-brand-primary text-brand-primary font-semibold'
                                    : 'bg-surface-elevated border-surface-border text-text-muted hover:text-text-main'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => togglePermission(act.id)}
                                  className="rounded border-surface-border"
                                />
                                <span>{act.name}</span>
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </Card>
      </div>

      {/* Modal thêm nhóm người dùng */}
      <Modal isOpen={isRoleModalOpen} onClose={() => setIsRoleModalOpen(false)} title="Thêm nhóm người dùng mới">
        <form onSubmit={handleCreateRole} className="space-y-4">
          <Input
            label="Tên nhóm"
            value={newRoleName}
            onChange={(e) => setNewRoleName(e.target.value)}
            placeholder="Ví dụ: TechReviewer"
          />
          <Input
            label="Mô tả"
            value={newRoleDesc}
            onChange={(e) => setNewRoleDesc(e.target.value)}
            placeholder="Mô tả chức năng của nhóm"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setIsRoleModalOpen(false)}>Hủy</Button>
            <Button type="submit" variant="primary">Tạo nhóm</Button>
          </div>
        </form>
      </Modal>

      {/* Modal thêm/sửa chức năng */}
      <Modal
        isOpen={isMenuModalOpen}
        onClose={() => setIsMenuModalOpen(false)}
        title={editingMenu ? `Sửa chức năng: ${editingMenu.name}` : 'Thêm chức năng mới'}
      >
        <form onSubmit={handleSaveMenu} className="space-y-4">
          {!editingMenu && (
            <Input
              label="Mã chức năng (Code)"
              value={menuForm.code}
              onChange={(e) => setMenuForm({ ...menuForm, code: e.target.value })}
              placeholder="VD: USER_STATS"
            />
          )}
          <Input
            label="Tên chức năng"
            value={menuForm.name}
            onChange={(e) => setMenuForm({ ...menuForm, name: e.target.value })}
          />
          <Input
            label="Đường dẫn (Path)"
            value={menuForm.path}
            onChange={(e) => setMenuForm({ ...menuForm, path: e.target.value })}
            placeholder="/admin/..."
          />
          <div>
            <label className="block text-xs font-medium text-text-muted mb-1">Phân hệ cha</label>
            <select
              value={menuForm.parentId}
              onChange={(e) => setMenuForm({ ...menuForm, parentId: e.target.value })}
              className="w-full bg-surface-elevated border border-surface-border rounded-lg px-3 py-2 text-sm text-text-main"
            >
              {menuTree.map((root) => (
                <option key={root.id} value={root.id}>{root.name}</option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setIsMenuModalOpen(false)}>Hủy</Button>
            <Button type="submit" variant="primary">Lưu</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default AdminFunctions;

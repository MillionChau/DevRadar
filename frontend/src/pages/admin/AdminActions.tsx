import React, { useEffect, useState } from 'react';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Modal } from '../../components/common/Modal';
import { AppIcon } from '../../components/common/Icon';
import { useConfirm } from '../../context/ConfirmContext';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../api';
import { MenuActionItem, MenuNodeItem } from './AdminFunctions';

export const AdminActions: React.FC = () => {
  const { confirm } = useConfirm();
  const { showToast } = useToast();
  const [functions, setFunctions] = useState<MenuNodeItem[]>([]);
  const [selectedMenuId, setSelectedMenuId] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAction, setEditingAction] = useState<MenuActionItem | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [descInput, setDescInput] = useState('');

  const loadTree = async (keepMenuId?: string) => {
    setIsLoading(true);
    try {
      const tree: MenuNodeItem[] = await adminApi.getMenuTree();
      const flatChildren = (Array.isArray(tree) ? tree : []).flatMap((root) => root.children || []);
      setFunctions(flatChildren);
      const targetId = keepMenuId || selectedMenuId || flatChildren[0]?.id || '';
      setSelectedMenuId(targetId);
    } catch (err: any) {
      showToast('error', err?.response?.data?.message || 'Không thể tải danh sách thao tác.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadTree();
  }, []);

  const selectedFn = functions.find((f) => f.id === selectedMenuId);

  const openCreate = () => {
    if (!selectedFn) return;
    setEditingAction(null);
    setCodeInput(`${selectedFn.code}.`);
    setNameInput('');
    setDescInput('');
    setIsModalOpen(true);
  };

  const openEdit = (act: MenuActionItem) => {
    setEditingAction(act);
    setCodeInput(act.code);
    setNameInput(act.name);
    setDescInput(act.description || '');
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFn) return;
    try {
      if (editingAction) {
        await adminApi.updateMenuAction(editingAction.id, { name: nameInput, description: descInput });
        showToast('success', 'Cập nhật thao tác thành công.');
      } else {
        await adminApi.createMenuAction(selectedFn.id, {
          code: codeInput,
          name: nameInput,
          description: descInput,
        });
        showToast('success', 'Thêm thao tác mới thành công.');
      }
      setIsModalOpen(false);
      await loadTree(selectedFn.id);
    } catch (err: any) {
      showToast('error', err?.response?.data?.message || 'Không thể lưu thao tác.');
    }
  };

  const handleDelete = async (act: MenuActionItem) => {
    const ok = await confirm({
      title: 'Xóa thao tác người dùng',
      message: `Bạn có chắc chắn muốn xóa thao tác "${act.name}" (${act.code})?`,
      confirmText: 'Xóa',
      cancelText: 'Hủy',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await adminApi.deleteMenuAction(act.id);
      showToast('success', 'Đã xóa thao tác.');
      await loadTree(selectedMenuId);
    } catch (err: any) {
      showToast('error', err?.response?.data?.message || 'Không thể xóa thao tác.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-surface-border">
        <div>
          <h1 className="text-2xl font-bold text-text-main flex items-center gap-2">
            <AppIcon name="sliders" size={24} className="text-brand-primary" />
            Thao tác người dùng
          </h1>
          <p className="text-sm text-text-muted mt-1">
            Cấu hình các thao tác chi tiết (xem, thêm, sửa, xóa, duyệt, khóa...) là chức năng con của từng Chức năng người dùng.
          </p>
        </div>
        <Button variant="primary" size="sm" icon="Plus" onClick={openCreate} disabled={!selectedFn}>
          Thêm thao tác con
        </Button>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <label className="text-sm font-medium text-text-muted whitespace-nowrap">Chức năng cha:</label>
        <select
          value={selectedMenuId}
          onChange={(e) => setSelectedMenuId(e.target.value)}
          className="w-full sm:w-96 bg-surface-elevated border border-surface-border rounded-lg px-3 py-2 text-sm text-text-main"
        >
          {functions.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name} ({f.code})
            </option>
          ))}
        </select>
      </div>

      <Card variant="surface" padding="none" className="overflow-hidden border border-surface-border">
        <table className="w-full text-left text-sm border-collapse">
          <thead className="bg-surface-elevated border-b border-surface-border text-text-muted text-xs uppercase font-semibold">
            <tr>
              <th className="py-3 px-4">Mã thao tác</th>
              <th className="py-3 px-4">Tên thao tác</th>
              <th className="py-3 px-4">Mô tả</th>
              <th className="py-3 px-4 text-right">Hành động</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-border/60">
            {isLoading ? (
              <tr>
                <td colSpan={4} className="py-10 text-center text-text-muted">Đang tải danh sách thao tác...</td>
              </tr>
            ) : !selectedFn || selectedFn.actions.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-10 text-center text-text-muted">Chức năng này chưa có thao tác con nào.</td>
              </tr>
            ) : (
              selectedFn.actions.map((act) => (
                <tr key={act.id} className="hover:bg-surface-elevated/40">
                  <td className="py-3 px-4 font-mono text-xs text-brand-secondary">{act.code}</td>
                  <td className="py-3 px-4 font-medium text-text-main">{act.name}</td>
                  <td className="py-3 px-4 text-xs text-text-muted">{act.description || '—'}</td>
                  <td className="py-3 px-4 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <Button variant="ghost" size="sm" icon="Edit" onClick={() => openEdit(act)}>Sửa</Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        icon="Trash2"
                        className="text-status-danger hover:bg-status-danger/10"
                        onClick={() => handleDelete(act)}
                      />
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingAction ? `Sửa thao tác: ${editingAction.code}` : `Thêm thao tác cho ${selectedFn?.name || ''}`}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <Input
            label="Mã thao tác"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            disabled={Boolean(editingAction)}
            placeholder="VD: USER_GROUPS.EXPORT"
          />
          <Input
            label="Tên thao tác"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="VD: Xuất danh sách"
          />
          <Input
            label="Mô tả"
            value={descInput}
            onChange={(e) => setDescInput(e.target.value)}
            placeholder="Mô tả chi tiết quyền thao tác"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setIsModalOpen(false)}>Hủy</Button>
            <Button type="submit" variant="primary">Lưu</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default AdminActions;

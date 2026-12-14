import React, { useCallback, useState } from 'react';
import { Edit2, FolderKanban, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import { softDeleteMainEntity } from '../utils/trashVault';
import type { AssessmentGroup } from '../types';
import {
  Card,
  ConfirmDeleteModal,
  EmptyState,
  Modal,
  PageHeader,
} from '../components/UIPrimitives';
import {
  EmptyTableRow,
  TablePaginationFooter,
  TableToolbar,
  useTableState,
} from '../components/TableControls';

export const AssessmentGroupsPage: React.FC = () => {
  const { db, currentUser, mutateDb } = useApp();
  const { showToast } = useToast();

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<AssessmentGroup | null>(null);

  const filterFn = useCallback((ag: AssessmentGroup, searchLower: string) => {
    if (!searchLower) return true;
    return (
      ag.name.toLowerCase().includes(searchLower) ||
      (ag.notes || '').toLowerCase().includes(searchLower)
    );
  }, []);

  const table = useTableState(db.assessment_groups, { filterFn });

  const openCreate = () => {
    setEditingId(null);
    setName('');
    setNotes('');
    setFormOpen(true);
  };

  const openEdit = (ag: AssessmentGroup) => {
    setEditingId(ag.id);
    setName(ag.name);
    setNotes(ag.notes);
    setFormOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !notes.trim()) {
      showToast('Validasi', 'Nama dan Catatan wajib diisi.', 'error');
      return;
    }

    mutateDb((prev) => {
      if (editingId) {
        return {
          ...prev,
          assessment_groups: prev.assessment_groups.map((ag) =>
            ag.id === editingId ? { ...ag, name: name.trim(), notes: notes.trim() } : ag
          ),
        };
      }
      return {
        ...prev,
        assessment_groups: [
          ...prev.assessment_groups,
          { id: newUuid(), name: name.trim(), notes: notes.trim() },
        ],
      };
    });

    setFormOpen(false);
    showToast('Kelompok Penilaian Disimpan', `"${name.trim()}" berhasil disimpan.`);
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const targetId = deleteTarget.id;
    const targetName = deleteTarget.name;
    mutateDb((prev) => softDeleteMainEntity(prev, 'assessment_group', targetId, currentUser));
    showToast(
      'Dipindahkan ke Data Terhapus',
      `Kelompok Penilaian "${targetName}" dipindah ke Data Terhapus (Riwayat Perubahan).`,
      'info'
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kelompok Penilaian"
        subtitle="Master kategori penilaian utama (misal KPI Operasional, Kepemimpinan 360, Kompetensi Produk)."
        actions={
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Kelompok
          </button>
        }
      />

      {db.assessment_groups.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="h-6 w-6" />}
          title="Belum Ada Kelompok Penilaian"
          description="Tambahkan kategori kelompok penilaian pertama."
          actionLabel="Tambah Kelompok"
          onAction={openCreate}
        />
      ) : (
        <Card className="overflow-hidden">
          <TableToolbar
            search={table.search}
            onSearchChange={table.setSearch}
            searchPlaceholder="Cari nama kelompok atau catatan..."
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="min-w-[280px] px-4 py-3 font-semibold">Nama Kelompok</th>
                  <th className="min-w-[200px] w-[32%] px-4 py-3 font-semibold">Catatan</th>
                  <th className="min-w-[100px] w-24 px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {table.paginatedItems.length === 0 ? (
                  <EmptyTableRow colSpan={3} onReset={table.resetAll} />
                ) : (
                  table.paginatedItems.map((ag) => (
                    <tr key={ag.id} className="hover:bg-slate-50/70 align-top">
                      <td className="px-4 py-3 font-semibold text-slate-900 break-words">
                        {ag.name}
                      </td>
                      <td className="px-4 py-3 text-slate-600 break-words">
                        {ag.notes}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(ag)}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            <Edit2 className="h-3.5 w-3.5 text-orange-600" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(ag)}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TablePaginationFooter
            page={table.page}
            pageSize={table.pageSize}
            totalItems={table.totalItems}
            onPageChange={table.setPage}
            onPageSizeChange={table.setPageSize}
          />
        </Card>
      )}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? 'Ubah Kelompok Penilaian' : 'Tambah Kelompok Penilaian'}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nama *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Catatan *
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              required
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
            >
              Simpan
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Hapus Kelompok Penilaian"
        itemName={deleteTarget?.name}
      />
    </div>
  );
};

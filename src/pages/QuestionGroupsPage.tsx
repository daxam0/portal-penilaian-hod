import React, { useCallback, useMemo, useState } from 'react';
import { Edit2, ListChecks, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import { softDeleteMainEntity } from '../utils/trashVault';
import type { QuestionGroup } from '../types';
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
  type TableFilterField,
} from '../components/TableControls';

export const QuestionGroupsPage: React.FC = () => {
  const { db, currentUser, mutateDb } = useApp();
  const { showToast } = useToast();

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [isLeveled, setIsLeveled] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<QuestionGroup | null>(null);

  const filterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'leveling',
        label: 'Mode Leveling',
        options: [
          { value: 'leveled', label: 'Berlevel (Mudah/Sedang/Susah)' },
          { value: 'non_leveled', label: 'Tanpa Level' },
        ],
      },
    ],
    []
  );

  const filterFn = useCallback(
    (qg: QuestionGroup, searchLower: string, filters: Record<string, string>) => {
      if (filters.leveling === 'leveled' && !qg.is_leveled) return false;
      if (filters.leveling === 'non_leveled' && qg.is_leveled) return false;
      if (!searchLower) return true;
      return (
        qg.name.toLowerCase().includes(searchLower) ||
        (qg.notes || '').toLowerCase().includes(searchLower)
      );
    },
    []
  );

  const table = useTableState(db.question_groups, { filterFn });

  const openCreate = () => {
    setEditingId(null);
    setName('');
    setNotes('');
    setIsLeveled(false);
    setFormOpen(true);
  };

  const openEdit = (qg: QuestionGroup) => {
    setEditingId(qg.id);
    setName(qg.name);
    setNotes(qg.notes);
    setIsLeveled(qg.is_leveled);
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
          question_groups: prev.question_groups.map((qg) =>
            qg.id === editingId
              ? { ...qg, name: name.trim(), notes: notes.trim(), is_leveled: isLeveled }
              : qg
          ),
        };
      }
      return {
        ...prev,
        question_groups: [
          ...prev.question_groups,
          {
            id: newUuid(),
            name: name.trim(),
            notes: notes.trim(),
            is_leveled: isLeveled,
          },
        ],
      };
    });

    setFormOpen(false);
    showToast('Kelompok Pertanyaan Disimpan', `"${name.trim()}" berhasil disimpan.`);
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const targetId = deleteTarget.id;
    const targetName = deleteTarget.name;
    mutateDb((prev) => softDeleteMainEntity(prev, 'question_group', targetId, currentUser));
    showToast(
      'Dipindahkan ke Data Terhapus',
      `Kelompok Pertanyaan "${targetName}" dipindah ke Data Terhapus (Riwayat Perubahan).`,
      'info'
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kelompok Pertanyaan"
        subtitle="Master pengelompokan soal berdasarkan topik kompetensi atau kategori evaluasi."
        actions={
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Kelompok Pertanyaan
          </button>
        }
      />

      {db.question_groups.length === 0 ? (
        <EmptyState
          icon={<ListChecks className="h-6 w-6" />}
          title="Belum Ada Kelompok Pertanyaan"
          description="Tambahkan kelompok pertanyaan untuk mengorganisasi bank soal."
          actionLabel="Tambah Kelompok Pertanyaan"
          onAction={openCreate}
        />
      ) : (
        <Card className="overflow-hidden">
          <TableToolbar
            search={table.search}
            onSearchChange={table.setSearch}
            searchPlaceholder="Cari nama grup soal atau catatan..."
            filterFields={filterFields}
            appliedFilters={table.appliedFilters}
            onApplyFilters={table.setAppliedFilters}
            onResetFilters={table.resetFilters}
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="min-w-[240px] px-4 py-3 font-semibold">Nama Grup Soal</th>
                  <th className="min-w-[190px] w-[28%] px-4 py-3 font-semibold">Catatan</th>
                  <th className="min-w-[180px] w-48 px-4 py-3 font-semibold">Mode Leveling</th>
                  <th className="min-w-[100px] w-24 px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {table.paginatedItems.length === 0 ? (
                  <EmptyTableRow colSpan={4} onReset={table.resetAll} />
                ) : (
                  table.paginatedItems.map((qg) => (
                    <tr key={qg.id} className="hover:bg-slate-50/70 align-top">
                      <td className="px-4 py-3 font-semibold text-slate-900 break-words">
                        {qg.name}
                      </td>
                      <td className="px-4 py-3 text-slate-600 break-words">
                        {qg.notes}
                      </td>
                      <td className="px-4 py-3 text-slate-700 break-words">
                        {qg.is_leveled ? 'Berlevel (Mudah/Sedang/Susah)' : 'Tanpa Level'}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(qg)}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            <Edit2 className="h-3.5 w-3.5 text-orange-600" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(qg)}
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
        title={editingId ? 'Ubah Kelompok Pertanyaan' : 'Tambah Kelompok Pertanyaan'}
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
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={isLeveled}
              onChange={(e) => setIsLeveled(e.target.checked)}
              className="accent-orange-600 h-4 w-4"
            />
            Gunakan Level Pertanyaan (Mudah / Sedang / Susah)
          </label>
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
        title="Hapus Kelompok Pertanyaan"
        itemName={deleteTarget?.name}
      />
    </div>
  );
};

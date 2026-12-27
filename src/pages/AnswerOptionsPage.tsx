import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Database, Edit2, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import { softDeleteMainEntity } from '../utils/trashVault';
import type { AnswerOption } from '../types';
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
import {
  RowActionMenu,
  SortableTh,
  sortRowsByState,
  useColumnSort,
} from '../components/TableActions';

export const AnswerOptionsPage: React.FC = () => {
  const {
    db,
    currentUser,
    mutateDb,
    pendingNavTarget,
    clearPendingNavTarget,
  } = useApp();
  const { showToast } = useToast();

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [score, setScore] = useState<number>(1);
  const [deleteTarget, setDeleteTarget] = useState<AnswerOption | null>(null);

  const filterFn = useCallback((opt: AnswerOption, searchLower: string) => {
    if (!searchLower) return true;
    return (
      opt.description.toLowerCase().includes(searchLower) ||
      (opt.notes || '').toLowerCase().includes(searchLower) ||
      String(opt.score).includes(searchLower)
    );
  }, []);

  const { sort, toggleSort } = useColumnSort<'description' | 'notes' | 'score'>();

  const sortedOptions = useMemo(
    () =>
      sortRowsByState(db.answer_options, sort, {
        description: (opt) => opt.description,
        notes: (opt) => opt.notes || '',
        score: (opt) => opt.score,
      }),
    [db.answer_options, sort]
  );

  const table = useTableState(sortedOptions, { filterFn });

  useEffect(() => {
    if (!pendingNavTarget || pendingNavTarget.menu !== 'answer-options') return;
    if (pendingNavTarget.searchQuery) {
      table.setSearch(pendingNavTarget.searchQuery);
    }
    clearPendingNavTarget(pendingNavTarget.nonce);
  }, [pendingNavTarget, clearPendingNavTarget]);

  const openCreate = () => {
    setEditingId(null);
    setDescription('');
    setNotes('');
    setScore(1);
    setFormOpen(true);
  };

  const openEdit = (opt: AnswerOption) => {
    setEditingId(opt.id);
    setDescription(opt.description);
    setNotes(opt.notes || '');
    setScore(opt.score);
    setFormOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim() || Number.isNaN(score)) {
      showToast('Validasi', 'Deskripsi dan Nilai wajib diisi.', 'error');
      return;
    }

    mutateDb((prev) => {
      if (editingId) {
        return {
          ...prev,
          answer_options: prev.answer_options.map((o) =>
            o.id === editingId
              ? {
                  ...o,
                  description: description.trim(),
                  notes: notes.trim(),
                  score: Number(score),
                }
              : o
          ),
        };
      }
      return {
        ...prev,
        answer_options: [
          ...prev.answer_options,
          {
            id: newUuid(),
            description: description.trim(),
            notes: notes.trim(),
            score: Number(score),
          },
        ],
      };
    });

    setFormOpen(false);
    showToast('Pilihan Jawaban Disimpan', 'Opsi jawaban berhasil disimpan.');
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const targetId = deleteTarget.id;
    const targetDesc = deleteTarget.description;
    mutateDb((prev) => softDeleteMainEntity(prev, 'answer_option', targetId, currentUser));
    showToast(
      'Dipindahkan ke Data Terhapus',
      `Pilihan jawaban "${targetDesc}" dipindah ke Data Terhapus (Riwayat Perubahan).`,
      'info'
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pilihan Jawaban"
        subtitle="Master opsi jawaban dan bobot skor numerik yang ditautkan ke pertanyaan Pilihan Ganda maupun Kuesioner."
        actions={
          <button
            type="button"
            onClick={openCreate}
            aria-label="Tambah Pilihan Jawaban"
            title="Tambah Pilihan Jawaban"
            className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-2 rounded-lg bg-orange-600 sm:px-4 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            <span className="hidden sm:inline">Tambah Pilihan Jawaban</span>
          </button>
        }
      />

      {db.answer_options.length === 0 ? (
        <EmptyState
          icon={<Database className="h-6 w-6" />}
          title="Belum Ada Pilihan Jawaban"
          description="Tambahkan opsi jawaban beserta nilai skornya."
          actionLabel="Tambah Pilihan Jawaban"
          onAction={openCreate}
        />
      ) : (
        <Card className="overflow-hidden">
          <TableToolbar
            search={table.search}
            onSearchChange={table.setSearch}
            searchPlaceholder="Cari deskripsi opsi, catatan, nilai..."
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                <tr>
                  <SortableTh
                    label="Deskripsi Opsi"
                    sortKey="description"
                    sort={sort}
                    onToggle={toggleSort}
                    className="min-w-[240px] px-4 py-3"
                  />
                  <SortableTh
                    label="Catatan"
                    sortKey="notes"
                    sort={sort}
                    onToggle={toggleSort}
                    className="min-w-[190px] w-[30%] px-4 py-3"
                  />
                  <SortableTh
                    label="Nilai"
                    sortKey="score"
                    sort={sort}
                    onToggle={toggleSort}
                    align="right"
                    className="min-w-[90px] w-24 px-4 py-3"
                  />
                  <th className="min-w-[72px] w-20 px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {table.paginatedItems.length === 0 ? (
                  <EmptyTableRow colSpan={4} onReset={table.resetAll} />
                ) : (
                  table.paginatedItems.map((opt) => (
                    <tr key={opt.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 align-top">
                      <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100 break-words">
                        {opt.description}
                      </td>
                      <td className="px-4 py-3 text-slate-500 dark:text-slate-400 break-words">
                        {opt.notes || '-'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-orange-600 dark:text-orange-400 tabular-nums">
                        {opt.score}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end">
                          <RowActionMenu
                            ariaLabel={`Aksi untuk ${opt.description}`}
                            items={[
                              {
                                key: 'edit',
                                label: 'Ubah',
                                icon: <Edit2 className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                                onClick: () => openEdit(opt),
                              },
                              {
                                key: 'delete',
                                label: 'Hapus',
                                icon: <Trash2 className="h-3.5 w-3.5" />,
                                danger: true,
                                dividerBefore: true,
                                onClick: () => setDeleteTarget(opt),
                              },
                            ]}
                          />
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
        title={editingId ? 'Ubah Pilihan Jawaban' : 'Tambah Pilihan Jawaban'}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Deskripsi *
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Catatan (Opsional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Nilai *
            </label>
            <input
              type="number"
              step="0.1"
              value={score}
              onChange={(e) => setScore(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm font-mono"
              required
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300"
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
        title="Hapus Pilihan Jawaban"
        itemName={deleteTarget ? `${deleteTarget.description} (Nilai ${deleteTarget.score})` : undefined}
      />
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Edit2, FolderKanban, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import { softDeleteMainEntity } from '../utils/trashVault';
import {
  getNextGroupSortOrder,
  moveOrderedGroup,
  sortOrderedGroups,
} from '../utils/groupOrdering';
import type { AssessmentGroup } from '../types';
import { DefaultQuestionGroupsEditor } from '../components/DefaultQuestionGroupsEditor';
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
  ReorderButtons,
  RowActionMenu,
  SortableTh,
  sortRowsByState,
  useColumnSort,
} from '../components/TableActions';

export const AssessmentGroupsPage: React.FC = () => {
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
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [defaultQuestionGroupIds, setDefaultQuestionGroupIds] = useState<string[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<AssessmentGroup | null>(null);

  const filterFn = useCallback((ag: AssessmentGroup, searchLower: string) => {
    if (!searchLower) return true;
    return (
      ag.name.toLowerCase().includes(searchLower) ||
      (ag.notes || '').toLowerCase().includes(searchLower)
    );
  }, []);

  const { sort, toggleSort } = useColumnSort<'name' | 'notes'>();

  const orderedAssessmentGroups = useMemo(
    () => sortOrderedGroups(db.assessment_groups),
    [db.assessment_groups]
  );

  const sortedAssessmentGroups = useMemo(
    () =>
      sortRowsByState(orderedAssessmentGroups, sort, {
        name: (ag) => ag.name,
        notes: (ag) => ag.notes || '',
      }),
    [orderedAssessmentGroups, sort]
  );

  const table = useTableState(sortedAssessmentGroups, { filterFn });

  useEffect(() => {
    if (!pendingNavTarget || pendingNavTarget.menu !== 'assessment-groups') return;
    if (pendingNavTarget.searchQuery) {
      table.setSearch(pendingNavTarget.searchQuery);
    }
    clearPendingNavTarget(pendingNavTarget.nonce);
  }, [pendingNavTarget, clearPendingNavTarget]);
  const isOrderingBlocked =
    Boolean(table.search.trim()) || table.activeFilterCount > 0;

  const moveAssessmentGroup = useCallback(
    (groupId: string, direction: 'up' | 'down') => {
      mutateDb((prev) => {
        const nextGroups = moveOrderedGroup(prev.assessment_groups, groupId, direction);
        if (!nextGroups) return prev;
        return { ...prev, assessment_groups: nextGroups };
      });
    },
    [mutateDb]
  );

  const openCreate = () => {
    setEditingId(null);
    setName('');
    setNotes('');
    setDefaultQuestionGroupIds([]);
    setFormOpen(true);
  };

  const openEdit = (ag: AssessmentGroup) => {
    setEditingId(ag.id);
    setName(ag.name);
    setNotes(ag.notes);
    setDefaultQuestionGroupIds(
      Array.isArray(ag.default_question_group_ids)
        ? [...ag.default_question_group_ids]
        : []
    );
    setFormOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !notes.trim()) {
      showToast('Validasi', 'Nama dan Catatan wajib diisi.', 'error');
      return;
    }

    const cleanedDefaultIds = Array.from(
      new Set(defaultQuestionGroupIds.map((id) => id.trim()).filter(Boolean))
    );

    mutateDb((prev) => {
      if (editingId) {
        return {
          ...prev,
          assessment_groups: prev.assessment_groups.map((ag) =>
            ag.id === editingId
              ? {
                  ...ag,
                  name: name.trim(),
                  notes: notes.trim(),
                  default_question_group_ids: cleanedDefaultIds,
                }
              : ag
          ),
        };
      }
      return {
        ...prev,
        assessment_groups: [
          ...prev.assessment_groups,
          {
            id: newUuid(),
            name: name.trim(),
            notes: notes.trim(),
            sort_order: getNextGroupSortOrder(prev.assessment_groups),
            default_question_group_ids: cleanedDefaultIds,
          },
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
            aria-label="Tambah Kelompok"
            title="Tambah Kelompok"
            className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-2 rounded-lg bg-orange-600 sm:px-4 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            <span className="hidden sm:inline">Tambah Kelompok</span>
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
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                <tr>
                  <SortableTh
                    label="Nama Kelompok"
                    sortKey="name"
                    sort={sort}
                    onToggle={toggleSort}
                    className="min-w-[280px] px-4 py-3"
                  />
                  <SortableTh
                    label="Catatan"
                    sortKey="notes"
                    sort={sort}
                    onToggle={toggleSort}
                    className="min-w-[200px] w-[32%] px-4 py-3"
                  />
                  <th className="min-w-[120px] w-32 px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {table.paginatedItems.length === 0 ? (
                  <EmptyTableRow colSpan={3} onReset={table.resetAll} />
                ) : (
                  table.paginatedItems.map((ag, rowIdx) => {
                    const globalIdx = (table.page - 1) * table.pageSize + rowIdx;
                    return (
                      <tr key={ag.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 align-top">
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100 break-words">
                          <div>{ag.name}</div>
                          {(ag.default_question_group_ids?.length || 0) > 0 && (
                            <p className="mt-0.5 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                              {ag.default_question_group_ids!.length} kel. soal acuan
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-400 break-words">
                          {ag.notes}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <ReorderButtons
                              canMoveUp={!isOrderingBlocked && globalIdx > 0}
                              canMoveDown={
                                !isOrderingBlocked &&
                                globalIdx < orderedAssessmentGroups.length - 1
                              }
                              sortActive={Boolean(sort)}
                              disabledReason={
                                isOrderingBlocked
                                  ? 'Hapus pencarian/filter untuk mengubah urutan'
                                  : undefined
                              }
                              onMoveUp={() => moveAssessmentGroup(ag.id, 'up')}
                              onMoveDown={() => moveAssessmentGroup(ag.id, 'down')}
                            />
                            <RowActionMenu
                              ariaLabel={`Aksi untuk ${ag.name}`}
                              items={[
                                {
                                  key: 'edit',
                                  label: 'Ubah',
                                  icon: <Edit2 className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                                  onClick: () => openEdit(ag),
                                },
                                {
                                  key: 'delete',
                                  label: 'Hapus',
                                  icon: <Trash2 className="h-3.5 w-3.5" />,
                                  danger: true,
                                  dividerBefore: true,
                                  onClick: () => setDeleteTarget(ag),
                                },
                              ]}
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
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Nama *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Catatan *
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
              required
            />
          </div>
          <DefaultQuestionGroupsEditor
            value={defaultQuestionGroupIds}
            questionGroups={db.question_groups}
            onChange={setDefaultQuestionGroupIds}
          />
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
        title="Hapus Kelompok Penilaian"
        itemName={deleteTarget?.name}
      />
    </div>
  );
};

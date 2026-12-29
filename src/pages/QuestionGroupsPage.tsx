import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Edit2, ListChecks, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import { softDeleteMainEntity } from '../utils/trashVault';
import {
  getNextGroupSortOrder,
  moveOrderedGroup,
  sortOrderedGroups,
} from '../utils/groupOrdering';
import type { QuestionGroup, QuestionSubCategory } from '../types';
import { SubCategoryBuilder } from '../components/SubCategoryBuilder';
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
import {
  ReorderButtons,
  RowActionMenu,
  SortableTh,
  sortRowsByState,
  useColumnSort,
} from '../components/TableActions';

export const QuestionGroupsPage: React.FC = () => {
  const {
    db,
    currentUser,
    mutateDb,
    pendingNavTarget,
    clearPendingNavTarget,
  } = useApp();
  const { showToast } = useToast();

  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<'create' | 'duplicate' | 'edit'>('create');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [duplicateSourceGroup, setDuplicateSourceGroup] = useState<QuestionGroup | null>(null);
  const [copyQuestions, setCopyQuestions] = useState(false);
  const [subIdMap, setSubIdMap] = useState<Record<string, string>>({});
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [isLeveled, setIsLeveled] = useState(false);
  const [enableSubCategories, setEnableSubCategories] = useState(false);
  const [subCategories, setSubCategories] = useState<QuestionSubCategory[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<QuestionGroup | null>(null);

  const filterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'leveling',
        label: 'Mode Leveling',
        options: [
          { value: 'leveled', label: 'Berlevel (Menengah/Menengah-Sulit/Sulit)' },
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

  const { sort, toggleSort } = useColumnSort<'name' | 'notes' | 'leveling'>();

  const orderedQuestionGroups = useMemo(
    () => sortOrderedGroups(db.question_groups),
    [db.question_groups]
  );

  const sortedQuestionGroups = useMemo(
    () =>
      sortRowsByState(orderedQuestionGroups, sort, {
        name: (qg) => qg.name,
        notes: (qg) => qg.notes || '',
        leveling: (qg) =>
          qg.is_leveled ? 'Berlevel (Menengah/Menengah-Sulit/Sulit)' : 'Tanpa Level',
      }),
    [orderedQuestionGroups, sort]
  );

  const table = useTableState(sortedQuestionGroups, { filterFn });

  useEffect(() => {
    if (!pendingNavTarget || pendingNavTarget.menu !== 'question-groups') return;
    if (pendingNavTarget.searchQuery) {
      table.setSearch(pendingNavTarget.searchQuery);
    }
    clearPendingNavTarget(pendingNavTarget.nonce);
  }, [pendingNavTarget, clearPendingNavTarget]);
  const isOrderingBlocked =
    Boolean(table.search.trim()) || table.activeFilterCount > 0;

  const moveQuestionGroup = useCallback(
    (groupId: string, direction: 'up' | 'down') => {
      mutateDb((prev) => {
        const nextGroups = moveOrderedGroup(prev.question_groups, groupId, direction);
        if (!nextGroups) return prev;
        return { ...prev, question_groups: nextGroups };
      });
    },
    [mutateDb]
  );

  const openCreate = () => {
    setFormMode('create');
    setEditingId(null);
    setDuplicateSourceGroup(null);
    setCopyQuestions(false);
    setSubIdMap({});
    setName('');
    setNotes('');
    setIsLeveled(false);
    setEnableSubCategories(false);
    setSubCategories([]);
    setFormOpen(true);
  };

  const openEdit = (qg: QuestionGroup) => {
    setFormMode('edit');
    setEditingId(qg.id);
    setDuplicateSourceGroup(null);
    setCopyQuestions(false);
    setSubIdMap({});
    setName(qg.name);
    setNotes(qg.notes);
    setIsLeveled(qg.is_leveled);
    const list = qg.sub_categories || [];
    setEnableSubCategories(Boolean(qg.enable_sub_categories) || list.length > 0);
    setSubCategories(structuredClone(list));
    setFormOpen(true);
  };

  const openDuplicate = (qg: QuestionGroup) => {
    setFormMode('duplicate');
    setEditingId(null);
    setDuplicateSourceGroup(qg);
    setCopyQuestions(false);
    setName(`${qg.name} (Salinan)`);
    setNotes(qg.notes);
    setIsLeveled(qg.is_leveled);
    const list = qg.sub_categories || [];
    const nextMap: Record<string, string> = {};
    const clonedSubs = list.map((sc) => {
      const nextId = newUuid();
      nextMap[sc.id] = nextId;
      return { ...structuredClone(sc), id: nextId };
    });
    setSubIdMap(nextMap);
    setEnableSubCategories(Boolean(qg.enable_sub_categories) || list.length > 0);
    setSubCategories(clonedSubs);
    setFormOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !notes.trim()) {
      showToast('Validasi', 'Nama dan Catatan wajib diisi.', 'error');
      return;
    }

    let cleanedSubs: QuestionSubCategory[] = [];
    if (enableSubCategories) {
      cleanedSubs = subCategories
        .map((sc, idx) => ({
          ...sc,
          code: sc.code.trim(),
          name: sc.name.trim(),
          description: (sc.description || '').trim(),
          sort_order: idx + 1,
        }))
        .filter((sc) => sc.code.length > 0 || sc.name.length > 0);

      if (cleanedSubs.length === 0) {
        showToast(
          'Validasi Sub-Kategori',
          'Tambahkan minimal 1 sub-kategori atau nonaktifkan opsi sub-kategori.',
          'error'
        );
        return;
      }
      if (cleanedSubs.some((sc) => !sc.code || !sc.name)) {
        showToast(
          'Validasi Sub-Kategori',
          'Setiap sub-kategori wajib memiliki Kode dan Nama Dimensi.',
          'error'
        );
        return;
      }
      const codeSet = new Set<string>();
      for (const sc of cleanedSubs) {
        const key = sc.code.toLowerCase();
        if (codeSet.has(key)) {
          showToast(
            'Kode Sub-Kategori Duplikat',
            `Kode "${sc.code}" terduplikasi. Gunakan kode unik untuk setiap dimensi.`,
            'error'
          );
          return;
        }
        codeSet.add(key);
      }
    }

    const validSubIds = new Set(cleanedSubs.map((sc) => sc.id));

    const newGroupId = newUuid();
    let copiedQuestionsCount = 0;

    mutateDb((prev) => {
      if (editingId) {
        return {
          ...prev,
          question_groups: prev.question_groups.map((qg) =>
            qg.id === editingId
              ? {
                  ...qg,
                  name: name.trim(),
                  notes: notes.trim(),
                  is_leveled: isLeveled,
                  enable_sub_categories: enableSubCategories,
                  sub_categories: enableSubCategories ? cleanedSubs : [],
                }
              : qg
          ),
          questions: prev.questions.map((q) => {
            if (q.question_group_id !== editingId) return q;
            if (!enableSubCategories) return { ...q, sub_category_id: null };
            if (q.sub_category_id && !validSubIds.has(q.sub_category_id)) {
              return { ...q, sub_category_id: null };
            }
            return q;
          }),
        };
      }

      const clonedQuestions =
        formMode === 'duplicate' && duplicateSourceGroup && copyQuestions
          ? prev.questions
              .filter((q) => q.question_group_id === duplicateSourceGroup.id)
              .map((q) => {
                const mappedSubId =
                  enableSubCategories && q.sub_category_id
                    ? subIdMap[q.sub_category_id] || null
                    : null;
                const finalSubId =
                  mappedSubId && validSubIds.has(mappedSubId) ? mappedSubId : null;
                return {
                  ...structuredClone(q),
                  id: newUuid(),
                  question_group_id: newGroupId,
                  sub_category_id: finalSubId,
                  is_leveled: isLeveled,
                  level: isLeveled ? q.level || 'Menengah' : undefined,
                  custom_options: (q.custom_options || []).map((opt) => ({
                    ...opt,
                    id: newUuid(),
                  })),
                  essay_sub_questions: (q.essay_sub_questions || []).map((sq) => ({
                    ...sq,
                    id: newUuid(),
                  })),
                };
              })
          : [];
      copiedQuestionsCount = clonedQuestions.length;

      return {
        ...prev,
        question_groups: [
          ...prev.question_groups,
          {
            id: newGroupId,
            name: name.trim(),
            notes: notes.trim(),
            is_leveled: isLeveled,
            enable_sub_categories: enableSubCategories,
            sub_categories: enableSubCategories ? cleanedSubs : [],
            sort_order: getNextGroupSortOrder(prev.question_groups),
          },
        ],
        questions:
          clonedQuestions.length > 0
            ? [...clonedQuestions, ...prev.questions]
            : prev.questions,
      };
    });

    setFormOpen(false);
    setDuplicateSourceGroup(null);
    setCopyQuestions(false);
    showToast(
      formMode === 'duplicate'
        ? 'Duplikat Kelompok Pertanyaan Disimpan'
        : 'Kelompok Pertanyaan Disimpan',
      copiedQuestionsCount > 0
        ? `"${name.trim()}" berhasil disimpan beserta ${copiedQuestionsCount} soal salinan.`
        : `"${name.trim()}" berhasil disimpan.`
    );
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
            aria-label="Tambah Kelompok Pertanyaan"
            title="Tambah Kelompok Pertanyaan"
            className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-2 rounded-lg bg-orange-600 sm:px-4 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            <span className="hidden sm:inline">Tambah Kelompok Pertanyaan</span>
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
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                <tr>
                  <SortableTh
                    label="Nama Grup Soal"
                    sortKey="name"
                    sort={sort}
                    onToggle={toggleSort}
                    className="min-w-[240px] px-4 py-3"
                  />
                  <SortableTh
                    label="Catatan"
                    sortKey="notes"
                    sort={sort}
                    onToggle={toggleSort}
                    className="min-w-[190px] w-[28%] px-4 py-3"
                  />
                  <SortableTh
                    label="Mode Leveling"
                    sortKey="leveling"
                    sort={sort}
                    onToggle={toggleSort}
                    className="min-w-[180px] w-48 px-4 py-3"
                  />
                  <th className="min-w-[120px] w-32 px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {table.paginatedItems.length === 0 ? (
                  <EmptyTableRow colSpan={4} onReset={table.resetAll} />
                ) : (
                  table.paginatedItems.map((qg, rowIdx) => {
                    const globalIdx = (table.page - 1) * table.pageSize + rowIdx;
                    return (
                      <tr key={qg.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 align-top">
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100 break-words">
                          {qg.name}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-400 break-words">
                          {qg.notes}
                        </td>
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-300 break-words">
                          <p>
                            {qg.is_leveled
                              ? 'Berlevel (Menengah/Menengah-Sulit/Sulit)'
                              : 'Tanpa Level'}
                          </p>
                          {(qg.enable_sub_categories ||
                            (qg.sub_categories && qg.sub_categories.length > 0)) && (
                            <p className="mt-0.5 text-[11px] text-orange-700 dark:text-orange-400 font-medium tabular-nums">
                              {(qg.sub_categories || []).length} Sub-Kategori:{' '}
                              {(qg.sub_categories || [])
                                .map((s) => s.code || s.name)
                                .join(', ')}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <ReorderButtons
                              canMoveUp={!isOrderingBlocked && globalIdx > 0}
                              canMoveDown={
                                !isOrderingBlocked &&
                                globalIdx < orderedQuestionGroups.length - 1
                              }
                              sortActive={Boolean(sort)}
                              disabledReason={
                                isOrderingBlocked
                                  ? 'Hapus pencarian/filter untuk mengubah urutan'
                                  : undefined
                              }
                              onMoveUp={() => moveQuestionGroup(qg.id, 'up')}
                              onMoveDown={() => moveQuestionGroup(qg.id, 'down')}
                            />
                            <RowActionMenu
                              ariaLabel={`Aksi untuk ${qg.name}`}
                              items={[
                                {
                                  key: 'duplicate',
                                  label: 'Duplikasi',
                                  icon: <Copy className="h-3.5 w-3.5" />,
                                  onClick: () => openDuplicate(qg),
                                },
                                {
                                  key: 'edit',
                                  label: 'Ubah',
                                  icon: <Edit2 className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                                  onClick: () => openEdit(qg),
                                },
                                {
                                  key: 'delete',
                                  label: 'Hapus',
                                  icon: <Trash2 className="h-3.5 w-3.5" />,
                                  danger: true,
                                  dividerBefore: true,
                                  onClick: () => setDeleteTarget(qg),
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
        title={
          formMode === 'duplicate'
            ? 'Duplikasi Kelompok Pertanyaan'
            : editingId
              ? 'Ubah Kelompok Pertanyaan'
              : 'Tambah Kelompok Pertanyaan'
        }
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
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
              required
            />
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={isLeveled}
              onChange={(e) => setIsLeveled(e.target.checked)}
              className="accent-orange-600 h-4 w-4"
            />
            Gunakan Level Pertanyaan (Menengah / Menengah-Sulit / Sulit)
          </label>
          <SubCategoryBuilder
            enabled={enableSubCategories}
            onEnabledChange={setEnableSubCategories}
            subCategories={subCategories}
            onChange={setSubCategories}
          />
          {formMode === 'duplicate' && duplicateSourceGroup && (() => {
            const sourceCount = db.questions.filter(
              (q) => q.question_group_id === duplicateSourceGroup.id
            ).length;
            if (sourceCount === 0) return null;
            return (
              <label className="flex items-start gap-2 rounded-lg border border-orange-200 dark:border-orange-800/70 bg-orange-50/50 dark:bg-orange-950/25 px-3 py-2.5 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={copyQuestions}
                  onChange={(e) => setCopyQuestions(e.target.checked)}
                  className="accent-orange-600 h-4 w-4 mt-0.5 shrink-0"
                />
                <span>
                  Salin juga <strong>{sourceCount} butir soal</strong> dari{' '}
                  <strong>&ldquo;{duplicateSourceGroup.name}&rdquo;</strong> ke kelompok baru ini.
                </span>
              </label>
            );
          })()}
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
        title="Hapus Kelompok Pertanyaan"
        itemName={deleteTarget?.name}
      />
    </div>
  );
};

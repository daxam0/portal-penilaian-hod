import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SearchableSelect } from '../components/SearchableSelect';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  Copy,
  Download,
  Edit2,
  Folder,
  FolderOpen,
  HelpCircle,
  LayoutList,
  Plus,
  Settings,
  Table2,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import {
  formatPositionCode,
  formatPositionLabel,
  normalizeQuestionLevel,
  QUESTION_LEVEL_OPTIONS,
} from '../utils/formatters';
import { sanitizeRichTextHtml, stripHtmlToPlainText } from '../utils/richText';
import { RichTextEditor } from '../components/RichText';
import { MultiSelectDropdown } from '../components/MultiSelectDropdown';
import { QuestionImportModal } from '../components/QuestionImportModal';
import { SubCategoryBuilder } from '../components/SubCategoryBuilder';
import {
  buildQuestionTemplateTableData,
  exportQuestionsToExcel,
} from '../utils/questionTableExport';
import {
  buildTrashEntry,
  softDeleteMainEntity,
  softDeleteQuestionsInGroup,
} from '../utils/trashVault';
import { moveOrderedGroup, sortOrderedGroups } from '../utils/groupOrdering';
import {
  ReorderButtons,
  RowActionMenu,
  SortableTh,
  sortRowsByState,
  useColumnSort,
  type SortableValue,
} from '../components/TableActions';
import type {
  CustomOptionScoringMode,
  DeletedRecordEntry,
  EssayMode,
  EssaySubQuestion,
  Question,
  QuestionAnswerSource,
  QuestionLevel,
  QuestionSubCategory,
  QuestionType,
} from '../types';
import {
  Card,
  ConfirmDeleteModal,
  EmptyState,
  Modal,
  PageHeader,
} from '../components/UIPrimitives';
import {
  EmptyTableRow,
  matchesMultiFilter,
  TablePaginationFooter,
  TableToolbar,
  useTableState,
  type TableFilterField,
} from '../components/TableControls';

interface QuestionFolderSection {
  id: string;
  name: string;
  notes: string;
  is_leveled: boolean;
  enable_sub_categories: boolean;
  sub_categories: QuestionSubCategory[];
  totalCount: number;
  isVirtual?: boolean;
}

export const QuestionsPage: React.FC = () => {
  const {
    db,
    currentUser,
    mutateDb,
    pendingNavTarget,
    clearPendingNavTarget,
  } = useApp();
  const { showToast } = useToast();

  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [folderViewMode, setFolderViewMode] = useState<'compact' | 'table'>('compact');
  const [tableGroupSort, setTableGroupSort] = useState<{
    key: string;
    dir: 'asc' | 'desc';
  } | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<'create' | 'duplicate' | 'edit'>('create');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<Question | null>(null);
  const [pendingSubTrash, setPendingSubTrash] = useState<DeletedRecordEntry[]>([]);

  const [groupSettingsOpen, setGroupSettingsOpen] = useState(false);
  const [groupFormName, setGroupFormName] = useState('');
  const [groupFormNotes, setGroupFormNotes] = useState('');
  const [groupFormIsLeveled, setGroupFormIsLeveled] = useState(false);
  const [groupFormEnableSubCategories, setGroupFormEnableSubCategories] = useState(false);
  const [groupFormSubCategories, setGroupFormSubCategories] = useState<QuestionSubCategory[]>([]);
  const [isSavingGroupSettings, setIsSavingGroupSettings] = useState(false);
  const [isSavingQuestion, setIsSavingQuestion] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [emptyGroupConfirmOpen, setEmptyGroupConfirmOpen] = useState(false);
  const [isEmptyingGroup, setIsEmptyingGroup] = useState(false);
  const folderHeaderRef = useRef<HTMLDivElement | null>(null);
  const [compactFolderActions, setCompactFolderActions] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'question'; question: Question }
    | { kind: 'custom-option'; id: string; label: string }
    | null
  >(null);

  const groupIdSet = useMemo(
    () => new Set(db.question_groups.map((g) => g.id)),
    [db.question_groups]
  );

  const groupCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    let orphanCount = 0;
    for (const q of db.questions) {
      if (groupIdSet.has(q.question_group_id)) {
        counts.set(q.question_group_id, (counts.get(q.question_group_id) || 0) + 1);
      } else {
        orphanCount += 1;
      }
    }
    return { counts, orphanCount };
  }, [db.questions, groupIdSet]);

  const folderSections = useMemo<QuestionFolderSection[]>(() => {
    const orderedGroups = sortOrderedGroups(db.question_groups);

    const sections: QuestionFolderSection[] = orderedGroups.map((qg) => ({
      id: qg.id,
      name: qg.name,
      notes: qg.notes,
      is_leveled: qg.is_leveled,
      enable_sub_categories:
        Boolean(qg.enable_sub_categories) || (qg.sub_categories?.length || 0) > 0,
      sub_categories: qg.sub_categories || [],
      totalCount: groupCountMap.counts.get(qg.id) || 0,
    }));

    if (groupCountMap.orphanCount > 0) {
      sections.push({
        id: '__orphaned__',
        name: 'Lainnya (Tanpa Kelompok Aktif)',
        notes: 'Pertanyaan yang kelompok asalnya tidak ditemukan.',
        is_leveled: false,
        enable_sub_categories: false,
        sub_categories: [],
        totalCount: groupCountMap.orphanCount,
        isVirtual: true,
      });
    }

    return sections;
  }, [db.question_groups, groupCountMap]);

  const moveQuestionGroup = useCallback(
    (groupId: string, direction: 'up' | 'down') => {
      mutateDb((prev) => {
        const nextGroups = moveOrderedGroup(prev.question_groups, groupId, direction);
        if (!nextGroups) return prev;
        return {
          ...prev,
          question_groups: nextGroups,
        };
      });
    },
    [mutateDb]
  );

  const selectedFolder = useMemo(
    () =>
      selectedGroupId
        ? folderSections.find((sec) => sec.id === selectedGroupId) || null
        : null,
    [folderSections, selectedGroupId]
  );

  const showEmptyGroupButton =
    Boolean(selectedFolder && !selectedFolder.isVirtual) &&
    currentUser?.role === 'SuperAdmin' &&
    (selectedFolder?.totalCount || 0) > 0;

  useEffect(() => {
    const el = folderHeaderRef.current;
    if (!selectedFolder || !el) return;

    const baseWidth = selectedFolder.isVirtual
      ? 520 // Kembali + Lihat dalam Tabel + Download Excel + icon + padding
      : showEmptyGroupButton
        ? 980 // Kembali + 5 labeled buttons + icon + padding
        : 810; // Kembali + 4 labeled buttons + icon + padding
    const titleReserve = Math.min(480, Math.max(260, selectedFolder.name.length * 8.5));
    const minRequiredWidth = baseWidth + titleReserve;

    const evaluate = (width: number) => {
      setCompactFolderActions(width < minRequiredWidth);
    };

    evaluate(el.getBoundingClientRect().width);

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (typeof width === 'number') {
        evaluate(width);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [selectedFolder, showEmptyGroupButton]);

  const globalFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'question_group_id',
        label: 'Grup Pertanyaan',
        multi: true,
        options: db.question_groups.map((qg) => ({ value: qg.id, label: qg.name })),
      },
      {
        key: 'type',
        label: 'Tipe Pertanyaan',
        multi: true,
        options: [
          { value: 'Pilihan Ganda', label: 'Pilihan Ganda' },
          { value: 'Essay', label: 'Essay' },
          { value: 'Kuesioner (4)', label: 'Kuesioner (4)' },
          { value: 'Kuesioner (5)', label: 'Kuesioner (5)' },
        ],
      },
      {
        key: 'level',
        label: 'Level Soal',
        multi: true,
        options: [
          ...QUESTION_LEVEL_OPTIONS.map((lvl) => ({ value: lvl, label: lvl })),
          { value: 'NONE', label: 'Tanpa Level' },
        ],
      },
    ],
    [db.question_groups]
  );

  const folderFilterFields = useMemo<TableFilterField[]>(() => {
    const base: TableFilterField[] = [
      {
        key: 'type',
        label: 'Tipe Pertanyaan',
        multi: true,
        options: [
          { value: 'Pilihan Ganda', label: 'Pilihan Ganda' },
          { value: 'Essay', label: 'Essay' },
          { value: 'Kuesioner (4)', label: 'Kuesioner (4)' },
          { value: 'Kuesioner (5)', label: 'Kuesioner (5)' },
        ],
      },
      {
        key: 'level',
        label: 'Level Soal',
        multi: true,
        options: [
          ...QUESTION_LEVEL_OPTIONS.map((lvl) => ({ value: lvl, label: lvl })),
          { value: 'NONE', label: 'Tanpa Level' },
        ],
      },
    ];
    if (selectedFolder?.enable_sub_categories && selectedFolder.sub_categories.length > 0) {
      base.push({
        key: 'sub_category_id',
        label: 'Sub-Kategori / Dimensi',
        multi: true,
        options: [
          ...selectedFolder.sub_categories.map((sc) => ({
            value: sc.id,
            label: `${sc.code} · ${sc.name}`,
          })),
          { value: 'NONE', label: 'Belum Ditentukan' },
        ],
      });
    }
    return base;
  }, [selectedFolder]);

  const matchQuestion = useCallback(
    (q: Question, searchLower: string, filters: Record<string, string>) => {
      if (
        !matchesMultiFilter(filters.question_group_id, q.question_group_id)
      ) {
        return false;
      }
      if (!matchesMultiFilter(filters.type, q.type)) return false;
      const normalizedLevel = q.is_leveled ? normalizeQuestionLevel(q.level) : null;
      if (!matchesMultiFilter(filters.level, normalizedLevel || 'NONE')) {
        return false;
      }
      if (
        !matchesMultiFilter(filters.sub_category_id, q.sub_category_id || 'NONE')
      ) {
        return false;
      }
      if (!searchLower) return true;

      const grp = db.question_groups.find((g) => g.id === q.question_group_id);
      const groupName = grp?.name || '';
      const subCat = grp?.sub_categories?.find((sc) => sc.id === q.sub_category_id);
      const subCatLabel = subCat ? `${subCat.code} ${subCat.name}` : '';
      const posNames = q.position_ids
        .map((pid) => {
          const pos = db.positions.find((p) => p.id === pid);
          return pos ? formatPositionLabel(pos) : pid;
        })
        .join(' ');

      const plainTitle = stripHtmlToPlainText(q.title).toLowerCase();
      const plainDesc = stripHtmlToPlainText(q.description).toLowerCase();

      return (
        plainTitle.includes(searchLower) ||
        plainDesc.includes(searchLower) ||
        (q.notes || '').toLowerCase().includes(searchLower) ||
        groupName.toLowerCase().includes(searchLower) ||
        subCatLabel.toLowerCase().includes(searchLower) ||
        posNames.toLowerCase().includes(searchLower)
      );
    },
    [db.question_groups, db.positions]
  );

  const qSortGetters = useMemo<
    Record<'title' | 'group' | 'type' | 'position', (q: Question) => SortableValue>
  >(
    () => ({
      title: (q) => stripHtmlToPlainText(q.title),
      group: (q) =>
        db.question_groups.find((g) => g.id === q.question_group_id)?.name ||
        q.question_group_id,
      type: (q) => `${q.type} ${q.level || ''}`,
      position: (q) =>
        q.position_ids
          .map((pid) => {
            const p = db.positions.find((pos) => pos.id === pid);
            return p ? formatPositionCode(p) : pid;
          })
          .join(', '),
    }),
    [db.question_groups, db.positions]
  );

  const globalSort = useColumnSort<'title' | 'group' | 'type' | 'position'>();
  const folderSort = useColumnSort<'title' | 'group' | 'type' | 'position'>();

  const sortedGlobalQuestions = useMemo(
    () => sortRowsByState(db.questions, globalSort.sort, qSortGetters),
    [db.questions, globalSort.sort, qSortGetters]
  );

  const globalTable = useTableState(sortedGlobalQuestions, {
    filterFn: matchQuestion,
  });

  const folderQuestions = useMemo(() => {
    if (!selectedFolder) return [];
    return db.questions.filter((q) =>
      selectedFolder.isVirtual
        ? !groupIdSet.has(q.question_group_id)
        : q.question_group_id === selectedFolder.id
    );
  }, [db.questions, selectedFolder, groupIdSet]);

  const sortedFolderQuestions = useMemo(
    () => sortRowsByState(folderQuestions, folderSort.sort, qSortGetters),
    [folderQuestions, folderSort.sort, qSortGetters]
  );

  const folderTable = useTableState(sortedFolderQuestions, {
    filterFn: matchQuestion,
  });

  useEffect(() => {
    if (!pendingNavTarget || pendingNavTarget.menu !== 'questions') return;
    setSelectedGroupId(null);
    if (pendingNavTarget.searchQuery) {
      globalTable.setSearch(pendingNavTarget.searchQuery);
    }
    clearPendingNavTarget(pendingNavTarget.nonce);
  }, [pendingNavTarget, clearPendingNavTarget]);

  const hasGlobalQuery =
    globalTable.search.trim().length > 0 || globalTable.activeFilterCount > 0;

  const matchingFoldersInGlobalSearch = useMemo(() => {
    const query = globalTable.search.trim().toLowerCase();
    if (!query || globalTable.activeFilterCount > 0) return [];
    return folderSections.filter(
      (sec) =>
        sec.name.toLowerCase().includes(query) ||
        (sec.notes || '').toLowerCase().includes(query)
    );
  }, [folderSections, globalTable.search, globalTable.activeFilterCount]);

  const enterFolder = (groupId: string) => {
    folderTable.resetAll();
    setSelectedGroupId(groupId);
  };

  const exitFolder = () => {
    folderTable.resetAll();
    setSelectedGroupId(null);
  };

  const openGroupSettings = () => {
    if (!selectedFolder || selectedFolder.isVirtual) return;
    setGroupFormName(selectedFolder.name);
    setGroupFormNotes(selectedFolder.notes);
    setGroupFormIsLeveled(selectedFolder.is_leveled);
    setGroupFormEnableSubCategories(selectedFolder.enable_sub_categories);
    setGroupFormSubCategories(structuredClone(selectedFolder.sub_categories || []));
    setGroupSettingsOpen(true);
  };

  const handleSaveGroupSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFolder || selectedFolder.isVirtual || isSavingGroupSettings) return;
    const trimmedName = groupFormName.trim();
    const trimmedNotes = groupFormNotes.trim();
    if (!trimmedName || !trimmedNotes) {
      showToast(
        'Validasi Pengaturan Kelompok',
        'Nama Kelompok dan Catatan wajib diisi.',
        'error'
      );
      return;
    }

    let cleanedSubs: QuestionSubCategory[] = [];
    if (groupFormEnableSubCategories) {
      cleanedSubs = groupFormSubCategories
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
    const targetGroupId = selectedFolder.id;

    setIsSavingGroupSettings(true);
    try {
      const res = await mutateDb((prev) => ({
        ...prev,
        question_groups: prev.question_groups.map((qg) =>
          qg.id === targetGroupId
            ? {
                ...qg,
                name: trimmedName,
                notes: trimmedNotes,
                is_leveled: groupFormIsLeveled,
                enable_sub_categories: groupFormEnableSubCategories,
                sub_categories: groupFormEnableSubCategories ? cleanedSubs : [],
              }
            : qg
        ),
        questions: prev.questions.map((q) => {
          if (q.question_group_id !== targetGroupId) return q;
          const nextSubCategoryId = !groupFormEnableSubCategories
            ? null
            : q.sub_category_id && !validSubIds.has(q.sub_category_id)
              ? null
              : q.sub_category_id;
          const nextLevel = groupFormIsLeveled
            ? normalizeQuestionLevel(q.level) || 'Menengah'
            : undefined;
          if (
            q.is_leveled === groupFormIsLeveled &&
            q.level === nextLevel &&
            q.sub_category_id === nextSubCategoryId
          ) {
            return q;
          }
          return {
            ...q,
            is_leveled: groupFormIsLeveled,
            level: nextLevel,
            sub_category_id: nextSubCategoryId,
          };
        }),
      }));

      if (!res.ok) return;

      setGroupSettingsOpen(false);
      showToast(
        'Pengaturan Kelompok Disimpan',
        `"${trimmedName}", aturan leveling, dan daftar sub-kategori telah diperbarui.`
      );
    } finally {
      setIsSavingGroupSettings(false);
    }
  };

  const handleConfirmImport = async ({
    questions: importedQuestions,
    isLeveled,
    skippedErrorCount,
  }: {
    questions: Question[];
    isLeveled: boolean;
    skippedErrorCount: number;
  }) => {
    if (!selectedFolder || selectedFolder.isVirtual || importedQuestions.length === 0) {
      return;
    }
    const targetGroupId = selectedFolder.id;
    const targetGroupName = selectedFolder.name;

    const res = await mutateDb((prev) => {
      const updatedGroups = prev.question_groups.map((qg) =>
        qg.id === targetGroupId && qg.is_leveled !== isLeveled
          ? { ...qg, is_leveled: isLeveled }
          : qg
      );

      const syncedExistingQuestions = prev.questions.map((q) => {
        if (q.question_group_id !== targetGroupId) return q;
        const nextLevel = isLeveled
          ? normalizeQuestionLevel(q.level) || 'Menengah'
          : undefined;
        if (q.is_leveled === isLeveled && q.level === nextLevel) {
          return q;
        }
        return {
          ...q,
          is_leveled: isLeveled,
          level: nextLevel,
        };
      });

      return {
        ...prev,
        question_groups: updatedGroups,
        questions: [...syncedExistingQuestions, ...importedQuestions],
      };
    });

    if (!res.ok) return;

    setImportModalOpen(false);
    showToast(
      'Import Soal Berhasil',
      skippedErrorCount > 0
        ? `${importedQuestions.length} soal berhasil diimpor ke "${targetGroupName}" (${skippedErrorCount} baris error dilewati).`
        : `${importedQuestions.length} soal berhasil diimpor ke "${targetGroupName}".`
    );
  };

  const handleConfirmEmptyGroup = async () => {
    if (
      !selectedFolder ||
      selectedFolder.isVirtual ||
      currentUser?.role !== 'SuperAdmin'
    ) {
      return;
    }
    const targetGroupId = selectedFolder.id;
    const preview = softDeleteQuestionsInGroup(db, targetGroupId, currentUser);
    if (preview.count === 0) {
      setEmptyGroupConfirmOpen(false);
      return;
    }

    setIsEmptyingGroup(true);
    try {
      const res = await mutateDb(
        (prev) => softDeleteQuestionsInGroup(prev, targetGroupId, currentUser).next,
        preview.auditMeta || undefined
      );
      if (!res.ok) return;

      setEmptyGroupConfirmOpen(false);
      showToast(
        'Kelompok Dikosongkan',
        `${preview.count} pertanyaan di "${preview.groupName || selectedFolder.name}" dipindahkan ke Data Terhapus (Riwayat Perubahan).`,
        'info'
      );
    } finally {
      setIsEmptyingGroup(false);
    }
  };

  const handleConfirmBulkReplace = async ({
    updatedQuestions,
    isLeveled,
    unchangedCount,
    skippedCount,
    errorCount,
  }: {
    updatedQuestions: Question[];
    isLeveled: boolean;
    unchangedCount: number;
    skippedCount: number;
    errorCount: number;
  }) => {
    if (!selectedFolder || selectedFolder.isVirtual || updatedQuestions.length === 0) {
      return;
    }
    const targetGroupId = selectedFolder.id;
    const targetGroupName = selectedFolder.name;
    const updatesById = new Map(updatedQuestions.map((q) => [q.id, q]));

    const res = await mutateDb(
      (prev) => {
        const updatedGroups = prev.question_groups.map((qg) =>
          qg.id === targetGroupId && qg.is_leveled !== isLeveled
            ? { ...qg, is_leveled: isLeveled }
            : qg
        );

        const nextQuestions = prev.questions.map((q) => {
          if (q.question_group_id !== targetGroupId) return q;
          const replacement = updatesById.get(q.id);
          if (replacement) return replacement;
          const nextLevel = isLeveled
            ? normalizeQuestionLevel(q.level) || 'Menengah'
            : undefined;
          if (q.is_leveled === isLeveled && q.level === nextLevel) {
            return q;
          }
          return { ...q, is_leveled: isLeveled, level: nextLevel };
        });

        return {
          ...prev,
          question_groups: updatedGroups,
          questions: nextQuestions,
        };
      },
      {
        module_name: 'Pertanyaan',
        action_type: 'UPDATE',
        summary: `Memperbarui massal ${updatedQuestions.length} pertanyaan di kelompok "${targetGroupName}" via Excel`,
        after_data: {
          diperbarui: updatedQuestions.length,
          tidak_diubah: unchangedCount,
          dilewati: skippedCount,
          error: errorCount,
        },
        target_ref: targetGroupId,
      }
    );

    if (!res.ok) return;

    setImportModalOpen(false);
    const notes: string[] = [];
    if (unchangedCount > 0) notes.push(`${unchangedCount} tetap`);
    if (skippedCount > 0) notes.push(`${skippedCount} dilewati`);
    if (errorCount > 0) notes.push(`${errorCount} error`);
    showToast(
      'Update Soal Massal Berhasil',
      `${updatedQuestions.length} soal di "${targetGroupName}" berhasil diperbarui${
        notes.length > 0 ? ` (${notes.join(', ')})` : ''
      }.`
    );
  };

  const openCreate = (presetGroupId?: string) => {
    const resolvedPreset =
      presetGroupId && presetGroupId !== '__orphaned__' ? presetGroupId : undefined;
    const targetGroup =
      (resolvedPreset
        ? db.question_groups.find((g) => g.id === resolvedPreset)
        : undefined) || db.question_groups[0];
    setFormMode('create');
    setEditingId(null);
    setPendingSubTrash([]);
    setFormState({
      id: newUuid(),
      question_group_id: targetGroup?.id || '',
      sub_category_id:
        targetGroup?.enable_sub_categories && targetGroup.sub_categories?.length
          ? targetGroup.sub_categories[0].id
          : null,
      title: '',
      description: '',
      type: 'Kuesioner (4)',
      is_leveled: targetGroup?.is_leveled ?? false,
      level: targetGroup?.is_leveled ? 'Menengah' : undefined,
      notes: '',
      answer_source: 'master',
      custom_scoring_mode: 'score',
      custom_correct_score: 100,
      custom_options: [],
      essay_mode: 'default',
      essay_sub_questions: [],
      answer_option_ids: [],
      position_ids: db.positions[0]?.id ? [db.positions[0].id] : [],
    });
    setFormOpen(true);
  };

  const openEdit = (q: Question) => {
    setFormMode('edit');
    setEditingId(q.id);
    setPendingSubTrash([]);
    const cloned = structuredClone(q);
    cloned.level = cloned.is_leveled
      ? normalizeQuestionLevel(cloned.level) || 'Menengah'
      : undefined;
    cloned.answer_source = cloned.answer_source || 'master';
    cloned.custom_scoring_mode = cloned.custom_scoring_mode || 'score';
    cloned.custom_correct_score = cloned.custom_correct_score ?? 100;
    cloned.custom_options = cloned.custom_options ? [...cloned.custom_options] : [];
    cloned.essay_mode = cloned.essay_mode === 'case_study' ? 'case_study' : 'default';
    cloned.essay_sub_questions = cloned.essay_sub_questions
      ? cloned.essay_sub_questions.map((sq) => ({ ...sq }))
      : [];
    setFormState(cloned);
    setFormOpen(true);
  };

  const openDuplicate = (q: Question) => {
    setFormMode('duplicate');
    setEditingId(null);
    setPendingSubTrash([]);
    const cloned = structuredClone(q);
    cloned.id = newUuid();
    cloned.level = cloned.is_leveled
      ? normalizeQuestionLevel(cloned.level) || 'Menengah'
      : undefined;
    cloned.answer_source = cloned.answer_source || 'master';
    cloned.custom_scoring_mode = cloned.custom_scoring_mode || 'score';
    cloned.custom_correct_score = cloned.custom_correct_score ?? 100;
    cloned.custom_options = (cloned.custom_options || []).map((opt) => ({
      ...opt,
      id: newUuid(),
    }));
    cloned.essay_mode = cloned.essay_mode === 'case_study' ? 'case_study' : 'default';
    cloned.essay_sub_questions = (cloned.essay_sub_questions || []).map((sq) => ({
      ...sq,
      id: newUuid(),
    }));
    cloned.answer_option_ids = [...(cloned.answer_option_ids || [])];
    cloned.position_ids = [...(cloned.position_ids || [])];
    setFormState(cloned);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState || isSavingQuestion) return;
    const plainTitle = stripHtmlToPlainText(formState.title);
    if (!plainTitle) {
      showToast('Validasi', 'Judul pertanyaan wajib diisi.', 'error');
      return;
    }

    const answerSource: QuestionAnswerSource =
      formState.type === 'Essay' ? 'master' : formState.answer_source || 'master';
    const customScoringMode: CustomOptionScoringMode =
      formState.custom_scoring_mode || 'score';
    const correctScoreVal = Number(formState.custom_correct_score ?? 100);

    let sanitizedCustomOptions = formState.custom_options || [];
    if (formState.type !== 'Essay' && answerSource === 'custom') {
      sanitizedCustomOptions = sanitizedCustomOptions
        .map((opt) => ({
          ...opt,
          label: opt.label.trim(),
          score: Number(opt.score ?? 0),
        }))
        .filter((opt) => opt.label.length > 0);

      if (sanitizedCustomOptions.length < 2) {
        showToast(
          'Opsi Manual Belum Lengkap',
          'Mode Set Jawaban per Item membutuhkan minimal 2 opsi jawaban yang terisi teksnya.',
          'error'
        );
        return;
      }

      if (customScoringMode === 'key') {
        if (!Number.isFinite(correctScoreVal) || correctScoreVal <= 0) {
          showToast(
            'Skor Kunci Jawaban Invalid',
            'Skor untuk jawaban benar harus lebih besar dari 0.',
            'error'
          );
          return;
        }
        if (!sanitizedCustomOptions.some((opt) => opt.is_correct)) {
          showToast(
            'Kunci Jawaban Belum Dipilih',
            'Tandai minimal 1 opsi sebagai jawaban Benar.',
            'error'
          );
          return;
        }
        sanitizedCustomOptions = sanitizedCustomOptions.map((opt) => ({
          ...opt,
          score: opt.is_correct ? correctScoreVal : 0,
        }));
      }
    }

    const resolvedEssayMode: EssayMode =
      formState.type === 'Essay' && formState.essay_mode === 'case_study'
        ? 'case_study'
        : 'default';
    let sanitizedSubQuestions: EssaySubQuestion[] = [];
    if (formState.type === 'Essay' && resolvedEssayMode === 'case_study') {
      sanitizedSubQuestions = (formState.essay_sub_questions || [])
        .map((sq) => ({
          id: sq.id || newUuid(),
          prompt: (sq.prompt || '').trim(),
          placeholder: sq.placeholder?.trim() || undefined,
        }))
        .filter((sq) => sq.prompt.length > 0);
      if (sanitizedSubQuestions.length < 2) {
        showToast(
          'Sub-Pertanyaan Belum Lengkap',
          'Mode Essay Custom (Studi Kasus) membutuhkan minimal 2 sub-pertanyaan yang terisi teksnya.',
          'error'
        );
        return;
      }
    }

    const targetGroupObj = db.question_groups.find(
      (g) => g.id === formState.question_group_id
    );
    const validGroupSubIds = new Set(
      (targetGroupObj?.sub_categories || []).map((sc) => sc.id)
    );
    const resolvedSubCategoryId =
      targetGroupObj?.enable_sub_categories &&
      formState.sub_category_id &&
      validGroupSubIds.has(formState.sub_category_id)
        ? formState.sub_category_id
        : null;

    const groupLeveled = formState.is_leveled;

    setIsSavingQuestion(true);
    try {
      const res = await mutateDb((prev) => {
        const updatedGroups = prev.question_groups.map((qg) =>
          qg.id === formState.question_group_id && qg.is_leveled !== groupLeveled
            ? { ...qg, is_leveled: groupLeveled }
            : qg
        );

        const syncedQuestion: Question = {
          ...formState,
          sub_category_id: resolvedSubCategoryId,
          title: sanitizeRichTextHtml(formState.title),
          description: sanitizeRichTextHtml(formState.description),
          is_leveled: groupLeveled,
          level: groupLeveled
            ? normalizeQuestionLevel(formState.level) || 'Menengah'
            : undefined,
          answer_source: answerSource,
          custom_scoring_mode: answerSource === 'custom' ? customScoringMode : undefined,
          custom_correct_score:
            answerSource === 'custom' && customScoringMode === 'key'
              ? correctScoreVal
              : undefined,
          custom_options: answerSource === 'custom' ? sanitizedCustomOptions : [],
          essay_mode: formState.type === 'Essay' ? resolvedEssayMode : undefined,
          essay_sub_questions:
            formState.type === 'Essay' && resolvedEssayMode === 'case_study'
              ? sanitizedSubQuestions
              : [],
          answer_option_ids:
            formState.type === 'Essay' || answerSource === 'custom'
              ? []
              : formState.answer_option_ids,
        };

        const baseQuestions = editingId
          ? prev.questions.map((q) => (q.id === editingId ? syncedQuestion : q))
          : [...prev.questions, syncedQuestion];

        const updatedQuestions = baseQuestions.map((q) => {
          if (q.question_group_id !== formState.question_group_id) return q;
          if (q.id === syncedQuestion.id) return q;
          const nextLevel = groupLeveled
            ? normalizeQuestionLevel(q.level) || 'Menengah'
            : undefined;
          if (q.is_leveled === groupLeveled && q.level === nextLevel) {
            return q;
          }
          return {
            ...q,
            is_leveled: groupLeveled,
            level: nextLevel,
          };
        });

        return {
          ...prev,
          question_groups: updatedGroups,
          questions: updatedQuestions,
          deleted_records:
            editingId && pendingSubTrash.length > 0
              ? [...pendingSubTrash, ...(prev.deleted_records || [])]
              : prev.deleted_records || [],
        };
      });

      if (!res.ok) return;

      if (selectedGroupId !== null && formState.question_group_id !== selectedGroupId) {
        enterFolder(formState.question_group_id);
      }

      setPendingSubTrash([]);
      setFormOpen(false);
      showToast(
        formMode === 'duplicate'
          ? 'Duplikat Pertanyaan Disimpan'
          : 'Pertanyaan Disimpan',
        'Aturan konsistensi level pada grup pertanyaan ikut diselaraskan.'
      );
    } finally {
      setIsSavingQuestion(false);
    }
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    if (deleteTarget.kind === 'question') {
      const targetId = deleteTarget.question.id;
      mutateDb((prev) => softDeleteMainEntity(prev, 'question', targetId, currentUser));
      showToast(
        'Dipindahkan ke Data Terhapus',
        'Butir pertanyaan dipindah ke Data Terhapus (Riwayat Perubahan).',
        'info'
      );
    } else if (deleteTarget.kind === 'custom-option' && formState) {
      if (editingId) {
        const savedQ = db.questions.find((q) => q.id === editingId);
        const savedOpt = (savedQ?.custom_options || []).find(
          (o) => o.id === deleteTarget.id
        );
        if (savedQ && savedOpt) {
          const entry = buildTrashEntry(currentUser, {
            entity_type: 'question_custom_option',
            record_scope: 'sub_item',
            entity_key: savedOpt.id,
            module_name: 'Pertanyaan · Opsi Manual',
            item_label: savedOpt.label || deleteTarget.label,
            parent_ref: savedQ.id,
            parent_label: stripHtmlToPlainText(savedQ.title) || '(Pertanyaan)',
            related_summary: `Skor ${savedOpt.score}${savedOpt.is_correct ? ' · Kunci Benar' : ''}`,
            payload: { record: savedOpt },
          });
          setPendingSubTrash((prev) => [entry, ...prev]);
        }
      }
      setFormState({
        ...formState,
        custom_options: (formState.custom_options || []).filter(
          (o) => o.id !== deleteTarget.id
        ),
      });
    }
    setDeleteTarget(null);
  };

  const renderQuestionRow = (
    q: Question,
    rowNumber: number,
    options?: { showGroupColumn?: boolean }
  ) => {
    const posObjects = q.position_ids.map((pid) => ({
      id: pid,
      pos: db.positions.find((p) => p.id === pid),
    }));
    const posCodesText = posObjects
      .map(({ id, pos }) => (pos ? formatPositionCode(pos, id) : id))
      .join(', ');
    const posFullText = posObjects
      .map(({ id, pos }) => (pos ? formatPositionLabel(pos, id) : id))
      .join(', ');

    const plainTitle = stripHtmlToPlainText(q.title);
    const plainDescription = stripHtmlToPlainText(q.description);
    const questionGroup = db.question_groups.find(
      (g) => g.id === q.question_group_id
    );
    const subCategory = questionGroup?.sub_categories?.find(
      (sc) => sc.id === q.sub_category_id
    );
    const targetFolderId = questionGroup ? questionGroup.id : '__orphaned__';

    return (
      <tr key={q.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 align-top">
        <td className="px-4 py-3 text-center font-mono text-slate-400 dark:text-slate-500 tabular-nums align-top">
          {rowNumber}
        </td>
        <td className="min-w-[280px] px-4 py-3 whitespace-normal break-words">
          <p className="font-semibold text-slate-900 dark:text-slate-100">{plainTitle}</p>
          {plainDescription && (
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed whitespace-normal break-words">
              {plainDescription}
            </p>
          )}
        </td>
        {options?.showGroupColumn && (
          <td className="px-4 py-3 whitespace-nowrap">
            <button
              type="button"
              onClick={() => enterFolder(targetFolderId)}
              className="inline-flex items-center gap-1.5 text-left font-medium text-slate-700 dark:text-slate-300 hover:text-orange-600 dark:hover:text-orange-400 cursor-pointer"
              title="Buka folder kelompok ini"
            >
              <Folder className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
              <span>{questionGroup?.name || 'Tanpa Kelompok Aktif'}</span>
            </button>
          </td>
        )}
        <td className="px-4 py-3 whitespace-nowrap">
          <p className="font-semibold text-orange-700 dark:text-orange-400">
            {q.type}
            {subCategory && (
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {' '}· {subCategory.code} ({subCategory.name})
              </span>
            )}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {q.is_leveled && normalizeQuestionLevel(q.level)
              ? `Level ${normalizeQuestionLevel(q.level)}`
              : 'Tanpa Level'}
            {q.type !== 'Essay'
              ? ` · ${
                  q.answer_source === 'custom'
                    ? `Manual (${q.custom_options?.length || 0} opsi)`
                    : `Master (${q.answer_option_ids.length} opsi)`
                }`
              : q.essay_mode === 'case_study' && (q.essay_sub_questions?.length || 0) > 0
                ? ` · Studi Kasus (${q.essay_sub_questions?.length || 0} sub)`
                : ' · Essay Default'}
          </p>
        </td>
        <td
          className="px-4 py-3 font-mono font-medium text-slate-700 dark:text-slate-300"
          title={posFullText || undefined}
        >
          {posCodesText || '-'}
        </td>
        <td className="px-4 py-3 text-right whitespace-nowrap">
          <RowActionMenu
            ariaLabel={`Aksi pertanyaan ${stripHtmlToPlainText(q.title).slice(0, 32)}`}
            items={[
              {
                key: 'duplicate',
                label: 'Duplikasi',
                icon: <Copy className="h-3.5 w-3.5" />,
                onClick: () => openDuplicate(q),
              },
              {
                key: 'edit',
                label: 'Ubah',
                icon: <Edit2 className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                onClick: () => openEdit(q),
              },
              {
                key: 'delete',
                label: 'Hapus',
                icon: <Trash2 className="h-3.5 w-3.5" />,
                danger: true,
                dividerBefore: true,
                onClick: () => setDeleteTarget({ kind: 'question', question: q }),
              },
            ]}
          />
        </td>
      </tr>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bank Pertanyaan"
        subtitle={
          selectedFolder
            ? `Mengelola daftar butir soal dan pengaturan untuk kelompok "${selectedFolder.name}".`
            : 'Pilih folder Kelompok Pertanyaan untuk masuk ke daftar soalnya, atau cari soal secara global.'
        }
        actions={
          <button
            type="button"
            onClick={() =>
              openCreate(
                selectedFolder && !selectedFolder.isVirtual
                  ? selectedFolder.id
                  : undefined
              )
            }
            aria-label="Tambah Pertanyaan"
            title="Tambah Pertanyaan"
            className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-2 rounded-lg bg-orange-600 sm:px-4 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            <span className="hidden sm:inline">Tambah Pertanyaan</span>
          </button>
        }
      />

      {db.question_groups.length === 0 ? (
        <EmptyState
          icon={<HelpCircle className="h-6 w-6" />}
          title="Belum Ada Grup Pertanyaan"
          description="Buat Grup Pertanyaan terlebih dahulu sebelum menambahkan butir soal."
        />
      ) : selectedFolder ? (
        /* LEVEL 2: SUB-VIEW KHUSUS KELOMPOK PERTANYAAN */
        <Card className="overflow-hidden">
          <div
            ref={folderHeaderRef}
            className="flex flex-col sm:flex-row sm:flex-nowrap sm:items-center justify-between gap-3 sm:gap-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-4 py-3.5 sm:px-5 sm:py-4"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3.5">
              <button
                type="button"
                onClick={exitFolder}
                aria-label="Kembali"
                title="Kembali"
                className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap ${
                  compactFolderActions ? 'w-9' : 'w-9 sm:w-auto sm:px-3'
                }`}
              >
                <ArrowLeft className="h-4 w-4 shrink-0" />
                {!compactFolderActions && (
                  <span className="hidden sm:inline">Kembali</span>
                )}
              </button>

              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-orange-200 dark:border-orange-800/70 bg-orange-50 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400">
                <FolderOpen className="h-5 w-5" />
              </div>

              <div className="min-w-0 flex-1">
                <nav
                  aria-label="Breadcrumb folder pertanyaan"
                  className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400"
                >
                  <button
                    type="button"
                    onClick={exitFolder}
                    className="hover:text-orange-600 dark:hover:text-orange-400 cursor-pointer whitespace-nowrap"
                  >
                    Semua Kelompok
                  </button>
                  <ChevronRight className="h-3 w-3 shrink-0 text-slate-400 dark:text-slate-500" />
                  <span className="truncate font-medium text-slate-700 dark:text-slate-300">
                    {selectedFolder.name}
                  </span>
                </nav>
                <h2
                  title={selectedFolder.name}
                  className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100 truncate"
                >
                  {selectedFolder.name}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                  <span>{selectedFolder.totalCount} total soal</span>
                  <span aria-hidden="true"> · </span>
                  <span>
                    {selectedFolder.is_leveled ? 'Berlevel' : 'Tanpa Level'}
                  </span>
                  {selectedFolder.enable_sub_categories &&
                    selectedFolder.sub_categories.length > 0 && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span className="font-medium text-orange-700 dark:text-orange-400">
                          {selectedFolder.sub_categories.length} Sub-Kategori (
                          {selectedFolder.sub_categories.map((s) => s.code).join(', ')})
                        </span>
                      </>
                    )}
                  {selectedFolder.notes && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span>{selectedFolder.notes}</span>
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-end gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() =>
                  setFolderViewMode((prev) =>
                    prev === 'compact' ? 'table' : 'compact'
                  )
                }
                disabled={selectedFolder.totalCount === 0}
                aria-label={
                  folderViewMode === 'table'
                    ? 'Tampilan Ringkas'
                    : 'Lihat dalam Tabel'
                }
                title={
                  folderViewMode === 'table'
                    ? 'Tampilan Ringkas'
                    : 'Lihat dalam Tabel'
                }
                className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                  compactFolderActions ? 'w-9' : 'w-9 sm:w-auto sm:px-3.5'
                } ${
                  folderViewMode === 'table'
                    ? 'border-orange-300 dark:border-orange-700 bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-orange-200 dark:hover:border-orange-800 hover:bg-orange-50 dark:hover:bg-orange-950/40 hover:text-orange-700 dark:hover:text-orange-300'
                }`}
              >
                {folderViewMode === 'table' ? (
                  <>
                    <LayoutList className="h-4 w-4 shrink-0" />
                    {!compactFolderActions && (
                      <span className="hidden sm:inline">Tampilan Ringkas</span>
                    )}
                  </>
                ) : (
                  <>
                    <Table2 className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
                    {!compactFolderActions && (
                      <span className="hidden sm:inline">Lihat dalam Tabel</span>
                    )}
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={folderTable.filteredItems.length === 0}
                aria-label="Download Excel"
                title="Download Excel"
                onClick={() => {
                  const fullTemplate = buildQuestionTemplateTableData({
                    group: selectedFolder,
                    questions: folderTable.filteredItems,
                    positions: db.positions,
                    answerOptions: db.answer_options,
                  });
                  let orderedQuestions = folderTable.filteredItems;
                  if (folderViewMode === 'table' && tableGroupSort) {
                    const colIdx = fullTemplate.columns.findIndex(
                      (c) => c.key === tableGroupSort.key
                    );
                    if (colIdx >= 0) {
                      orderedQuestions = [...fullTemplate.rows]
                        .sort((a, b) => {
                          const va = String(a.cells[colIdx] ?? '').trim();
                          const vb = String(b.cells[colIdx] ?? '').trim();
                          if (!va && vb) return 1;
                          if (va && !vb) return -1;
                          const cmp = va.localeCompare(vb, 'id', {
                            numeric: true,
                            sensitivity: 'base',
                          });
                          return tableGroupSort.dir === 'asc' ? cmp : -cmp;
                        })
                        .map((r) => r.question);
                    }
                  }
                  const fileName = exportQuestionsToExcel({
                    group: selectedFolder,
                    questions: orderedQuestions,
                    positions: db.positions,
                    answerOptions: db.answer_options,
                  });
                  showToast(
                    'Excel Berhasil Diunduh',
                    `${orderedQuestions.length} soal diekspor ke ${fileName} (format sama dengan template Import Soal).`
                  );
                }}
                className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:border-emerald-300 dark:hover:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:text-emerald-700 dark:hover:text-emerald-300 cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                  compactFolderActions ? 'w-9' : 'w-9 sm:w-auto sm:px-3.5'
                }`}
              >
                <Download className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
                {!compactFolderActions && (
                  <span className="hidden sm:inline">Download Excel</span>
                )}
              </button>
              {!selectedFolder.isVirtual && (
                <>
                  <button
                    type="button"
                    aria-label="Import Soal"
                    title="Import Soal"
                    onClick={() => setImportModalOpen(true)}
                    className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:border-orange-200 dark:hover:border-orange-800 hover:bg-orange-50 dark:hover:bg-orange-950/40 hover:text-orange-700 dark:hover:text-orange-300 cursor-pointer whitespace-nowrap ${
                      compactFolderActions ? 'w-9' : 'w-9 sm:w-auto sm:px-3.5'
                    }`}
                  >
                    <Upload className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
                    {!compactFolderActions && (
                      <span className="hidden sm:inline">Import Soal</span>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label="Pengaturan Kelompok"
                    title="Pengaturan Kelompok"
                    onClick={openGroupSettings}
                    className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:border-orange-200 dark:hover:border-orange-800 hover:bg-orange-50 dark:hover:bg-orange-950/40 hover:text-orange-700 dark:hover:text-orange-300 cursor-pointer whitespace-nowrap ${
                      compactFolderActions ? 'w-9' : 'w-9 sm:w-auto sm:px-3.5'
                    }`}
                  >
                    <Settings className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
                    {!compactFolderActions && (
                      <span className="hidden sm:inline">Pengaturan Kelompok</span>
                    )}
                  </button>
                  {currentUser?.role === 'SuperAdmin' &&
                    selectedFolder.totalCount > 0 && (
                      <button
                        type="button"
                        aria-label="Kosongkan Semua Pertanyaan"
                        title="Kosongkan Semua Pertanyaan (Khusus SuperAdmin)"
                        onClick={() => setEmptyGroupConfirmOpen(true)}
                        className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-red-200 dark:border-red-800/70 bg-white dark:bg-slate-900 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer whitespace-nowrap ${
                          compactFolderActions ? 'w-9' : 'w-9 sm:w-auto sm:px-3.5'
                        }`}
                      >
                        <Trash2 className="h-4 w-4 shrink-0" />
                        {!compactFolderActions && (
                          <span className="hidden sm:inline">Kosongkan Semua</span>
                        )}
                      </button>
                    )}
                </>
              )}
            </div>
          </div>

          <TableToolbar
            search={folderTable.search}
            onSearchChange={folderTable.setSearch}
            searchPlaceholder={`Cari soal di ${selectedFolder.name}...`}
            filterFields={folderFilterFields}
            appliedFilters={folderTable.appliedFilters}
            onApplyFilters={folderTable.setAppliedFilters}
            onResetFilters={folderTable.resetFilters}
            leftContent={
              <span className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                Menampilkan{' '}
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  {folderTable.totalItems}
                </strong>{' '}
                dari{' '}
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  {selectedFolder.totalCount}
                </strong>{' '}
                soal di kelompok ini
              </span>
            }
          />

          {selectedFolder.totalCount === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              <p className="font-medium text-slate-700 dark:text-slate-300">
                Belum ada pertanyaan di kelompok &ldquo;{selectedFolder.name}&rdquo;.
              </p>
              <p className="mt-1 text-slate-500 dark:text-slate-400">
                Tambahkan butir pertanyaan baru atau sesuaikan aturan leveling lewat Pengaturan Kelompok.
              </p>
              {!selectedFolder.isVirtual && (
                <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => openCreate(selectedFolder.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Tambah Pertanyaan Pertama
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:border-orange-200 dark:hover:border-orange-800 hover:bg-orange-50 dark:hover:bg-orange-950/40 hover:text-orange-700 dark:hover:text-orange-300 cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Import dari Excel
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              {folderViewMode === 'table' ? (
                (() => {
                  const allTemplateTable = buildQuestionTemplateTableData({
                    group: selectedFolder,
                    questions: folderTable.filteredItems,
                    positions: db.positions,
                    answerOptions: db.answer_options,
                  });
                  const activeColIdx = tableGroupSort
                    ? allTemplateTable.columns.findIndex(
                        (c) => c.key === tableGroupSort.key
                      )
                    : -1;
                  const activeCol =
                    activeColIdx >= 0
                      ? allTemplateTable.columns[activeColIdx]
                      : null;

                  const orderedRows =
                    activeCol && tableGroupSort
                      ? [...allTemplateTable.rows].sort((a, b) => {
                          const va = String(a.cells[activeColIdx] ?? '').trim();
                          const vb = String(b.cells[activeColIdx] ?? '').trim();
                          // Empty values always sink to the end so populated groups stay clean
                          if (!va && vb) return 1;
                          if (va && !vb) return -1;
                          const cmp = va.localeCompare(vb, 'id', {
                            numeric: true,
                            sensitivity: 'base',
                          });
                          return tableGroupSort.dir === 'asc' ? cmp : -cmp;
                        })
                      : allTemplateTable.rows;

                  const startIdx = (folderTable.page - 1) * folderTable.pageSize;
                  const pageRows = orderedRows.slice(
                    startIdx,
                    startIdx + folderTable.pageSize
                  );

                  // Compute alternating group layer index across visible rows when grouped by a header column
                  const rowMeta = pageRows.reduce<
                    Array<{
                      row: (typeof pageRows)[number];
                      bandIdx: number;
                      isGroupStart: boolean;
                    }>
                  >((acc, row, idx) => {
                    if (!activeCol) {
                      acc.push({ row, bandIdx: 0, isGroupStart: false });
                      return acc;
                    }
                    const currKey = String(row.cells[activeColIdx] ?? '')
                      .trim()
                      .toLowerCase();
                    if (idx === 0) {
                      acc.push({ row, bandIdx: 0, isGroupStart: false });
                      return acc;
                    }
                    const prev = acc[idx - 1];
                    const prevKey = String(prev.row.cells[activeColIdx] ?? '')
                      .trim()
                      .toLowerCase();
                    const changed = currKey !== prevKey;
                    acc.push({
                      row,
                      bandIdx: changed ? prev.bandIdx + 1 : prev.bandIdx,
                      isGroupStart: changed,
                    });
                    return acc;
                  }, []);

                  const handleToggleColumnGroup = (colKey: string) => {
                    setTableGroupSort((prev) => {
                      if (!prev || prev.key !== colKey) {
                        return { key: colKey, dir: 'asc' };
                      }
                      if (prev.dir === 'asc') {
                        return { key: colKey, dir: 'desc' };
                      }
                      return null;
                    });
                    folderTable.setPage(1);
                  };

                  const totalColSpan = allTemplateTable.columns.length + 2;
                  return (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 bg-orange-50/40 dark:bg-orange-950/20 px-4 py-2 text-[11px] text-slate-600 dark:text-slate-400">
                        <div className="flex flex-wrap items-center gap-2">
                          {activeCol && tableGroupSort ? (
                            <>
                              <span>
                                Dikelompokkan berdasarkan:{' '}
                                <strong className="text-orange-700 dark:text-orange-400">
                                  {activeCol.label}
                                </strong>{' '}
                                ({tableGroupSort.dir === 'asc' ? 'A–Z' : 'Z–A'})
                              </span>
                              <button
                                type="button"
                                onClick={() => setTableGroupSort(null)}
                                className="font-semibold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                              >
                                Reset Urutan
                              </button>
                            </>
                          ) : (
                            <span>
                              Mode <strong className="text-slate-900 dark:text-slate-100">Tabel Lengkap</strong> — klik judul kolom untuk mengurutkan &amp; mengelompokkan dengan warna lapis otomatis.
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {allTemplateTable.columns.length} kolom
                        </span>
                      </div>
                      <div className="w-full overflow-x-auto touch-pan-x">
                        <table className="w-max min-w-full border-collapse text-left text-xs">
                          <thead className="border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            <tr>
                              <th className="md:sticky md:left-0 md:z-20 w-12 min-w-[48px] border-r border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-center font-semibold">
                                No
                              </th>
                              {allTemplateTable.columns.map((col, colIdx) => {
                                const isSorted = tableGroupSort?.key === col.key;
                                return (
                                  <th
                                    key={col.key}
                                    className={`${col.minWidthClass} border-r border-slate-200 dark:border-slate-700 px-2 py-1.5 font-semibold whitespace-nowrap ${
                                      isSorted
                                        ? 'bg-orange-100/70 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300'
                                        : ''
                                    } ${
                                      colIdx === 0
                                        ? `md:sticky md:left-12 md:z-20 md:shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)] ${
                                            isSorted
                                              ? 'bg-orange-100 dark:bg-orange-950'
                                              : 'bg-slate-50 dark:bg-slate-800'
                                          }`
                                        : ''
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => handleToggleColumnGroup(col.key)}
                                      title={`Klik untuk kelompokkan & urutkan berdasarkan ${col.label}`}
                                      className={`flex w-full items-center gap-1.5 rounded px-1 py-1 cursor-pointer transition-colors hover:bg-slate-200/60 dark:hover:bg-slate-700/60 ${
                                        col.align === 'center'
                                          ? 'justify-center'
                                          : col.align === 'right'
                                            ? 'justify-end'
                                            : 'justify-between'
                                      }`}
                                    >
                                      <span>{col.label}</span>
                                      {isSorted ? (
                                        tableGroupSort.dir === 'asc' ? (
                                          <ArrowUp className="h-3.5 w-3.5 shrink-0 text-orange-600 dark:text-orange-400" />
                                        ) : (
                                          <ArrowDown className="h-3.5 w-3.5 shrink-0 text-orange-600 dark:text-orange-400" />
                                        )
                                      ) : (
                                        <ArrowUpDown className="h-3 w-3 shrink-0 text-slate-400 dark:text-slate-500" />
                                      )}
                                    </button>
                                  </th>
                                );
                              })}
                              <th className="min-w-[64px] px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                                Aksi
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                            {rowMeta.length === 0 ? (
                              <EmptyTableRow
                                colSpan={totalColSpan}
                                onReset={folderTable.resetAll}
                              />
                            ) : (
                              rowMeta.map(({ row: { question: q, cells }, bandIdx, isGroupStart }, rIdx) => {
                                const rowNumber = startIdx + rIdx + 1;
                                const isAltBand = activeCol !== null && bandIdx % 2 === 1;
                                const rowBgClass = isAltBand
                                  ? 'bg-orange-50/70 dark:bg-slate-800/75 hover:bg-orange-100/60 dark:hover:bg-slate-800'
                                  : 'bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/60';
                                // Sticky cells must stay opaque so scrolled text never bleeds behind them
                                const stickyBgClass = isAltBand
                                  ? 'bg-orange-50 dark:bg-slate-800 group-hover:bg-orange-100 dark:group-hover:bg-slate-700'
                                  : 'bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800';
                                const groupDividerClass = isGroupStart
                                  ? 'border-t-2 border-t-orange-200 dark:border-t-orange-900/80'
                                  : '';
                                return (
                                  <tr
                                    key={q.id}
                                    className={`group align-top transition-colors ${rowBgClass} ${groupDividerClass}`}
                                  >
                                    <td
                                      className={`md:sticky md:left-0 md:z-10 w-12 min-w-[48px] border-r border-slate-200 dark:border-slate-800 px-3 py-2.5 text-center font-mono text-slate-400 dark:text-slate-500 tabular-nums ${stickyBgClass}`}
                                    >
                                      {rowNumber}
                                    </td>
                                    {allTemplateTable.columns.map((col, colIdx) => {
                                      const val = cells[colIdx];
                                      const text =
                                        val === '' || val === null || val === undefined
                                          ? ''
                                          : String(val);
                                      const isActiveGroupCol =
                                        tableGroupSort?.key === col.key;
                                      return (
                                        <td
                                          key={col.key}
                                          className={`${col.minWidthClass} border-r border-slate-100 dark:border-slate-800/80 px-3 py-2.5 ${
                                            col.align === 'center'
                                              ? 'text-center'
                                              : col.align === 'right'
                                                ? 'text-right'
                                                : 'text-left'
                                          } ${
                                            col.mono ? 'font-mono tabular-nums' : ''
                                          } ${
                                            col.wrap
                                              ? 'whitespace-pre-wrap break-words leading-relaxed'
                                              : 'whitespace-nowrap'
                                          } ${
                                            colIdx === 0
                                              ? `md:sticky md:left-12 md:z-10 border-r-slate-200 dark:border-r-slate-800 font-semibold text-slate-900 dark:text-slate-100 md:shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)] ${stickyBgClass}`
                                              : col.key === 'type'
                                                ? 'font-semibold text-orange-700 dark:text-orange-400'
                                                : isActiveGroupCol
                                                  ? 'font-semibold text-slate-900 dark:text-slate-100'
                                                  : 'text-slate-700 dark:text-slate-300'
                                          }`}
                                        >
                                          {text || (
                                            <span className="text-slate-300 dark:text-slate-600">
                                              -
                                            </span>
                                          )}
                                        </td>
                                      );
                                    })}
                                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                      <RowActionMenu
                                        ariaLabel={`Aksi pertanyaan ${stripHtmlToPlainText(q.title).slice(0, 32)}`}
                                        items={[
                                          {
                                            key: 'duplicate',
                                            label: 'Duplikasi',
                                            icon: <Copy className="h-3.5 w-3.5" />,
                                            onClick: () => openDuplicate(q),
                                          },
                                          {
                                            key: 'edit',
                                            label: 'Ubah',
                                            icon: (
                                              <Edit2 className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
                                            ),
                                            onClick: () => openEdit(q),
                                          },
                                          {
                                            key: 'delete',
                                            label: 'Hapus',
                                            icon: <Trash2 className="h-3.5 w-3.5" />,
                                            danger: true,
                                            dividerBefore: true,
                                            onClick: () =>
                                              setDeleteTarget({
                                                kind: 'question',
                                                question: q,
                                              }),
                                          },
                                        ]}
                                      />
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                    </>
                  );
                })()
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400">
                      <tr>
                        <th className="min-w-[48px] w-12 px-4 py-2.5 font-semibold text-center">
                          No
                        </th>
                        <SortableTh
                          label="Judul & Deskripsi Soal"
                          sortKey="title"
                          sort={folderSort.sort}
                          onToggle={folderSort.toggleSort}
                          className="min-w-[280px] px-4 py-2.5"
                        />
                        <SortableTh
                          label="Tipe & Level"
                          sortKey="type"
                          sort={folderSort.sort}
                          onToggle={folderSort.toggleSort}
                          className="min-w-[170px] px-4 py-2.5"
                        />
                        <SortableTh
                          label="Jabatan Target"
                          sortKey="position"
                          sort={folderSort.sort}
                          onToggle={folderSort.toggleSort}
                          className="min-w-[140px] px-4 py-2.5"
                        />
                        <th className="min-w-[68px] px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                          Aksi
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {folderTable.paginatedItems.length === 0 ? (
                        <EmptyTableRow colSpan={5} onReset={folderTable.resetAll} />
                      ) : (
                        folderTable.paginatedItems.map((q, idx) =>
                          renderQuestionRow(
                            q,
                            (folderTable.page - 1) * folderTable.pageSize + idx + 1
                          )
                        )
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              <TablePaginationFooter
                page={folderTable.page}
                pageSize={folderTable.pageSize}
                totalItems={folderTable.totalItems}
                onPageChange={folderTable.setPage}
                onPageSizeChange={folderTable.setPageSize}
              />
            </>
          )}
        </Card>
      ) : (
        /* LEVEL 1: DIREKTORI FOLDER KELOMPOK PERTANYAAN & PENCARIAN GLOBAL */
        <Card className="overflow-hidden">
          <TableToolbar
            search={globalTable.search}
            onSearchChange={globalTable.setSearch}
            searchPlaceholder="Cari soal atau kelompok di semua folder..."
            filterFields={globalFilterFields}
            appliedFilters={globalTable.appliedFilters}
            onApplyFilters={globalTable.setAppliedFilters}
            onResetFilters={globalTable.resetFilters}
            leftContent={
              hasGlobalQuery ? (
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                  <span>
                    Pencarian global:{' '}
                    <strong className="font-semibold text-slate-900 dark:text-slate-100">
                      {globalTable.totalItems}
                    </strong>{' '}
                    soal ditemukan
                  </span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={globalTable.resetAll}
                    className="font-semibold text-orange-600 dark:text-orange-400 hover:text-orange-700 dark:hover:text-orange-300 cursor-pointer whitespace-nowrap"
                  >
                    Kembali ke daftar folder
                  </button>
                </div>
              ) : (
                <span className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                  <strong className="font-semibold text-slate-900 dark:text-slate-100">
                    {folderSections.length}
                  </strong>{' '}
                  folder kelompok ·{' '}
                  <strong className="font-semibold text-slate-900 dark:text-slate-100">
                    {db.questions.length}
                  </strong>{' '}
                  total soal
                </span>
              )
            }
          />

          {!hasGlobalQuery ? (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {(() => {
                const nonVirtualCount = folderSections.filter((s) => !s.isVirtual).length;
                let nonVirtualCursor = 0;
                return folderSections.map((section) => {
                  const nonVirtualIdx = section.isVirtual ? -1 : nonVirtualCursor++;
                  return (
                    <div
                      key={section.id}
                      className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 py-3.5 bg-white dark:bg-slate-900 hover:bg-orange-50/35 dark:hover:bg-orange-950/35 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => enterFolder(section.id)}
                        className="group flex min-w-0 flex-1 items-center gap-3.5 text-left cursor-pointer"
                      >
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                            section.totalCount > 0
                              ? 'border-orange-200 dark:border-orange-800/70 bg-orange-50/70 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400 group-hover:bg-orange-100/80 dark:group-hover:bg-orange-950/50'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-400 dark:text-slate-500 group-hover:border-orange-200 dark:group-hover:border-orange-800/70 group-hover:text-orange-500 dark:group-hover:text-orange-400'
                          }`}
                        >
                          <Folder className="h-4.5 w-4.5" />
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-orange-700 dark:group-hover:text-orange-400 transition-colors truncate">
                            {section.name}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                            <span>{section.totalCount} soal</span>
                            <span aria-hidden="true"> · </span>
                            <span>
                              {section.is_leveled ? 'Berlevel' : 'Tanpa Level'}
                            </span>
                            {section.enable_sub_categories &&
                              section.sub_categories.length > 0 && (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  <span className="font-medium text-orange-700 dark:text-orange-400">
                                    {section.sub_categories.length} Sub-Kategori (
                                    {section.sub_categories.map((s) => s.code).join(', ')})
                                  </span>
                                </>
                              )}
                            {section.notes && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span>{section.notes}</span>
                              </>
                            )}
                          </p>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-2 ml-auto">
                        {!section.isVirtual && (
                          <ReorderButtons
                            canMoveUp={nonVirtualIdx > 0}
                            canMoveDown={nonVirtualIdx < nonVirtualCount - 1}
                            onMoveUp={() => moveQuestionGroup(section.id, 'up')}
                            onMoveDown={() => moveQuestionGroup(section.id, 'down')}
                          />
                        )}
                        <RowActionMenu
                          ariaLabel={`Aksi folder ${section.name}`}
                          items={[
                            {
                              key: 'open',
                              label: 'Buka Folder',
                              icon: <ChevronRight className="h-3.5 w-3.5" />,
                              onClick: () => enterFolder(section.id),
                            },
                            {
                              key: 'add',
                              label: 'Tambah Soal',
                              icon: <Plus className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                              hidden: section.isVirtual,
                              onClick: () => openCreate(section.id),
                            },
                          ]}
                        />
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          ) : (
            <div>
              {matchingFoldersInGlobalSearch.length > 0 && (
                <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-5 py-3">
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-2">
                    Kelompok Pertanyaan yang cocok ({matchingFoldersInGlobalSearch.length})
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {matchingFoldersInGlobalSearch.map((sec) => (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={() => enterFolder(sec.id)}
                        className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-orange-300 dark:hover:border-orange-700 hover:bg-orange-50 dark:hover:bg-orange-950/40 hover:text-orange-700 dark:hover:text-orange-300 cursor-pointer"
                      >
                        <Folder className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400 shrink-0" />
                        <span>{sec.name}</span>
                        <span className="text-slate-400 dark:text-slate-500 tabular-nums">
                          ({sec.totalCount} soal)
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full min-w-[990px] border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="min-w-[48px] w-12 px-4 py-2.5 font-semibold text-center">
                        No
                      </th>
                      <SortableTh
                        label="Judul & Deskripsi Soal"
                        sortKey="title"
                        sort={globalSort.sort}
                        onToggle={globalSort.toggleSort}
                        className="min-w-[280px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Kelompok"
                        sortKey="group"
                        sort={globalSort.sort}
                        onToggle={globalSort.toggleSort}
                        className="min-w-[170px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Tipe & Level"
                        sortKey="type"
                        sort={globalSort.sort}
                        onToggle={globalSort.toggleSort}
                        className="min-w-[170px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Jabatan Target"
                        sortKey="position"
                        sort={globalSort.sort}
                        onToggle={globalSort.toggleSort}
                        className="min-w-[140px] px-4 py-2.5"
                      />
                      <th className="min-w-[68px] px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {globalTable.paginatedItems.length === 0 ? (
                      <EmptyTableRow colSpan={6} onReset={globalTable.resetAll} />
                    ) : (
                      globalTable.paginatedItems.map((q, idx) =>
                        renderQuestionRow(
                          q,
                          (globalTable.page - 1) * globalTable.pageSize + idx + 1,
                          { showGroupColumn: true }
                        )
                      )
                    )}
                  </tbody>
                </table>
              </div>

              <TablePaginationFooter
                page={globalTable.page}
                pageSize={globalTable.pageSize}
                totalItems={globalTable.totalItems}
                onPageChange={globalTable.setPage}
                onPageSizeChange={globalTable.setPageSize}
              />
            </div>
          )}
        </Card>
      )}

      {/* Modal Pengaturan Kelompok Pertanyaan langsung dari dalam folder */}
      <Modal
        open={groupSettingsOpen}
        onClose={() => setGroupSettingsOpen(false)}
        title="Pengaturan Kelompok Pertanyaan"
        subtitle="Perubahan nama, catatan, leveling, dan sub-kategori akan otomatis tersinkron dengan daftar master Kelompok Pertanyaan."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSaveGroupSettings} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Nama Kelompok *
            </label>
            <input
              type="text"
              value={groupFormName}
              onChange={(e) => setGroupFormName(e.target.value)}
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
              value={groupFormNotes}
              onChange={(e) => setGroupFormNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
              required
            />
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3 space-y-1.5 text-xs">
            <label className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={groupFormIsLeveled}
                onChange={(e) => setGroupFormIsLeveled(e.target.checked)}
                className="accent-orange-600 h-4 w-4"
              />
              Gunakan Level Pertanyaan (Menengah / Menengah-Sulit / Sulit)
            </label>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 pl-6">
              Mengubah opsi ini akan otomatis menyelaraskan seluruh butir soal yang ada di kelompok ini.
            </p>
          </div>

          <SubCategoryBuilder
            enabled={groupFormEnableSubCategories}
            onEnabledChange={setGroupFormEnableSubCategories}
            subCategories={groupFormSubCategories}
            onChange={setGroupFormSubCategories}
          />

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setGroupSettingsOpen(false)}
              className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSavingGroupSettings}
              className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
            >
              {isSavingGroupSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Tambah / Duplikat / Ubah Pertanyaan */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={
          formMode === 'edit'
            ? 'Ubah Pertanyaan'
            : formMode === 'duplicate'
              ? 'Duplikat Pertanyaan'
              : 'Tambah Pertanyaan'
        }
        subtitle={
          formMode === 'duplicate'
            ? 'Sesuaikan pengaturan salinan pertanyaan terlebih dahulu sebelum menyimpan.'
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {formState && (
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Grup Pertanyaan
                </label>
                <SearchableSelect
                  ariaLabel="Grup Pertanyaan"
                  value={formState.question_group_id}
                  onChange={(nextVal) => {
                    const grp = db.question_groups.find((g) => g.id === nextVal);
                    const nextSubId =
                      grp?.enable_sub_categories && grp.sub_categories?.length
                        ? grp.sub_categories.some((sc) => sc.id === formState.sub_category_id)
                          ? formState.sub_category_id
                          : grp.sub_categories[0].id
                        : null;
                    setFormState({
                      ...formState,
                      question_group_id: nextVal,
                      sub_category_id: nextSubId,
                      is_leveled: grp?.is_leveled ?? false,
                      level: grp?.is_leveled
                        ? normalizeQuestionLevel(formState.level) || 'Menengah'
                        : undefined,
                    });
                  }}
                  options={db.question_groups.map((qg) => ({
                    value: qg.id,
                    label: qg.name,
                  }))}
                  searchPlaceholder="Cari grup pertanyaan..."
                  searchable={true}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Tipe Pertanyaan
                </label>
                <SearchableSelect
                  ariaLabel="Tipe Pertanyaan"
                  value={formState.type}
                  onChange={(val) =>
                    setFormState({
                      ...formState,
                      type: val as QuestionType,
                    })
                  }
                  options={[
                    { value: 'Pilihan Ganda', label: 'Pilihan Ganda' },
                    { value: 'Essay', label: 'Essay' },
                    { value: 'Kuesioner (4)', label: 'Kuesioner (4)' },
                    { value: 'Kuesioner (5)', label: 'Kuesioner (5)' },
                  ]}
                  searchable={false}
                />
              </div>
            </div>

            {(() => {
              const activeGroup = db.question_groups.find(
                (g) => g.id === formState.question_group_id
              );
              const groupSubs = activeGroup?.sub_categories || [];
              if (!activeGroup?.enable_sub_categories || groupSubs.length === 0) {
                return null;
              }
              return (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Sub-Kategori / Dimensi Soal
                  </label>
                  <SearchableSelect
                    ariaLabel="Sub-Kategori / Dimensi Soal"
                    value={formState.sub_category_id || ''}
                    onChange={(val) =>
                      setFormState({
                        ...formState,
                        sub_category_id: val || null,
                      })
                    }
                    options={[
                      { value: '', label: '(Tidak Masuk Dimensi / Kualitatif Terpisah)' },
                      ...groupSubs.map((sc) => ({
                        value: sc.id,
                        label: `${sc.code} — ${sc.name}`,
                      })),
                    ]}
                    searchPlaceholder="Cari sub-kategori..."
                    searchable={true}
                  />
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Menentukan kontribusi soal ini pada rata-rata dimensi &amp; profil dominan. Soal Essay/Studi Kasus dapat dibiarkan kosong bila dinilai terpisah.
                  </p>
                </div>
              );
            })()}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Judul Pertanyaan *
              </label>
              <RichTextEditor
                value={formState.title}
                onChange={(html) => setFormState({ ...formState, title: html })}
                placeholder="Tulis judul atau pokok pertanyaan..."
                minHeightClass="min-h-[68px]"
                ariaLabel="Judul Pertanyaan"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Deskripsi / Instruksi
              </label>
              <RichTextEditor
                value={formState.description}
                onChange={(html) =>
                  setFormState({ ...formState, description: html })
                }
                placeholder="Tambahkan deskripsi, poin instruksi, atau tautan panduan (opsional)..."
                minHeightClass="min-h-[108px]"
                ariaLabel="Deskripsi atau Instruksi Pertanyaan"
              />
            </div>

            {/* Leveling rule */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3 space-y-2 text-xs">
              <label className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formState.is_leveled}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      is_leveled: e.target.checked,
                      level: e.target.checked
                        ? normalizeQuestionLevel(formState.level) || 'Menengah'
                        : undefined,
                    })
                  }
                  className="accent-orange-600 h-4 w-4"
                />
                Aktifkan Level Pertanyaan (Berlaku konsisten untuk seluruh soal dalam grup ini)
              </label>

              {formState.is_leveled && (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <span className="text-slate-600 dark:text-slate-400">Pilih Level:</span>
                  {QUESTION_LEVEL_OPTIONS.map((lvl: QuestionLevel) => (
                    <label
                      key={lvl}
                      className="flex items-center gap-1.5 cursor-pointer"
                    >
                      <input
                        type="radio"
                        name="q_level"
                        checked={normalizeQuestionLevel(formState.level) === lvl}
                        onChange={() => setFormState({ ...formState, level: lvl })}
                        className="accent-orange-600"
                      />
                      <span>{lvl}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {formState.type === 'Essay' && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Mode Essay
                  </label>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() =>
                        setFormState({
                          ...formState,
                          essay_mode: 'default',
                        })
                      }
                      className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                        (formState.essay_mode || 'default') === 'default'
                          ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/40 text-orange-900 dark:text-orange-200'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <p className="font-semibold">Essay Default</p>
                      <p className="mt-0.5 text-[11px] opacity-80">
                        1 soal / instruksi dengan 1 kolom jawaban panjang.
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const existing = formState.essay_sub_questions || [];
                        setFormState({
                          ...formState,
                          essay_mode: 'case_study',
                          essay_sub_questions:
                            existing.length > 0
                              ? existing
                              : [
                                  { id: newUuid(), prompt: '' },
                                  { id: newUuid(), prompt: '' },
                                ],
                        });
                      }}
                      className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                        formState.essay_mode === 'case_study'
                          ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/40 text-orange-900 dark:text-orange-200'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <p className="font-semibold">Essay Custom (Studi Kasus)</p>
                      <p className="mt-0.5 text-[11px] opacity-80">
                        1 narasi utama dengan beberapa sub-pertanyaan di bawahnya.
                      </p>
                    </button>
                  </div>
                </div>

                {formState.essay_mode === 'case_study' && (
                  <div className="space-y-2.5 pt-1 border-t border-slate-200 dark:border-slate-800">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          Daftar Sub-Pertanyaan Studi Kasus
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Judul &amp; Deskripsi di atas menjadi narasi utama. Tiap sub-pertanyaan dinilai terpisah (0–100) lalu dirata-rata otomatis.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setFormState({
                            ...formState,
                            essay_sub_questions: [
                              ...(formState.essay_sub_questions || []),
                              { id: newUuid(), prompt: '' },
                            ],
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-orange-300 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 px-2.5 py-1.5 text-[11px] font-semibold text-orange-700 dark:text-orange-300 hover:bg-orange-100 dark:hover:bg-orange-900/50 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Tambah Sub-Pertanyaan
                      </button>
                    </div>

                    <div className="space-y-2">
                      {(formState.essay_sub_questions || []).map((sq, sIdx) => {
                        const list = formState.essay_sub_questions || [];
                        return (
                          <div
                            key={sq.id}
                            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-2.5 space-y-2"
                          >
                            <div className="flex items-start gap-2">
                              <span className="mt-2 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-200 dark:bg-slate-700 text-[11px] font-mono font-bold text-slate-700 dark:text-slate-200">
                                {sIdx + 1}
                              </span>
                              <div className="flex-1 min-w-0 space-y-1.5">
                                <textarea
                                  rows={2}
                                  value={sq.prompt}
                                  onChange={(e) => {
                                    const next = list.map((item) =>
                                      item.id === sq.id
                                        ? { ...item, prompt: e.target.value }
                                        : item
                                    );
                                    setFormState({
                                      ...formState,
                                      essay_sub_questions: next,
                                    });
                                  }}
                                  placeholder={`Tulis sub-pertanyaan #${sIdx + 1}...`}
                                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                                />
                                <input
                                  type="text"
                                  value={sq.placeholder || ''}
                                  onChange={(e) => {
                                    const next = list.map((item) =>
                                      item.id === sq.id
                                        ? { ...item, placeholder: e.target.value }
                                        : item
                                    );
                                    setFormState({
                                      ...formState,
                                      essay_sub_questions: next,
                                    });
                                  }}
                                  placeholder="Petunjuk / placeholder jawaban (opsional)..."
                                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] text-slate-600 dark:text-slate-300"
                                />
                              </div>
                              <div className="flex flex-col gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={sIdx === 0}
                                  onClick={() => {
                                    if (sIdx === 0) return;
                                    const next = [...list];
                                    const tmp = next[sIdx - 1];
                                    next[sIdx - 1] = next[sIdx];
                                    next[sIdx] = tmp;
                                    setFormState({
                                      ...formState,
                                      essay_sub_questions: next,
                                    });
                                  }}
                                  title="Geser ke atas"
                                  className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={sIdx === list.length - 1}
                                  onClick={() => {
                                    if (sIdx === list.length - 1) return;
                                    const next = [...list];
                                    const tmp = next[sIdx + 1];
                                    next[sIdx + 1] = next[sIdx];
                                    next[sIdx] = tmp;
                                    setFormState({
                                      ...formState,
                                      essay_sub_questions: next,
                                    });
                                  }}
                                  title="Geser ke bawah"
                                  className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <ArrowDown className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={list.length <= 2}
                                  onClick={() => {
                                    if (list.length <= 2) return;
                                    setFormState({
                                      ...formState,
                                      essay_sub_questions: list.filter(
                                        (item) => item.id !== sq.id
                                      ),
                                    });
                                  }}
                                  title="Hapus sub-pertanyaan"
                                  className="rounded border border-red-200 dark:border-red-900/70 bg-white dark:bg-slate-900 p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {formState.type !== 'Essay' && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Mode Sumber Jawaban
                  </label>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() =>
                        setFormState({
                          ...formState,
                          answer_source: 'master',
                        })
                      }
                      className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                        (formState.answer_source || 'master') === 'master'
                          ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/40 text-orange-900 dark:text-orange-200'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <p className="font-semibold">Dari Master Pilihan Jawaban</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Gunakan skala jawaban global yang sudah tersimpan di master.
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const existingCustom = formState.custom_options || [];
                        setFormState({
                          ...formState,
                          answer_source: 'custom',
                          custom_scoring_mode: formState.custom_scoring_mode || 'score',
                          custom_correct_score: formState.custom_correct_score ?? 100,
                          custom_options:
                            existingCustom.length > 0
                              ? existingCustom
                              : [
                                  { id: newUuid(), label: '', score: 100, is_correct: true },
                                  { id: newUuid(), label: '', score: 0, is_correct: false },
                                ],
                        });
                      }}
                      className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                        formState.answer_source === 'custom'
                          ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/40 text-orange-900 dark:text-orange-200'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <p className="font-semibold">Set Jawaban per Item (Manual)</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Tulis opsi jawaban khusus untuk soal ini (misal studi kasus A/B/C/D).
                      </p>
                    </button>
                  </div>
                </div>

                {(formState.answer_source || 'master') === 'master' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Pilihan Jawaban (Multi-Select dari Master)
                    </label>
                    <MultiSelectDropdown
                      options={db.answer_options.map((opt) => ({
                        value: opt.id,
                        label: opt.description,
                        meta: `Nilai ${opt.score}`,
                      }))}
                      selectedValues={formState.answer_option_ids}
                      onChange={(nextIds) =>
                        setFormState({
                          ...formState,
                          answer_option_ids: nextIds,
                        })
                      }
                      placeholder="Pilih satu atau lebih pilihan jawaban dari master..."
                      searchPlaceholder="Cari pilihan jawaban..."
                      emptyText="Belum ada data di Master Pilihan Jawaban."
                      ariaLabel="Pilihan Jawaban dari Master"
                    />
                  </div>
                ) : (
                  <div className="space-y-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Metode Penilaian Opsi
                        </label>
                        <SearchableSelect
                          ariaLabel="Metode Penilaian Opsi"
                          value={formState.custom_scoring_mode || 'score'}
                          onChange={(val) =>
                            setFormState({
                              ...formState,
                              custom_scoring_mode: val as CustomOptionScoringMode,
                              custom_correct_score:
                                formState.custom_correct_score ?? 100,
                            })
                          }
                          options={[
                            { value: 'score', label: 'Skor Bertingkat per Opsi' },
                            { value: 'key', label: 'Kunci Jawaban (Benar / Salah)' },
                          ]}
                          searchable={false}
                          compact={true}
                        />
                      </div>

                      {(formState.custom_scoring_mode || 'score') === 'key' && (
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            Skor Jawaban Benar
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={formState.custom_correct_score ?? 100}
                            onChange={(e) =>
                              setFormState({
                                ...formState,
                                custom_correct_score: Number(e.target.value),
                              })
                            }
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono"
                          />
                        </div>
                      )}
                    </div>

                    {(formState.custom_scoring_mode || 'score') === 'key' && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Peserta memilih 1 opsi (radio button) saat mengerjakan penilaian. Opsi yang dicentang <strong>Benar</strong> akan otomatis mendapat skor penuh (jawaban salah mendapat skor 0).
                      </p>
                    )}

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Daftar Opsi Jawaban ({formState.custom_options?.length || 0})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setFormState({
                              ...formState,
                              custom_options: [
                                ...(formState.custom_options || []),
                                {
                                  id: newUuid(),
                                  label: '',
                                  score: 0,
                                  is_correct: false,
                                },
                              ],
                            })
                          }
                          className="rounded-lg border border-orange-200 dark:border-orange-800/70 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-orange-700 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/40 cursor-pointer"
                        >
                          + Tambah Opsi
                        </button>
                      </div>

                      {(formState.custom_options || []).map((opt, idx) => (
                        <div
                          key={opt.id}
                          className="flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 text-xs"
                        >
                          <span className="w-5 text-center font-mono text-slate-400 dark:text-slate-500">
                            {idx + 1}.
                          </span>
                          <input
                            type="text"
                            value={opt.label}
                            onChange={(e) => {
                              const next = [...(formState.custom_options || [])];
                              next[idx] = { ...opt, label: e.target.value };
                              setFormState({ ...formState, custom_options: next });
                            }}
                            placeholder={`Teks opsi jawaban ${idx + 1}...`}
                            className="flex-1 min-w-[160px] rounded border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-xs"
                          />

                          {(formState.custom_scoring_mode || 'score') === 'key' ? (
                            <label className="inline-flex items-center gap-1.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer shrink-0">
                              <input
                                type="checkbox"
                                checked={Boolean(opt.is_correct)}
                                onChange={(e) => {
                                  const next = [...(formState.custom_options || [])];
                                  next[idx] = {
                                    ...opt,
                                    is_correct: e.target.checked,
                                  };
                                  setFormState({ ...formState, custom_options: next });
                                }}
                                className="accent-orange-600"
                              />
                              Benar
                            </label>
                          ) : (
                            <div className="flex items-center gap-1 shrink-0">
                              <span className="text-[11px] text-slate-500 dark:text-slate-400">Skor:</span>
                              <input
                                type="number"
                                min={0}
                                value={opt.score}
                                onChange={(e) => {
                                  const next = [...(formState.custom_options || [])];
                                  next[idx] = {
                                    ...opt,
                                    score: Number(e.target.value),
                                  };
                                  setFormState({ ...formState, custom_options: next });
                                }}
                                className="w-20 rounded border border-slate-200 dark:border-slate-800 px-2 py-1 text-xs font-mono"
                              />
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                kind: 'custom-option',
                                id: opt.id,
                                label: opt.label.trim() || `Opsi #${idx + 1}`,
                              })
                            }
                            className="rounded p-1.5 text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer shrink-0"
                            title="Hapus opsi"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Diterapkan ke Jabatan
              </label>
              <MultiSelectDropdown
                options={db.positions.map((pos) => ({
                  value: pos.id,
                  label: formatPositionLabel(pos),
                }))}
                selectedValues={formState.position_ids}
                onChange={(nextPositionIds) =>
                  setFormState({
                    ...formState,
                    position_ids: nextPositionIds,
                  })
                }
                placeholder="Pilih satu atau lebih jabatan target..."
                searchPlaceholder="Cari kode atau nama jabatan..."
                emptyText="Belum ada data jabatan di Konfigurasi."
                ariaLabel="Diterapkan ke Jabatan"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Catatan
              </label>
              <input
                type="text"
                value={formState.notes || ''}
                onChange={(e) =>
                  setFormState({ ...formState, notes: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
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
                disabled={isSavingQuestion}
                className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
              >
                {isSavingQuestion ? 'Menyimpan...' : 'Simpan Pertanyaan'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <QuestionImportModal
        open={importModalOpen && Boolean(selectedFolder && !selectedFolder.isVirtual)}
        onClose={() => setImportModalOpen(false)}
        group={
          selectedFolder && !selectedFolder.isVirtual
            ? {
                id: selectedFolder.id,
                name: selectedFolder.name,
                is_leveled: selectedFolder.is_leveled,
                enable_sub_categories: selectedFolder.enable_sub_categories,
                sub_categories: selectedFolder.sub_categories,
              }
            : null
        }
        positions={db.positions}
        answerOptions={db.answer_options}
        existingQuestionsInGroup={
          selectedFolder && !selectedFolder.isVirtual
            ? db.questions.filter((q) => q.question_group_id === selectedFolder.id)
            : []
        }
        onTemplateDownloaded={(filename) =>
          showToast(
            'Template Excel Diunduh',
            `File "${filename}" siap diisi di Excel atau Google Sheets.`
          )
        }
        onConfirmImport={handleConfirmImport}
        onConfirmBulkReplace={handleConfirmBulkReplace}
      />

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title={
          deleteTarget?.kind === 'question'
            ? 'Hapus Butir Pertanyaan?'
            : 'Hapus Opsi Jawaban Manual?'
        }
        itemName={
          deleteTarget
            ? deleteTarget.kind === 'question'
              ? stripHtmlToPlainText(deleteTarget.question.title)
              : deleteTarget.label
            : undefined
        }
        description={
          deleteTarget?.kind === 'question'
            ? 'Pertanyaan yang dihapus akan dipindahkan ke Data Terhapus (Riwayat Perubahan) dan masih dapat dipulihkan (Restore).'
            : 'Opsi jawaban ini akan dihapus dari draf soal dan tercatat ke Data Terhapus saat perubahan disimpan.'
        }
      />

      <Modal
        open={
          emptyGroupConfirmOpen &&
          Boolean(selectedFolder && !selectedFolder.isVirtual) &&
          currentUser?.role === 'SuperAdmin'
        }
        onClose={() => {
          if (!isEmptyingGroup) setEmptyGroupConfirmOpen(false);
        }}
        title="Kosongkan Semua Pertanyaan?"
        subtitle={
          selectedFolder
            ? `Kelompok: ${selectedFolder.name}`
            : ''
        }
        maxWidthClass="max-w-md"
      >
        {selectedFolder && (
          <div className="space-y-4 text-xs">
            <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/40 p-3.5 text-amber-900 dark:text-amber-200 leading-relaxed space-y-1.5">
              <p>
                Seluruh{' '}
                <strong className="tabular-nums">
                  {selectedFolder.totalCount} soal
                </strong>{' '}
                di dalam kelompok{' '}
                <strong>&ldquo;{selectedFolder.name}&rdquo;</strong> akan
                dikosongkan (termasuk soal yang sudah pernah digunakan pada
                penilaian).
              </p>
              <p>
                Semua soal yang dihapus tetap aman tersimpan di{' '}
                <strong>Riwayat Perubahan → Data Terhapus</strong> dan dapat
                dipulihkan (Restore) atau dihapus permanen oleh SuperAdmin.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800 pt-3">
              <button
                type="button"
                disabled={isEmptyingGroup}
                onClick={() => setEmptyGroupConfirmOpen(false)}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isEmptyingGroup}
                onClick={() => void handleConfirmEmptyGroup()}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer tabular-nums"
              >
                {isEmptyingGroup
                  ? 'Mengosongkan...'
                  : `Kosongkan ${selectedFolder.totalCount} Soal`}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

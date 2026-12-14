import React, { useCallback, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Copy,
  Edit2,
  Folder,
  FolderOpen,
  HelpCircle,
  Plus,
  Settings,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import { formatPositionCode, formatPositionLabel } from '../utils/formatters';
import { sanitizeRichTextHtml, stripHtmlToPlainText } from '../utils/richText';
import { RichTextEditor } from '../components/RichText';
import { MultiSelectDropdown } from '../components/MultiSelectDropdown';
import { buildTrashEntry, softDeleteMainEntity } from '../utils/trashVault';
import type {
  CustomOptionScoringMode,
  DeletedRecordEntry,
  Question,
  QuestionAnswerSource,
  QuestionLevel,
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
  totalCount: number;
  isVirtual?: boolean;
}

export const QuestionsPage: React.FC = () => {
  const { db, currentUser, mutateDb } = useApp();
  const { showToast } = useToast();

  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<'create' | 'duplicate' | 'edit'>('create');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<Question | null>(null);
  const [pendingSubTrash, setPendingSubTrash] = useState<DeletedRecordEntry[]>([]);

  const [groupSettingsOpen, setGroupSettingsOpen] = useState(false);
  const [groupFormName, setGroupFormName] = useState('');
  const [groupFormNotes, setGroupFormNotes] = useState('');
  const [groupFormIsLeveled, setGroupFormIsLeveled] = useState(false);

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
    const sections: QuestionFolderSection[] = db.question_groups.map((qg) => ({
      id: qg.id,
      name: qg.name,
      notes: qg.notes,
      is_leveled: qg.is_leveled,
      totalCount: groupCountMap.counts.get(qg.id) || 0,
    }));

    if (groupCountMap.orphanCount > 0) {
      sections.push({
        id: '__orphaned__',
        name: 'Lainnya (Tanpa Kelompok Aktif)',
        notes: 'Pertanyaan yang kelompok asalnya tidak ditemukan.',
        is_leveled: false,
        totalCount: groupCountMap.orphanCount,
        isVirtual: true,
      });
    }

    return sections;
  }, [db.question_groups, groupCountMap]);

  const selectedFolder = useMemo(
    () =>
      selectedGroupId
        ? folderSections.find((sec) => sec.id === selectedGroupId) || null
        : null,
    [folderSections, selectedGroupId]
  );

  const globalFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'question_group_id',
        label: 'Grup Pertanyaan',
        options: db.question_groups.map((qg) => ({ value: qg.id, label: qg.name })),
      },
      {
        key: 'type',
        label: 'Tipe Pertanyaan',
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
        options: [
          { value: 'Mudah', label: 'Mudah' },
          { value: 'Sedang', label: 'Sedang' },
          { value: 'Susah', label: 'Susah' },
          { value: 'NONE', label: 'Tanpa Level' },
        ],
      },
    ],
    [db.question_groups]
  );

  const folderFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'type',
        label: 'Tipe Pertanyaan',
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
        options: [
          { value: 'Mudah', label: 'Mudah' },
          { value: 'Sedang', label: 'Sedang' },
          { value: 'Susah', label: 'Susah' },
          { value: 'NONE', label: 'Tanpa Level' },
        ],
      },
    ],
    []
  );

  const matchQuestion = useCallback(
    (q: Question, searchLower: string, filters: Record<string, string>) => {
      if (
        filters.question_group_id &&
        q.question_group_id !== filters.question_group_id
      ) {
        return false;
      }
      if (filters.type && q.type !== filters.type) return false;
      if (filters.level) {
        if (filters.level === 'NONE') {
          if (q.is_leveled && q.level) return false;
        } else if (!q.is_leveled || q.level !== filters.level) {
          return false;
        }
      }
      if (!searchLower) return true;

      const groupName =
        db.question_groups.find((g) => g.id === q.question_group_id)?.name || '';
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
        posNames.toLowerCase().includes(searchLower)
      );
    },
    [db.question_groups, db.positions]
  );

  const globalTable = useTableState(db.questions, { filterFn: matchQuestion });

  const folderQuestions = useMemo(() => {
    if (!selectedFolder) return [];
    return db.questions.filter((q) =>
      selectedFolder.isVirtual
        ? !groupIdSet.has(q.question_group_id)
        : q.question_group_id === selectedFolder.id
    );
  }, [db.questions, selectedFolder, groupIdSet]);

  const folderTable = useTableState(folderQuestions, { filterFn: matchQuestion });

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
    setGroupSettingsOpen(true);
  };

  const handleSaveGroupSettings = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFolder || selectedFolder.isVirtual) return;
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

    const targetGroupId = selectedFolder.id;
    mutateDb((prev) => ({
      ...prev,
      question_groups: prev.question_groups.map((qg) =>
        qg.id === targetGroupId
          ? {
              ...qg,
              name: trimmedName,
              notes: trimmedNotes,
              is_leveled: groupFormIsLeveled,
            }
          : qg
      ),
      questions: prev.questions.map((q) =>
        q.question_group_id === targetGroupId
          ? {
              ...q,
              is_leveled: groupFormIsLeveled,
              level: groupFormIsLeveled ? q.level || 'Mudah' : undefined,
            }
          : q
      ),
    }));

    setGroupSettingsOpen(false);
    showToast(
      'Pengaturan Kelompok Disimpan',
      `"${trimmedName}" dan aturan leveling soal di dalamnya telah diperbarui.`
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
      title: '',
      description: '',
      type: 'Kuesioner (4)',
      is_leveled: targetGroup?.is_leveled ?? false,
      level: targetGroup?.is_leveled ? 'Mudah' : undefined,
      notes: '',
      answer_source: 'master',
      custom_scoring_mode: 'score',
      custom_correct_score: 100,
      custom_options: [],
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
    cloned.answer_source = cloned.answer_source || 'master';
    cloned.custom_scoring_mode = cloned.custom_scoring_mode || 'score';
    cloned.custom_correct_score = cloned.custom_correct_score ?? 100;
    cloned.custom_options = cloned.custom_options ? [...cloned.custom_options] : [];
    setFormState(cloned);
    setFormOpen(true);
  };

  const openDuplicate = (q: Question) => {
    setFormMode('duplicate');
    setEditingId(null);
    setPendingSubTrash([]);
    const cloned = structuredClone(q);
    cloned.id = newUuid();
    cloned.answer_source = cloned.answer_source || 'master';
    cloned.custom_scoring_mode = cloned.custom_scoring_mode || 'score';
    cloned.custom_correct_score = cloned.custom_correct_score ?? 100;
    cloned.custom_options = (cloned.custom_options || []).map((opt) => ({
      ...opt,
      id: newUuid(),
    }));
    cloned.answer_option_ids = [...(cloned.answer_option_ids || [])];
    cloned.position_ids = [...(cloned.position_ids || [])];
    setFormState(cloned);
    setFormOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState) return;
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

    const groupLeveled = formState.is_leveled;

    mutateDb((prev) => {
      const updatedGroups = prev.question_groups.map((qg) =>
        qg.id === formState.question_group_id
          ? { ...qg, is_leveled: groupLeveled }
          : qg
      );

      const syncedQuestion: Question = {
        ...formState,
        title: sanitizeRichTextHtml(formState.title),
        description: sanitizeRichTextHtml(formState.description),
        is_leveled: groupLeveled,
        level: groupLeveled ? formState.level || 'Mudah' : undefined,
        answer_source: answerSource,
        custom_scoring_mode: answerSource === 'custom' ? customScoringMode : undefined,
        custom_correct_score:
          answerSource === 'custom' && customScoringMode === 'key'
            ? correctScoreVal
            : undefined,
        custom_options: answerSource === 'custom' ? sanitizedCustomOptions : [],
        answer_option_ids:
          formState.type === 'Essay' || answerSource === 'custom'
            ? []
            : formState.answer_option_ids,
      };

      const baseQuestions = editingId
        ? prev.questions.map((q) => (q.id === editingId ? syncedQuestion : q))
        : [...prev.questions, syncedQuestion];

      const updatedQuestions = baseQuestions.map((q) =>
        q.question_group_id === formState.question_group_id
          ? {
              ...q,
              is_leveled: groupLeveled,
              level: groupLeveled ? q.level || 'Mudah' : undefined,
            }
          : q
      );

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
    const targetFolderId = questionGroup ? questionGroup.id : '__orphaned__';

    return (
      <tr key={q.id} className="hover:bg-slate-50/70 align-top">
        <td className="px-4 py-3 text-center font-mono text-slate-400 tabular-nums align-top">
          {rowNumber}
        </td>
        <td className="min-w-[280px] px-4 py-3 whitespace-normal break-words">
          <p className="font-semibold text-slate-900">{plainTitle}</p>
          {plainDescription && (
            <p className="mt-0.5 text-[11px] text-slate-500 leading-relaxed whitespace-normal break-words">
              {plainDescription}
            </p>
          )}
        </td>
        {options?.showGroupColumn && (
          <td className="px-4 py-3 whitespace-nowrap">
            <button
              type="button"
              onClick={() => enterFolder(targetFolderId)}
              className="inline-flex items-center gap-1.5 text-left font-medium text-slate-700 hover:text-orange-600 cursor-pointer"
              title="Buka folder kelompok ini"
            >
              <Folder className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span>{questionGroup?.name || 'Tanpa Kelompok Aktif'}</span>
            </button>
          </td>
        )}
        <td className="px-4 py-3 whitespace-nowrap">
          <p className="font-semibold text-orange-700">{q.type}</p>
          <p className="text-[11px] text-slate-500">
            {q.is_leveled && q.level ? `Level ${q.level}` : 'Tanpa Level'}
            {q.type !== 'Essay' &&
              ` · ${
                q.answer_source === 'custom'
                  ? `Manual (${q.custom_options?.length || 0} opsi)`
                  : `Master (${q.answer_option_ids.length} opsi)`
              }`}
          </p>
        </td>
        <td
          className="px-4 py-3 font-mono font-medium text-slate-700"
          title={posFullText || undefined}
        >
          {posCodesText || '-'}
        </td>
        <td className="px-4 py-3 text-right whitespace-nowrap">
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => openDuplicate(q)}
              title="Duplikat pertanyaan (atur sebelum simpan)"
              aria-label="Duplikat pertanyaan"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5 text-slate-500" />
              Duplikat
            </button>
            <button
              type="button"
              onClick={() => openEdit(q)}
              title="Ubah pertanyaan"
              aria-label="Ubah pertanyaan"
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <Edit2 className="h-3.5 w-3.5 text-orange-600" />
            </button>
            <button
              type="button"
              onClick={() =>
                setDeleteTarget({
                  kind: 'question',
                  question: q,
                })
              }
              title="Hapus pertanyaan"
              aria-label="Hapus pertanyaan"
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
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
            className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Pertanyaan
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
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-slate-50/70 px-5 py-4">
            <div className="flex min-w-0 flex-1 items-start sm:items-center gap-3.5">
              <button
                type="button"
                onClick={exitFolder}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Kembali
              </button>

              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-orange-200 bg-orange-50 text-orange-600">
                <FolderOpen className="h-5 w-5" />
              </div>

              <div className="min-w-0 flex-1">
                <nav
                  aria-label="Breadcrumb folder pertanyaan"
                  className="flex items-center gap-1.5 text-[11px] text-slate-500"
                >
                  <button
                    type="button"
                    onClick={exitFolder}
                    className="hover:text-orange-600 cursor-pointer whitespace-nowrap"
                  >
                    Semua Kelompok
                  </button>
                  <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" />
                  <span className="truncate font-medium text-slate-700">
                    {selectedFolder.name}
                  </span>
                </nav>
                <h2 className="mt-0.5 text-base font-bold text-slate-900 truncate">
                  {selectedFolder.name}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 truncate tabular-nums">
                  <span>{selectedFolder.totalCount} total soal</span>
                  <span aria-hidden="true"> · </span>
                  <span>
                    {selectedFolder.is_leveled ? 'Berlevel' : 'Tanpa Level'}
                  </span>
                  {selectedFolder.notes && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span>{selectedFolder.notes}</span>
                    </>
                  )}
                </p>
              </div>
            </div>

            {!selectedFolder.isVirtual && (
              <div className="flex shrink-0 items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={openGroupSettings}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:border-orange-200 hover:bg-orange-50 hover:text-orange-700 cursor-pointer whitespace-nowrap"
                >
                  <Settings className="h-3.5 w-3.5 text-slate-500" />
                  Pengaturan Kelompok
                </button>
              </div>
            )}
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
              <span className="text-xs text-slate-600 tabular-nums">
                Menampilkan{' '}
                <strong className="font-semibold text-slate-900">
                  {folderTable.totalItems}
                </strong>{' '}
                dari{' '}
                <strong className="font-semibold text-slate-900">
                  {selectedFolder.totalCount}
                </strong>{' '}
                soal di kelompok ini
              </span>
            }
          />

          {selectedFolder.totalCount === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-slate-500">
              <p className="font-medium text-slate-700">
                Belum ada pertanyaan di kelompok &ldquo;{selectedFolder.name}&rdquo;.
              </p>
              <p className="mt-1 text-slate-500">
                Tambahkan butir pertanyaan baru atau sesuaikan aturan leveling lewat Pengaturan Kelompok.
              </p>
              {!selectedFolder.isVirtual && (
                <button
                  type="button"
                  onClick={() => openCreate(selectedFolder.id)}
                  className="mt-3.5 inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Pertanyaan Pertama
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/90 text-slate-600">
                    <tr>
                      <th className="min-w-[48px] w-12 px-4 py-2.5 font-semibold text-center">
                        No
                      </th>
                      <th className="min-w-[280px] px-4 py-2.5 font-semibold">
                        Judul &amp; Deskripsi Soal
                      </th>
                      <th className="min-w-[170px] px-4 py-2.5 font-semibold whitespace-nowrap">
                        Tipe &amp; Level
                      </th>
                      <th className="min-w-[140px] px-4 py-2.5 font-semibold">
                        Jabatan Target
                      </th>
                      <th className="min-w-[160px] px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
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
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums">
                  <span>
                    Pencarian global:{' '}
                    <strong className="font-semibold text-slate-900">
                      {globalTable.totalItems}
                    </strong>{' '}
                    soal ditemukan
                  </span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={globalTable.resetAll}
                    className="font-semibold text-orange-600 hover:text-orange-700 cursor-pointer whitespace-nowrap"
                  >
                    Kembali ke daftar folder
                  </button>
                </div>
              ) : (
                <span className="text-xs text-slate-600 tabular-nums">
                  <strong className="font-semibold text-slate-900">
                    {folderSections.length}
                  </strong>{' '}
                  folder kelompok ·{' '}
                  <strong className="font-semibold text-slate-900">
                    {db.questions.length}
                  </strong>{' '}
                  total soal
                </span>
              )
            }
          />

          {!hasGlobalQuery ? (
            <div className="divide-y divide-slate-200">
              {folderSections.map((section) => (
                <div
                  key={section.id}
                  className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 py-3.5 bg-white hover:bg-orange-50/35 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => enterFolder(section.id)}
                    className="group flex min-w-0 flex-1 items-center gap-3.5 text-left cursor-pointer"
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                        section.totalCount > 0
                          ? 'border-orange-200 bg-orange-50/70 text-orange-600 group-hover:bg-orange-100/80'
                          : 'border-slate-200 bg-slate-50 text-slate-400 group-hover:border-orange-200 group-hover:text-orange-500'
                      }`}
                    >
                      <Folder className="h-4.5 w-4.5" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 group-hover:text-orange-700 transition-colors truncate">
                        {section.name}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 truncate tabular-nums">
                        <span>{section.totalCount} soal</span>
                        <span aria-hidden="true"> · </span>
                        <span>
                          {section.is_leveled ? 'Berlevel' : 'Tanpa Level'}
                        </span>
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
                      <button
                        type="button"
                        onClick={() => openCreate(section.id)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:border-orange-200 hover:bg-orange-50 hover:text-orange-700 cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="h-3.5 w-3.5 text-orange-600" />
                        Tambah
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => enterFolder(section.id)}
                      aria-label={`Buka kelompok ${section.name}`}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-600 hover:border-orange-200 hover:bg-orange-50 hover:text-orange-700 cursor-pointer whitespace-nowrap"
                    >
                      <span>Buka</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div>
              {matchingFoldersInGlobalSearch.length > 0 && (
                <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-3">
                  <p className="text-[11px] font-semibold text-slate-600 mb-2">
                    Kelompok Pertanyaan yang cocok ({matchingFoldersInGlobalSearch.length})
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {matchingFoldersInGlobalSearch.map((sec) => (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={() => enterFolder(sec.id)}
                        className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700 cursor-pointer"
                      >
                        <Folder className="h-3.5 w-3.5 text-orange-600 shrink-0" />
                        <span>{sec.name}</span>
                        <span className="text-slate-400 tabular-nums">
                          ({sec.totalCount} soal)
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full min-w-[990px] border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/90 text-slate-600">
                    <tr>
                      <th className="min-w-[48px] w-12 px-4 py-2.5 font-semibold text-center">
                        No
                      </th>
                      <th className="min-w-[280px] px-4 py-2.5 font-semibold">
                        Judul &amp; Deskripsi Soal
                      </th>
                      <th className="min-w-[170px] px-4 py-2.5 font-semibold">
                        Kelompok
                      </th>
                      <th className="min-w-[170px] px-4 py-2.5 font-semibold whitespace-nowrap">
                        Tipe &amp; Level
                      </th>
                      <th className="min-w-[140px] px-4 py-2.5 font-semibold">
                        Jabatan Target
                      </th>
                      <th className="min-w-[160px] px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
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
        subtitle="Perubahan nama, catatan, dan aturan leveling akan otomatis tersinkron dengan daftar master Kelompok Pertanyaan."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveGroupSettings} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nama Kelompok *
            </label>
            <input
              type="text"
              value={groupFormName}
              onChange={(e) => setGroupFormName(e.target.value)}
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
              value={groupFormNotes}
              onChange={(e) => setGroupFormNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              required
            />
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5 text-xs">
            <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={groupFormIsLeveled}
                onChange={(e) => setGroupFormIsLeveled(e.target.checked)}
                className="accent-orange-600 h-4 w-4"
              />
              Gunakan Level Pertanyaan (Mudah / Sedang / Susah)
            </label>
            <p className="text-[11px] text-slate-500 pl-6">
              Mengubah opsi ini akan otomatis menyelaraskan seluruh butir soal yang ada di kelompok ini.
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setGroupSettingsOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
            >
              Simpan Pengaturan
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
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Grup Pertanyaan
                </label>
                <select
                  value={formState.question_group_id}
                  onChange={(e) => {
                    const grp = db.question_groups.find(
                      (g) => g.id === e.target.value
                    );
                    setFormState({
                      ...formState,
                      question_group_id: e.target.value,
                      is_leveled: grp?.is_leveled ?? false,
                    });
                  }}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  {db.question_groups.map((qg) => (
                    <option key={qg.id} value={qg.id}>
                      {qg.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tipe Pertanyaan
                </label>
                <select
                  value={formState.type}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      type: e.target.value as QuestionType,
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="Pilihan Ganda">Pilihan Ganda</option>
                  <option value="Essay">Essay</option>
                  <option value="Kuesioner (4)">Kuesioner (4)</option>
                  <option value="Kuesioner (5)">Kuesioner (5)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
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
              <label className="block text-xs font-semibold text-slate-700 mb-1">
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
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs">
              <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formState.is_leveled}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      is_leveled: e.target.checked,
                      level: e.target.checked ? formState.level || 'Mudah' : undefined,
                    })
                  }
                  className="accent-orange-600 h-4 w-4"
                />
                Aktifkan Level Pertanyaan (Berlaku konsisten untuk seluruh soal dalam grup ini)
              </label>

              {formState.is_leveled && (
                <div className="flex items-center gap-3 pt-1">
                  <span className="text-slate-600">Pilih Level:</span>
                  {(['Mudah', 'Sedang', 'Susah'] as QuestionLevel[]).map((lvl) => (
                    <label
                      key={lvl}
                      className="flex items-center gap-1.5 cursor-pointer"
                    >
                      <input
                        type="radio"
                        name="q_level"
                        checked={formState.level === lvl}
                        onChange={() => setFormState({ ...formState, level: lvl })}
                        className="accent-orange-600"
                      />
                      <span>{lvl}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {formState.type !== 'Essay' && (
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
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
                          ? 'border-orange-500 bg-orange-50 text-orange-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <p className="font-semibold">Dari Master Pilihan Jawaban</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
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
                          ? 'border-orange-500 bg-orange-50 text-orange-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <p className="font-semibold">Set Jawaban per Item (Manual)</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Tulis opsi jawaban khusus untuk soal ini (misal studi kasus A/B/C/D).
                      </p>
                    </button>
                  </div>
                </div>

                {(formState.answer_source || 'master') === 'master' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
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
                  <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Metode Penilaian Opsi
                        </label>
                        <select
                          value={formState.custom_scoring_mode || 'score'}
                          onChange={(e) =>
                            setFormState({
                              ...formState,
                              custom_scoring_mode: e.target
                                .value as CustomOptionScoringMode,
                              custom_correct_score:
                                formState.custom_correct_score ?? 100,
                            })
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="score">Skor Bertingkat per Opsi</option>
                          <option value="key">Kunci Jawaban (Benar / Salah)</option>
                        </select>
                      </div>

                      {(formState.custom_scoring_mode || 'score') === 'key' && (
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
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
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono"
                          />
                        </div>
                      )}
                    </div>

                    {(formState.custom_scoring_mode || 'score') === 'key' && (
                      <p className="text-[11px] text-slate-500">
                        Peserta memilih 1 opsi (radio button) saat mengerjakan penilaian. Opsi yang dicentang <strong>Benar</strong> akan otomatis mendapat skor penuh (jawaban salah mendapat skor 0).
                      </p>
                    )}

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700">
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
                          className="rounded-lg border border-orange-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-orange-700 hover:bg-orange-50 cursor-pointer"
                        >
                          + Tambah Opsi
                        </button>
                      </div>

                      {(formState.custom_options || []).map((opt, idx) => (
                        <div
                          key={opt.id}
                          className="flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-2 text-xs"
                        >
                          <span className="w-5 text-center font-mono text-slate-400">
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
                            className="flex-1 min-w-[160px] rounded border border-slate-200 px-2.5 py-1.5 text-xs"
                          />

                          {(formState.custom_scoring_mode || 'score') === 'key' ? (
                            <label className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer shrink-0">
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
                              <span className="text-[11px] text-slate-500">Skor:</span>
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
                                className="w-20 rounded border border-slate-200 px-2 py-1 text-xs font-mono"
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
                            className="rounded p-1.5 text-red-500 hover:bg-red-50 cursor-pointer shrink-0"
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
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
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
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Catatan
              </label>
              <input
                type="text"
                value={formState.notes || ''}
                onChange={(e) =>
                  setFormState({ ...formState, notes: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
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
                Simpan Pertanyaan
              </button>
            </div>
          </form>
        )}
      </Modal>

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
    </div>
  );
};

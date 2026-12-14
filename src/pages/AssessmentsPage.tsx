import React, { useCallback, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronRight,
  ClipboardCheck,
  Copy,
  Edit2,
  Folder,
  FolderOpen,
  Plus,
  Settings,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  formatPositionLabel,
  formatStoreLabel,
  getEmploymentStatusOptions,
} from '../utils/formatters';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import { stripHtmlToPlainText } from '../utils/richText';
import { buildTrashEntry, softDeleteMainEntity } from '../utils/trashVault';
import type {
  Assessment,
  AssessmentSchedulingMode,
  DeletedRecordEntry,
  EmploymentStatus,
} from '../types';
import {
  MultiSelectDropdown,
  type MultiSelectOption,
} from '../components/MultiSelectDropdown';
import {
  Card,
  ConfirmDeleteModal,
  EmptyState,
  Modal,
  PageHeader,
  SemanticStatusText,
} from '../components/UIPrimitives';
import {
  EmptyTableRow,
  TablePaginationFooter,
  TableToolbar,
  useTableState,
  type TableFilterField,
} from '../components/TableControls';

interface AssessmentFolderSection {
  id: string;
  name: string;
  notes: string;
  totalCount: number;
  activeCount: number;
  isVirtual?: boolean;
}

export const AssessmentsPage: React.FC = () => {
  const { db, currentUser, mutateDb } = useApp();
  const { showToast } = useToast();

  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<Assessment | null>(null);
  const [stageDraft, setStageDraft] = useState('');
  const [pendingSubTrash, setPendingSubTrash] = useState<DeletedRecordEntry[]>([]);

  const [groupSettingsOpen, setGroupSettingsOpen] = useState(false);
  const [groupFormName, setGroupFormName] = useState('');
  const [groupFormNotes, setGroupFormNotes] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'assessment'; item: Assessment }
    | { kind: 'stage'; index: number; label: string }
    | { kind: 'block'; id: string; label: string }
    | { kind: 'rule'; id: string; label: string }
    | null
  >(null);

  const groupIdSet = useMemo(
    () => new Set(db.assessment_groups.map((g) => g.id)),
    [db.assessment_groups]
  );

  const groupCountMap = useMemo(() => {
    const totals = new Map<string, number>();
    const actives = new Map<string, number>();
    let orphanTotal = 0;
    let orphanActive = 0;

    for (const asm of db.assessments) {
      if (groupIdSet.has(asm.assessment_group_id)) {
        totals.set(
          asm.assessment_group_id,
          (totals.get(asm.assessment_group_id) || 0) + 1
        );
        if (asm.is_active) {
          actives.set(
            asm.assessment_group_id,
            (actives.get(asm.assessment_group_id) || 0) + 1
          );
        }
      } else {
        orphanTotal += 1;
        if (asm.is_active) orphanActive += 1;
      }
    }

    return { totals, actives, orphanTotal, orphanActive };
  }, [db.assessments, groupIdSet]);

  const folderSections = useMemo<AssessmentFolderSection[]>(() => {
    const sections: AssessmentFolderSection[] = db.assessment_groups.map((ag) => ({
      id: ag.id,
      name: ag.name,
      notes: ag.notes,
      totalCount: groupCountMap.totals.get(ag.id) || 0,
      activeCount: groupCountMap.actives.get(ag.id) || 0,
    }));

    if (groupCountMap.orphanTotal > 0) {
      sections.push({
        id: '__orphaned__',
        name: 'Lainnya (Tanpa Kelompok Aktif)',
        notes: 'Instrumen penilaian yang kelompok asalnya tidak ditemukan.',
        totalCount: groupCountMap.orphanTotal,
        activeCount: groupCountMap.orphanActive,
        isVirtual: true,
      });
    }

    return sections;
  }, [db.assessment_groups, groupCountMap]);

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
        key: 'assessment_group_id',
        label: 'Kelompok Penilaian',
        options: db.assessment_groups.map((ag) => ({ value: ag.id, label: ag.name })),
      },
      {
        key: 'scheduling_mode',
        label: 'Tipe / Mode',
        options: [
          {
            value: 'Penilai Random sesuai Komposisi',
            label: 'Penilai Random sesuai Komposisi',
          },
          {
            value: 'Penilai Massal per Penempatan',
            label: 'Penilai Massal per Penempatan',
          },
          { value: 'Penilai Spesifik', label: 'Penilai Spesifik' },
          { value: 'Self Asesment', label: 'Self Asesment' },
        ],
      },
      {
        key: 'status',
        label: 'Status',
        options: [
          { value: 'active', label: 'Aktif' },
          { value: 'inactive', label: 'Draf / Non-Aktif' },
        ],
      },
    ],
    [db.assessment_groups]
  );

  const folderFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'scheduling_mode',
        label: 'Tipe / Mode',
        options: [
          {
            value: 'Penilai Random sesuai Komposisi',
            label: 'Penilai Random sesuai Komposisi',
          },
          {
            value: 'Penilai Massal per Penempatan',
            label: 'Penilai Massal per Penempatan',
          },
          { value: 'Penilai Spesifik', label: 'Penilai Spesifik' },
          { value: 'Self Asesment', label: 'Self Asesment' },
        ],
      },
      {
        key: 'status',
        label: 'Status',
        options: [
          { value: 'active', label: 'Aktif' },
          { value: 'inactive', label: 'Draf / Non-Aktif' },
        ],
      },
    ],
    []
  );

  const matchAssessment = useCallback(
    (asm: Assessment, searchLower: string, filters: Record<string, string>) => {
      if (
        filters.assessment_group_id &&
        asm.assessment_group_id !== filters.assessment_group_id
      ) {
        return false;
      }
      if (filters.scheduling_mode && asm.scheduling_mode !== filters.scheduling_mode) {
        return false;
      }
      if (filters.status === 'active' && !asm.is_active) return false;
      if (filters.status === 'inactive' && asm.is_active) return false;
      if (!searchLower) return true;

      const agName =
        db.assessment_groups.find((g) => g.id === asm.assessment_group_id)?.name || '';
      return (
        asm.name.toLowerCase().includes(searchLower) ||
        asm.initial.toLowerCase().includes(searchLower) ||
        (asm.description || '').toLowerCase().includes(searchLower) ||
        agName.toLowerCase().includes(searchLower) ||
        asm.scheduling_mode.toLowerCase().includes(searchLower)
      );
    },
    [db.assessment_groups]
  );

  const positionOptions = useMemo<MultiSelectOption[]>(
    () =>
      db.positions.map((p) => ({
        value: p.id,
        label: formatPositionLabel(p),
      })),
    [db.positions]
  );

  const storeLocationOptions = useMemo<MultiSelectOption[]>(
    () => [
      { value: 'ALL', label: 'Semua Toko', meta: 'Seluruh cabang' },
      ...db.stores.map((s) => ({
        value: s.id,
        label: formatStoreLabel(s),
      })),
    ],
    [db.stores]
  );

  const globalTable = useTableState(db.assessments, { filterFn: matchAssessment });

  const folderAssessments = useMemo(() => {
    if (!selectedFolder) return [];
    return db.assessments.filter((asm) =>
      selectedFolder.isVirtual
        ? !groupIdSet.has(asm.assessment_group_id)
        : asm.assessment_group_id === selectedFolder.id
    );
  }, [db.assessments, selectedFolder, groupIdSet]);

  const folderTable = useTableState(folderAssessments, { filterFn: matchAssessment });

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
      assessment_groups: prev.assessment_groups.map((ag) =>
        ag.id === targetGroupId
          ? {
              ...ag,
              name: trimmedName,
              notes: trimmedNotes,
            }
          : ag
      ),
    }));

    setGroupSettingsOpen(false);
    showToast(
      'Pengaturan Kelompok Disimpan',
      `"${trimmedName}" telah diperbarui dan tersinkron ke Kelompok Penilaian.`
    );
  };

  const openCreate = (presetGroupId?: string) => {
    const resolvedPreset =
      presetGroupId && presetGroupId !== '__orphaned__' ? presetGroupId : undefined;
    const firstAg =
      (resolvedPreset
        ? db.assessment_groups.find((g) => g.id === resolvedPreset)?.id
        : undefined) ||
      db.assessment_groups[0]?.id ||
      '';
    const firstQg = db.question_groups[0]?.id || '';
    const firstPos = db.positions[0]?.id || '';
    setEditingId(null);
    setFormState({
      id: newUuid(),
      assessment_group_id: firstAg,
      initial: '',
      name: '',
      description: '',
      scheduling_mode: 'Penilai Random sesuai Komposisi',
      assessor_quota: 2,
      is_active: true,
      allow_manual_add: false,
      allow_cross_placement_assessor: false,
      question_blocks: [
        {
          id: newUuid(),
          question_group_id: firstQg,
          position_ids: firstPos ? [firstPos] : [],
          position_id: firstPos,
          question_count: 2,
          is_random: true,
          selected_question_ids: [],
          easy_count: 0,
          medium_count: 0,
          hard_count: 0,
        },
      ],
      assessor_rules: [],
      stage_options: [],
      randomize_question_order: false,
    });
    setStageDraft('');
    setPendingSubTrash([]);
    setFormOpen(true);
  };

  const openEdit = (asm: Assessment) => {
    setEditingId(asm.id);
    setPendingSubTrash([]);
    const cloned = structuredClone(asm);
    cloned.stage_options = cloned.stage_options ? [...cloned.stage_options] : [];
    cloned.randomize_question_order = Boolean(cloned.randomize_question_order);
    cloned.question_blocks = cloned.question_blocks.map((b) => {
      const posIds =
        b.position_ids && b.position_ids.length > 0
          ? [...b.position_ids]
          : b.position_id
            ? [b.position_id]
            : [];
      return {
        ...b,
        position_ids: posIds,
        position_id: posIds[0] || '',
      };
    });
    cloned.assessor_rules = cloned.assessor_rules.map((r) => {
      const storeIds =
        r.assessor_store_ids && r.assessor_store_ids.length > 0
          ? [...r.assessor_store_ids]
          : r.assessor_store_id
            ? [r.assessor_store_id]
            : ['ALL'];
      const posIds =
        r.assessor_position_ids && r.assessor_position_ids.length > 0
          ? [...r.assessor_position_ids]
          : r.assessor_position_id === 'ALL'
            ? db.positions.map((p) => p.id)
            : r.assessor_position_id
              ? [r.assessor_position_id]
              : [];
      return {
        ...r,
        assessor_store_ids: storeIds,
        assessor_position_ids: posIds,
        target_position_ids: [...(r.target_position_ids || [])],
        assessor_store_id: storeIds.includes('ALL') ? 'ALL' : storeIds[0] || 'ALL',
        assessor_position_id: posIds.length === 1 ? posIds[0] : 'ALL',
      };
    });
    setFormState(cloned);
    setStageDraft('');
    setFormOpen(true);
  };

  // Duplikasi (Clone) feature -> creates inactive draft copy
  const handleDuplicate = (asm: Assessment) => {
    const cloned: Assessment = {
      ...structuredClone(asm),
      id: newUuid(),
      initial: `${asm.initial}-COPY`,
      name: `${asm.name} (Salinan Draf)`,
      is_active: false,
    };
    mutateDb((prev) => ({
      ...prev,
      assessments: [cloned, ...prev.assessments],
    }));
    showToast(
      'Penilaian Diduplikasi',
      `Salinan draf "${cloned.name}" dibuat dalam status Non-Aktif untuk disesuaikan.`
    );
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState) return;

    if (!formState.name.trim() || !formState.initial.trim()) {
      showToast('Validasi', 'Inisial dan Nama Penilaian wajib diisi.', 'error');
      return;
    }

    // Validate Question Blocks
    for (const block of formState.question_blocks) {
      const qg = db.question_groups.find((g) => g.id === block.question_group_id);
      if (!block.position_ids || block.position_ids.length === 0) {
        showToast(
          'Validasi Jabatan Blok Soal',
          `Pilih minimal 1 Jabatan Target untuk blok "${qg?.name || 'Kelompok Pertanyaan'}".`,
          'error'
        );
        return;
      }
      if (!block.is_random) {
        if (block.selected_question_ids.length !== block.question_count) {
          showToast(
            'Validasi Soal Manual',
            `Mode Tidak Random wajib memilih tepat ${block.question_count} butir soal untuk blok "${qg?.name}".`,
            'error'
          );
          return;
        }
      } else if (qg?.is_leveled) {
        const sumLevel = block.easy_count + block.medium_count + block.hard_count;
        if (sumLevel !== block.question_count) {
          showToast(
            'Validasi Distribusi Level',
            `Total Mudah + Sedang + Susah (${sumLevel}) harus sama dengan Jumlah Soal Ditampilkan (${block.question_count}) untuk "${qg.name}".`,
            'error'
          );
          return;
        }
      }
    }

    if (formState.scheduling_mode === 'Penilai Random sesuai Komposisi') {
      for (let i = 0; i < formState.assessor_rules.length; i++) {
        const r = formState.assessor_rules[i];
        if (!r.assessor_employment_status.trim()) {
          showToast(
            'Aturan Penilai Belum Lengkap',
            `Tipe Karyawan Penilai pada Aturan #${i + 1} wajib dipilih.`,
            'error'
          );
          return;
        }
        if (!r.assessor_store_ids || r.assessor_store_ids.length === 0) {
          showToast(
            'Aturan Penilai Belum Lengkap',
            `Lokasi Penilai pada Aturan #${i + 1} wajib dipilih minimal 1 toko atau Semua Toko.`,
            'error'
          );
          return;
        }
        if (!r.assessor_position_ids || r.assessor_position_ids.length === 0) {
          showToast(
            'Aturan Penilai Belum Lengkap',
            `Jabatan Penilai pada Aturan #${i + 1} wajib dipilih minimal 1 jabatan.`,
            'error'
          );
          return;
        }
        if (!r.target_position_ids || r.target_position_ids.length === 0 || !r.target_position_ids[0]) {
          showToast(
            'Aturan Penilai Belum Lengkap',
            `Menilai Jabatan (Posisi yang Dinilai) pada Aturan #${i + 1} wajib dipilih (1 posisi).`,
            'error'
          );
          return;
        }
      }
    }

    const syncedQuestionBlocks = formState.question_blocks.map((b) => ({
      ...b,
      position_ids: b.position_ids || [],
      position_id: b.position_ids?.[0] || '',
    }));

    const syncedAssessorRules = formState.assessor_rules.map((r) => {
      const storeIds =
        r.assessor_store_ids && r.assessor_store_ids.length > 0
          ? r.assessor_store_ids
          : ['ALL'];
      const posIds = r.assessor_position_ids || [];
      const singleTargetPosId = r.target_position_ids?.[0] || '';
      return {
        ...r,
        assessor_store_ids: storeIds,
        assessor_position_ids: posIds,
        target_position_ids: singleTargetPosId ? [singleTargetPosId] : [],
        assessor_store_id: storeIds.includes('ALL') ? 'ALL' : storeIds[0] || 'ALL',
        assessor_position_id: posIds.length === 1 ? posIds[0] : 'ALL',
      };
    });

    const normalizedFormState: Assessment =
      formState.scheduling_mode === 'Self Asesment'
        ? {
            ...formState,
            question_blocks: syncedQuestionBlocks,
            assessor_quota: 1,
            allow_cross_placement_assessor: false,
            assessor_rules: [],
          }
        : {
            ...formState,
            question_blocks: syncedQuestionBlocks,
            assessor_rules: syncedAssessorRules,
          };

    mutateDb((prev) => {
      if (editingId) {
        return {
          ...prev,
          assessments: prev.assessments.map((a) =>
            a.id === editingId ? normalizedFormState : a
          ),
          deleted_records:
            pendingSubTrash.length > 0
              ? [...pendingSubTrash, ...(prev.deleted_records || [])]
              : prev.deleted_records || [],
        };
      }
      return {
        ...prev,
        assessments: [normalizedFormState, ...prev.assessments],
      };
    });

    if (
      selectedGroupId !== null &&
      normalizedFormState.assessment_group_id !== selectedGroupId
    ) {
      enterFolder(normalizedFormState.assessment_group_id);
    }

    setPendingSubTrash([]);
    setFormOpen(false);
    showToast(
      editingId ? 'Penilaian Diperbarui' : 'Penilaian Dibuat',
      `Instrumen "${normalizedFormState.name}" berhasil disimpan.`
    );
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;

    if (deleteTarget.kind === 'assessment') {
      const targetId = deleteTarget.item.id;
      const targetName = deleteTarget.item.name;
      mutateDb((prev) => softDeleteMainEntity(prev, 'assessment', targetId, currentUser));
      showToast(
        'Dipindahkan ke Data Terhapus',
        `Instrumen "${targetName}" dipindah ke Data Terhapus (Riwayat Perubahan).`,
        'info'
      );
    } else if (deleteTarget.kind === 'stage' && formState) {
      const stageVal = (formState.stage_options || [])[deleteTarget.index];
      if (editingId && stageVal) {
        const savedAsm = db.assessments.find((a) => a.id === editingId);
        if (savedAsm && (savedAsm.stage_options || []).includes(stageVal)) {
          const entry = buildTrashEntry(currentUser, {
            entity_type: 'assessment_stage_option',
            record_scope: 'sub_item',
            entity_key: `${savedAsm.id}::stage::${stageVal}`,
            module_name: 'Penilaian · Tahap Penilaian',
            item_label: stageVal,
            parent_ref: savedAsm.id,
            parent_label: `${savedAsm.name} (${savedAsm.initial})`,
            payload: { value: stageVal },
          });
          setPendingSubTrash((prev) => [entry, ...prev]);
        }
      }
      setFormState({
        ...formState,
        stage_options: (formState.stage_options || []).filter(
          (_, i) => i !== deleteTarget.index
        ),
      });
    } else if (deleteTarget.kind === 'block' && formState) {
      if (editingId) {
        const savedAsm = db.assessments.find((a) => a.id === editingId);
        const savedBlock = savedAsm?.question_blocks.find(
          (b) => b.id === deleteTarget.id
        );
        if (savedAsm && savedBlock) {
          const entry = buildTrashEntry(currentUser, {
            entity_type: 'assessment_question_block',
            record_scope: 'sub_item',
            entity_key: savedBlock.id,
            module_name: 'Penilaian · Blok Soal',
            item_label: deleteTarget.label,
            parent_ref: savedAsm.id,
            parent_label: `${savedAsm.name} (${savedAsm.initial})`,
            related_summary: `${savedBlock.question_count} soal · ${
              savedBlock.is_random ? 'Random' : 'Manual'
            }`,
            payload: { record: savedBlock },
          });
          setPendingSubTrash((prev) => [entry, ...prev]);
        }
      }
      setFormState({
        ...formState,
        question_blocks: formState.question_blocks.filter(
          (b) => b.id !== deleteTarget.id
        ),
      });
    } else if (deleteTarget.kind === 'rule' && formState) {
      if (editingId) {
        const savedAsm = db.assessments.find((a) => a.id === editingId);
        const savedRule = savedAsm?.assessor_rules.find(
          (r) => r.id === deleteTarget.id
        );
        if (savedAsm && savedRule) {
          const entry = buildTrashEntry(currentUser, {
            entity_type: 'assessment_assessor_rule',
            record_scope: 'sub_item',
            entity_key: savedRule.id,
            module_name: 'Penilaian · Aturan Penilai',
            item_label: deleteTarget.label,
            parent_ref: savedAsm.id,
            parent_label: `${savedAsm.name} (${savedAsm.initial})`,
            related_summary: `${savedRule.assessor_position_ids?.length || 1} posisi penilai`,
            payload: { record: savedRule },
          });
          setPendingSubTrash((prev) => [entry, ...prev]);
        }
      }
      setFormState({
        ...formState,
        assessor_rules: formState.assessor_rules.filter(
          (r) => r.id !== deleteTarget.id
        ),
      });
    }

    setDeleteTarget(null);
  };

  const renderAssessmentRow = (
    asm: Assessment,
    rowNumber: number,
    options?: { showGroupColumn?: boolean }
  ) => {
    const ag = db.assessment_groups.find((g) => g.id === asm.assessment_group_id);
    const targetFolderId = ag ? ag.id : '__orphaned__';

    return (
      <tr key={asm.id} className="hover:bg-slate-50/70 align-top">
        <td className="px-4 py-3 text-center font-mono text-slate-400 tabular-nums align-top">
          {rowNumber}
        </td>
        <td className="min-w-[240px] px-4 py-3 whitespace-normal break-words">
          <p className="font-semibold text-slate-900">{asm.name}</p>
          <p className="text-[11px] font-mono text-slate-500">
            {asm.initial} · {asm.question_blocks.length} blok soal
            {(asm.stage_options?.length || 0) > 0
              ? ` · ${asm.stage_options!.length} tahap`
              : ''}
          </p>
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
              <span>{ag?.name || 'Tanpa Kelompok Aktif'}</span>
            </button>
          </td>
        )}
        <td className="px-4 py-3 text-slate-700">{asm.scheduling_mode}</td>
        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900">
          {asm.assessor_quota}
        </td>
        <td className="px-4 py-3">
          <SemanticStatusText
            tone={asm.is_active ? 'success' : 'neutral'}
            label={asm.is_active ? 'Aktif' : 'Draf / Non-Aktif'}
          />
          <p className="mt-0.5 text-[11px] text-slate-500">
            {asm.allow_manual_add ? 'Tambah Manual Ya' : 'Admin Only'} ·{' '}
            {asm.scheduling_mode === 'Self Asesment'
              ? 'Menilai Diri Sendiri'
              : asm.allow_cross_placement_assessor
                ? 'Lintas Toko Ya'
                : 'Satu Toko'}
            {asm.randomize_question_order ? ' · Acak Nomor' : ''}
          </p>
        </td>
        <td className="px-4 py-3 text-right whitespace-nowrap">
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleDuplicate(asm)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5 text-slate-500" />
              Duplikasi
            </button>
            <button
              type="button"
              onClick={() => openEdit(asm)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Edit2 className="h-3.5 w-3.5 text-orange-600" />
              Ubah
            </button>
            <button
              type="button"
              onClick={() => setDeleteTarget({ kind: 'assessment', item: asm })}
              title="Hapus instrumen penilaian"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Hapus
            </button>
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Master Penilaian"
        subtitle={
          selectedFolder
            ? `Mengelola instrumen penilaian dan pengaturan untuk kelompok "${selectedFolder.name}".`
            : 'Pilih folder Kelompok Penilaian untuk masuk ke daftar instrumennya, atau cari instrumen secara global.'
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
            Buat Penilaian
          </button>
        }
      />

      {db.assessment_groups.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck className="h-6 w-6" />}
          title="Belum Ada Kelompok Penilaian"
          description="Buat Kelompok Penilaian terlebih dahulu sebelum menambahkan instrumen penilaian."
        />
      ) : selectedFolder ? (
        /* LEVEL 2: SUB-VIEW KHUSUS KELOMPOK PENILAIAN */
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
                  aria-label="Breadcrumb folder penilaian"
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
                  <span>{selectedFolder.totalCount} total instrumen</span>
                  <span aria-hidden="true"> · </span>
                  <span>{selectedFolder.activeCount} aktif</span>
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
            searchPlaceholder={`Cari penilaian di ${selectedFolder.name}...`}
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
                instrumen di kelompok ini
              </span>
            }
          />

          {selectedFolder.totalCount === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-slate-500">
              <p className="font-medium text-slate-700">
                Belum ada instrumen penilaian di kelompok &ldquo;{selectedFolder.name}
                &rdquo;.
              </p>
              <p className="mt-1 text-slate-500">
                Buat instrumen penilaian baru atau sesuaikan detail kelompok lewat Pengaturan Kelompok.
              </p>
              {!selectedFolder.isVirtual && (
                <button
                  type="button"
                  onClick={() => openCreate(selectedFolder.id)}
                  className="mt-3.5 inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Buat Penilaian Pertama
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[920px] border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/90 text-slate-600">
                    <tr>
                      <th className="min-w-[48px] w-12 px-4 py-2.5 font-semibold text-center">No</th>
                      <th className="min-w-[240px] px-4 py-2.5 font-semibold">
                        Inisial &amp; Nama Penilaian
                      </th>
                      <th className="min-w-[130px] px-4 py-2.5 font-semibold whitespace-nowrap">
                        Tipe / Mode
                      </th>
                      <th className="min-w-[110px] px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                        Kuota Penilai
                      </th>
                      <th className="min-w-[200px] px-4 py-2.5 font-semibold">Status &amp; Flags</th>
                      <th className="min-w-[210px] px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {folderTable.paginatedItems.length === 0 ? (
                      <EmptyTableRow colSpan={6} onReset={folderTable.resetAll} />
                    ) : (
                      folderTable.paginatedItems.map((asm, idx) =>
                        renderAssessmentRow(
                          asm,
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
        /* LEVEL 1: DIREKTORI FOLDER KELOMPOK PENILAIAN & PENCARIAN GLOBAL */
        <Card className="overflow-hidden">
          <TableToolbar
            search={globalTable.search}
            onSearchChange={globalTable.setSearch}
            searchPlaceholder="Cari penilaian atau kelompok di semua folder..."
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
                    instrumen ditemukan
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
                    {db.assessments.length}
                  </strong>{' '}
                  total instrumen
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
                        <span>{section.totalCount} instrumen</span>
                        <span aria-hidden="true"> · </span>
                        <span>{section.activeCount} aktif</span>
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
                    Kelompok Penilaian yang cocok ({matchingFoldersInGlobalSearch.length})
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
                          ({sec.totalCount} instrumen)
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full min-w-[1080px] border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/90 text-slate-600">
                    <tr>
                      <th className="min-w-[48px] w-12 px-4 py-2.5 font-semibold text-center">No</th>
                      <th className="min-w-[240px] px-4 py-2.5 font-semibold">
                        Inisial &amp; Nama Penilaian
                      </th>
                      <th className="min-w-[160px] px-4 py-2.5 font-semibold">Kelompok</th>
                      <th className="min-w-[130px] px-4 py-2.5 font-semibold whitespace-nowrap">
                        Tipe / Mode
                      </th>
                      <th className="min-w-[110px] px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                        Kuota Penilai
                      </th>
                      <th className="min-w-[200px] px-4 py-2.5 font-semibold">Status &amp; Flags</th>
                      <th className="min-w-[210px] px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {globalTable.paginatedItems.length === 0 ? (
                      <EmptyTableRow colSpan={7} onReset={globalTable.resetAll} />
                    ) : (
                      globalTable.paginatedItems.map((asm, idx) =>
                        renderAssessmentRow(
                          asm,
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

      {/* Modal Pengaturan Kelompok Penilaian langsung dari dalam folder */}
      <Modal
        open={groupSettingsOpen}
        onClose={() => setGroupSettingsOpen(false)}
        title="Pengaturan Kelompok Penilaian"
        subtitle="Perubahan nama dan catatan akan otomatis tersinkron dengan daftar master Kelompok Penilaian."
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

      {/* Modal 3-Card Form */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? 'Ubah Master Penilaian' : 'Buat Master Penilaian'}
        subtitle="Susun Informasi Utama, Blok Kelompok Pertanyaan, dan Aturan Penilai."
        maxWidthClass="max-w-4xl"
      >
        {formState && (
          <form onSubmit={handleSave} className="space-y-6">
            {/* Card 1: Informasi Utama */}
            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">1. Informasi Utama</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kelompok Penilaian
                  </label>
                  <select
                    value={formState.assessment_group_id}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        assessment_group_id: e.target.value,
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    {db.assessment_groups.map((ag) => (
                      <option key={ag.id} value={ag.id}>
                        {ag.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Inisial
                  </label>
                  <input
                    type="text"
                    value={formState.initial}
                    onChange={(e) =>
                      setFormState({ ...formState, initial: e.target.value })
                    }
                    placeholder="Contoh: KPI-HOD"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Penilaian
                  </label>
                  <input
                    type="text"
                    value={formState.name}
                    onChange={(e) =>
                      setFormState({ ...formState, name: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tipe Penilaian
                  </label>
                  <select
                    value={formState.scheduling_mode}
                    onChange={(e) => {
                      const nextMode = e.target.value as AssessmentSchedulingMode;
                      setFormState({
                        ...formState,
                        scheduling_mode: nextMode,
                        assessor_quota:
                          nextMode === 'Self Asesment' ? 1 : formState.assessor_quota,
                        allow_cross_placement_assessor:
                          nextMode === 'Self Asesment'
                            ? false
                            : formState.allow_cross_placement_assessor,
                        assessor_rules:
                          nextMode === 'Self Asesment' ? [] : formState.assessor_rules,
                      });
                    }}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="Penilai Random sesuai Komposisi">Penilai Random</option>
                    <option value="Penilai Massal per Penempatan">
                      Penilai Massal per Penempatan
                    </option>
                    <option value="Penilai Spesifik">Penilai Spesifik</option>
                    <option value="Self Asesment">
                      Self Asesment (Menilai Diri Sendiri)
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jumlah Penilai (Kuota)
                    {formState.scheduling_mode === 'Self Asesment' && (
                      <span className="ml-1.5 text-[11px] font-normal text-orange-700">
                        (Otomatis 1 untuk Self Asesment)
                      </span>
                    )}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={
                      formState.scheduling_mode === 'Self Asesment'
                        ? 1
                        : formState.assessor_quota
                    }
                    readOnly={formState.scheduling_mode === 'Self Asesment'}
                    disabled={formState.scheduling_mode === 'Self Asesment'}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        assessor_quota: Number(e.target.value),
                      })
                    }
                    className={`w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono ${
                      formState.scheduling_mode === 'Self Asesment'
                        ? 'bg-slate-100 text-slate-500 cursor-not-allowed'
                        : ''
                    }`}
                    required
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Deskripsi
                  </label>
                  <textarea
                    rows={2}
                    value={formState.description}
                    onChange={(e) =>
                      setFormState({ ...formState, description: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-xs font-semibold text-slate-700">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.is_active}
                    onChange={(e) =>
                      setFormState({ ...formState, is_active: e.target.checked })
                    }
                    className="accent-orange-600 h-4 w-4"
                  />
                  Aktif
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.allow_manual_add}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        allow_manual_add: e.target.checked,
                      })
                    }
                    className="accent-orange-600 h-4 w-4"
                  />
                  Tambah Manual (Tampil di SuperUser)
                </label>
                {formState.scheduling_mode !== 'Self Asesment' && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formState.allow_cross_placement_assessor}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          allow_cross_placement_assessor: e.target.checked,
                        })
                      }
                      className="accent-orange-600 h-4 w-4"
                    />
                    Penilai Lintas Jenis Penempatan
                  </label>
                )}
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(formState.randomize_question_order)}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        randomize_question_order: e.target.checked,
                      })
                    }
                    className="accent-orange-600 h-4 w-4"
                  />
                  Acak Nomor / Urutan Soal (Berbeda tiap penilai/peserta)
                </label>
              </div>

              {/* Urutan / Tahap Penilaian (Opsional, misal Magang ke-1, ke-2) */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-800">
                      Urutan / Tahap Penilaian (Opsional)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Tambahkan tahapan berurutan jika instrumen ini dipakai berkala (misal Magang ke-1, ke-2, ke-3) agar muncul sebagai pilihan tahap di Penilaian Terjadwal &amp; filter Dashboard.
                    </p>
                  </div>
                  {(formState.stage_options?.length || 0) === 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setFormState({
                          ...formState,
                          stage_options: ['Magang ke-1', 'Magang ke-2', 'Magang ke-3'],
                        })
                      }
                      className="rounded-lg border border-orange-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-orange-700 hover:bg-orange-50 cursor-pointer whitespace-nowrap"
                    >
                      + Template Magang (1–3)
                    </button>
                  )}
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={stageDraft}
                    onChange={(e) => setStageDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const clean = stageDraft.trim();
                        if (!clean) return;
                        const current = formState.stage_options || [];
                        if (!current.includes(clean)) {
                          setFormState({
                            ...formState,
                            stage_options: [...current, clean],
                          });
                        }
                        setStageDraft('');
                      }
                    }}
                    placeholder="Contoh: Magang ke-1 atau Tahap Evaluasi Awal"
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = stageDraft.trim();
                      if (!clean) return;
                      const current = formState.stage_options || [];
                      if (!current.includes(clean)) {
                        setFormState({
                          ...formState,
                          stage_options: [...current, clean],
                        });
                      }
                      setStageDraft('');
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                  >
                    + Tambah Tahap
                  </button>
                </div>

                {(formState.stage_options?.length || 0) > 0 && (
                  <div className="space-y-1.5">
                    {formState.stage_options!.map((stage, idx) => (
                      <div
                        key={`${stage}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                      >
                        <span className="font-medium text-slate-800">
                          <span className="font-mono text-slate-400 mr-2">{idx + 1}.</span>
                          {stage}
                        </span>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => {
                              const arr = [...(formState.stage_options || [])];
                              [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
                              setFormState({ ...formState, stage_options: arr });
                            }}
                            className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                            title="Geser ke atas"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === formState.stage_options!.length - 1}
                            onClick={() => {
                              const arr = [...(formState.stage_options || [])];
                              [arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]];
                              setFormState({ ...formState, stage_options: arr });
                            }}
                            className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                            title="Geser ke bawah"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                kind: 'stage',
                                index: idx,
                                label: stage,
                              })
                            }
                            className="rounded p-1 text-red-500 hover:bg-red-50 cursor-pointer"
                            title="Hapus tahap"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Card 2: Kelompok Pertanyaan Penilaian (Multi-blok) */}
            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  2. Kelompok Pertanyaan Penilaian
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    setFormState({
                      ...formState,
                      question_blocks: [
                        ...formState.question_blocks,
                        {
                          id: newUuid(),
                          question_group_id: db.question_groups[0]?.id || '',
                          position_ids: db.positions[0]?.id ? [db.positions[0].id] : [],
                          position_id: db.positions[0]?.id || '',
                          question_count: 1,
                          is_random: true,
                          selected_question_ids: [],
                          easy_count: 0,
                          medium_count: 0,
                          hard_count: 0,
                        },
                      ],
                    })
                  }
                  className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  + Tambah Blok Soal
                </button>
              </div>

              {formState.question_blocks.map((block, idx) => {
                const qg = db.question_groups.find(
                  (g) => g.id === block.question_group_id
                );
                const groupQuestions = db.questions.filter(
                  (q) => q.question_group_id === block.question_group_id
                );
                const selectedBlockPositions =
                  block.position_ids && block.position_ids.length > 0
                    ? block.position_ids
                    : block.position_id
                      ? [block.position_id]
                      : [];

                return (
                  <div
                    key={block.id}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-3 text-xs"
                  >
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 items-end">
                      <div className="sm:col-span-6">
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Kelompok Pertanyaan
                        </label>
                        <select
                          value={block.question_group_id}
                          onChange={(e) => {
                            const next = [...formState.question_blocks];
                            next[idx] = {
                              ...block,
                              question_group_id: e.target.value,
                              selected_question_ids: [],
                            };
                            setFormState({ ...formState, question_blocks: next });
                          }}
                          className="w-full h-10 rounded-lg border border-slate-200 bg-white px-2.5 py-2"
                        >
                          {db.question_groups.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name} ({g.is_leveled ? 'Berlevel' : 'Non-Level'})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Jumlah Soal
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={block.question_count}
                          onChange={(e) => {
                            const next = [...formState.question_blocks];
                            next[idx] = {
                              ...block,
                              question_count: Number(e.target.value),
                            };
                            setFormState({ ...formState, question_blocks: next });
                          }}
                          className="w-full h-10 rounded-lg border border-slate-200 bg-white px-2.5 py-2 font-mono tabular-nums"
                        />
                      </div>

                      <div className="sm:col-span-2 flex h-10 items-center">
                        <label className="flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={block.is_random}
                            onChange={(e) => {
                              const next = [...formState.question_blocks];
                              next[idx] = { ...block, is_random: e.target.checked };
                              setFormState({ ...formState, question_blocks: next });
                            }}
                            className="accent-orange-600 h-4 w-4"
                          />
                          Random
                        </label>
                      </div>

                      <div className="sm:col-span-1 flex h-10 items-center justify-end">
                        {formState.question_blocks.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                kind: 'block',
                                id: block.id,
                                label: `Blok Soal: ${qg?.name || block.question_group_id}`,
                              })
                            }
                            className="rounded-lg p-1.5 text-red-500 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                            title="Hapus blok soal"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Jabatan Target (Multi-Select) *
                      </label>
                      <MultiSelectDropdown
                        options={positionOptions}
                        selectedValues={selectedBlockPositions}
                        onChange={(nextPosIds) => {
                          const next = [...formState.question_blocks];
                          next[idx] = {
                            ...block,
                            position_ids: nextPosIds,
                            position_id: nextPosIds[0] || '',
                          };
                          setFormState({ ...formState, question_blocks: next });
                        }}
                        placeholder="Pilih satu atau lebih jabatan target..."
                        searchPlaceholder="Cari kode atau nama jabatan..."
                        emptyText="Belum ada data Master Jabatan."
                        selectAllLabel="Pilih Semua Jabatan"
                        clearAllLabel="Bersihkan"
                        ariaLabel={`Jabatan Target Blok ${idx + 1}`}
                      />
                    </div>

                    {block.is_random && qg?.is_leveled && (
                      <div className="grid grid-cols-3 gap-2 rounded bg-white p-2.5 border border-slate-200">
                        <div>
                          <label className="block text-[11px] text-slate-500">
                            Mudah
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={block.easy_count}
                            onChange={(e) => {
                              const next = [...formState.question_blocks];
                              next[idx] = {
                                ...block,
                                easy_count: Number(e.target.value),
                              };
                              setFormState({ ...formState, question_blocks: next });
                            }}
                            className="w-full rounded border border-slate-200 px-2 py-1 font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500">
                            Sedang
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={block.medium_count}
                            onChange={(e) => {
                              const next = [...formState.question_blocks];
                              next[idx] = {
                                ...block,
                                medium_count: Number(e.target.value),
                              };
                              setFormState({ ...formState, question_blocks: next });
                            }}
                            className="w-full rounded border border-slate-200 px-2 py-1 font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500">
                            Susah
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={block.hard_count}
                            onChange={(e) => {
                              const next = [...formState.question_blocks];
                              next[idx] = {
                                ...block,
                                hard_count: Number(e.target.value),
                              };
                              setFormState({ ...formState, question_blocks: next });
                            }}
                            className="w-full rounded border border-slate-200 px-2 py-1 font-mono"
                          />
                        </div>
                      </div>
                    )}

                    {!block.is_random && (
                      <div className="rounded bg-white p-2.5 border border-slate-200 space-y-1.5">
                        <p className="text-[11px] font-semibold text-slate-600">
                          Pilih Manual ({block.selected_question_ids.length}/
                          {block.question_count} butir):
                        </p>
                        <div className="max-h-32 overflow-y-auto space-y-1">
                          {groupQuestions.map((q) => {
                            const selected = block.selected_question_ids.includes(q.id);
                            return (
                              <label
                                key={q.id}
                                className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={selected}
                                  onChange={(e) => {
                                    const next = [...formState.question_blocks];
                                    next[idx] = {
                                      ...block,
                                      selected_question_ids: e.target.checked
                                        ? [...block.selected_question_ids, q.id]
                                        : block.selected_question_ids.filter(
                                            (id) => id !== q.id
                                          ),
                                    };
                                    setFormState({
                                      ...formState,
                                      question_blocks: next,
                                    });
                                  }}
                                  className="accent-orange-600"
                                />
                                <span>
                                  {stripHtmlToPlainText(q.title)} ({q.type})
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Card 3: Aturan Penilai (untuk Penilai Random sesuai Komposisi) */}
            {formState.scheduling_mode === 'Penilai Random sesuai Komposisi' && (
              <div className="rounded-xl border border-slate-200 p-4 space-y-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      3. Aturan Komposisi Penilai
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                      Kuota target:{' '}
                      <strong className="text-slate-700">
                        {formState.assessor_quota} penilai
                      </strong>
                      <span aria-hidden="true"> · </span>
                      <span>
                        Pilih 1 posisi yang dinilai per blok aturan dengan satu atau lebih jabatan penilai; sisa kuota jabatan kosong dialihkan ke jabatan berkandidat terbanyak di toko.
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setFormState({
                        ...formState,
                        assessor_rules: [
                          ...formState.assessor_rules,
                          {
                            id: newUuid(),
                            assessor_employment_status:
                              getEmploymentStatusOptions(db)[0] || '',
                            assessor_store_ids: ['ALL'],
                            assessor_position_ids: db.positions[0]?.id
                              ? [db.positions[0].id]
                              : [],
                            target_position_ids: db.positions[0]?.id
                              ? [db.positions[0].id]
                              : [],
                            assessor_store_id: 'ALL',
                            assessor_position_id: db.positions[0]?.id || 'ALL',
                          },
                        ],
                      })
                    }
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    + Tambah Aturan Penilai
                  </button>
                </div>

                {formState.assessor_rules.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-5 text-center text-xs text-slate-500">
                    Belum ada aturan komposisi penilai. Klik{' '}
                    <strong>+ Tambah Aturan Penilai</strong> untuk menetapkan penilai per posisi yang dinilai.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {formState.assessor_rules.map((rule, idx) => {
                      const currentStoreIds =
                        rule.assessor_store_ids && rule.assessor_store_ids.length > 0
                          ? rule.assessor_store_ids
                          : rule.assessor_store_id
                            ? [rule.assessor_store_id]
                            : ['ALL'];
                      const currentAssessorPosIds =
                        rule.assessor_position_ids && rule.assessor_position_ids.length > 0
                          ? rule.assessor_position_ids
                          : rule.assessor_position_id && rule.assessor_position_id !== 'ALL'
                            ? [rule.assessor_position_id]
                            : [];
                      const selectedTargetPositionId = rule.target_position_ids?.[0] || '';
                      const targetPositionObj = selectedTargetPositionId
                        ? db.positions.find((p) => p.id === selectedTargetPositionId)
                        : undefined;
                      const hasLegacyMultiTarget =
                        (rule.target_position_ids?.length || 0) > 1;

                      return (
                        <div
                          key={rule.id}
                          className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3 text-xs"
                        >
                          <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                            <span className="font-semibold text-slate-700 tabular-nums">
                              Aturan Penilai #{idx + 1}
                              {targetPositionObj && (
                                <span className="font-normal text-slate-500">
                                  {' '}
                                  · Menilai:{' '}
                                  <strong className="font-semibold text-slate-800">
                                    {formatPositionLabel(targetPositionObj)}
                                  </strong>
                                </span>
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  kind: 'rule',
                                  id: rule.id,
                                  label: `Aturan Penilai #${idx + 1} (${rule.assessor_employment_status || 'Baru'})`,
                                })
                              }
                              className="rounded-lg p-1 text-red-500 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                              title="Hapus aturan penilai"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1">
                                Menilai Jabatan (Posisi yang Dinilai){' '}
                                <span className="text-red-500">*</span>
                              </label>
                              <select
                                value={selectedTargetPositionId}
                                onChange={(e) => {
                                  const nextTargetId = e.target.value;
                                  const next = [...formState.assessor_rules];
                                  next[idx] = {
                                    ...rule,
                                    target_position_ids: nextTargetId ? [nextTargetId] : [],
                                  };
                                  setFormState({ ...formState, assessor_rules: next });
                                }}
                                aria-label={`Menilai Jabatan (Posisi yang Dinilai) Aturan ${idx + 1}`}
                                className="w-full h-10 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-orange-400 focus:outline-none focus:ring-2 focus:ring-orange-100"
                              >
                                {positionOptions.length === 0 ? (
                                  <option value="">-- Belum ada Master Jabatan --</option>
                                ) : (
                                  <>
                                    <option value="">
                                      -- Pilih 1 Posisi yang Dinilai --
                                    </option>
                                    {positionOptions.map((opt) => (
                                      <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </>
                                )}
                              </select>
                              <p className="mt-1 text-[11px] text-slate-500">
                                1 blok aturan hanya untuk 1 posisi target. Gunakan{' '}
                                <span className="font-medium text-slate-700">
                                  + Tambah Aturan Penilai
                                </span>{' '}
                                untuk posisi lainnya.
                              </p>
                              {hasLegacyMultiTarget && (
                                <p className="mt-1 text-[11px] text-amber-700">
                                  Data lama aturan ini berisi {rule.target_position_ids.length}{' '}
                                  posisi; saat disimpan hanya 1 posisi terpilih di atas yang dipertahankan.
                                </p>
                              )}
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1">
                                Jabatan Penilai (Orang yang Menilai){' '}
                                <span className="text-red-500">*</span>
                              </label>
                              <MultiSelectDropdown
                                options={positionOptions}
                                selectedValues={currentAssessorPosIds}
                                onChange={(nextPosIds) => {
                                  const next = [...formState.assessor_rules];
                                  next[idx] = {
                                    ...rule,
                                    assessor_position_ids: nextPosIds,
                                    assessor_position_id:
                                      nextPosIds.length === 1 ? nextPosIds[0] : 'ALL',
                                  };
                                  setFormState({ ...formState, assessor_rules: next });
                                }}
                                placeholder="Pilih satu atau lebih jabatan penilai..."
                                searchPlaceholder="Cari kode atau nama jabatan..."
                                emptyText="Belum ada data jabatan."
                                selectAllLabel="Pilih Semua Jabatan"
                                clearAllLabel="Bersihkan"
                                ariaLabel={`Jabatan Penilai (Orang yang Menilai) Aturan ${idx + 1}`}
                              />
                              {currentAssessorPosIds.length > 0 && (
                                <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                                  {currentAssessorPosIds.length} jabatan penilai dipilih · hasil acak tetap mengikuti kuota {formState.assessor_quota} penilai.
                                </p>
                              )}
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1">
                                Tipe Karyawan Penilai <span className="text-red-500">*</span>
                              </label>
                              <select
                                value={rule.assessor_employment_status}
                                onChange={(e) => {
                                  const next = [...formState.assessor_rules];
                                  next[idx] = {
                                    ...rule,
                                    assessor_employment_status: e.target.value as EmploymentStatus,
                                  };
                                  setFormState({ ...formState, assessor_rules: next });
                                }}
                                className="w-full h-10 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                              >
                                {getEmploymentStatusOptions(db).length === 0 &&
                                !rule.assessor_employment_status ? (
                                  <option value="">-- Belum ada Status Karyawan --</option>
                                ) : (
                                  Array.from(
                                    new Set([
                                      ...getEmploymentStatusOptions(db),
                                      ...(rule.assessor_employment_status
                                        ? [rule.assessor_employment_status]
                                        : []),
                                    ])
                                  ).map((st) => (
                                    <option key={st} value={st}>
                                      {st}
                                    </option>
                                  ))
                                )}
                              </select>
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1">
                                Lokasi Penilai <span className="text-red-500">*</span>
                              </label>
                              <MultiSelectDropdown
                                options={storeLocationOptions}
                                selectedValues={currentStoreIds}
                                onChange={(nextValues) => {
                                  let resolved = nextValues;
                                  if (
                                    nextValues.includes('ALL') &&
                                    !currentStoreIds.includes('ALL')
                                  ) {
                                    resolved = ['ALL'];
                                  } else if (
                                    currentStoreIds.includes('ALL') &&
                                    nextValues.length > 1
                                  ) {
                                    resolved = nextValues.filter((v) => v !== 'ALL');
                                  }
                                  const next = [...formState.assessor_rules];
                                  next[idx] = {
                                    ...rule,
                                    assessor_store_ids: resolved,
                                    assessor_store_id: resolved.includes('ALL')
                                      ? 'ALL'
                                      : resolved[0] || 'ALL',
                                  };
                                  setFormState({ ...formState, assessor_rules: next });
                                }}
                                placeholder="Pilih Semua Toko atau lokasi tertentu..."
                                searchPlaceholder="Cari kode atau nama toko..."
                                emptyText="Belum ada data toko."
                                selectAllLabel="Semua Toko"
                                clearAllLabel="Bersihkan"
                                ariaLabel={`Lokasi Penilai Aturan ${idx + 1}`}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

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
                Simpan Penilaian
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
          deleteTarget?.kind === 'assessment'
            ? 'Hapus Master Penilaian?'
            : deleteTarget?.kind === 'stage'
              ? 'Hapus Tahap Penilaian?'
              : deleteTarget?.kind === 'block'
                ? 'Hapus Blok Soal?'
                : 'Hapus Aturan Penilai?'
        }
        itemName={
          deleteTarget
            ? deleteTarget.kind === 'assessment'
              ? `${deleteTarget.item.name} (${deleteTarget.item.initial})`
              : deleteTarget.label
            : undefined
        }
        description={
          deleteTarget?.kind === 'assessment'
            ? 'Instrumen penilaian akan dipindahkan ke Data Terhapus di menu Riwayat Perubahan dan masih dapat dipulihkan (Restore).'
            : 'Sub-item ini akan dihapus dari draf instrumen dan tercatat di Data Terhapus setelah Anda menekan Simpan Penilaian.'
        }
      />
    </div>
  );
};

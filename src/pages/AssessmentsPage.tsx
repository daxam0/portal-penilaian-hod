import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  RefreshCw,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { SearchableSelect } from '../components/SearchableSelect';
import { FollowUpConfigSection } from '../components/FollowUpConfigSection';
import { DefaultQuestionGroupsEditor } from '../components/DefaultQuestionGroupsEditor';
import {
  formatPositionLabel,
  formatStoreLabel,
  getEmploymentStatusOptions,
  normalizeQuestionLevel,
} from '../utils/formatters';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import { stripHtmlToPlainText } from '../utils/richText';
import { buildTrashEntry, softDeleteMainEntity } from '../utils/trashVault';
import { moveOrderedGroup, sortOrderedGroups } from '../utils/groupOrdering';
import {
  ReorderButtons,
  RowActionMenu,
  SortableTh,
  sortRowsByState,
  useColumnSort,
  type SortableValue,
} from '../components/TableActions';
import {
  getCurrentCalendarQuarter,
  getQuarterMonthsSummary,
} from '../utils/quarterlyRoleResolver';
import type {
  Assessment,
  AssessmentQuestionBlock,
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
  matchesMultiFilter,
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

function clampQuotaInput(args: {
  rawValue: number;
  currentValue: number;
  otherSum: number;
  targetTotal: number;
  bankStock: number;
  fieldLabel: string;
}): { value: number; maxAllowed: number; notice: string | null } {
  const safeRaw = Math.max(
    0,
    Math.floor(Number.isFinite(args.rawValue) ? args.rawValue : 0)
  );
  const safeTarget = Math.max(
    0,
    Math.floor(Number.isFinite(args.targetTotal) ? args.targetTotal : 0)
  );
  const safeStock = Math.max(0, Math.floor(args.bankStock));
  const quotaRoom = Math.max(0, safeTarget - Math.max(0, args.otherSum));
  const maxAllowed = Math.min(safeStock, quotaRoom);

  if (safeRaw <= args.currentValue && args.otherSum > safeTarget) {
    return {
      value: Math.min(safeRaw, safeStock),
      maxAllowed,
      notice: null,
    };
  }

  const clamped = Math.min(safeRaw, maxAllowed);
  if (safeRaw > maxAllowed) {
    if (quotaRoom <= safeStock) {
      return {
        value: clamped,
        maxAllowed,
        notice:
          quotaRoom === 0
            ? `${args.fieldLabel} mentok di 0 karena kuota total (${safeTarget} soal) sudah penuh terpakai di pilihan lain.`
            : `${args.fieldLabel} mentok di ${maxAllowed} karena total soal diset ${safeTarget} (sudah terisi ${args.otherSum}, sisa ${quotaRoom}).`,
      };
    }
    return {
      value: clamped,
      maxAllowed,
      notice: `${args.fieldLabel} mentok di ${maxAllowed} karena stok di Bank Soal hanya tersedia ${safeStock} butir.`,
    };
  }
  return { value: clamped, maxAllowed, notice: null };
}

function formatQuotaMaxCaption(args: {
  maxAllowed: number;
  quotaRoom: number;
  bankStock: number;
  targetTotal: number;
  currentVal: number;
}): string {
  if (args.quotaRoom === 0 && args.currentVal === 0) {
    return 'Maks. 0 (kuota total penuh)';
  }
  if (args.bankStock < args.quotaRoom) {
    return `Maks. ${args.maxAllowed} (stok bank: ${args.bankStock})`;
  }
  if (args.maxAllowed < args.bankStock) {
    return `Maks. ${args.maxAllowed} (sisa dari total ${args.targetTotal} soal)`;
  }
  return `Maks. ${args.maxAllowed} (stok: ${args.bankStock})`;
}

export const AssessmentsPage: React.FC = () => {
  const {
    db,
    currentUser,
    mutateDb,
    pendingNavTarget,
    clearPendingNavTarget,
  } = useApp();
  const { showToast } = useToast();

  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<Assessment | null>(null);
  const [stageDraft, setStageDraft] = useState('');
  const [activeAltSlot, setActiveAltSlot] = useState<{
    ruleIdx: number;
    anchorPosId: string;
  } | null>(null);
  const [altSlotSearch, setAltSlotSearch] = useState('');
  const [pendingSubTrash, setPendingSubTrash] = useState<DeletedRecordEntry[]>([]);
  const [blockCapNotices, setBlockCapNotices] = useState<
    Record<string, { scope: 'matrix' | 'level' | 'subcat'; message: string }>
  >({});

  const [groupSettingsOpen, setGroupSettingsOpen] = useState(false);
  const [groupFormName, setGroupFormName] = useState('');
  const [groupFormNotes, setGroupFormNotes] = useState('');
  const [groupFormDefaultQgs, setGroupFormDefaultQgs] = useState<string[]>([]);
  const [blocksCustomizedManually, setBlocksCustomizedManually] = useState(false);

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
    const orderedGroups = sortOrderedGroups(db.assessment_groups);

    const sections: AssessmentFolderSection[] = orderedGroups.map((ag) => ({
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
        multi: true,
        options: db.assessment_groups.map((ag) => ({ value: ag.id, label: ag.name })),
      },
      {
        key: 'scheduling_mode',
        label: 'Tipe / Mode',
        multi: true,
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
        multi: false,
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
        multi: true,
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
        multi: false,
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
        !matchesMultiFilter(filters.assessment_group_id, asm.assessment_group_id)
      ) {
        return false;
      }
      if (!matchesMultiFilter(filters.scheduling_mode, asm.scheduling_mode)) {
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

  const asmSortGetters = useMemo<
    Record<
      'name' | 'group' | 'mode' | 'quota' | 'status',
      (asm: Assessment) => SortableValue
    >
  >(
    () => ({
      name: (asm) => `${asm.initial} ${asm.name}`,
      group: (asm) =>
        db.assessment_groups.find((g) => g.id === asm.assessment_group_id)?.name ||
        asm.assessment_group_id,
      mode: (asm) => asm.scheduling_mode,
      quota: (asm) =>
        asm.scheduling_mode === 'Penilai Massal per Penempatan'
          ? Number.MAX_SAFE_INTEGER
          : Number(asm.assessor_quota || 0),
      status: (asm) => (asm.is_active ? 'Aktif' : 'Non-Aktif'),
    }),
    [db.assessment_groups]
  );

  const globalSort = useColumnSort<'name' | 'group' | 'mode' | 'quota' | 'status'>();
  const folderSort = useColumnSort<'name' | 'group' | 'mode' | 'quota' | 'status'>();

  const sortedGlobalAssessments = useMemo(
    () => sortRowsByState(db.assessments, globalSort.sort, asmSortGetters),
    [db.assessments, globalSort.sort, asmSortGetters]
  );

  const globalTable = useTableState(sortedGlobalAssessments, {
    filterFn: matchAssessment,
  });

  const folderAssessments = useMemo(() => {
    if (!selectedFolder) return [];
    return db.assessments.filter((asm) =>
      selectedFolder.isVirtual
        ? !groupIdSet.has(asm.assessment_group_id)
        : asm.assessment_group_id === selectedFolder.id
    );
  }, [db.assessments, selectedFolder, groupIdSet]);

  const sortedFolderAssessments = useMemo(
    () => sortRowsByState(folderAssessments, folderSort.sort, asmSortGetters),
    [folderAssessments, folderSort.sort, asmSortGetters]
  );

  const folderTable = useTableState(sortedFolderAssessments, {
    filterFn: matchAssessment,
  });

  useEffect(() => {
    if (!pendingNavTarget || pendingNavTarget.menu !== 'assessments') return;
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

  const buildBlocksFromGroupBlueprint = (
    assessmentGroupId: string
  ): AssessmentQuestionBlock[] => {
    const ag = db.assessment_groups.find((g) => g.id === assessmentGroupId);
    const validQgSet = new Set(db.question_groups.map((qg) => qg.id));
    const blueprintIds = Array.from(
      new Set(
        (ag?.default_question_group_ids || [])
          .map((id) => id.trim())
          .filter((id) => id && validQgSet.has(id))
      )
    );
    const firstPos = db.positions[0]?.id || '';
    return blueprintIds.map((qgId) => ({
      id: newUuid(),
      question_group_id: qgId,
      position_ids: firstPos ? [firstPos] : [],
      position_id: firstPos,
      question_count: 1,
      is_random: true,
      selected_question_ids: [],
      easy_count: 0,
      medium_count: 0,
      hard_count: 0,
      sub_category_counts: {},
      sub_category_level_counts: {},
    }));
  };

  const openGroupSettings = () => {
    if (!selectedFolder || selectedFolder.isVirtual) return;
    const currentAg = db.assessment_groups.find((ag) => ag.id === selectedFolder.id);
    setGroupFormName(selectedFolder.name);
    setGroupFormNotes(selectedFolder.notes);
    setGroupFormDefaultQgs(
      Array.isArray(currentAg?.default_question_group_ids)
        ? [...currentAg.default_question_group_ids]
        : []
    );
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

    const cleanedDefaultIds = Array.from(
      new Set(groupFormDefaultQgs.map((id) => id.trim()).filter(Boolean))
    );
    const targetGroupId = selectedFolder.id;
    mutateDb((prev) => ({
      ...prev,
      assessment_groups: prev.assessment_groups.map((ag) =>
        ag.id === targetGroupId
          ? {
              ...ag,
              name: trimmedName,
              notes: trimmedNotes,
              default_question_group_ids: cleanedDefaultIds,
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
    const blueprintBlocks = firstAg ? buildBlocksFromGroupBlueprint(firstAg) : [];
    setEditingId(null);
    setBlocksCustomizedManually(false);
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
      question_blocks:
        blueprintBlocks.length > 0
          ? blueprintBlocks
          : [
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
                sub_category_counts: {},
                sub_category_level_counts: {},
              },
            ],
      assessor_rules: [],
      stage_options: [],
      randomize_question_order: false,
      randomize_answer_order: false,
      use_quarterly_role_resolution: false,
      quarterly_resolution_quarter: getCurrentCalendarQuarter(),
      quarterly_resolution_year: new Date().getFullYear(),
      track_month_sequence: false,
      max_tracking_months: 3,
      require_mass_confirmation: true,
      follow_up_assessment_id: undefined,
      follow_up_label: '',
      follow_up_due_days: 7,
      follow_up_assessor_position_ids: [],
      follow_up_assessor_scope: 'same_store',
      follow_up_assessor_quota: 1,
      follow_up_selection_strategy: 'priority',
      follow_up_show_parent_answers: true,
    });
    setStageDraft('');
    setActiveAltSlot(null);
    setAltSlotSearch('');
    setPendingSubTrash([]);
    setBlockCapNotices({});
    setFormOpen(true);
  };

  const openEdit = (asm: Assessment) => {
    setEditingId(asm.id);
    setBlocksCustomizedManually(true);
    setPendingSubTrash([]);
    setBlockCapNotices({});
    const cloned = structuredClone(asm);
    cloned.stage_options = cloned.stage_options ? [...cloned.stage_options] : [];
    cloned.randomize_question_order = Boolean(cloned.randomize_question_order);
    cloned.randomize_answer_order = Boolean(cloned.randomize_answer_order);
    cloned.use_quarterly_role_resolution = Boolean(
      cloned.use_quarterly_role_resolution
    );
    cloned.quarterly_resolution_quarter =
      cloned.quarterly_resolution_quarter === 1 ||
      cloned.quarterly_resolution_quarter === 2 ||
      cloned.quarterly_resolution_quarter === 3 ||
      cloned.quarterly_resolution_quarter === 4
        ? cloned.quarterly_resolution_quarter
        : getCurrentCalendarQuarter();
    cloned.quarterly_resolution_year =
      typeof cloned.quarterly_resolution_year === 'number' &&
      Number.isFinite(cloned.quarterly_resolution_year)
        ? cloned.quarterly_resolution_year
        : new Date().getFullYear();
    cloned.track_month_sequence = Boolean(cloned.track_month_sequence);
    cloned.max_tracking_months =
      typeof cloned.max_tracking_months === 'number' &&
      Number.isFinite(cloned.max_tracking_months) &&
      cloned.max_tracking_months >= 1
        ? cloned.max_tracking_months
        : 3;
    cloned.require_mass_confirmation = cloned.require_mass_confirmation !== false;
    cloned.follow_up_due_days =
      typeof cloned.follow_up_due_days === 'number' &&
      cloned.follow_up_due_days >= 1
        ? cloned.follow_up_due_days
        : 7;
    cloned.follow_up_assessor_position_ids = Array.isArray(
      cloned.follow_up_assessor_position_ids
    )
      ? [...cloned.follow_up_assessor_position_ids]
      : [];
    cloned.follow_up_assessor_scope =
      cloned.follow_up_assessor_scope || 'same_store';
    cloned.follow_up_assessor_quota =
      typeof cloned.follow_up_assessor_quota === 'number' &&
      cloned.follow_up_assessor_quota >= 1
        ? cloned.follow_up_assessor_quota
        : 1;
    cloned.follow_up_selection_strategy =
      cloned.follow_up_selection_strategy || 'priority';
    cloned.follow_up_show_parent_answers =
      cloned.follow_up_show_parent_answers !== false;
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
        sub_category_counts: b.sub_category_counts || {},
        sub_category_level_counts: b.sub_category_level_counts || {},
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
      const posIdSet = new Set(posIds);
      const allPosIdSet = new Set(db.positions.map((p) => p.id));
      const cleanSlots: string[][] = [];
      const seenAnchors = new Set<string>();
      for (const rawGroup of r.assessor_position_slots || []) {
        const validMembers = Array.from(
          new Set(rawGroup.filter((pid) => allPosIdSet.has(pid)))
        );
        if (validMembers.length < 2) continue;
        const anchorIdx = validMembers.findIndex((pid) => posIdSet.has(pid));
        if (anchorIdx === -1) continue;
        const anchorId = validMembers[anchorIdx];
        if (seenAnchors.has(anchorId)) continue;
        seenAnchors.add(anchorId);
        const reordered = [
          anchorId,
          ...validMembers.filter((pid) => pid !== anchorId),
        ];
        cleanSlots.push(reordered);
      }
      return {
        ...r,
        assessor_store_ids: storeIds,
        assessor_position_ids: posIds,
        assessor_position_slots: cleanSlots,
        target_position_ids: [...(r.target_position_ids || [])],
        assessor_store_id: storeIds.includes('ALL') ? 'ALL' : storeIds[0] || 'ALL',
        assessor_position_id: posIds.length === 1 ? posIds[0] : 'ALL',
      };
    });
    setFormState(cloned);
    setStageDraft('');
    setActiveAltSlot(null);
    setAltSlotSearch('');
    setBlockCapNotices({});
    setFormOpen(true);
  };

  // Duplikasi (Clone) feature -> opens pop-up pre-filled with a cloned draft ready to edit before saving
  const handleDuplicate = (asm: Assessment) => {
    openEdit(asm);
    setEditingId(null);
    setPendingSubTrash([]);
    setFormState((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        id: newUuid(),
        initial: prev.initial.endsWith('-COPY')
          ? prev.initial
          : `${prev.initial}-COPY`,
        name: prev.name.includes('(Salinan)')
          ? prev.name
          : `${prev.name} (Salinan)`,
        question_blocks: prev.question_blocks.map((b) => ({
          ...b,
          id: newUuid(),
        })),
        assessor_rules: prev.assessor_rules.map((r) => ({
          ...r,
          id: newUuid(),
        })),
      };
    });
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
      if (!block.question_count || block.question_count < 1) {
        showToast(
          'Validasi Jumlah Soal',
          `Jumlah Soal untuk blok "${qg?.name || 'Kelompok Pertanyaan'}" minimal 1 butir.`,
          'error'
        );
        return;
      }
      const groupQuestions = db.questions.filter(
        (q) => q.question_group_id === block.question_group_id
      );
      if (!block.is_random) {
        if (block.selected_question_ids.length !== block.question_count) {
          showToast(
            'Validasi Soal Manual',
            `Mode Tidak Random wajib memilih tepat ${block.question_count} butir soal untuk blok "${qg?.name}".`,
            'error'
          );
          return;
        }
      } else if (
        qg?.is_leveled &&
        qg?.enable_sub_categories &&
        qg.sub_categories &&
        qg.sub_categories.length > 0
      ) {
        const matrix = block.sub_category_level_counts || {};
        let matrixTotal = 0;
        for (const sc of qg.sub_categories) {
          const row = matrix[sc.id];
          if (!row) continue;
          const reqEasy = Math.max(0, Number(row.easy || 0));
          const reqMedium = Math.max(0, Number(row.medium || 0));
          const reqHard = Math.max(0, Number(row.hard || 0));
          matrixTotal += reqEasy + reqMedium + reqHard;

          const levelChecks: Array<{
            label: 'Menengah' | 'Menengah-Sulit' | 'Sulit';
            req: number;
          }> = [
            { label: 'Menengah', req: reqEasy },
            { label: 'Menengah-Sulit', req: reqMedium },
            { label: 'Sulit', req: reqHard },
          ];
          for (const check of levelChecks) {
            if (check.req <= 0) continue;
            const avail = groupQuestions.filter(
              (q) =>
                q.sub_category_id === sc.id &&
                normalizeQuestionLevel(q.level) === check.label
            ).length;
            if (check.req > avail) {
              showToast(
                'Stok Soal Tidak Mencukupi',
                `Dimensi [${sc.code}] level ${check.label} pada "${qg.name}" hanya memiliki ${avail} soal di Bank Soal (diminta ${check.req} soal).`,
                'error'
              );
              return;
            }
          }
        }

        if (matrixTotal > 0) {
          if (matrixTotal !== block.question_count) {
            showToast(
              'Validasi Matriks Sub-Kategori × Level',
              `Total matriks (${matrixTotal}) harus sama dengan Jumlah Soal (${block.question_count}) untuk "${qg.name}". Sesuaikan kuota atau gunakan tombol penyesuaian.`,
              'error'
            );
            return;
          }
        } else {
          const availByLevel: Array<{
            label: 'Menengah' | 'Menengah-Sulit' | 'Sulit';
            req: number;
          }> = [
            { label: 'Menengah', req: Math.max(0, block.easy_count) },
            { label: 'Menengah-Sulit', req: Math.max(0, block.medium_count) },
            { label: 'Sulit', req: Math.max(0, block.hard_count) },
          ];
          for (const item of availByLevel) {
            if (item.req <= 0) continue;
            const avail = groupQuestions.filter(
              (q) => normalizeQuestionLevel(q.level) === item.label
            ).length;
            if (item.req > avail) {
              showToast(
                'Stok Soal Tidak Mencukupi',
                `Level ${item.label} pada "${qg.name}" hanya memiliki ${avail} soal di Bank Soal (diminta ${item.req} soal).`,
                'error'
              );
              return;
            }
          }
          const sumLevel = block.easy_count + block.medium_count + block.hard_count;
          if (sumLevel !== block.question_count) {
            showToast(
              'Validasi Distribusi Level',
              `Total Menengah + Menengah-Sulit + Sulit (${sumLevel}) harus sama dengan Jumlah Soal Ditampilkan (${block.question_count}) untuk "${qg.name}".`,
              'error'
            );
            return;
          }
        }
      } else if (qg?.is_leveled) {
        const availByLevel: Array<{
          label: 'Menengah' | 'Menengah-Sulit' | 'Sulit';
          req: number;
        }> = [
          { label: 'Menengah', req: Math.max(0, block.easy_count) },
          { label: 'Menengah-Sulit', req: Math.max(0, block.medium_count) },
          { label: 'Sulit', req: Math.max(0, block.hard_count) },
        ];
        for (const item of availByLevel) {
          if (item.req <= 0) continue;
          const avail = groupQuestions.filter(
            (q) => normalizeQuestionLevel(q.level) === item.label
          ).length;
          if (item.req > avail) {
            showToast(
              'Stok Soal Tidak Mencukupi',
              `Level ${item.label} pada "${qg.name}" hanya memiliki ${avail} soal di Bank Soal (diminta ${item.req} soal).`,
              'error'
            );
            return;
          }
        }
        const sumLevel = block.easy_count + block.medium_count + block.hard_count;
        if (sumLevel !== block.question_count) {
          showToast(
            'Validasi Distribusi Level',
            `Total Menengah + Menengah-Sulit + Sulit (${sumLevel}) harus sama dengan Jumlah Soal Ditampilkan (${block.question_count}) untuk "${qg.name}".`,
            'error'
          );
          return;
        }
      } else if (qg?.enable_sub_categories && qg.sub_categories && qg.sub_categories.length > 0) {
        const countsMap = block.sub_category_counts || {};
        let sumSubCat = 0;
        for (const sc of qg.sub_categories) {
          const req = Math.max(0, Number(countsMap[sc.id] || 0));
          sumSubCat += req;
          if (req > 0) {
            const avail = groupQuestions.filter(
              (q) => q.sub_category_id === sc.id
            ).length;
            if (req > avail) {
              showToast(
                'Stok Soal Tidak Mencukupi',
                `Sub-Kategori [${sc.code}] pada "${qg.name}" hanya memiliki ${avail} soal di Bank Soal (diminta ${req} soal).`,
                'error'
              );
              return;
            }
          }
        }
        if (sumSubCat > 0 && sumSubCat !== block.question_count) {
          showToast(
            'Validasi Distribusi Sub-Kategori',
            `Total soal per Sub-Kategori (${sumSubCat}) harus sama dengan Jumlah Soal (${block.question_count}) untuk "${qg.name}", atau kosongkan (0 semua) untuk acak penuh.`,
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

    const syncedQuestionBlocks = formState.question_blocks.map((b) => {
      const qg = db.question_groups.find((g) => g.id === b.question_group_id);
      if (
        b.is_random &&
        qg?.is_leveled &&
        qg?.enable_sub_categories &&
        qg.sub_categories &&
        qg.sub_categories.length > 0
      ) {
        const matrix = b.sub_category_level_counts || {};
        let easySum = 0;
        let mediumSum = 0;
        let hardSum = 0;
        const derivedSubCounts: Record<string, number> = {};
        const cleanMatrix: Record<string, { easy: number; medium: number; hard: number }> = {};

        for (const sc of qg.sub_categories) {
          const row = matrix[sc.id];
          const e = Math.max(0, Number(row?.easy || 0));
          const m = Math.max(0, Number(row?.medium || 0));
          const h = Math.max(0, Number(row?.hard || 0));
          easySum += e;
          mediumSum += m;
          hardSum += h;
          const rowTotal = e + m + h;
          if (rowTotal > 0) {
            derivedSubCounts[sc.id] = rowTotal;
            cleanMatrix[sc.id] = { easy: e, medium: m, hard: h };
          }
        }

        const matrixTotal = easySum + mediumSum + hardSum;
        if (matrixTotal > 0) {
          return {
            ...b,
            position_ids: b.position_ids || [],
            position_id: b.position_ids?.[0] || '',
            easy_count: easySum,
            medium_count: mediumSum,
            hard_count: hardSum,
            sub_category_counts: derivedSubCounts,
            sub_category_level_counts: cleanMatrix,
          };
        }
        return {
          ...b,
          position_ids: b.position_ids || [],
          position_id: b.position_ids?.[0] || '',
          sub_category_counts: {},
          sub_category_level_counts: {},
        };
      }

      return {
        ...b,
        position_ids: b.position_ids || [],
        position_id: b.position_ids?.[0] || '',
        sub_category_counts: b.sub_category_counts || {},
        sub_category_level_counts: {},
      };
    });

    const effectiveQuota =
      formState.scheduling_mode === 'Self Asesment'
        ? 1
        : Math.max(1, formState.assessor_quota || 1);
    const allPosIdSet = new Set(db.positions.map((p) => p.id));

    const syncedAssessorRules = formState.assessor_rules.map((r) => {
      const storeIds =
        r.assessor_store_ids && r.assessor_store_ids.length > 0
          ? r.assessor_store_ids
          : ['ALL'];
      const posIds = (r.assessor_position_ids || []).slice(0, effectiveQuota);
      const posIdSet = new Set(posIds);
      const usedAnchors = new Set<string>();
      const cleanSlots: string[][] = [];
      for (const group of r.assessor_position_slots || []) {
        const filtered = Array.from(
          new Set(group.filter((pid) => allPosIdSet.has(pid)))
        );
        if (filtered.length < 2) continue;
        const anchorId = posIdSet.has(filtered[0])
          ? filtered[0]
          : filtered.find((pid) => posIdSet.has(pid));
        if (!anchorId || usedAnchors.has(anchorId)) continue;
        usedAnchors.add(anchorId);
        const normalized = [
          anchorId,
          ...filtered.filter((pid) => pid !== anchorId),
        ];
        if (normalized.length >= 2) {
          cleanSlots.push(normalized);
        }
      }
      const singleTargetPosId = r.target_position_ids?.[0] || '';
      return {
        ...r,
        assessor_store_ids: storeIds,
        assessor_position_ids: posIds,
        assessor_position_slots: cleanSlots,
        target_position_ids: singleTargetPosId ? [singleTargetPosId] : [],
        assessor_store_id: storeIds.includes('ALL') ? 'ALL' : storeIds[0] || 'ALL',
        assessor_position_id: posIds.length === 1 ? posIds[0] : 'ALL',
      };
    });

    const isQuarterlyEnabled =
      formState.scheduling_mode === 'Penilai Random sesuai Komposisi' &&
      Boolean(formState.use_quarterly_role_resolution);
    const resolvedQuarterlyNum = (
      formState.quarterly_resolution_quarter === 1 ||
      formState.quarterly_resolution_quarter === 2 ||
      formState.quarterly_resolution_quarter === 3 ||
      formState.quarterly_resolution_quarter === 4
        ? formState.quarterly_resolution_quarter
        : getCurrentCalendarQuarter()
    ) as 1 | 2 | 3 | 4;
    const resolvedQuarterlyYear = Number(
      formState.quarterly_resolution_year || new Date().getFullYear()
    );

    if (
      isQuarterlyEnabled &&
      (!Number.isFinite(resolvedQuarterlyYear) ||
        resolvedQuarterlyYear < 2000 ||
        resolvedQuarterlyYear > 2100)
    ) {
      showToast(
        'Tahun Acuan Tidak Valid',
        'Masukkan Tahun Acuan Triwulan antara 2000 hingga 2100.',
        'error'
      );
      return;
    }

    const isTrackMonthEnabled = Boolean(formState.track_month_sequence);
    const resolvedMaxTrackingMonths = Number(formState.max_tracking_months ?? 3);

    if (
      isTrackMonthEnabled &&
      (!Number.isInteger(resolvedMaxTrackingMonths) ||
        resolvedMaxTrackingMonths < 1 ||
        resolvedMaxTrackingMonths > 24)
    ) {
      showToast(
        'Jumlah Bulan Tidak Valid',
        'Masukkan Jumlah Bulan Maksimal antara 1 hingga 24.',
        'error'
      );
      return;
    }

    const normalizedFormState: Assessment =
      formState.scheduling_mode === 'Self Asesment'
        ? {
            ...formState,
            question_blocks: syncedQuestionBlocks,
            assessor_quota: 1,
            allow_cross_placement_assessor: false,
            assessor_rules: [],
            use_quarterly_role_resolution: false,
            quarterly_resolution_quarter: undefined,
            quarterly_resolution_year: undefined,
            track_month_sequence: isTrackMonthEnabled,
            max_tracking_months: isTrackMonthEnabled
              ? resolvedMaxTrackingMonths
              : undefined,
          }
        : {
            ...formState,
            assessor_quota:
              formState.scheduling_mode === 'Penilai Massal per Penempatan'
                ? 1
                : Math.max(1, formState.assessor_quota || 1),
            question_blocks: syncedQuestionBlocks,
            assessor_rules: syncedAssessorRules,
            use_quarterly_role_resolution: isQuarterlyEnabled,
            quarterly_resolution_quarter: isQuarterlyEnabled
              ? resolvedQuarterlyNum
              : undefined,
            quarterly_resolution_year: isQuarterlyEnabled
              ? resolvedQuarterlyYear
              : undefined,
            track_month_sequence: isTrackMonthEnabled,
            max_tracking_months: isTrackMonthEnabled
              ? resolvedMaxTrackingMonths
              : undefined,
            require_mass_confirmation:
              formState.scheduling_mode === 'Penilai Massal per Penempatan'
                ? formState.require_mass_confirmation !== false
                : undefined,
          };

    // Sanitize follow-up sentinel value if user enabled switch without picking target
    const cleanFollowUpId =
      normalizedFormState.follow_up_assessment_id &&
      normalizedFormState.follow_up_assessment_id !== '__SELECT__'
        ? normalizedFormState.follow_up_assessment_id
        : undefined;
    normalizedFormState.follow_up_assessment_id = cleanFollowUpId;
    if (!cleanFollowUpId) {
      normalizedFormState.follow_up_label = undefined;
    }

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
      <tr key={asm.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 align-top">
        <td className="px-4 py-3 text-center font-mono text-slate-400 dark:text-slate-500 tabular-nums align-top">
          {rowNumber}
        </td>
        <td className="min-w-[240px] px-4 py-3 whitespace-normal break-words">
          <p className="font-semibold text-slate-900 dark:text-slate-100">{asm.name}</p>
          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            {asm.initial} · {asm.question_blocks.length} blok soal
            {(asm.stage_options?.length || 0) > 0
              ? ` · ${asm.stage_options!.length} tahap`
              : ''}
            {asm.track_month_sequence
              ? ` · Lacak ${asm.max_tracking_months || 3} bln`
              : ''}
          </p>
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
              <span>{ag?.name || 'Tanpa Kelompok Aktif'}</span>
            </button>
          </td>
        )}
        <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{asm.scheduling_mode}</td>
        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
          {asm.scheduling_mode === 'Penilai Massal per Penempatan'
            ? 'Semua'
            : asm.assessor_quota}
        </td>
        <td className="px-4 py-3">
          <SemanticStatusText
            tone={asm.is_active ? 'success' : 'neutral'}
            label={asm.is_active ? 'Aktif' : 'Draf / Non-Aktif'}
          />
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {asm.allow_manual_add ? 'Tambah Manual Ya' : 'Admin Only'} ·{' '}
            {asm.scheduling_mode === 'Self Asesment'
              ? 'Menilai Diri Sendiri'
              : asm.allow_cross_placement_assessor
                ? 'Lintas Toko Ya'
                : 'Satu Toko'}
            {asm.randomize_question_order ? ' · Acak Nomor' : ''}
            {asm.randomize_answer_order ? ' · Acak Jawaban' : ''}
          </p>
        </td>
        <td className="px-4 py-3 text-right whitespace-nowrap">
          <RowActionMenu
            ariaLabel={`Aksi instrumen ${asm.name}`}
            items={[
              {
                key: 'duplicate',
                label: 'Duplikasi',
                icon: <Copy className="h-3.5 w-3.5" />,
                onClick: () => handleDuplicate(asm),
              },
              {
                key: 'edit',
                label: 'Ubah',
                icon: <Edit2 className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                onClick: () => openEdit(asm),
              },
              {
                key: 'delete',
                label: 'Hapus',
                icon: <Trash2 className="h-3.5 w-3.5" />,
                danger: true,
                dividerBefore: true,
                onClick: () => setDeleteTarget({ kind: 'assessment', item: asm }),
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
            aria-label="Buat Penilaian"
            title="Buat Penilaian"
            className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-2 rounded-lg bg-orange-600 sm:px-4 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            <span className="hidden sm:inline">Buat Penilaian</span>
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
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-5 py-4">
            <div className="flex min-w-0 flex-1 items-start sm:items-center gap-3.5">
              <button
                type="button"
                onClick={exitFolder}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Kembali
              </button>

              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-orange-200 dark:border-orange-800/70 bg-orange-50 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400">
                <FolderOpen className="h-5 w-5" />
              </div>

              <div className="min-w-0 flex-1">
                <nav
                  aria-label="Breadcrumb folder penilaian"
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
                <h2 className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  {selectedFolder.name}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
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
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:border-orange-200 dark:hover:border-orange-800 hover:bg-orange-50 dark:hover:bg-orange-950/40 hover:text-orange-700 dark:hover:text-orange-300 cursor-pointer whitespace-nowrap"
                >
                  <Settings className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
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
              <span className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                Menampilkan{' '}
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  {folderTable.totalItems}
                </strong>{' '}
                dari{' '}
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  {selectedFolder.totalCount}
                </strong>{' '}
                instrumen di kelompok ini
              </span>
            }
          />

          {selectedFolder.totalCount === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              <p className="font-medium text-slate-700 dark:text-slate-300">
                Belum ada instrumen penilaian di kelompok &ldquo;{selectedFolder.name}
                &rdquo;.
              </p>
              <p className="mt-1 text-slate-500 dark:text-slate-400">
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
                  <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="min-w-[48px] w-12 px-4 py-2.5 font-semibold text-center">No</th>
                      <SortableTh
                        label="Inisial & Nama Penilaian"
                        sortKey="name"
                        sort={folderSort.sort}
                        onToggle={folderSort.toggleSort}
                        className="min-w-[240px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Tipe / Mode"
                        sortKey="mode"
                        sort={folderSort.sort}
                        onToggle={folderSort.toggleSort}
                        className="min-w-[130px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Kuota Penilai"
                        sortKey="quota"
                        sort={folderSort.sort}
                        onToggle={folderSort.toggleSort}
                        align="right"
                        className="min-w-[110px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Status & Flags"
                        sortKey="status"
                        sort={folderSort.sort}
                        onToggle={folderSort.toggleSort}
                        className="min-w-[200px] px-4 py-2.5"
                      />
                      <th className="min-w-[68px] px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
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
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                  <span>
                    Pencarian global:{' '}
                    <strong className="font-semibold text-slate-900 dark:text-slate-100">
                      {globalTable.totalItems}
                    </strong>{' '}
                    instrumen ditemukan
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
                    {db.assessments.length}
                  </strong>{' '}
                  total instrumen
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
                          <ReorderButtons
                            canMoveUp={nonVirtualIdx > 0}
                            canMoveDown={nonVirtualIdx < nonVirtualCount - 1}
                            onMoveUp={() => moveAssessmentGroup(section.id, 'up')}
                            onMoveDown={() => moveAssessmentGroup(section.id, 'down')}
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
                              label: 'Tambah Penilaian',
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
                    Kelompok Penilaian yang cocok ({matchingFoldersInGlobalSearch.length})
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
                          ({sec.totalCount} instrumen)
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full min-w-[1080px] border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="min-w-[48px] w-12 px-4 py-2.5 font-semibold text-center">No</th>
                      <SortableTh
                        label="Inisial & Nama Penilaian"
                        sortKey="name"
                        sort={globalSort.sort}
                        onToggle={globalSort.toggleSort}
                        className="min-w-[240px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Kelompok"
                        sortKey="group"
                        sort={globalSort.sort}
                        onToggle={globalSort.toggleSort}
                        className="min-w-[160px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Tipe / Mode"
                        sortKey="mode"
                        sort={globalSort.sort}
                        onToggle={globalSort.toggleSort}
                        className="min-w-[130px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Kuota Penilai"
                        sortKey="quota"
                        sort={globalSort.sort}
                        onToggle={globalSort.toggleSort}
                        align="right"
                        className="min-w-[110px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Status & Flags"
                        sortKey="status"
                        sort={globalSort.sort}
                        onToggle={globalSort.toggleSort}
                        className="min-w-[200px] px-4 py-2.5"
                      />
                      <th className="min-w-[68px] px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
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
        subtitle="Perubahan nama, catatan, dan kelompok soal acuan otomatis tersinkron ke Kelompok Penilaian."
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
              rows={3}
              value={groupFormNotes}
              onChange={(e) => setGroupFormNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
              required
            />
          </div>

          <DefaultQuestionGroupsEditor
            value={groupFormDefaultQgs}
            questionGroups={db.question_groups}
            onChange={setGroupFormDefaultQgs}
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
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">1. Informasi Utama</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Kelompok Penilaian
                  </label>
                  <SearchableSelect
                    ariaLabel="Kelompok Penilaian"
                    value={formState.assessment_group_id}
                    onChange={(val) => {
                      if (!editingId && !blocksCustomizedManually) {
                        const blueprintBlocks = buildBlocksFromGroupBlueprint(val);
                        if (blueprintBlocks.length > 0) {
                          setFormState({
                            ...formState,
                            assessment_group_id: val,
                            question_blocks: blueprintBlocks,
                          });
                          showToast(
                            'Blok Soal Terisi Otomatis',
                            `${blueprintBlocks.length} blok soal dimuat dari acuan Kelompok Penilaian.`,
                            'info'
                          );
                          return;
                        }
                      }
                      setFormState({
                        ...formState,
                        assessment_group_id: val,
                      });
                    }}
                    options={db.assessment_groups.map((ag) => ({
                      value: ag.id,
                      label: ag.name,
                    }))}
                    searchPlaceholder="Cari kelompok penilaian..."
                    searchable={true}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Inisial
                  </label>
                  <input
                    type="text"
                    value={formState.initial}
                    onChange={(e) =>
                      setFormState({ ...formState, initial: e.target.value })
                    }
                    placeholder="Contoh: KPI-HOD"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Nama Penilaian
                  </label>
                  <input
                    type="text"
                    value={formState.name}
                    onChange={(e) =>
                      setFormState({ ...formState, name: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Tipe Penilaian
                  </label>
                  <SearchableSelect
                    ariaLabel="Tipe Penilaian"
                    value={formState.scheduling_mode}
                    onChange={(val) => {
                      const nextMode = val as AssessmentSchedulingMode;
                      setFormState({
                        ...formState,
                        scheduling_mode: nextMode,
                        assessor_quota:
                          nextMode === 'Self Asesment' ||
                          nextMode === 'Penilai Massal per Penempatan'
                            ? 1
                            : Math.max(1, formState.assessor_quota || 1),
                        allow_cross_placement_assessor:
                          nextMode === 'Self Asesment'
                            ? false
                            : formState.allow_cross_placement_assessor,
                        assessor_rules:
                          nextMode === 'Self Asesment' ? [] : formState.assessor_rules,
                        use_quarterly_role_resolution:
                          nextMode === 'Penilai Random sesuai Komposisi'
                            ? Boolean(formState.use_quarterly_role_resolution)
                            : false,
                        quarterly_resolution_quarter:
                          nextMode === 'Penilai Random sesuai Komposisi'
                            ? formState.quarterly_resolution_quarter ||
                              getCurrentCalendarQuarter()
                            : undefined,
                        quarterly_resolution_year:
                          nextMode === 'Penilai Random sesuai Komposisi'
                            ? formState.quarterly_resolution_year ||
                              new Date().getFullYear()
                            : undefined,
                        require_mass_confirmation:
                          nextMode === 'Penilai Massal per Penempatan'
                            ? formState.require_mass_confirmation !== false
                            : formState.require_mass_confirmation,
                      });
                    }}
                    options={[
                      {
                        value: 'Penilai Random sesuai Komposisi',
                        label: 'Penilai Random',
                      },
                      {
                        value: 'Penilai Massal per Penempatan',
                        label: 'Penilai Massal per Penempatan',
                      },
                      { value: 'Penilai Spesifik', label: 'Penilai Spesifik' },
                      {
                        value: 'Self Asesment',
                        label: 'Self Asesment (Menilai Diri Sendiri)',
                      },
                    ]}
                    searchable={false}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Jumlah Penilai (Kuota)
                    {formState.scheduling_mode === 'Self Asesment' && (
                      <span className="ml-1.5 text-[11px] font-normal text-orange-700 dark:text-orange-400">
                        (Otomatis 1 untuk Self Asesment)
                      </span>
                    )}
                    {formState.scheduling_mode === 'Penilai Massal per Penempatan' && (
                      <span className="ml-1.5 text-[11px] font-normal text-orange-700 dark:text-orange-400">
                        (Otomatis Semua Karyawan sesuai cakupan)
                      </span>
                    )}
                  </label>
                  {formState.scheduling_mode === 'Penilai Massal per Penempatan' ? (
                    <div className="space-y-1">
                      <div className="flex h-10 w-full items-center justify-between rounded-lg border border-orange-200 dark:border-orange-900/70 bg-orange-50/70 dark:bg-orange-950/30 px-3 text-sm font-semibold text-orange-900 dark:text-orange-200">
                        <span>Semua Penilai</span>
                        <span className="text-[11px] font-normal text-orange-700 dark:text-orange-400">
                          Tanpa batas kuota
                        </span>
                      </div>
                      <p className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                        Leader dinilai semua karyawan di toko efektifnya; AM/SR di toko tanggungan/pilihan; HC pada Jenis Lokasi &amp; Lokasi terpilih — kecuali diri sendiri dan yang dinonaktifkan sebagai penilai di Master Karyawan.
                      </p>
                    </div>
                  ) : (
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={
                      formState.scheduling_mode === 'Self Asesment'
                        ? 1
                        : formState.assessor_quota || ''
                    }
                    readOnly={formState.scheduling_mode === 'Self Asesment'}
                    disabled={formState.scheduling_mode === 'Self Asesment'}
                    onChange={(e) => {
                      const rawStr = e.target.value;
                      if (rawStr === '') {
                        setFormState({ ...formState, assessor_quota: 0 });
                        return;
                      }
                      const nextQuota = Math.min(
                        50,
                        Math.max(1, Math.floor(Number(rawStr) || 1))
                      );
                      let trimmedAny = false;
                      const updatedRules = formState.assessor_rules.map((r) => {
                        const curPosIds = r.assessor_position_ids || [];
                        if (curPosIds.length <= nextQuota) return r;
                        trimmedAny = true;
                        const trimmedPosIds = curPosIds.slice(0, nextQuota);
                        const trimmedSet = new Set(trimmedPosIds);
                        const prunedSlots = (r.assessor_position_slots || []).filter(
                          (g) => g.length >= 2 && trimmedSet.has(g[0])
                        );
                        return {
                          ...r,
                          assessor_position_ids: trimmedPosIds,
                          assessor_position_slots: prunedSlots,
                          assessor_position_id:
                            trimmedPosIds.length === 1 ? trimmedPosIds[0] : 'ALL',
                        };
                      });
                      if (
                        activeAltSlot &&
                        !updatedRules[
                          activeAltSlot.ruleIdx
                        ]?.assessor_position_ids?.includes(activeAltSlot.anchorPosId)
                      ) {
                        setActiveAltSlot(null);
                        setAltSlotSearch('');
                      }
                      setFormState({
                        ...formState,
                        assessor_quota: nextQuota,
                        assessor_rules: updatedRules,
                      });
                      if (trimmedAny) {
                        showToast(
                          'Jabatan Penilai Disesuaikan',
                          `Pilihan jabatan penilai otomatis dipangkas mengikuti kuota baru (${nextQuota}).`,
                          'warning'
                        );
                      }
                    }}
                    onBlur={() => {
                      if (
                        formState.scheduling_mode !== 'Self Asesment' &&
                        (!formState.assessor_quota || formState.assessor_quota < 1)
                      ) {
                        const nextQuota = 1;
                        let trimmedAny = false;
                        const updatedRules = formState.assessor_rules.map((r) => {
                          const curPosIds = r.assessor_position_ids || [];
                          if (curPosIds.length <= nextQuota) return r;
                          trimmedAny = true;
                          const trimmedPosIds = curPosIds.slice(0, nextQuota);
                          const trimmedSet = new Set(trimmedPosIds);
                          const prunedSlots = (r.assessor_position_slots || []).filter(
                            (g) => g.length >= 2 && trimmedSet.has(g[0])
                          );
                          return {
                            ...r,
                            assessor_position_ids: trimmedPosIds,
                            assessor_position_slots: prunedSlots,
                            assessor_position_id:
                              trimmedPosIds.length === 1 ? trimmedPosIds[0] : 'ALL',
                          };
                        });
                        setFormState({
                          ...formState,
                          assessor_quota: nextQuota,
                          assessor_rules: updatedRules,
                        });
                        if (trimmedAny) {
                          showToast(
                            'Jabatan Penilai Disesuaikan',
                            'Pilihan jabatan penilai otomatis dipangkas menjadi 1 mengikuti kuota minimum.',
                            'warning'
                          );
                        }
                      }
                    }}
                    className={`w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm font-mono ${
                      formState.scheduling_mode === 'Self Asesment'
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                        : ''
                    }`}
                    required
                  />
                  )}
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Deskripsi
                  </label>
                  <textarea
                    rows={2}
                    value={formState.description}
                    onChange={(e) =>
                      setFormState({ ...formState, description: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-xs font-semibold text-slate-700 dark:text-slate-300">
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
                <div className="space-y-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(formState.randomize_answer_order)}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          randomize_answer_order: e.target.checked,
                        })
                      }
                      className="accent-orange-600 h-4 w-4"
                    />
                    Acak Urutan Jawaban (Khusus Pilihan Ganda · Konsisten per penugasan)
                  </label>
                  <p className="pl-6 text-[11px] text-slate-500 dark:text-slate-400">
                    Hanya mengacak opsi Pilihan Ganda (kunci jawaban &amp; skor tetap akurat). Kuesioner skala 1–4/1–5 dan Essay tetap berurutan. Hindari teks seperti &quot;Semua jawaban benar&quot; atau awalan &quot;A.&quot; di dalam opsi.
                  </p>
                </div>
              </div>

              {formState.scheduling_mode === 'Penilai Massal per Penempatan' && (
                <div className="rounded-lg border border-orange-200 dark:border-orange-800/70 bg-orange-50/40 dark:bg-orange-950/25 p-3">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formState.require_mass_confirmation !== false}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          require_mass_confirmation: e.target.checked,
                        })
                      }
                      className="accent-orange-600 h-4 w-4 mt-0.5 shrink-0"
                    />
                    <span className="space-y-0.5">
                      <span className="block text-xs font-bold text-slate-900 dark:text-slate-100">
                        Wajibkan Konfirmasi Target &amp; Cakupan Penilai saat Penjadwalan
                      </span>
                      <span className="block text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                        Saat aktif, Admin dapat mengonfirmasi daftar orang yang dinilai per orang (termasuk pengecualian status <strong>Refresh</strong> dan penyertaan peran paralel <strong>Magang/PLT</strong>) serta memilih multi Jenis Lokasi &amp; multi Lokasi Penempatan Penilai (misalnya hanya 10 dari 21 toko untuk HC tertentu). Jika dimatikan, penjadwalan kembali ke mode cepat 1 target &amp; 1 toko penilai.
                      </span>
                    </span>
                  </label>
                </div>
              )}

              {/* Urutan / Tahap Penilaian (Opsional, misal Magang ke-1, ke-2) */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Urutan / Tahap Penilaian (Opsional)
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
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
                      className="rounded-lg border border-orange-200 dark:border-orange-800/70 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-orange-700 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/40 cursor-pointer whitespace-nowrap"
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
                    className="flex-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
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
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    + Tambah Tahap
                  </button>
                </div>

                {(formState.stage_options?.length || 0) > 0 && (
                  <div className="space-y-1.5">
                    {formState.stage_options!.map((stage, idx) => (
                      <div
                        key={`${stage}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                      >
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          <span className="font-mono text-slate-400 dark:text-slate-500 mr-2">{idx + 1}.</span>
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
                            className="rounded p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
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
                            className="rounded p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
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
                            className="rounded p-1 text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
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

              {/* Pelacakan Bulan ke-n (Opsional) */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Pelacakan Bulan ke-n (Opsional)
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Aktifkan jika instrumen ini perlu mencatat progres per bulan evaluasi (misal Bulan ke-1 s.d. Bulan ke-3) terpisah dari periode kalender atau Triwulan.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(formState.track_month_sequence)}
                    aria-label="Aktifkan Pelacakan Bulan ke-n"
                    onClick={() => {
                      const nextOn = !formState.track_month_sequence;
                      setFormState({
                        ...formState,
                        track_month_sequence: nextOn,
                        max_tracking_months:
                          formState.max_tracking_months &&
                          formState.max_tracking_months >= 1
                            ? formState.max_tracking_months
                            : 3,
                      });
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      formState.track_month_sequence ? 'bg-orange-600' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white dark:bg-slate-900 shadow transition-transform ${
                        formState.track_month_sequence
                          ? 'translate-x-6'
                          : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {formState.track_month_sequence && (
                  <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:items-end">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Jumlah Bulan Maksimal (1–24)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={24}
                        value={formState.max_tracking_months ?? 3}
                        onChange={(e) =>
                          setFormState({
                            ...formState,
                            max_tracking_months: Number(e.target.value),
                          })
                        }
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-800 dark:text-slate-200"
                      />
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 pb-1">
                      Opsi wajib di Jadwal:{' '}
                      <strong className="font-semibold text-slate-700 dark:text-slate-300">
                        {(() => {
                          const maxM = Math.max(
                            1,
                            Math.min(24, Number(formState.max_tracking_months || 3))
                          );
                          return maxM === 1
                            ? 'Bulan ke-1'
                            : maxM <= 3
                              ? Array.from({ length: maxM }, (_, i) => `Bulan ke-${i + 1}`).join(
                                  ' · '
                                )
                              : `Bulan ke-1 s.d. Bulan ke-${maxM}`;
                        })()}
                      </strong>
                    </p>
                  </div>
                )}
              </div>

              <FollowUpConfigSection
                formState={formState}
                editingId={editingId}
                allAssessments={db.assessments}
                positions={db.positions}
                onChange={setFormState}
              />
            </div>

            {/* Card 2: Kelompok Pertanyaan Penilaian (Multi-blok) */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  2. Kelompok Pertanyaan Penilaian
                </h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(db.assessment_groups.find(
                    (g) => g.id === formState.assessment_group_id
                  )?.default_question_group_ids?.length || 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const blueprintBlocks = buildBlocksFromGroupBlueprint(
                          formState.assessment_group_id
                        );
                        const existingQgIds = new Set(
                          formState.question_blocks.map((b) => b.question_group_id)
                        );
                        const additions = blueprintBlocks.filter(
                          (b) => !existingQgIds.has(b.question_group_id)
                        );
                        if (additions.length === 0) {
                          showToast(
                            'Sudah Sinkron',
                            'Semua kelompok soal acuan dari Kelompok Penilaian sudah ada di blok soal.',
                            'info'
                          );
                          return;
                        }
                        setBlocksCustomizedManually(true);
                        setFormState({
                          ...formState,
                          question_blocks: [...formState.question_blocks, ...additions],
                        });
                        showToast(
                          'Blok Soal Ditambahkan',
                          `${additions.length} blok soal baru ditambahkan dari acuan Kelompok Penilaian.`
                        );
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 px-3 py-1 text-xs font-semibold text-orange-700 dark:text-orange-400 hover:bg-orange-100 dark:hover:bg-orange-900/50 cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Muat dari Kelompok
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setBlocksCustomizedManually(true);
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
                            sub_category_counts: {},
                            sub_category_level_counts: {},
                          },
                        ],
                      });
                    }}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    + Tambah Blok Soal
                  </button>
                </div>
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
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-3 text-xs"
                  >
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 items-end">
                      <div className="sm:col-span-6">
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Kelompok Pertanyaan
                        </label>
                        <SearchableSelect
                          ariaLabel="Kelompok Pertanyaan"
                          value={block.question_group_id}
                          onChange={(val) => {
                            setBlocksCustomizedManually(true);
                            const next = [...formState.question_blocks];
                            next[idx] = {
                              ...block,
                              question_group_id: val,
                              selected_question_ids: [],
                              easy_count: 0,
                              medium_count: 0,
                              hard_count: 0,
                              sub_category_counts: {},
                              sub_category_level_counts: {},
                            };
                            setFormState({ ...formState, question_blocks: next });
                            setBlockCapNotices((prev) => {
                              const copy = { ...prev };
                              delete copy[block.id];
                              return copy;
                            });
                          }}
                          options={db.question_groups.map((g) => ({
                            value: g.id,
                            label: `${g.name} (${g.is_leveled ? 'Berlevel' : 'Non-Level'}${
                              g.enable_sub_categories && g.sub_categories?.length
                                ? ` · ${g.sub_categories.length} Sub-Kategori`
                                : ''
                            })`,
                          }))}
                          searchPlaceholder="Cari kelompok pertanyaan..."
                          searchable={true}
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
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
                              question_count: Math.max(
                                0,
                                Math.floor(Number(e.target.value) || 0)
                              ),
                            };
                            setFormState({ ...formState, question_blocks: next });
                            setBlockCapNotices((prev) => {
                              const copy = { ...prev };
                              delete copy[block.id];
                              return copy;
                            });
                          }}
                          className="w-full h-10 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-2 font-mono tabular-nums"
                        />
                      </div>

                      <div className="sm:col-span-2 flex h-10 items-center">
                        <label className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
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
                            className="rounded-lg p-1.5 text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-700 dark:hover:text-red-300 cursor-pointer"
                            title="Hapus blok soal"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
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

                    {(() => {
                      if (!block.is_random) return null;
                      const targetCount = Math.max(
                        0,
                        Math.floor(Number(block.question_count) || 0)
                      );
                      const setCapNotice = (
                        scope: 'matrix' | 'level' | 'subcat',
                        msg: string | null
                      ) => {
                        setBlockCapNotices((prev) => {
                          if (!msg) {
                            if (!(block.id in prev)) return prev;
                            const copy = { ...prev };
                            delete copy[block.id];
                            return copy;
                          }
                          return { ...prev, [block.id]: { scope, message: msg } };
                        });
                      };
                      const capNotice = blockCapNotices[block.id];

                      const availGroupEasy = groupQuestions.filter(
                        (q) => normalizeQuestionLevel(q.level) === 'Menengah'
                      ).length;
                      const availGroupMedium = groupQuestions.filter(
                        (q) => normalizeQuestionLevel(q.level) === 'Menengah-Sulit'
                      ).length;
                      const availGroupHard = groupQuestions.filter(
                        (q) => normalizeQuestionLevel(q.level) === 'Sulit'
                      ).length;

                      const renderLevelDistributionEditor = (titleText: string) => {
                        const reqEasy = Math.max(0, Math.floor(Number(block.easy_count || 0)));
                        const reqMedium = Math.max(0, Math.floor(Number(block.medium_count || 0)));
                        const reqHard = Math.max(0, Math.floor(Number(block.hard_count || 0)));
                        const sumLevel = reqEasy + reqMedium + reqHard;
                        const remaining = targetCount - sumLevel;
                        const isOverQuota = sumLevel > targetCount;

                        const levelFields: Array<{
                          key: 'easy_count' | 'medium_count' | 'hard_count';
                          label: string;
                          value: number;
                          stock: number;
                          otherSum: number;
                        }> = [
                          {
                            key: 'easy_count',
                            label: 'Menengah',
                            value: reqEasy,
                            stock: availGroupEasy,
                            otherSum: reqMedium + reqHard,
                          },
                          {
                            key: 'medium_count',
                            label: 'Menengah-Sulit',
                            value: reqMedium,
                            stock: availGroupMedium,
                            otherSum: reqEasy + reqHard,
                          },
                          {
                            key: 'hard_count',
                            label: 'Sulit',
                            value: reqHard,
                            stock: availGroupHard,
                            otherSum: reqEasy + reqMedium,
                          },
                        ];

                        const handleAutoTrimLevel = () => {
                          let excess = sumLevel - targetCount;
                          if (excess <= 0) return;
                          let nextHard = reqHard;
                          let nextMedium = reqMedium;
                          let nextEasy = reqEasy;

                          const cutHard = Math.min(nextHard, excess);
                          nextHard -= cutHard;
                          excess -= cutHard;

                          const cutMedium = Math.min(nextMedium, excess);
                          nextMedium -= cutMedium;
                          excess -= cutMedium;

                          const cutEasy = Math.min(nextEasy, excess);
                          nextEasy -= cutEasy;

                          const next = [...formState.question_blocks];
                          next[idx] = {
                            ...block,
                            easy_count: nextEasy,
                            medium_count: nextMedium,
                            hard_count: nextHard,
                          };
                          setFormState({ ...formState, question_blocks: next });
                          setCapNotice('level', null);
                        };

                        return (
                          <div className="rounded-lg bg-white dark:bg-slate-900 p-3 border border-slate-200 dark:border-slate-800 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                {titleText}
                              </span>
                              <span
                                className={`text-[11px] font-mono tabular-nums ${
                                  isOverQuota
                                    ? 'text-red-600 dark:text-red-400 font-semibold'
                                    : sumLevel === targetCount && targetCount > 0
                                      ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                      : 'text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                Terisi: <strong>{sumLevel}</strong> / {targetCount} soal ·{' '}
                                {isOverQuota
                                  ? `Lebih ${sumLevel - targetCount}`
                                  : remaining === 0
                                    ? 'Kuota penuh'
                                    : `Sisa ${remaining}`}
                              </span>
                            </div>

                            {isOverQuota && (
                              <div className="rounded-lg border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/40 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-red-700 dark:text-red-400">
                                <span>
                                  Total distribusi ({sumLevel} soal) melebihi Jumlah Soal ({targetCount} soal) sebanyak{' '}
                                  <strong className="font-mono tabular-nums">
                                    +{sumLevel - targetCount}
                                  </strong>{' '}
                                  soal. Kurangi isian atau klik Sesuaikan Otomatis.
                                </span>
                                <button
                                  type="button"
                                  onClick={handleAutoTrimLevel}
                                  className="rounded border border-red-300 dark:border-red-700/80 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/50 cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  Sesuaikan Otomatis
                                </button>
                              </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                              {levelFields.map((field) => {
                                const quotaRoom = Math.max(0, targetCount - field.otherSum);
                                const maxAllowed = Math.min(field.stock, quotaRoom);
                                const helpText = formatQuotaMaxCaption({
                                  maxAllowed,
                                  quotaRoom,
                                  bankStock: field.stock,
                                  targetTotal: targetCount,
                                  currentVal: field.value,
                                });
                                const isStockShort = field.value > field.stock;

                                return (
                                  <div key={field.key}>
                                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-0.5">
                                      {field.label}{' '}
                                      <span className="text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                                        (Stok: {field.stock})
                                      </span>
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      max={maxAllowed}
                                      value={field.value}
                                      onChange={(e) => {
                                        const res = clampQuotaInput({
                                          rawValue: Number(e.target.value),
                                          currentValue: field.value,
                                          otherSum: field.otherSum,
                                          targetTotal: targetCount,
                                          bankStock: field.stock,
                                          fieldLabel: field.label,
                                        });
                                        const next = [...formState.question_blocks];
                                        next[idx] = {
                                          ...block,
                                          [field.key]: res.value,
                                        };
                                        setFormState({ ...formState, question_blocks: next });
                                        setCapNotice('level', res.notice);
                                      }}
                                      aria-label={field.label}
                                      className={`w-full rounded border px-2 py-1 font-mono tabular-nums ${
                                        isStockShort || isOverQuota
                                          ? 'border-red-300 dark:border-red-700/80 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400'
                                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                                      }`}
                                    />
                                    <div
                                      className={`mt-1 text-[10px] font-mono tabular-nums ${
                                        quotaRoom === 0 && field.value === 0
                                          ? 'text-amber-700 dark:text-amber-400'
                                          : maxAllowed < field.stock
                                            ? 'text-slate-500 dark:text-slate-400'
                                            : 'text-slate-400 dark:text-slate-500'
                                      }`}
                                    >
                                      {helpText}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            {capNotice?.scope === 'level' && (
                              <div className="rounded border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
                                {capNotice.message}
                              </div>
                            )}
                          </div>
                        );
                      };

                      if (
                        qg?.is_leveled &&
                        qg?.enable_sub_categories &&
                        qg.sub_categories &&
                        qg.sub_categories.length > 0
                      ) {
                        const subCategories = qg.sub_categories || [];
                        const matrix = block.sub_category_level_counts || {};
                        const rows = subCategories.map((sc) => {
                          const rowCounts = matrix[sc.id] || {
                            easy: 0,
                            medium: 0,
                            hard: 0,
                          };
                          const reqEasy = Math.max(0, Math.floor(Number(rowCounts.easy || 0)));
                          const reqMedium = Math.max(0, Math.floor(Number(rowCounts.medium || 0)));
                          const reqHard = Math.max(0, Math.floor(Number(rowCounts.hard || 0)));
                          const availEasy = groupQuestions.filter(
                            (q) =>
                              q.sub_category_id === sc.id &&
                              normalizeQuestionLevel(q.level) === 'Menengah'
                          ).length;
                          const availMedium = groupQuestions.filter(
                            (q) =>
                              q.sub_category_id === sc.id &&
                              normalizeQuestionLevel(q.level) === 'Menengah-Sulit'
                          ).length;
                          const availHard = groupQuestions.filter(
                            (q) =>
                              q.sub_category_id === sc.id &&
                              normalizeQuestionLevel(q.level) === 'Sulit'
                          ).length;
                          return {
                            sc,
                            reqEasy,
                            reqMedium,
                            reqHard,
                            reqTotal: reqEasy + reqMedium + reqHard,
                            availEasy,
                            availMedium,
                            availHard,
                            availTotal: availEasy + availMedium + availHard,
                          };
                        });

                        const totalEasy = rows.reduce((acc, r) => acc + r.reqEasy, 0);
                        const totalMedium = rows.reduce((acc, r) => acc + r.reqMedium, 0);
                        const totalHard = rows.reduce((acc, r) => acc + r.reqHard, 0);
                        const matrixTotal = totalEasy + totalMedium + totalHard;
                        const matrixRemaining = targetCount - matrixTotal;
                        const isMatrixOverQuota = matrixTotal > 0 && matrixTotal > targetCount;

                        const stockEasy = rows.reduce((acc, r) => acc + r.availEasy, 0);
                        const stockMedium = rows.reduce((acc, r) => acc + r.availMedium, 0);
                        const stockHard = rows.reduce((acc, r) => acc + r.availHard, 0);
                        const stockTotal = stockEasy + stockMedium + stockHard;

                        const applyMatrixUpdate = (
                          updatedMatrix: Record<
                            string,
                            { easy: number; medium: number; hard: number }
                          >
                        ) => {
                          const nextEasy = subCategories.reduce(
                            (acc, s) => acc + Math.max(0, Number(updatedMatrix[s.id]?.easy || 0)),
                            0
                          );
                          const nextMedium = subCategories.reduce(
                            (acc, s) => acc + Math.max(0, Number(updatedMatrix[s.id]?.medium || 0)),
                            0
                          );
                          const nextHard = subCategories.reduce(
                            (acc, s) => acc + Math.max(0, Number(updatedMatrix[s.id]?.hard || 0)),
                            0
                          );
                          const nextTotal = nextEasy + nextMedium + nextHard;
                          const nextSubCounts: Record<string, number> = {};
                          for (const s of subCategories) {
                            const r = updatedMatrix[s.id];
                            if (r) {
                              const sum = r.easy + r.medium + r.hard;
                              if (sum > 0) nextSubCounts[s.id] = sum;
                            }
                          }
                          const next = [...formState.question_blocks];
                          next[idx] = {
                            ...block,
                            sub_category_level_counts: updatedMatrix,
                            ...(nextTotal > 0
                              ? {
                                  easy_count: nextEasy,
                                  medium_count: nextMedium,
                                  hard_count: nextHard,
                                  sub_category_counts: nextSubCounts,
                                }
                              : {
                                  sub_category_counts: {},
                                }),
                          };
                          setFormState({ ...formState, question_blocks: next });
                        };

                        const updateMatrixCell = (
                          subCatId: string,
                          subCatCode: string,
                          levelKey: 'easy' | 'medium' | 'hard',
                          levelLabel: string,
                          bankStock: number,
                          rawVal: number
                        ) => {
                          const currentRow = matrix[subCatId] || {
                            easy: 0,
                            medium: 0,
                            hard: 0,
                          };
                          const currentVal = Math.max(
                            0,
                            Math.floor(Number(currentRow[levelKey] || 0))
                          );
                          const otherSum = Math.max(0, matrixTotal - currentVal);
                          const res = clampQuotaInput({
                            rawValue: rawVal,
                            currentValue: currentVal,
                            otherSum,
                            targetTotal: targetCount,
                            bankStock,
                            fieldLabel: `Sel [${subCatCode}] ${levelLabel}`,
                          });

                          const updatedMatrix: Record<
                            string,
                            { easy: number; medium: number; hard: number }
                          > = {};
                          for (const s of subCategories) {
                            const prevRow = matrix[s.id] || {
                              easy: 0,
                              medium: 0,
                              hard: 0,
                            };
                            updatedMatrix[s.id] = {
                              easy: Math.max(0, Math.floor(Number(prevRow.easy || 0))),
                              medium: Math.max(0, Math.floor(Number(prevRow.medium || 0))),
                              hard: Math.max(0, Math.floor(Number(prevRow.hard || 0))),
                            };
                          }
                          updatedMatrix[subCatId][levelKey] = res.value;
                          applyMatrixUpdate(updatedMatrix);
                          setCapNotice('matrix', res.notice);
                        };

                        const handleAutoTrimMatrix = () => {
                          let excess = matrixTotal - targetCount;
                          if (excess <= 0) return;
                          const trimmedMatrix: Record<
                            string,
                            { easy: number; medium: number; hard: number }
                          > = {};
                          for (const s of subCategories) {
                            const prevRow = matrix[s.id] || {
                              easy: 0,
                              medium: 0,
                              hard: 0,
                            };
                            trimmedMatrix[s.id] = {
                              easy: Math.max(0, Math.floor(Number(prevRow.easy || 0))),
                              medium: Math.max(0, Math.floor(Number(prevRow.medium || 0))),
                              hard: Math.max(0, Math.floor(Number(prevRow.hard || 0))),
                            };
                          }
                          for (let i = subCategories.length - 1; i >= 0 && excess > 0; i--) {
                            const scId = subCategories[i].id;
                            for (const key of ['hard', 'medium', 'easy'] as const) {
                              if (excess <= 0) break;
                              const cur = trimmedMatrix[scId][key];
                              const cut = Math.min(cur, excess);
                              trimmedMatrix[scId][key] = cur - cut;
                              excess -= cut;
                            }
                          }
                          applyMatrixUpdate(trimmedMatrix);
                          setCapNotice('matrix', null);
                        };

                        return (
                          <div className="space-y-2.5">
                            <div className="rounded-lg bg-white dark:bg-slate-900 p-3 border border-slate-200 dark:border-slate-800 space-y-2.5">
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div>
                                  <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                                    Matriks Kuota Random: Sub-Kategori × Level (Opsional)
                                  </div>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Isi jumlah soal per dimensi dan tingkat kesulitan. Biarkan 0 semua jika ingin memakai distribusi level global.
                                  </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  <span
                                    className={`text-[11px] font-mono tabular-nums ${
                                      isMatrixOverQuota
                                        ? 'text-red-600 dark:text-red-400 font-semibold'
                                        : matrixTotal === targetCount && targetCount > 0
                                          ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                          : matrixTotal > 0 && matrixTotal !== targetCount
                                            ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                            : 'text-slate-700 dark:text-slate-300'
                                    }`}
                                  >
                                    Terisi: <strong>{matrixTotal}</strong> / {targetCount} soal ·{' '}
                                    {isMatrixOverQuota
                                      ? `Lebih ${matrixTotal - targetCount}`
                                      : matrixRemaining === 0
                                        ? 'Kuota penuh'
                                        : `Sisa ${matrixRemaining}`}
                                  </span>
                                  {matrixTotal > 0 && matrixTotal < targetCount && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const next = [...formState.question_blocks];
                                        next[idx] = {
                                          ...block,
                                          question_count: matrixTotal,
                                          easy_count: totalEasy,
                                          medium_count: totalMedium,
                                          hard_count: totalHard,
                                        };
                                        setFormState({ ...formState, question_blocks: next });
                                        setCapNotice('matrix', null);
                                      }}
                                      className="rounded border border-orange-300 dark:border-orange-700 bg-orange-50 dark:bg-orange-950/40 px-2 py-1 text-[11px] font-semibold text-orange-700 dark:text-orange-400 hover:bg-orange-100 dark:hover:bg-orange-900/50 cursor-pointer whitespace-nowrap shrink-0"
                                    >
                                      Terapkan ke Jumlah Soal
                                    </button>
                                  )}
                                  {matrixTotal > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const next = [...formState.question_blocks];
                                        next[idx] = {
                                          ...block,
                                          sub_category_level_counts: {},
                                          sub_category_counts: {},
                                        };
                                        setFormState({ ...formState, question_blocks: next });
                                        setCapNotice('matrix', null);
                                      }}
                                      className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
                                    >
                                      Reset Matriks
                                    </button>
                                  )}
                                </div>
                              </div>

                              {isMatrixOverQuota && (
                                <div className="rounded-lg border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/40 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-red-700 dark:text-red-400">
                                  <span>
                                    Total matriks ({matrixTotal} soal) melebihi Jumlah Soal ({targetCount} soal) sebanyak{' '}
                                    <strong className="font-mono tabular-nums">
                                      +{matrixTotal - targetCount}
                                    </strong>{' '}
                                    soal. Kurangi sel atau klik Sesuaikan Otomatis.
                                  </span>
                                  <button
                                    type="button"
                                    onClick={handleAutoTrimMatrix}
                                    className="rounded border border-red-300 dark:border-red-700/80 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/50 cursor-pointer whitespace-nowrap shrink-0"
                                  >
                                    Sesuaikan Otomatis
                                  </button>
                                </div>
                              )}

                              <div className="overflow-x-auto rounded border border-slate-200 dark:border-slate-800">
                                <table className="w-full border-collapse text-xs">
                                  <thead>
                                    <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
                                      <th className="py-1.5 px-2.5 text-left font-semibold">
                                        Dimensi / Sub-Kategori
                                      </th>
                                      <th className="py-1.5 px-2 text-center font-semibold w-28">
                                        Menengah
                                      </th>
                                      <th className="py-1.5 px-2 text-center font-semibold w-32">
                                        Menengah-Sulit
                                      </th>
                                      <th className="py-1.5 px-2 text-center font-semibold w-28">
                                        Sulit
                                      </th>
                                      <th className="py-1.5 px-2.5 text-right font-semibold w-24">
                                        Subtotal
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                                    {rows.map((row) => {
                                      const easyRoom = Math.max(
                                        0,
                                        targetCount - (matrixTotal - row.reqEasy)
                                      );
                                      const easyMax = Math.min(row.availEasy, easyRoom);

                                      const mediumRoom = Math.max(
                                        0,
                                        targetCount - (matrixTotal - row.reqMedium)
                                      );
                                      const mediumMax = Math.min(row.availMedium, mediumRoom);

                                      const hardRoom = Math.max(
                                        0,
                                        targetCount - (matrixTotal - row.reqHard)
                                      );
                                      const hardMax = Math.min(row.availHard, hardRoom);

                                      return (
                                        <tr key={row.sc.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                                          <td className="py-1.5 px-2.5 align-middle">
                                            <div className="font-semibold text-slate-800 dark:text-slate-200">
                                              <span className="font-mono text-orange-700 dark:text-orange-400 mr-1">
                                                [{row.sc.code}]
                                              </span>
                                              {row.sc.name}
                                            </div>
                                            <div className="text-[10px] text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                                              Stok total: {row.availTotal} soal
                                            </div>
                                          </td>
                                          <td className="py-1.5 px-2 align-middle">
                                            <input
                                              type="number"
                                              min={0}
                                              max={easyMax}
                                              value={row.reqEasy}
                                              onChange={(e) =>
                                                updateMatrixCell(
                                                  row.sc.id,
                                                  row.sc.code,
                                                  'easy',
                                                  'Menengah',
                                                  row.availEasy,
                                                  Number(e.target.value)
                                                )
                                              }
                                              aria-label={`${row.sc.code} Menengah`}
                                              className={`w-full rounded border px-2 py-1 text-center font-mono tabular-nums ${
                                                row.reqEasy > row.availEasy
                                                  ? 'border-red-400 dark:border-red-600 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400'
                                                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                                              }`}
                                            />
                                            <div
                                              className={`mt-0.5 text-center text-[10px] font-mono tabular-nums ${
                                                row.reqEasy > row.availEasy
                                                  ? 'text-red-600 dark:text-red-400 font-semibold'
                                                  : 'text-slate-400 dark:text-slate-500'
                                              }`}
                                            >
                                              Stok: {row.availEasy} · Maks: {easyMax}
                                            </div>
                                          </td>
                                          <td className="py-1.5 px-2 align-middle">
                                            <input
                                              type="number"
                                              min={0}
                                              max={mediumMax}
                                              value={row.reqMedium}
                                              onChange={(e) =>
                                                updateMatrixCell(
                                                  row.sc.id,
                                                  row.sc.code,
                                                  'medium',
                                                  'Menengah-Sulit',
                                                  row.availMedium,
                                                  Number(e.target.value)
                                                )
                                              }
                                              aria-label={`${row.sc.code} Menengah-Sulit`}
                                              className={`w-full rounded border px-2 py-1 text-center font-mono tabular-nums ${
                                                row.reqMedium > row.availMedium
                                                  ? 'border-red-400 dark:border-red-600 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400'
                                                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                                              }`}
                                            />
                                            <div
                                              className={`mt-0.5 text-center text-[10px] font-mono tabular-nums ${
                                                row.reqMedium > row.availMedium
                                                  ? 'text-red-600 dark:text-red-400 font-semibold'
                                                  : 'text-slate-400 dark:text-slate-500'
                                              }`}
                                            >
                                              Stok: {row.availMedium} · Maks: {mediumMax}
                                            </div>
                                          </td>
                                          <td className="py-1.5 px-2 align-middle">
                                            <input
                                              type="number"
                                              min={0}
                                              max={hardMax}
                                              value={row.reqHard}
                                              onChange={(e) =>
                                                updateMatrixCell(
                                                  row.sc.id,
                                                  row.sc.code,
                                                  'hard',
                                                  'Sulit',
                                                  row.availHard,
                                                  Number(e.target.value)
                                                )
                                              }
                                              aria-label={`${row.sc.code} Sulit`}
                                              className={`w-full rounded border px-2 py-1 text-center font-mono tabular-nums ${
                                                row.reqHard > row.availHard
                                                  ? 'border-red-400 dark:border-red-600 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400'
                                                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                                              }`}
                                            />
                                            <div
                                              className={`mt-0.5 text-center text-[10px] font-mono tabular-nums ${
                                                row.reqHard > row.availHard
                                                  ? 'text-red-600 dark:text-red-400 font-semibold'
                                                  : 'text-slate-400 dark:text-slate-500'
                                              }`}
                                            >
                                              Stok: {row.availHard} · Maks: {hardMax}
                                            </div>
                                          </td>
                                          <td className="py-1.5 px-2.5 text-right align-middle font-mono tabular-nums">
                                            <div className="font-semibold text-slate-800 dark:text-slate-200">
                                              {row.reqTotal}
                                            </div>
                                            <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                              /{row.availTotal}
                                            </div>
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                  <tfoot>
                                    <tr className="bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 font-mono tabular-nums text-[11px]">
                                      <td className="py-1.5 px-2.5 font-semibold text-slate-700 dark:text-slate-300">
                                        Total Matriks
                                      </td>
                                      <td className="py-1.5 px-2 text-center">
                                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                                          {totalEasy}
                                        </span>
                                        <span className="text-slate-400 dark:text-slate-500"> / {stockEasy}</span>
                                      </td>
                                      <td className="py-1.5 px-2 text-center">
                                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                                          {totalMedium}
                                        </span>
                                        <span className="text-slate-400 dark:text-slate-500"> / {stockMedium}</span>
                                      </td>
                                      <td className="py-1.5 px-2 text-center">
                                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                                          {totalHard}
                                        </span>
                                        <span className="text-slate-400 dark:text-slate-500"> / {stockHard}</span>
                                      </td>
                                      <td className="py-1.5 px-2.5 text-right">
                                        <span className="font-bold text-slate-900 dark:text-slate-100">
                                          {matrixTotal}
                                        </span>
                                        <span className="text-slate-400 dark:text-slate-500"> / {stockTotal}</span>
                                      </td>
                                    </tr>
                                  </tfoot>
                                </table>
                              </div>

                              {capNotice?.scope === 'matrix' && (
                                <div className="rounded border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
                                  {capNotice.message}
                                </div>
                              )}
                            </div>

                            {matrixTotal === 0 ? (
                              renderLevelDistributionEditor(
                                'Fallback Distribusi Level Global (aktif karena matriks masih 0 semua)'
                              )
                            ) : (
                              <div className="px-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                Ringkasan level tersinkron otomatis dari matriks: Menengah {totalEasy} · Menengah-Sulit {totalMedium} · Sulit {totalHard}
                              </div>
                            )}
                          </div>
                        );
                      }

                      if (qg?.is_leveled) {
                        return renderLevelDistributionEditor('Distribusi Soal Random per Level');
                      }

                      if (
                        !qg?.is_leveled &&
                        qg?.enable_sub_categories &&
                        qg.sub_categories &&
                        qg.sub_categories.length > 0
                      ) {
                        const subCategories = qg.sub_categories;
                        const sumSubCat = subCategories.reduce(
                          (acc, sc) =>
                            acc +
                            Math.max(
                              0,
                              Math.floor(Number(block.sub_category_counts?.[sc.id] || 0))
                            ),
                          0
                        );
                        const remainingSub = targetCount - sumSubCat;
                        const isSubOverQuota = sumSubCat > 0 && sumSubCat > targetCount;

                        const handleAutoTrimSubCat = () => {
                          let excess = sumSubCat - targetCount;
                          if (excess <= 0) return;
                          const nextCounts: Record<string, number> = {};
                          for (const s of subCategories) {
                            nextCounts[s.id] = Math.max(
                              0,
                              Math.floor(Number(block.sub_category_counts?.[s.id] || 0))
                            );
                          }
                          for (let i = subCategories.length - 1; i >= 0 && excess > 0; i--) {
                            const sId = subCategories[i].id;
                            const cur = nextCounts[sId] || 0;
                            const cut = Math.min(cur, excess);
                            nextCounts[sId] = cur - cut;
                            excess -= cut;
                          }
                          const next = [...formState.question_blocks];
                          next[idx] = {
                            ...block,
                            sub_category_counts: nextCounts,
                          };
                          setFormState({ ...formState, question_blocks: next });
                          setCapNotice('subcat', null);
                        };

                        return (
                          <div className="rounded-lg bg-white dark:bg-slate-900 p-3 border border-slate-200 dark:border-slate-800 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                Kuota Random per Sub-Kategori / Dimensi (Opsional)
                              </span>
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`text-[11px] font-mono tabular-nums ${
                                    isSubOverQuota
                                      ? 'text-red-600 dark:text-red-400 font-semibold'
                                      : sumSubCat === targetCount && targetCount > 0
                                        ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                        : 'text-slate-600 dark:text-slate-400'
                                  }`}
                                >
                                  Terisi: <strong>{sumSubCat}</strong> / {targetCount} soal ·{' '}
                                  {sumSubCat === 0
                                    ? '0 semua = acak penuh'
                                    : isSubOverQuota
                                      ? `Lebih ${sumSubCat - targetCount}`
                                      : remainingSub === 0
                                        ? 'Kuota penuh'
                                        : `Sisa ${remainingSub}`}
                                </span>
                                {sumSubCat > 0 && sumSubCat < targetCount && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const next = [...formState.question_blocks];
                                      next[idx] = {
                                        ...block,
                                        question_count: sumSubCat,
                                      };
                                      setFormState({ ...formState, question_blocks: next });
                                      setCapNotice('subcat', null);
                                    }}
                                    className="rounded border border-orange-300 dark:border-orange-700 bg-orange-50 dark:bg-orange-950/40 px-2 py-0.5 text-[11px] font-semibold text-orange-700 dark:text-orange-400 hover:bg-orange-100 dark:hover:bg-orange-900/50 cursor-pointer whitespace-nowrap shrink-0"
                                  >
                                    Terapkan ke Jumlah Soal
                                  </button>
                                )}
                              </div>
                            </div>

                            {isSubOverQuota && (
                              <div className="rounded-lg border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/40 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-red-700 dark:text-red-400">
                                <span>
                                  Total sub-kategori ({sumSubCat} soal) melebihi Jumlah Soal ({targetCount} soal) sebanyak{' '}
                                  <strong className="font-mono tabular-nums">
                                    +{sumSubCat - targetCount}
                                  </strong>{' '}
                                  soal. Kurangi isian atau klik Sesuaikan Otomatis.
                                </span>
                                <button
                                  type="button"
                                  onClick={handleAutoTrimSubCat}
                                  className="rounded border border-red-300 dark:border-red-700/80 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/50 cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  Sesuaikan Otomatis
                                </button>
                              </div>
                            )}

                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                              {subCategories.map((sc) => {
                                const avail = groupQuestions.filter(
                                  (q) => q.sub_category_id === sc.id
                                ).length;
                                const curVal = Math.max(
                                  0,
                                  Math.floor(Number(block.sub_category_counts?.[sc.id] || 0))
                                );
                                const otherSum = Math.max(0, sumSubCat - curVal);
                                const quotaRoom = Math.max(0, targetCount - otherSum);
                                const maxAllowed = Math.min(avail, quotaRoom);
                                const helpText = formatQuotaMaxCaption({
                                  maxAllowed,
                                  quotaRoom,
                                  bankStock: avail,
                                  targetTotal: targetCount,
                                  currentVal: curVal,
                                });

                                return (
                                  <div key={sc.id}>
                                    <label
                                      className="block text-[11px] text-slate-600 dark:text-slate-400 truncate"
                                      title={`${sc.code} — ${sc.name} (tersedia ${avail} soal)`}
                                    >
                                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                                        {sc.code}
                                      </span>{' '}
                                      <span className="text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                                        (Stok: {avail})
                                      </span>
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      max={maxAllowed}
                                      value={curVal}
                                      onChange={(e) => {
                                        const res = clampQuotaInput({
                                          rawValue: Number(e.target.value),
                                          currentValue: curVal,
                                          otherSum,
                                          targetTotal: targetCount,
                                          bankStock: avail,
                                          fieldLabel: `Dimensi [${sc.code}]`,
                                        });
                                        const next = [...formState.question_blocks];
                                        next[idx] = {
                                          ...block,
                                          sub_category_counts: {
                                            ...(block.sub_category_counts || {}),
                                            [sc.id]: res.value,
                                          },
                                        };
                                        setFormState({ ...formState, question_blocks: next });
                                        setCapNotice('subcat', res.notice);
                                      }}
                                      aria-label={`${sc.code} Kuota`}
                                      className={`mt-0.5 w-full rounded border px-2 py-1 font-mono tabular-nums ${
                                        curVal > avail || isSubOverQuota
                                          ? 'border-red-300 dark:border-red-700/80 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400'
                                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                                      }`}
                                    />
                                    <div className="mt-1 text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500 truncate">
                                      {helpText}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            {groupQuestions.some((q) => q.type === 'Essay') && (
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Termasuk soal Essay: bila memakai Mode Studi Kasus (Custom), 1 soal dihitung dan diacak sebagai 1 paket narasi utuh beserta seluruh sub-pertanyaannya.
                              </p>
                            )}

                            {capNotice?.scope === 'subcat' && (
                              <div className="rounded border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
                                {capNotice.message}
                              </div>
                            )}
                          </div>
                        );
                      }

                      return null;
                    })()}

                    {!block.is_random && (
                      <div className="rounded bg-white dark:bg-slate-900 p-2.5 border border-slate-200 dark:border-slate-800 space-y-1.5">
                        <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                          Pilih Manual ({block.selected_question_ids.length}/
                          {block.question_count} butir):
                        </p>
                        <div className="max-h-36 overflow-y-auto space-y-1">
                          {groupQuestions.map((q) => {
                            const selected = block.selected_question_ids.includes(q.id);
                            const sc = qg?.sub_categories?.find(
                              (item) => item.id === q.sub_category_id
                            );
                            return (
                              <label
                                key={q.id}
                                className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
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
                                  {sc && (
                                    <span className="mr-1.5 font-mono text-[11px] font-semibold text-orange-700 dark:text-orange-400">
                                      [{sc.code}]
                                    </span>
                                  )}
                                  {qg?.is_leveled && (
                                    <span className="mr-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                      [{normalizeQuestionLevel(q.level)}]
                                    </span>
                                  )}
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
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      3. Aturan Komposisi Penilai
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      Kuota target:{' '}
                      <strong className="text-slate-700 dark:text-slate-300">
                        {formState.assessor_quota} penilai
                      </strong>
                      <span aria-hidden="true"> · </span>
                      <span>
                        Pilih 1 posisi yang dinilai per blok aturan dengan satu atau lebih jabatan penilai; sisa kuota jabatan kosong dialihkan secara merata bergilir ke jabatan penilai lain yang tersedia di toko.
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
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    + Tambah Aturan Penilai
                  </button>
                </div>

                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-3.5 py-2.5 space-y-3">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Gunakan Resolusi Posisi Triwulan (Track Record)
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        Menilai = posisi dominan 3 bulan TW termasuk Magang/Refresh/PLT (seri ambil terlama) · Dinilai = posisi utama aktual bulan terakhir TW. Dapat diatur ulang saat membuat jadwal.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(formState.use_quarterly_role_resolution)}
                      aria-label="Aktifkan Resolusi Posisi Triwulan"
                      onClick={() => {
                        const nextOn = !formState.use_quarterly_role_resolution;
                        setFormState({
                          ...formState,
                          use_quarterly_role_resolution: nextOn,
                          quarterly_resolution_quarter:
                            formState.quarterly_resolution_quarter ||
                            getCurrentCalendarQuarter(),
                          quarterly_resolution_year:
                            formState.quarterly_resolution_year ||
                            new Date().getFullYear(),
                        });
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                        formState.use_quarterly_role_resolution
                          ? 'bg-orange-600'
                          : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white dark:bg-slate-900 shadow transition-transform ${
                          formState.use_quarterly_role_resolution
                            ? 'translate-x-6'
                            : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {formState.use_quarterly_role_resolution && (() => {
                    const activeDefaultQuarter = (
                      formState.quarterly_resolution_quarter === 1 ||
                      formState.quarterly_resolution_quarter === 2 ||
                      formState.quarterly_resolution_quarter === 3 ||
                      formState.quarterly_resolution_quarter === 4
                        ? formState.quarterly_resolution_quarter
                        : getCurrentCalendarQuarter()
                    ) as 1 | 2 | 3 | 4;
                    const activeDefaultYear =
                      formState.quarterly_resolution_year || new Date().getFullYear();
                    return (
                      <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5 space-y-2">
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                              Triwulan Acuan Default
                            </label>
                            <SearchableSelect
                              ariaLabel="Triwulan Acuan Default"
                              value={String(activeDefaultQuarter)}
                              onChange={(val) =>
                                setFormState({
                                  ...formState,
                                  quarterly_resolution_quarter: Number(val) as
                                    | 1
                                    | 2
                                    | 3
                                    | 4,
                                })
                              }
                              options={[
                                { value: '1', label: 'TW 1 (Jan – Mar)' },
                                { value: '2', label: 'TW 2 (Apr – Jun)' },
                                { value: '3', label: 'TW 3 (Jul – Sep)' },
                                { value: '4', label: 'TW 4 (Okt – Des)' },
                              ]}
                              searchable={false}
                              compact={true}
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                              Tahun Acuan Default
                            </label>
                            <input
                              type="number"
                              min={2020}
                              max={2100}
                              value={activeDefaultYear}
                              onChange={(e) =>
                                setFormState({
                                  ...formState,
                                  quarterly_resolution_year: Number(e.target.value),
                                })
                              }
                              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-800 dark:text-slate-200"
                            />
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Histori 3 bulan kalender terkunci ke{' '}
                          <strong className="font-semibold text-slate-700 dark:text-slate-300">
                            {getQuarterMonthsSummary(activeDefaultQuarter)} {activeDefaultYear}
                          </strong>{' '}
                          meski pelaksanaan di bulan berbeda · Dapat diubah ulang saat penjadwalan.
                        </p>
                      </div>
                    );
                  })()}
                </div>

                {formState.assessor_rules.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-4 py-5 text-center text-xs text-slate-500 dark:text-slate-400">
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
                          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-3 text-xs"
                        >
                          <div className="flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800/80 pb-2">
                            <span className="font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                              Aturan Penilai #{idx + 1}
                              {targetPositionObj && (
                                <span className="font-normal text-slate-500 dark:text-slate-400">
                                  {' '}
                                  · Menilai:{' '}
                                  <strong className="font-semibold text-slate-800 dark:text-slate-200">
                                    {formatPositionLabel(targetPositionObj)}
                                  </strong>
                                </span>
                              )}
                            </span>
                            <div className="inline-flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  const clonedRule = {
                                    ...structuredClone(rule),
                                    id: newUuid(),
                                  };
                                  const next = [...formState.assessor_rules];
                                  next.splice(idx + 1, 0, clonedRule);
                                  setFormState({ ...formState, assessor_rules: next });
                                  showToast(
                                    'Aturan Penilai Diduplikasi',
                                    `Aturan Penilai #${idx + 1} disalin menjadi Aturan Penilai #${idx + 2}.`,
                                    'info'
                                  );
                                }}
                                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/70 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap"
                                title={`Duplikasi Aturan Penilai #${idx + 1}`}
                              >
                                <Copy className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Duplikasi</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteTarget({
                                    kind: 'rule',
                                    id: rule.id,
                                    label: `Aturan Penilai #${idx + 1} (${rule.assessor_employment_status || 'Baru'})`,
                                  })
                                }
                                className="rounded-lg p-1 text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-700 dark:hover:text-red-300 cursor-pointer"
                                title="Hapus aturan penilai"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                            <div>
                              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                Menilai Jabatan (Posisi yang Dinilai){' '}
                                <span className="text-red-500 dark:text-red-400">*</span>
                              </label>
                              <SearchableSelect
                                ariaLabel={`Menilai Jabatan (Posisi yang Dinilai) Aturan ${idx + 1}`}
                                value={selectedTargetPositionId}
                                onChange={(nextTargetId) => {
                                  const next = [...formState.assessor_rules];
                                  next[idx] = {
                                    ...rule,
                                    target_position_ids: nextTargetId ? [nextTargetId] : [],
                                  };
                                  setFormState({ ...formState, assessor_rules: next });
                                }}
                                options={
                                  positionOptions.length === 0
                                    ? [{ value: '', label: '-- Belum ada Master Jabatan --' }]
                                    : [
                                        {
                                          value: '',
                                          label: '-- Pilih 1 Posisi yang Dinilai --',
                                        },
                                        ...positionOptions.map((opt) => ({
                                          value: opt.value,
                                          label: opt.label,
                                        })),
                                      ]
                                }
                                searchPlaceholder="Cari jabatan..."
                                searchable={true}
                              />
                              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                                1 blok aturan hanya untuk 1 posisi target. Gunakan{' '}
                                <span className="font-medium text-slate-700 dark:text-slate-300">
                                  + Tambah Aturan Penilai
                                </span>{' '}
                                untuk posisi lainnya.
                              </p>
                              {hasLegacyMultiTarget && (
                                <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                                  Data lama aturan ini berisi {rule.target_position_ids.length}{' '}
                                  posisi; saat disimpan hanya 1 posisi terpilih di atas yang dipertahankan.
                                </p>
                              )}
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                Jabatan Penilai (Orang yang Menilai){' '}
                                <span className="text-red-500 dark:text-red-400">*</span>
                              </label>
                              <MultiSelectDropdown
                                options={positionOptions}
                                selectedValues={currentAssessorPosIds}
                                maxSelections={Math.max(1, formState.assessor_quota || 1)}
                                onChange={(nextPosIds) => {
                                  const maxQuota = Math.max(
                                    1,
                                    formState.assessor_quota || 1
                                  );
                                  const cappedPosIds = nextPosIds.slice(0, maxQuota);
                                  const nextPosSet = new Set(cappedPosIds);
                                  const prunedSlots = (
                                    rule.assessor_position_slots || []
                                  ).filter(
                                    (g) => g.length >= 2 && nextPosSet.has(g[0])
                                  );
                                  if (
                                    activeAltSlot?.ruleIdx === idx &&
                                    !nextPosSet.has(activeAltSlot.anchorPosId)
                                  ) {
                                    setActiveAltSlot(null);
                                    setAltSlotSearch('');
                                  }
                                  const next = [...formState.assessor_rules];
                                  next[idx] = {
                                    ...rule,
                                    assessor_position_ids: cappedPosIds,
                                    assessor_position_slots: prunedSlots,
                                    assessor_position_id:
                                      cappedPosIds.length === 1
                                        ? cappedPosIds[0]
                                        : 'ALL',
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
                              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                {currentAssessorPosIds.length}/
                                {Math.max(1, formState.assessor_quota || 1)} slot jabatan
                                utama dipilih
                                {currentAssessorPosIds.length >=
                                Math.max(1, formState.assessor_quota || 1)
                                  ? ' · batas kuota tercapai.'
                                  : ' · sesuai batas kuota penilai.'}
                              </p>
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                Tipe Karyawan Penilai <span className="text-red-500 dark:text-red-400">*</span>
                              </label>
                              <SearchableSelect
                                ariaLabel="Tipe Karyawan Penilai"
                                value={rule.assessor_employment_status}
                                onChange={(val) => {
                                  const next = [...formState.assessor_rules];
                                  next[idx] = {
                                    ...rule,
                                    assessor_employment_status: val as EmploymentStatus,
                                  };
                                  setFormState({ ...formState, assessor_rules: next });
                                }}
                                options={
                                  getEmploymentStatusOptions(db).length === 0 &&
                                  !rule.assessor_employment_status
                                    ? [{ value: '', label: '-- Belum ada Status Karyawan --' }]
                                    : Array.from(
                                        new Set([
                                          ...getEmploymentStatusOptions(db),
                                          ...(rule.assessor_employment_status
                                            ? [rule.assessor_employment_status]
                                            : []),
                                        ])
                                      ).map((st) => ({ value: st, label: st }))
                                }
                                searchPlaceholder="Cari tipe karyawan..."
                              />
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                Lokasi Penilai <span className="text-red-500 dark:text-red-400">*</span>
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

                          {/* Slot Posisi & Alternatif (klik slot posisi untuk pilih alternatif dari seluruh master jabatan) */}
                          {currentAssessorPosIds.length > 0 &&
                            (() => {
                              const altSlots = rule.assessor_position_slots || [];
                              const primarySet = new Set(currentAssessorPosIds);
                              const formatPosShort = (pid: string) => {
                                const posObj = db.positions.find((p) => p.id === pid);
                                return posObj?.code?.trim() || posObj?.name || pid;
                              };

                              const getSlotAlternatives = (anchorPosId: string) => {
                                const found = altSlots.find((g) => g[0] === anchorPosId);
                                return found
                                  ? found.slice(1).filter((pid) => pid !== anchorPosId)
                                  : [];
                              };

                              const updateSlotAlternatives = (
                                anchorPosId: string,
                                nextAltIds: string[]
                              ) => {
                                const cleanedAlts = Array.from(
                                  new Set(nextAltIds.filter((pid) => pid !== anchorPosId))
                                );
                                const nextMap = new Map<string, string[]>();
                                for (const g of altSlots) {
                                  if (g.length >= 2 && g[0] !== anchorPosId) {
                                    nextMap.set(g[0], g);
                                  }
                                }
                                if (cleanedAlts.length > 0) {
                                  nextMap.set(anchorPosId, [anchorPosId, ...cleanedAlts]);
                                }
                                const orderedSlots: string[][] = [];
                                for (const pid of currentAssessorPosIds) {
                                  const entry = nextMap.get(pid);
                                  if (entry) orderedSlots.push(entry);
                                }
                                const next = [...formState.assessor_rules];
                                next[idx] = {
                                  ...rule,
                                  assessor_position_slots: orderedSlots,
                                };
                                setFormState({ ...formState, assessor_rules: next });
                              };

                              const openAnchorId =
                                activeAltSlot?.ruleIdx === idx &&
                                primarySet.has(activeAltSlot.anchorPosId)
                                  ? activeAltSlot.anchorPosId
                                  : null;

                              const effectiveSlotSummary: string[][] =
                                currentAssessorPosIds.map((pid) => [
                                  pid,
                                  ...getSlotAlternatives(pid),
                                ]);

                              const searchLower = altSlotSearch.trim().toLowerCase();
                              const candidateAltPositions = openAnchorId
                                ? db.positions.filter((p) => {
                                    if (p.id === openAnchorId) return false;
                                    if (!searchLower) return true;
                                    return formatPositionLabel(p)
                                      .toLowerCase()
                                      .includes(searchLower);
                                  })
                                : [];

                              const openAnchorAlts = openAnchorId
                                ? getSlotAlternatives(openAnchorId)
                                : [];

                              return (
                                <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2.5">
                                  <div>
                                    <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                                      Slot Komposisi &amp; Alternatif Posisi (Klik Slot)
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                      Klik salah satu slot di bawah untuk menambahkan 1 atau lebih posisi alternatif (mis. klik JS lalu pilih SPV menjadi JS / SPV). Sistem akan memilih acak secara berimbang di antara posisi dalam slot tersebut.
                                    </p>
                                  </div>

                                  <div className="flex flex-wrap gap-2">
                                    {currentAssessorPosIds.map((anchorId, slotOrder) => {
                                      const altIds = getSlotAlternatives(anchorId);
                                      const isSelectedPanel = openAnchorId === anchorId;
                                      const slotLabel = [
                                        formatPosShort(anchorId),
                                        ...altIds.map(formatPosShort),
                                      ].join(' / ');
                                      return (
                                        <button
                                          key={anchorId}
                                          type="button"
                                          onClick={() => {
                                            if (isSelectedPanel) {
                                              setActiveAltSlot(null);
                                              setAltSlotSearch('');
                                            } else {
                                              setActiveAltSlot({
                                                ruleIdx: idx,
                                                anchorPosId: anchorId,
                                              });
                                              setAltSlotSearch('');
                                            }
                                          }}
                                          aria-expanded={isSelectedPanel}
                                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors cursor-pointer whitespace-nowrap ${
                                            isSelectedPanel
                                              ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/40 font-semibold text-orange-950 dark:text-orange-200 ring-2 ring-orange-500/20'
                                              : altIds.length > 0
                                                ? 'border-orange-300 dark:border-orange-700 bg-orange-50/60 dark:bg-orange-950/40 font-semibold text-slate-900 dark:text-slate-100 hover:bg-orange-50 dark:hover:bg-orange-950/40'
                                                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 font-medium text-slate-700 dark:text-slate-300 hover:border-orange-300 dark:hover:border-orange-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                                          }`}
                                        >
                                          <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                                            #{slotOrder + 1}
                                          </span>
                                          <span>{slotLabel}</span>
                                          {altIds.length === 0 && (
                                            <span className="text-[11px] text-orange-600 dark:text-orange-400">
                                              + Alt
                                            </span>
                                          )}
                                        </button>
                                      );
                                    })}
                                  </div>

                                  {openAnchorId && (
                                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2.5">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div>
                                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                            Alternatif untuk Slot{' '}
                                            <span className="text-orange-700 dark:text-orange-400">
                                              {formatPosShort(openAnchorId)}
                                            </span>
                                            {openAnchorAlts.length > 0 && (
                                              <span className="font-mono text-slate-600 dark:text-slate-400">
                                                {' '}
                                                ({' '}
                                                {[
                                                  formatPosShort(openAnchorId),
                                                  ...openAnchorAlts.map(formatPosShort),
                                                ].join(' / ')}{' '}
                                                )
                                              </span>
                                            )}
                                          </p>
                                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                            Pilih 1 atau lebih posisi master sebagai pengganti/pasangan acak untuk slot ini.
                                          </p>
                                        </div>
                                        <div className="inline-flex items-center gap-2">
                                          {openAnchorAlts.length > 0 && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                updateSlotAlternatives(openAnchorId, [])
                                              }
                                              className="text-[11px] font-semibold text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 cursor-pointer whitespace-nowrap"
                                            >
                                              Bersihkan Alternatif
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setActiveAltSlot(null);
                                              setAltSlotSearch('');
                                            }}
                                            className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                                          >
                                            Selesai
                                          </button>
                                        </div>
                                      </div>

                                      <div className="relative">
                                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                                        <input
                                          type="text"
                                          value={altSlotSearch}
                                          onChange={(e) => setAltSlotSearch(e.target.value)}
                                          placeholder="Cari kode atau nama jabatan alternatif..."
                                          className="h-8 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-8 pr-7 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
                                        />
                                        {altSlotSearch && (
                                          <button
                                            type="button"
                                            onClick={() => setAltSlotSearch('')}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
                                            aria-label="Hapus pencarian alternatif"
                                          >
                                            <X className="h-3.5 w-3.5" />
                                          </button>
                                        )}
                                      </div>

                                      <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 rounded-lg border border-slate-200 dark:border-slate-800">
                                        {candidateAltPositions.length === 0 ? (
                                          <p className="px-3 py-4 text-center text-xs text-slate-400 dark:text-slate-500">
                                            Tidak ada posisi lain yang cocok.
                                          </p>
                                        ) : (
                                          candidateAltPositions.map((posItem) => {
                                            const checked = openAnchorAlts.includes(
                                              posItem.id
                                            );
                                            const inOtherSlot = primarySet.has(
                                              posItem.id
                                            );
                                            return (
                                              <label
                                                key={posItem.id}
                                                className={`flex items-center justify-between gap-3 px-3 py-2 text-xs cursor-pointer transition-colors ${
                                                  checked
                                                    ? 'bg-orange-50/70 dark:bg-orange-950/40 text-orange-950 dark:text-orange-200 font-medium'
                                                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                                                }`}
                                              >
                                                <span className="flex min-w-0 items-center gap-2.5">
                                                  <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={(e) => {
                                                      const nextAlts = e.target.checked
                                                        ? [...openAnchorAlts, posItem.id]
                                                        : openAnchorAlts.filter(
                                                            (id) => id !== posItem.id
                                                          );
                                                      updateSlotAlternatives(
                                                        openAnchorId,
                                                        nextAlts
                                                      );
                                                    }}
                                                    className="accent-orange-600 h-3.5 w-3.5 shrink-0"
                                                  />
                                                  <span className="truncate">
                                                    {formatPositionLabel(posItem)}
                                                  </span>
                                                </span>
                                                <span className="shrink-0 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                                  {inOtherSlot
                                                    ? 'Sudah di slot utama'
                                                    : 'Di luar slot utama'}
                                                </span>
                                              </label>
                                            );
                                          })
                                        )}
                                      </div>
                                    </div>
                                  )}

                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                    Komposisi efektif ({effectiveSlotSummary.length} dari kuota{' '}
                                    {Math.max(1, formState.assessor_quota || 1)} slot):{' '}
                                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                                      {effectiveSlotSummary
                                        .map((g) => g.map(formatPosShort).join(' / '))
                                        .join(' · ')}
                                    </span>
                                  </p>
                                </div>
                              );
                            })()}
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
                className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300"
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

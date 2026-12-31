import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { SearchableSelect } from '../components/SearchableSelect';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Award,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit2,
  Folder,
  FolderOpen,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import { getEmploymentStatusOptions, formatPositionLabel } from '../utils/formatters';
import {
  convertValueBetweenScales,
  getScaleLabel,
  getScaleMax,
  isAllYearsStandard,
  resolveEffectiveStandardScale,
  toNormalized100,
} from '../utils/scoringEngine';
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
import type {
  AssessmentStandard,
  DeletedRecordEntry,
  PsychometricStandardConfig,
  QuestionGroupStandardRule,
  QuestionGroupStandardRuleType,
  StandardInterval,
  StandardMode,
  StandardScoreScale,
} from '../types';
import {
  PsychometricConfigBuilder,
  createDefaultPsychometricConfig,
  createDefaultPsychometricIntervals,
} from '../components/PsychometricConfigBuilder';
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
  matchesMultiFilter,
  TablePaginationFooter,
  TableToolbar,
  useTableState,
  type TableFilterField,
} from '../components/TableControls';

interface StandardFolderSection {
  id: string;
  name: string;
  notes: string;
  totalCount: number;
  isVirtual?: boolean;
}

interface StandardDraftItem {
  id: string;
  employment_status: string; // '' = Semua Jenis Karyawan
  position_id: string;
  mode: StandardMode;
  score_scale: StandardScoreScale;
  passing_score: number;
  intervals: StandardInterval[];
  psychometric_config?: PsychometricStandardConfig;
  use_group_standards: boolean;
  question_group_standards: QuestionGroupStandardRule[];
}

interface StandardBatchFormState {
  assessment_group_id: string;
  is_all_years: boolean;
  year: number | null;
  items: StandardDraftItem[];
}

const createDefaultIntervals = (scale: StandardScoreScale = '0-100'): StandardInterval[] => {
  if (scale === '1-4') {
    return [
      { id: newUuid(), min_score: 0, max_score: 2.79, label: 'Perlu Pembinaan', is_passing: false },
      { id: newUuid(), min_score: 2.8, max_score: 4, label: 'Memenuhi Standar', is_passing: true },
    ];
  }
  if (scale === '1-5') {
    return [
      { id: newUuid(), min_score: 0, max_score: 3.49, label: 'Perlu Pembinaan', is_passing: false },
      { id: newUuid(), min_score: 3.5, max_score: 5, label: 'Memenuhi Standar', is_passing: true },
    ];
  }
  return [
    {
      id: newUuid(),
      min_score: 0,
      max_score: 69.99,
      label: 'Perlu Pembinaan',
      is_passing: false,
    },
    {
      id: newUuid(),
      min_score: 70,
      max_score: 100,
      label: 'Memenuhi Standar',
      is_passing: true,
    },
  ];
};

const getDefaultPassingScore = (scale: StandardScoreScale): number => {
  if (scale === '1-4') return 3;
  if (scale === '1-5') return 3.75;
  return 75;
};

const convertIntervalsScale = (
  intervals: StandardInterval[],
  fromScale: StandardScoreScale,
  toScale: StandardScoreScale
): StandardInterval[] =>
  intervals.map((iv) => ({
    ...iv,
    min_score: convertValueBetweenScales(iv.min_score, fromScale, toScale),
    max_score: convertValueBetweenScales(iv.max_score, fromScale, toScale),
  }));

export const AssessmentStandardsPage: React.FC = () => {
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
  const [formState, setFormState] = useState<StandardBatchFormState | null>(null);
  const [pendingSubTrash, setPendingSubTrash] = useState<DeletedRecordEntry[]>([]);

  const [groupSettingsOpen, setGroupSettingsOpen] = useState(false);
  const [groupFormName, setGroupFormName] = useState('');
  const [groupFormNotes, setGroupFormNotes] = useState('');
  const [groupFormDefaultQgs, setGroupFormDefaultQgs] = useState<string[]>([]);
  const [syncGroupBlueprint, setSyncGroupBlueprint] = useState(true);
  const [expandedGroupPsychIds, setExpandedGroupPsychIds] = useState<string[]>([]);

  const [deleteTarget, setDeleteTarget] = useState<{
    type: 'standard' | 'interval';
    id: string;
    itemId?: string;
    label: string;
  } | null>(null);

  const canEdit = currentUser?.role === 'SuperAdmin';

  const groupIdSet = useMemo(
    () => new Set(db.assessment_groups.map((g) => g.id)),
    [db.assessment_groups]
  );

  const groupCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    let orphanCount = 0;

    for (const std of db.assessment_standards) {
      if (groupIdSet.has(std.assessment_group_id)) {
        counts.set(
          std.assessment_group_id,
          (counts.get(std.assessment_group_id) || 0) + 1
        );
      } else {
        orphanCount += 1;
      }
    }

    return { counts, orphanCount };
  }, [db.assessment_standards, groupIdSet]);

  const folderSections = useMemo<StandardFolderSection[]>(() => {
    const orderedGroups = sortOrderedGroups(db.assessment_groups);

    const sections: StandardFolderSection[] = orderedGroups.map((ag) => ({
      id: ag.id,
      name: ag.name,
      notes: ag.notes,
      totalCount: groupCountMap.counts.get(ag.id) || 0,
    }));

    if (groupCountMap.orphanCount > 0) {
      sections.push({
        id: '__orphaned__',
        name: 'Lainnya (Tanpa Kelompok Aktif)',
        notes: 'Standar penilaian yang kelompok asalnya tidak ditemukan.',
        totalCount: groupCountMap.orphanCount,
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

  const employmentStatusOptions = useMemo(
    () => getEmploymentStatusOptions(db),
    [db]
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
        key: 'employment_status',
        label: 'Jenis Karyawan',
        multi: true,
        options: [
          { value: '__ALL_TYPES__', label: 'Semua Jenis Karyawan' },
          ...employmentStatusOptions.map((st) => ({ value: st, label: st })),
        ],
      },
      {
        key: 'position_id',
        label: 'Posisi',
        multi: true,
        options: db.positions.map((p) => ({
          value: p.id,
          label: formatPositionLabel(p),
        })),
      },
      {
        key: 'year_scope',
        label: 'Cakupan Tahun',
        multi: false,
        options: [
          { value: 'ALL_YEARS', label: 'Semua Tahun' },
          { value: 'PER_YEAR', label: 'Per Tahun Tertentu' },
        ],
      },
      {
        key: 'mode',
        label: 'Mode Standar',
        multi: true,
        options: [
          { value: 'Batas Aman', label: 'Batas Aman' },
          { value: 'Matriks Interval', label: 'Matriks Interval' },
          {
            value: 'Psikotest / Profiling Dimensi',
            label: 'Psikotest / Profiling Dimensi',
          },
        ],
      },
    ],
    [db.assessment_groups, db.positions, employmentStatusOptions]
  );

  const folderFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'employment_status',
        label: 'Jenis Karyawan',
        multi: true,
        options: [
          { value: '__ALL_TYPES__', label: 'Semua Jenis Karyawan' },
          ...employmentStatusOptions.map((st) => ({ value: st, label: st })),
        ],
      },
      {
        key: 'position_id',
        label: 'Posisi',
        multi: true,
        options: db.positions.map((p) => ({
          value: p.id,
          label: formatPositionLabel(p),
        })),
      },
      {
        key: 'year_scope',
        label: 'Cakupan Tahun',
        multi: false,
        options: [
          { value: 'ALL_YEARS', label: 'Semua Tahun' },
          { value: 'PER_YEAR', label: 'Per Tahun Tertentu' },
        ],
      },
      {
        key: 'mode',
        label: 'Mode Standar',
        multi: true,
        options: [
          { value: 'Batas Aman', label: 'Batas Aman' },
          { value: 'Matriks Interval', label: 'Matriks Interval' },
          {
            value: 'Psikotest / Profiling Dimensi',
            label: 'Psikotest / Profiling Dimensi',
          },
        ],
      },
    ],
    [db.positions, employmentStatusOptions]
  );

  const matchStandard = useCallback(
    (std: AssessmentStandard, searchLower: string, filters: Record<string, string>) => {
      if (
        !matchesMultiFilter(filters.assessment_group_id, std.assessment_group_id)
      ) {
        return false;
      }
      const stdEmpType = (std.employment_status || '').trim();
      if (
        !matchesMultiFilter(
          filters.employment_status,
          stdEmpType || '__ALL_TYPES__'
        )
      ) {
        return false;
      }
      if (!matchesMultiFilter(filters.position_id, std.position_id)) {
        return false;
      }
      if (filters.year_scope === 'ALL_YEARS' && !isAllYearsStandard(std)) return false;
      if (filters.year_scope === 'PER_YEAR' && isAllYearsStandard(std)) return false;
      if (!matchesMultiFilter(filters.mode, std.mode)) return false;
      if (!searchLower) return true;

      const agName =
        db.assessment_groups.find((g) => g.id === std.assessment_group_id)?.name || '';
      const posObj = db.positions.find((p) => p.id === std.position_id);
      const posLabel = posObj ? formatPositionLabel(posObj) : std.position_id;
      const empTypeText = stdEmpType
        ? stdEmpType.toLowerCase()
        : 'semua jenis karyawan semua jenis';
      const yearText = isAllYearsStandard(std)
        ? 'semua tahun semua periode lintas tahun'
        : String(std.year ?? '');
      const intervalText = std.intervals.map((i) => i.label).join(' ');

      return (
        agName.toLowerCase().includes(searchLower) ||
        empTypeText.includes(searchLower) ||
        posLabel.toLowerCase().includes(searchLower) ||
        yearText.includes(searchLower) ||
        std.mode.toLowerCase().includes(searchLower) ||
        intervalText.toLowerCase().includes(searchLower)
      );
    },
    [db.assessment_groups, db.positions]
  );

  const stdSortGetters = useMemo<
    Record<
      'group' | 'employment_status' | 'position' | 'year' | 'mode' | 'detail',
      (std: AssessmentStandard) => SortableValue
    >
  >(
    () => ({
      group: (std) =>
        db.assessment_groups.find((g) => g.id === std.assessment_group_id)?.name ||
        std.assessment_group_id,
      employment_status: (std) =>
        (std.employment_status || '').trim() || 'Semua Jenis Karyawan',
      position: (std) => {
        const pos = db.positions.find((p) => p.id === std.position_id);
        return pos ? formatPositionLabel(pos) : std.position_id;
      },
      year: (std) => (isAllYearsStandard(std) ? 99999 : Number(std.year || 0)),
      mode: (std) => std.mode,
      detail: (std) =>
        std.mode === 'Batas Aman'
          ? Number(std.passing_score ?? 0)
          : std.intervals.map((i) => `${i.min_score}-${i.max_score}:${i.label}`).join(' '),
    }),
    [db.assessment_groups, db.positions]
  );

  const globalSort = useColumnSort<
    'group' | 'employment_status' | 'position' | 'year' | 'mode' | 'detail'
  >();
  const folderSort = useColumnSort<
    'group' | 'employment_status' | 'position' | 'year' | 'mode' | 'detail'
  >();

  const sortedGlobalStandards = useMemo(
    () => sortRowsByState(db.assessment_standards, globalSort.sort, stdSortGetters),
    [db.assessment_standards, globalSort.sort, stdSortGetters]
  );

  const globalTable = useTableState(sortedGlobalStandards, {
    filterFn: matchStandard,
  });

  const folderStandards = useMemo(() => {
    if (!selectedFolder) return [];
    return db.assessment_standards.filter((std) =>
      selectedFolder.isVirtual
        ? !groupIdSet.has(std.assessment_group_id)
        : std.assessment_group_id === selectedFolder.id
    );
  }, [db.assessment_standards, selectedFolder, groupIdSet]);

  const sortedFolderStandards = useMemo(
    () => sortRowsByState(folderStandards, folderSort.sort, stdSortGetters),
    [folderStandards, folderSort.sort, stdSortGetters]
  );

  const folderTable = useTableState(sortedFolderStandards, {
    filterFn: matchStandard,
  });

  useEffect(() => {
    if (!pendingNavTarget || pendingNavTarget.menu !== 'assessment-standards') return;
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
    if (!canEdit || !selectedFolder || selectedFolder.isVirtual) return;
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
    if (!canEdit || !selectedFolder || selectedFolder.isVirtual) return;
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

  const [yearDraft, setYearDraft] = useState<number>(2026);

  const loadGroupStandardsFromAssessmentGroup = (
    assessmentGroupId: string,
    mainScale: StandardScoreScale
  ): QuestionGroupStandardRule[] => {
    const ag = db.assessment_groups.find((g) => g.id === assessmentGroupId);
    const blueprintIds = Array.from(
      new Set((ag?.default_question_group_ids || []).map((id) => id.trim()).filter(Boolean))
    );
    return blueprintIds.map((gid) => {
      const qs = db.questions.filter((q) => q.question_group_id === gid);
      const isOnlyEssay = qs.length > 0 && qs.every((q) => q.type === 'Essay');
      return {
        id: newUuid(),
        question_group_id: gid,
        rule_type: isOnlyEssay ? 'excluded_qualitative' : 'custom',
        score_scale: undefined, // inherit main scale by default
        passing_score: getDefaultPassingScore(mainScale),
        intervals: createDefaultIntervals(mainScale),
        note: isOnlyEssay ? 'Esai kualitatif (tidak dihitung angka)' : '',
      };
    });
  };

  const cloneGroupRulesWithNewIds = (
    rules?: QuestionGroupStandardRule[]
  ): QuestionGroupStandardRule[] =>
    (rules || []).map((r) => ({
      ...structuredClone(r),
      id: newUuid(),
      intervals: r.intervals ? cloneIntervalsWithNewIds(r.intervals) : undefined,
      psychometric_config: r.psychometric_config
        ? clonePsychometricConfigWithNewIds(r.psychometric_config)
        : r.psychometric_config,
    }));

  const openCreate = (presetGroupId?: string) => {
    const resolvedPreset =
      presetGroupId && presetGroupId !== '__orphaned__' ? presetGroupId : undefined;
    const firstAg =
      (resolvedPreset
        ? db.assessment_groups.find((g) => g.id === resolvedPreset)?.id
        : undefined) ||
      db.assessment_groups[0]?.id ||
      '';

    const defaultYear = new Date().getFullYear() >= 2026 ? new Date().getFullYear() : 2026;
    setEditingId(null);
    setPendingSubTrash([]);
    setSyncGroupBlueprint(true);
    setYearDraft(defaultYear);
    setFormState({
      assessment_group_id: firstAg,
      is_all_years: false,
      year: defaultYear,
      items: [
        {
          id: newUuid(),
          employment_status: '',
          position_id: db.positions[0]?.id || '',
          mode: 'Batas Aman',
          score_scale: '0-100',
          passing_score: 75,
          intervals: createDefaultIntervals('0-100'),
          psychometric_config: createDefaultPsychometricConfig(db.question_groups),
          use_group_standards: false,
          question_group_standards: [],
        },
      ],
    });
    setFormOpen(true);
  };

  const openEdit = (std: AssessmentStandard) => {
    const isAll = isAllYearsStandard(std);
    const fallbackYear =
      std.year && Number.isFinite(std.year) ? std.year : new Date().getFullYear() || 2026;
    const effectiveScale = resolveEffectiveStandardScale(std);
    setEditingId(std.id);
    setPendingSubTrash([]);
    setSyncGroupBlueprint(true);
    setYearDraft(fallbackYear);
    setFormState({
      assessment_group_id: std.assessment_group_id,
      is_all_years: isAll,
      year: isAll ? null : fallbackYear,
      items: [
        {
          id: std.id,
          employment_status: (std.employment_status || '').trim(),
          position_id: std.position_id,
          mode: std.mode,
          score_scale: effectiveScale,
          passing_score: std.passing_score ?? getDefaultPassingScore(effectiveScale),
          intervals:
            std.intervals && std.intervals.length > 0
              ? structuredClone(std.intervals)
              : std.mode === 'Psikotest / Profiling Dimensi'
                ? createDefaultPsychometricIntervals('normalized_100')
                : createDefaultIntervals(effectiveScale),
          psychometric_config: std.psychometric_config
            ? structuredClone(std.psychometric_config)
            : createDefaultPsychometricConfig(db.question_groups),
          use_group_standards: Boolean(std.use_group_standards),
          question_group_standards: std.question_group_standards
            ? structuredClone(std.question_group_standards)
            : [],
        },
      ],
    });
    setFormOpen(true);
  };

  const cloneIntervalsWithNewIds = (intervals: StandardInterval[]): StandardInterval[] =>
    intervals.map((iv) => ({ ...structuredClone(iv), id: newUuid() }));

  const clonePsychometricConfigWithNewIds = (
    cfg?: PsychometricStandardConfig
  ): PsychometricStandardConfig => {
    if (!cfg) return createDefaultPsychometricConfig(db.question_groups);
    const cloned = structuredClone(cfg);
    cloned.dimension_default_intervals = cloneIntervalsWithNewIds(
      cloned.dimension_default_intervals || []
    );
    const nextOverrides: Record<string, StandardInterval[]> = {};
    for (const [k, list] of Object.entries(cloned.dimension_standard_overrides || {})) {
      nextOverrides[k] = cloneIntervalsWithNewIds(list || []);
    }
    cloned.dimension_standard_overrides = nextOverrides;
    cloned.dominance_rules = (cloned.dominance_rules || []).map((rule) => ({
      ...rule,
      id: newUuid(),
    }));
    return cloned;
  };

  const openDuplicate = (std: AssessmentStandard) => {
    const isAll = isAllYearsStandard(std);
    const fallbackYear =
      std.year && Number.isFinite(std.year) ? std.year : new Date().getFullYear() || 2026;
    const effectiveScale = resolveEffectiveStandardScale(std);
    setEditingId(null);
    setPendingSubTrash([]);
    setYearDraft(fallbackYear);
    setFormState({
      assessment_group_id: std.assessment_group_id,
      is_all_years: isAll,
      year: isAll ? null : fallbackYear,
      items: [
        {
          id: newUuid(),
          employment_status: (std.employment_status || '').trim(),
          position_id: std.position_id,
          mode: std.mode,
          score_scale: effectiveScale,
          passing_score: std.passing_score ?? getDefaultPassingScore(effectiveScale),
          intervals:
            std.intervals && std.intervals.length > 0
              ? cloneIntervalsWithNewIds(std.intervals)
              : std.mode === 'Psikotest / Profiling Dimensi'
                ? createDefaultPsychometricIntervals('normalized_100')
                : createDefaultIntervals(effectiveScale),
          psychometric_config: clonePsychometricConfigWithNewIds(
            std.psychometric_config ?? undefined
          ),
          use_group_standards: Boolean(std.use_group_standards),
          question_group_standards: cloneGroupRulesWithNewIds(
            std.question_group_standards
          ),
        },
      ],
    });
    setFormOpen(true);
  };

  const duplicateDraftItem = (itemId: string) => {
    setFormState((prev) => {
      if (!prev) return prev;
      const idx = prev.items.findIndex((it) => it.id === itemId);
      if (idx === -1) return prev;
      const source = prev.items[idx];
      const clonedItem: StandardDraftItem = {
        id: newUuid(),
        employment_status: source.employment_status,
        position_id: source.position_id,
        mode: source.mode,
        score_scale: source.score_scale,
        passing_score: source.passing_score,
        intervals: cloneIntervalsWithNewIds(source.intervals || []),
        psychometric_config: clonePsychometricConfigWithNewIds(
          source.psychometric_config
        ),
        use_group_standards: source.use_group_standards,
        question_group_standards: cloneGroupRulesWithNewIds(
          source.question_group_standards
        ),
      };
      const nextItems = [...prev.items];
      nextItems.splice(idx + 1, 0, clonedItem);
      return { ...prev, items: nextItems };
    });
  };

  const handleAddDraftItem = () => {
    if (!formState) return;
    const lastItem = formState.items[formState.items.length - 1];
    const inheritedEmpStatus = lastItem?.employment_status || '';
    const usedPositionsForEmp = new Set(
      formState.items
        .filter((it) => it.employment_status === inheritedEmpStatus)
        .map((it) => it.position_id)
    );
    const nextPos =
      db.positions.find((p) => !usedPositionsForEmp.has(p.id))?.id ||
      db.positions[0]?.id ||
      '';

    const inheritedMode = lastItem?.mode || 'Batas Aman';
    const inheritedScale: StandardScoreScale = lastItem?.score_scale || '0-100';
    setFormState({
      ...formState,
      items: [
        ...formState.items,
        {
          id: newUuid(),
          employment_status: inheritedEmpStatus,
          position_id: nextPos,
          mode: inheritedMode,
          score_scale: inheritedScale,
          passing_score:
            lastItem?.passing_score ?? getDefaultPassingScore(inheritedScale),
          intervals:
            inheritedMode === 'Psikotest / Profiling Dimensi'
              ? createDefaultPsychometricIntervals('normalized_100')
              : createDefaultIntervals(inheritedScale),
          psychometric_config:
            lastItem?.psychometric_config
              ? structuredClone(lastItem.psychometric_config)
              : createDefaultPsychometricConfig(db.question_groups),
          use_group_standards: Boolean(lastItem?.use_group_standards),
          question_group_standards: cloneGroupRulesWithNewIds(
            lastItem?.question_group_standards
          ),
        },
      ],
    });
  };

  const updateDraftItem = (
    itemId: string,
    patch: Partial<StandardDraftItem>
  ) => {
    setFormState((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((it) =>
              it.id === itemId ? { ...it, ...patch } : it
            ),
          }
        : prev
    );
  };

  const removeDraftItem = (itemId: string) => {
    setFormState((prev) =>
      prev && prev.items.length > 1
        ? { ...prev, items: prev.items.filter((it) => it.id !== itemId) }
        : prev
    );
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState || formState.items.length === 0) return;

    const isAllYears = Boolean(formState.is_all_years);
    const parsedYear =
      typeof formState.year === 'number' && Number.isFinite(formState.year)
        ? Math.trunc(formState.year)
        : null;

    if (!formState.assessment_group_id) {
      showToast(
        'Validasi Standar Penilaian',
        'Kelompok Penilaian wajib dipilih.',
        'error'
      );
      return;
    }

    if (!isAllYears && (!parsedYear || parsedYear < 2000 || parsedYear > 2100)) {
      showToast(
        'Validasi Tahun Standar',
        'Masukkan angka Tahun yang valid (contoh: 2026) atau pilih Berlaku untuk Semua Periode Tahun.',
        'error'
      );
      return;
    }

    const agName =
      db.assessment_groups.find((g) => g.id === formState.assessment_group_id)?.name ||
      'Kelompok ini';

    const seenInBatch = new Map<string, number>();

    for (let idx = 0; idx < formState.items.length; idx++) {
      const item = formState.items[idx];
      if (!item.position_id) {
        showToast(
          'Validasi Baris Standar',
          `Posisi pada Standar #${idx + 1} wajib dipilih.`,
          'error'
        );
        return;
      }

      const empKey = (item.employment_status || '').trim();
      const empLabel = empKey || 'Semua Jenis Karyawan';
      const posObj = db.positions.find((p) => p.id === item.position_id);
      const posLabel = posObj ? formatPositionLabel(posObj) : 'Posisi ini';
      const batchKey = `${empKey.toLowerCase()}__${item.position_id}`;

      const prevRowIdx = seenInBatch.get(batchKey);
      if (prevRowIdx !== undefined) {
        showToast(
          'Duplikasi Dalam Form',
          `Standar #${prevRowIdx + 1} dan Standar #${idx + 1} memiliki kombinasi yang sama (${empLabel} · ${posLabel}).`,
          'error'
        );
        return;
      }
      seenInBatch.set(batchKey, idx);

      const duplicateExisting = db.assessment_standards.find((existing) => {
        if (editingId && existing.id === editingId) return false;
        if (existing.assessment_group_id !== formState.assessment_group_id) return false;
        if (existing.position_id !== item.position_id) return false;
        const existingEmpKey = (existing.employment_status || '').trim().toLowerCase();
        if (existingEmpKey !== empKey.toLowerCase()) return false;
        if (isAllYears) {
          return isAllYearsStandard(existing);
        }
        return !isAllYearsStandard(existing) && existing.year === parsedYear;
      });

      if (duplicateExisting) {
        showToast(
          'Standar Penilaian Duplikat',
          isAllYears
            ? `Standar #${idx + 1}: aturan "Semua Tahun" untuk ${agName} · ${empLabel} · ${posLabel} sudah ada. Gunakan mode Per Tahun Tertentu untuk membuat override tahun tertentu.`
            : `Standar #${idx + 1}: aturan untuk ${agName} · ${empLabel} · ${posLabel} Tahun ${parsedYear} sudah terdaftar.`,
          'error'
        );
        return;
      }
      if (item.mode === 'Psikotest / Profiling Dimensi') {
        const pCfg = item.psychometric_config;
        if (!pCfg || !pCfg.question_group_id) {
          showToast(
            'Validasi Mode Psikotest',
            `Standar #${idx + 1}: Kelompok Pertanyaan Sumber Dimensi wajib dipilih.`,
            'error'
          );
          return;
        }
        if (item.intervals.length === 0) {
          showToast(
            'Validasi Mode Psikotest',
            `Standar #${idx + 1}: Minimal harus ada 1 interval kelayakan total.`,
            'error'
          );
          return;
        }
        if (pCfg.dimension_default_intervals.length === 0) {
          showToast(
            'Validasi Mode Psikotest',
            `Standar #${idx + 1}: Minimal harus ada 1 interval standar per dimensi.`,
            'error'
          );
          return;
        }
      } else {
        const scaleMax = getScaleMax(item.score_scale);
        if (item.mode === 'Batas Aman') {
          if (
            !Number.isFinite(item.passing_score) ||
            item.passing_score < 0 ||
            item.passing_score > scaleMax
          ) {
            showToast(
              'Validasi Skala Nilai',
              `Standar #${idx + 1}: Nilai Batas Aman harus berada di rentang 0–${scaleMax} (skala ${getScaleLabel(item.score_scale)}).`,
              'error'
            );
            return;
          }
        } else if (item.mode === 'Matriks Interval') {
          if (item.intervals.length === 0) {
            showToast(
              'Validasi Matriks Interval',
              `Standar #${idx + 1}: Minimal harus ada 1 interval skor.`,
              'error'
            );
            return;
          }
          for (const inv of item.intervals) {
            if (
              inv.min_score < 0 ||
              inv.max_score > scaleMax ||
              inv.min_score > inv.max_score
            ) {
              showToast(
                'Validasi Matriks Interval',
                `Standar #${idx + 1}: Interval "${inv.label}" harus dalam rentang 0–${scaleMax} (skala ${getScaleLabel(item.score_scale)}) dan nilai min ≤ maks.`,
                'error'
              );
              return;
            }
          }
        }
      }

      if (item.use_group_standards) {
        const seenGroups = new Set<string>();
        for (let gIdx = 0; gIdx < item.question_group_standards.length; gIdx++) {
          const gr = item.question_group_standards[gIdx];
          if (!gr.question_group_id) {
            showToast(
              'Validasi Standar Kelompok',
              `Standar #${idx + 1} · Baris kelompok #${gIdx + 1}: Kelompok Pertanyaan wajib dipilih.`,
              'error'
            );
            return;
          }
          if (seenGroups.has(gr.question_group_id)) {
            const gName =
              db.question_groups.find((g) => g.id === gr.question_group_id)?.name ||
              gr.question_group_id;
            showToast(
              'Validasi Standar Kelompok',
              `Standar #${idx + 1}: Kelompok "${gName}" dipilih lebih dari satu kali.`,
              'error'
            );
            return;
          }
          seenGroups.add(gr.question_group_id);

          if (gr.rule_type === 'custom') {
            const effMode: StandardMode = gr.mode || item.mode;
            const gScale = gr.score_scale || item.score_scale;
            const gMax = getScaleMax(gScale);
            if (effMode === 'Batas Aman') {
              const ps = gr.passing_score ?? getDefaultPassingScore(gScale);
              if (!Number.isFinite(ps) || ps < 0 || ps > gMax) {
                showToast(
                  'Validasi Standar Kelompok',
                  `Standar #${idx + 1} · Baris #${gIdx + 1}: Nilai batas harus di rentang 0–${gMax} (skala ${getScaleLabel(gScale)}).`,
                  'error'
                );
                return;
              }
            } else if (effMode === 'Matriks Interval') {
              const gIntervals = gr.intervals || [];
              if (gIntervals.length === 0) {
                showToast(
                  'Validasi Standar Kelompok',
                  `Standar #${idx + 1} · Baris #${gIdx + 1}: Minimal 1 interval diperlukan untuk standar khusus.`,
                  'error'
                );
                return;
              }
              for (const inv of gIntervals) {
                if (inv.min_score < 0 || inv.max_score > gMax || inv.min_score > inv.max_score) {
                  showToast(
                    'Validasi Standar Kelompok',
                    `Standar #${idx + 1} · Baris #${gIdx + 1}: Interval "${inv.label}" harus di rentang 0–${gMax}.`,
                    'error'
                  );
                  return;
                }
              }
            } else if (effMode === 'Psikotest / Profiling Dimensi') {
              const gpCfg = gr.psychometric_config;
              const gpIntervals = gr.intervals || [];
              if (gpIntervals.length === 0) {
                showToast(
                  'Validasi Standar Kelompok',
                  `Standar #${idx + 1} · Baris #${gIdx + 1} (Psikotest): Minimal 1 interval kelayakan total diperlukan.`,
                  'error'
                );
                return;
              }
              if (!gpCfg || (gpCfg.dimension_default_intervals || []).length === 0) {
                showToast(
                  'Validasi Standar Kelompok',
                  `Standar #${idx + 1} · Baris #${gIdx + 1} (Psikotest): Minimal 1 interval standar per dimensi diperlukan.`,
                  'error'
                );
                return;
              }
            }
          }
        }
      }
    }

    const recordsToSave: AssessmentStandard[] = formState.items.map((item) => ({
      id: editingId || item.id,
      assessment_group_id: formState.assessment_group_id,
      position_id: item.position_id,
      employment_status: (item.employment_status || '').trim(),
      is_all_years: isAllYears,
      year: isAllYears ? null : parsedYear,
      mode: item.mode,
      score_scale:
        item.mode === 'Psikotest / Profiling Dimensi' ? '0-100' : item.score_scale,
      passing_score: item.mode === 'Batas Aman' ? item.passing_score : undefined,
      intervals: item.intervals,
      psychometric_config:
        item.mode === 'Psikotest / Profiling Dimensi'
          ? item.psychometric_config
          : undefined,
      use_group_standards: item.use_group_standards,
      question_group_standards: item.use_group_standards
        ? item.question_group_standards.map((gr) => {
            const effMode: StandardMode = gr.mode || item.mode;
            return {
              ...gr,
              psychometric_config:
                gr.rule_type === 'custom' && effMode === 'Psikotest / Profiling Dimensi'
                  ? {
                      ...(gr.psychometric_config ||
                        createDefaultPsychometricConfig(
                          db.question_groups,
                          gr.question_group_id
                        )),
                      question_group_id: gr.question_group_id,
                    }
                  : gr.psychometric_config,
            };
          })
        : [],
    }));

    const blueprintSource = syncGroupBlueprint
      ? recordsToSave.find(
          (r) =>
            r.use_group_standards &&
            (r.question_group_standards?.length || 0) > 0
        )
      : undefined;
    const syncedBlueprintIds = blueprintSource
      ? Array.from(
          new Set(
            (blueprintSource.question_group_standards || [])
              .map((g) => g.question_group_id.trim())
              .filter(Boolean)
          )
        )
      : null;

    mutateDb((prev) => {
      const nextAssessmentGroups = syncedBlueprintIds
        ? prev.assessment_groups.map((ag) =>
            ag.id === formState.assessment_group_id
              ? { ...ag, default_question_group_ids: syncedBlueprintIds }
              : ag
          )
        : prev.assessment_groups;

      if (editingId) {
        const updated = recordsToSave[0];
        return {
          ...prev,
          assessment_groups: nextAssessmentGroups,
          assessment_standards: prev.assessment_standards.map((s) =>
            s.id === editingId ? updated : s
          ),
          deleted_records:
            pendingSubTrash.length > 0
              ? [...pendingSubTrash, ...(prev.deleted_records || [])]
              : prev.deleted_records || [],
        };
      }
      return {
        ...prev,
        assessment_groups: nextAssessmentGroups,
        assessment_standards: [...recordsToSave, ...prev.assessment_standards],
      };
    });

    if (
      selectedGroupId !== null &&
      formState.assessment_group_id !== selectedGroupId
    ) {
      enterFolder(formState.assessment_group_id);
    }

    setPendingSubTrash([]);
    setFormOpen(false);
    showToast(
      recordsToSave.length > 1
        ? `${recordsToSave.length} Standar Penilaian Disimpan`
        : 'Standar Penilaian Disimpan',
      recordsToSave.length > 1
        ? `${recordsToSave.length} aturan kelulusan untuk "${agName}" telah ditambahkan sekaligus.`
        : 'Aturan kelulusan telah diperbarui.'
    );
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    if (deleteTarget.type === 'interval') {
      const targetItemId = deleteTarget.itemId;
      if (editingId) {
        const savedStd = db.assessment_standards.find((s) => s.id === editingId);
        const savedInv = (savedStd?.intervals || []).find(
          (x) => x.id === deleteTarget.id
        );
        if (savedStd && savedInv) {
          const agName =
            db.assessment_groups.find((g) => g.id === savedStd.assessment_group_id)
              ?.name || savedStd.assessment_group_id;
          const posObj = db.positions.find((p) => p.id === savedStd.position_id);
          const posLabel = posObj ? formatPositionLabel(posObj) : savedStd.position_id;
          const entry = buildTrashEntry(currentUser, {
            entity_type: 'assessment_standard_interval',
            record_scope: 'sub_item',
            entity_key: savedInv.id,
            module_name: 'Standar Penilaian · Interval Skor',
            item_label: `${savedInv.min_score}–${savedInv.max_score} (${savedInv.label})`,
            parent_ref: savedStd.id,
            parent_label: `${agName} · ${posLabel}`,
            related_summary: savedInv.is_passing ? 'Lulus' : 'Tidak Lulus',
            payload: { record: savedInv },
          });
          setPendingSubTrash((prev) => [entry, ...prev]);
        }
      }
      setFormState((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) =>
                !targetItemId || it.id === targetItemId
                  ? {
                      ...it,
                      intervals: it.intervals.filter((x) => x.id !== deleteTarget.id),
                    }
                  : it
              ),
            }
          : prev
      );
      setDeleteTarget(null);
      return;
    }
    const targetId = deleteTarget.id;
    const targetLabel = deleteTarget.label;
    mutateDb((prev) =>
      softDeleteMainEntity(prev, 'assessment_standard', targetId, currentUser)
    );
    setDeleteTarget(null);
    showToast(
      'Dipindahkan ke Data Terhapus',
      `Standar penilaian "${targetLabel}" dipindah ke Data Terhapus (Riwayat Perubahan).`,
      'info'
    );
  };

  const renderStandardRow = (
    std: AssessmentStandard,
    rowNumber: number,
    options?: { showGroupColumn?: boolean }
  ) => {
    const ag = db.assessment_groups.find((g) => g.id === std.assessment_group_id);
    const pos = db.positions.find((p) => p.id === std.position_id);
    const empTypeLabel = (std.employment_status || '').trim();
    const targetFolderId = ag ? ag.id : '__orphaned__';

    return (
      <tr key={std.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 align-top">
        <td className="px-4 py-3 text-center font-mono text-slate-400 dark:text-slate-500 tabular-nums align-top">
          {rowNumber}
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
        <td className="px-4 py-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
          {empTypeLabel ? (
            <span className="font-medium text-slate-800 dark:text-slate-200">{empTypeLabel}</span>
          ) : (
            <span className="text-slate-500 dark:text-slate-400">Semua Jenis</span>
          )}
        </td>
        <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-200 whitespace-normal break-words">
          {pos ? formatPositionLabel(pos) : std.position_id}
        </td>
        <td className="px-4 py-3 text-center">
          {isAllYearsStandard(std) ? (
            <span className="inline-block rounded-md border border-orange-200 dark:border-orange-800/70 bg-orange-50 dark:bg-orange-950/40 px-2 py-0.5 text-[11px] font-semibold text-orange-700 dark:text-orange-400 whitespace-nowrap">
              Semua Tahun
            </span>
          ) : (
            <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{std.year}</span>
          )}
        </td>
        <td className="px-4 py-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
          <div>{std.mode}</div>
          {std.mode !== 'Psikotest / Profiling Dimensi' && (() => {
            const sc = resolveEffectiveStandardScale(std);
            if (sc === '0-100') return null;
            return (
              <div className="mt-0.5 text-[11px] font-medium text-orange-700 dark:text-orange-400">
                Skala {getScaleLabel(sc)}
              </div>
            );
          })()}
        </td>
        <td className="min-w-[260px] px-4 py-3 text-slate-600 dark:text-slate-400 whitespace-normal break-words leading-relaxed">
          {std.mode === 'Batas Aman' ? (
            <div className="space-y-0.5">
              <div>
                {(() => {
                  const sc = resolveEffectiveStandardScale(std);
                  const val = std.passing_score ?? 75;
                  if (sc === '0-100') return `Nilai Batas Aman ≥ ${val}`;
                  return `Nilai Batas Aman ≥ ${val} / ${getScaleMax(sc)} (setara ${toNormalized100(val, sc).toFixed(1)})`;
                })()}
              </div>
              {std.use_group_standards && (std.question_group_standards?.length || 0) > 0 && (() => {
                const rules = std.question_group_standards || [];
                const qualCount = rules.filter((r) => r.rule_type === 'excluded_qualitative').length;
                const psychCount = rules.filter(
                  (r) => r.rule_type === 'custom' && r.mode === 'Psikotest / Profiling Dimensi'
                ).length;
                return (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {rules.length} kel. turunan
                    {psychCount > 0 ? ` (${psychCount} psikotest` : ''}
                    {qualCount > 0
                      ? psychCount > 0
                        ? `, ${qualCount} kualitatif)`
                        : ` (${qualCount} kualitatif)`
                      : psychCount > 0
                        ? ')'
                        : ''}
                  </div>
                );
              })()}
            </div>
          ) : std.mode === 'Psikotest / Profiling Dimensi' ? (
            <div className="space-y-0.5 text-[11px]">
              <div className="font-medium text-slate-800 dark:text-slate-200">
                {(() => {
                  const pCfg = std.psychometric_config;
                  const qg = pCfg
                    ? db.question_groups.find((g) => g.id === pCfg.question_group_id)
                    : undefined;
                  const dimCount = qg?.sub_categories?.length || 0;
                  const modeLabel =
                    pCfg?.total_score_mode === 'raw_sum'
                      ? 'Skor Mentah'
                      : 'Skala 0–100';
                  return `${qg?.name || 'Sumber Dimensi'} (${dimCount} Dimensi) · ${modeLabel}${
                    pCfg?.critical_factor_config?.enabled
                      ? ` · Guardrail (${pCfg.critical_factor_config.critical_sub_category_ids.length} Kritis)`
                      : ''
                  }`;
                })()}
              </div>
              <div className="text-slate-500 dark:text-slate-400">
                {std.intervals
                  .map((i) => `${i.min_score}–${i.max_score}: ${i.label}`)
                  .join(' · ')}
              </div>
              {std.use_group_standards && (std.question_group_standards?.length || 0) > 0 && (() => {
                const rules = std.question_group_standards || [];
                const qualCount = rules.filter((r) => r.rule_type === 'excluded_qualitative').length;
                const psychCount = rules.filter(
                  (r) => r.rule_type === 'custom' && r.mode === 'Psikotest / Profiling Dimensi'
                ).length;
                return (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {rules.length} kel. turunan
                    {psychCount > 0 ? ` (${psychCount} psikotest` : ''}
                    {qualCount > 0
                      ? psychCount > 0
                        ? `, ${qualCount} kualitatif)`
                        : ` (${qualCount} kualitatif)`
                      : psychCount > 0
                        ? ')'
                        : ''}
                  </div>
                );
              })()}
            </div>
          ) : (
            <div className="space-y-0.5">
              <div>
                {std.intervals
                  .map((i) => `${i.min_score}–${i.max_score}: ${i.label}`)
                  .join(' · ')}
              </div>
              {std.use_group_standards && (std.question_group_standards?.length || 0) > 0 && (() => {
                const rules = std.question_group_standards || [];
                const qualCount = rules.filter((r) => r.rule_type === 'excluded_qualitative').length;
                const psychCount = rules.filter(
                  (r) => r.rule_type === 'custom' && r.mode === 'Psikotest / Profiling Dimensi'
                ).length;
                return (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {rules.length} kel. turunan
                    {psychCount > 0 ? ` (${psychCount} psikotest` : ''}
                    {qualCount > 0
                      ? psychCount > 0
                        ? `, ${qualCount} kualitatif)`
                        : ` (${qualCount} kualitatif)`
                      : psychCount > 0
                        ? ')'
                        : ''}
                  </div>
                );
              })()}
            </div>
          )}
        </td>
        {canEdit && (
          <td className="px-4 py-3 text-right whitespace-nowrap">
            <RowActionMenu
              ariaLabel={`Aksi standar ${pos ? formatPositionLabel(pos) : std.position_id}`}
              items={[
                {
                  key: 'duplicate',
                  label: 'Duplikasi',
                  icon: <Copy className="h-3.5 w-3.5" />,
                  onClick: () => openDuplicate(std),
                },
                {
                  key: 'edit',
                  label: 'Ubah',
                  icon: <Edit2 className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                  onClick: () => openEdit(std),
                },
                {
                  key: 'delete',
                  label: 'Hapus',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  danger: true,
                  dividerBefore: true,
                  onClick: () =>
                    setDeleteTarget({
                      type: 'standard',
                      id: std.id,
                      label: `${ag?.name || std.assessment_group_id} · ${
                        empTypeLabel || 'Semua Jenis'
                      } · ${pos ? formatPositionLabel(pos) : std.position_id} (${
                        isAllYearsStandard(std) ? 'Semua Tahun' : std.year
                      })`,
                    }),
                },
              ]}
            />
          </td>
        )}
      </tr>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Standar Penilaian"
        subtitle={
          selectedFolder
            ? `Mengelola passing grade dan matriks interval untuk kelompok "${selectedFolder.name}".`
            : 'Pilih folder Kelompok Penilaian untuk melihat standar kelulusan, atau cari standar secara global.'
        }
        actions={
          canEdit && (
            <button
              type="button"
              onClick={() =>
                openCreate(
                  selectedFolder && !selectedFolder.isVirtual
                    ? selectedFolder.id
                    : undefined
                )
              }
              aria-label="Tambah Standar"
              title="Tambah Standar"
              className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-2 rounded-lg bg-orange-600 sm:px-4 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              <span className="hidden sm:inline">Tambah Standar</span>
            </button>
          )
        }
      />

      {db.assessment_groups.length === 0 ? (
        <EmptyState
          icon={<Award className="h-6 w-6" />}
          title="Belum Ada Kelompok Penilaian"
          description="Buat Kelompok Penilaian terlebih dahulu sebelum menambahkan standar penilaian."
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
                  aria-label="Breadcrumb folder standar penilaian"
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
                  <span>{selectedFolder.totalCount} total standar</span>
                  {selectedFolder.notes && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span>{selectedFolder.notes}</span>
                    </>
                  )}
                </p>
              </div>
            </div>

            {canEdit && !selectedFolder.isVirtual && (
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
            searchPlaceholder={`Cari standar di ${selectedFolder.name}...`}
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
                standar di kelompok ini
              </span>
            }
          />

          {selectedFolder.totalCount === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              <p className="font-medium text-slate-700 dark:text-slate-300">
                Belum ada standar penilaian di kelompok &ldquo;{selectedFolder.name}
                &rdquo;.
              </p>
              <p className="mt-1 text-slate-500 dark:text-slate-400">
                {canEdit
                  ? 'Tambahkan standar kelulusan baru atau sesuaikan detail kelompok lewat Pengaturan Kelompok.'
                  : 'Belum ada aturan kelulusan yang ditetapkan untuk kelompok ini.'}
              </p>
              {canEdit && !selectedFolder.isVirtual && (
                <button
                  type="button"
                  onClick={() => openCreate(selectedFolder.id)}
                  className="mt-3.5 inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Standar Pertama
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[890px] border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="min-w-[48px] w-12 px-4 py-2.5 font-semibold text-center">No</th>
                      <SortableTh
                        label="Jenis Karyawan"
                        sortKey="employment_status"
                        sort={folderSort.sort}
                        onToggle={folderSort.toggleSort}
                        className="min-w-[130px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Posisi"
                        sortKey="position"
                        sort={folderSort.sort}
                        onToggle={folderSort.toggleSort}
                        className="min-w-[155px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Tahun"
                        sortKey="year"
                        sort={folderSort.sort}
                        onToggle={folderSort.toggleSort}
                        align="center"
                        className="min-w-[105px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Mode Standar"
                        sortKey="mode"
                        sort={folderSort.sort}
                        onToggle={folderSort.toggleSort}
                        className="min-w-[125px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Detail Ketentuan"
                        sortKey="detail"
                        sort={folderSort.sort}
                        onToggle={folderSort.toggleSort}
                        className="min-w-[260px] px-4 py-2.5"
                      />
                      {canEdit && (
                        <th className="min-w-[68px] px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                          Aksi
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {folderTable.paginatedItems.length === 0 ? (
                      <EmptyTableRow
                        colSpan={canEdit ? 7 : 6}
                        onReset={folderTable.resetAll}
                      />
                    ) : (
                      folderTable.paginatedItems.map((std, idx) =>
                        renderStandardRow(
                          std,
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
            searchPlaceholder="Cari standar atau kelompok di semua folder..."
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
                    standar ditemukan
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
                    {db.assessment_standards.length}
                  </strong>{' '}
                  total standar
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
                            <span>{section.totalCount} standar</span>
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
                        {canEdit && !section.isVirtual && (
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
                              label: 'Tambah Standar',
                              icon: <Plus className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                              hidden: !(canEdit && !section.isVirtual),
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
                          ({sec.totalCount} standar)
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full min-w-[1050px] border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="min-w-[48px] w-12 px-4 py-2.5 font-semibold text-center">No</th>
                      <SortableTh
                        label="Kelompok"
                        sortKey="group"
                        sort={globalSort.sort}
                        onToggle={globalSort.toggleSort}
                        className="min-w-[160px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Jenis Karyawan"
                        sortKey="employment_status"
                        sort={globalSort.sort}
                        onToggle={globalSort.toggleSort}
                        className="min-w-[130px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Posisi"
                        sortKey="position"
                        sort={globalSort.sort}
                        onToggle={globalSort.toggleSort}
                        className="min-w-[155px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Tahun"
                        sortKey="year"
                        sort={globalSort.sort}
                        onToggle={globalSort.toggleSort}
                        align="center"
                        className="min-w-[105px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Mode Standar"
                        sortKey="mode"
                        sort={globalSort.sort}
                        onToggle={globalSort.toggleSort}
                        className="min-w-[125px] px-4 py-2.5"
                      />
                      <SortableTh
                        label="Detail Ketentuan"
                        sortKey="detail"
                        sort={globalSort.sort}
                        onToggle={globalSort.toggleSort}
                        className="min-w-[260px] px-4 py-2.5"
                      />
                      {canEdit && (
                        <th className="min-w-[68px] px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                          Aksi
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {globalTable.paginatedItems.length === 0 ? (
                      <EmptyTableRow
                        colSpan={canEdit ? 8 : 7}
                        onReset={globalTable.resetAll}
                      />
                    ) : (
                      globalTable.paginatedItems.map((std, idx) =>
                        renderStandardRow(
                          std,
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

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? 'Ubah Standar Penilaian' : 'Tambah Standar Penilaian'}
        subtitle={
          editingId
            ? undefined
            : 'Pilih Kelompok Penilaian dan Cakupan Periode Tahun 1x, lalu atur satu atau lebih standar posisi dan jenis karyawan di bawahnya.'
        }
        maxWidthClass={
          formState?.items.some((it) => it.mode === 'Psikotest / Profiling Dimensi')
            ? 'max-w-5xl'
            : editingId
              ? 'max-w-2xl'
              : 'max-w-4xl'
        }
      >
        {formState && (
          <form onSubmit={handleSave} className="space-y-4">
            {/* Pengaturan Bersama (Pilih 1x) */}
            <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 p-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Kelompok Penilaian
                </label>
                <SearchableSelect
                  ariaLabel="Kelompok Penilaian"
                  value={formState.assessment_group_id}
                  onChange={(val) =>
                    setFormState({
                      ...formState,
                      assessment_group_id: val,
                    })
                  }
                  options={db.assessment_groups.map((ag) => ({
                    value: ag.id,
                    label: ag.name,
                  }))}
                  searchPlaceholder="Cari kelompok penilaian..."
                  searchable={true}
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Cakupan Periode Tahun
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      const restored =
                        typeof formState.year === 'number' &&
                        Number.isFinite(formState.year)
                          ? formState.year
                          : yearDraft;
                      setFormState({
                        ...formState,
                        is_all_years: false,
                        year: restored,
                      });
                    }}
                    className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                      !formState.is_all_years
                        ? 'border-orange-300 dark:border-orange-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'border-slate-200 dark:border-slate-800 bg-transparent text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <p className="font-semibold">Berlaku per Tahun Tertentu</p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Menentukan angka tahun spesifik (contoh: 2026) untuk semua baris di bawah.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (
                        typeof formState.year === 'number' &&
                        Number.isFinite(formState.year)
                      ) {
                        setYearDraft(formState.year);
                      }
                      setFormState({
                        ...formState,
                        is_all_years: true,
                        year: null,
                      });
                    }}
                    className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                      formState.is_all_years
                        ? 'border-orange-300 dark:border-orange-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'border-slate-200 dark:border-slate-800 bg-transparent text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <p className="font-semibold">Berlaku untuk Semua Periode Tahun</p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Standar permanen lintas tahun (mis. Training / Orientasi) tanpa perlu input ulang.
                    </p>
                  </button>
                </div>

                {!formState.is_all_years ? (
                  <div className="pt-1">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Tahun Berlaku *
                    </label>
                    <input
                      type="number"
                      min={2000}
                      max={2100}
                      required
                      value={formState.year ?? yearDraft}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val)) setYearDraft(val);
                        setFormState({
                          ...formState,
                          year: e.target.value === '' ? null : val,
                        });
                      }}
                      className="w-full sm:w-40 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono tabular-nums"
                    />
                  </div>
                ) : (
                  <p className="rounded-md border border-orange-200/80 dark:border-orange-800/60 bg-orange-50/70 dark:bg-orange-950/40 px-3 py-2 text-[11px] text-orange-800 dark:text-orange-300">
                    Berlaku untuk seluruh periode tahun penilaian. Jika ada standar Per Tahun Tertentu untuk tahun jadwal yang sama, standar tahun spesifik akan diprioritaskan.
                  </p>
                )}
              </div>
            </div>

            {/* Daftar Baris Standar (Default 1 baris; tombol + Tambah Posisi/Standar di bawahnya) */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {editingId
                      ? 'Detail Standar Penilaian'
                      : 'Daftar Standar per Jenis Karyawan & Posisi'}
                  </h4>
                  {!editingId && (
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {formState.items.length} baris standar akan disimpan untuk kelompok ini.
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                {formState.items.map((item, itemIdx) => {
                  const empOptionsList = Array.from(
                    new Set([
                      ...employmentStatusOptions,
                      ...(item.employment_status ? [item.employment_status] : []),
                    ])
                  );

                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-3"
                    >
                      {!editingId && (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800/70 pb-2">
                          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 tabular-nums">
                            Standar #{itemIdx + 1}
                          </span>
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => duplicateDraftItem(item.id)}
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                              title={`Duplikasi Standar #${itemIdx + 1}`}
                            >
                              <Copy className="h-3.5 w-3.5" />
                              Duplikasi
                            </button>
                            {formState.items.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeDraftItem(item.id)}
                                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer whitespace-nowrap"
                                title={`Hapus Standar #${itemIdx + 1}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Hapus Baris
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
                        <div className="lg:col-span-3">
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            Jenis Karyawan
                          </label>
                          <SearchableSelect
                            ariaLabel="Jenis Karyawan"
                            value={item.employment_status}
                            onChange={(val) =>
                              updateDraftItem(item.id, {
                                employment_status: val,
                              })
                            }
                            options={[
                              { value: '', label: 'Semua Jenis Karyawan' },
                              ...empOptionsList.map((st) => ({
                                value: st,
                                label: st,
                              })),
                            ]}
                            searchPlaceholder="Cari jenis karyawan..."
                          />
                        </div>

                        <div className="lg:col-span-4">
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            Posisi *
                          </label>
                          <SearchableSelect
                            ariaLabel="Posisi"
                            value={item.position_id}
                            onChange={(val) =>
                              updateDraftItem(item.id, {
                                position_id: val,
                              })
                            }
                            options={db.positions.map((p) => ({
                              value: p.id,
                              label: formatPositionLabel(p),
                            }))}
                            searchPlaceholder="Cari posisi..."
                            searchable={true}
                          />
                        </div>

                        <div
                          className={
                            item.mode !== 'Psikotest / Profiling Dimensi'
                              ? 'lg:col-span-3'
                              : 'lg:col-span-5'
                          }
                        >
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            Mode Standar
                          </label>
                          <SearchableSelect
                            ariaLabel="Mode Standar"
                            value={item.mode}
                            onChange={(val) => {
                              const nextMode = val as StandardMode;
                              const isGenericDefaultIntervals =
                                item.intervals.length === 2 &&
                                item.intervals[0]?.label === 'Perlu Pembinaan' &&
                                item.intervals[1]?.label === 'Memenuhi Standar';
                              const patch: Partial<StandardDraftItem> = {
                                mode: nextMode,
                              };
                              if (nextMode === 'Psikotest / Profiling Dimensi') {
                                if (!item.psychometric_config) {
                                  patch.psychometric_config =
                                    createDefaultPsychometricConfig(db.question_groups);
                                }
                                if (isGenericDefaultIntervals || item.intervals.length === 0) {
                                  patch.intervals =
                                    createDefaultPsychometricIntervals('normalized_100');
                                }
                              }
                              updateDraftItem(item.id, patch);
                            }}
                            options={[
                              {
                                value: 'Batas Aman',
                                label: 'Batas Aman (Passing Grade Tunggal)',
                              },
                              { value: 'Matriks Interval', label: 'Matriks Interval' },
                              {
                                value: 'Psikotest / Profiling Dimensi',
                                label: 'Psikotest / Profiling Dimensi',
                              },
                            ]}
                            searchable={false}
                          />
                        </div>

                        {item.mode !== 'Psikotest / Profiling Dimensi' && (
                          <div className="lg:col-span-2">
                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                              Skala Nilai
                            </label>
                            <select
                              aria-label="Skala Nilai Standar"
                              value={item.score_scale}
                              onChange={(e) => {
                                const nextScale = e.target.value as StandardScoreScale;
                                const prevScale = item.score_scale;
                                if (nextScale === prevScale) return;
                                updateDraftItem(item.id, {
                                  score_scale: nextScale,
                                  passing_score: convertValueBetweenScales(
                                    item.passing_score,
                                    prevScale,
                                    nextScale
                                  ),
                                  intervals: convertIntervalsScale(
                                    item.intervals,
                                    prevScale,
                                    nextScale
                                  ),
                                });
                              }}
                              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
                            >
                              <option value="0-100">0–100</option>
                              <option value="1-4">1–4</option>
                              <option value="1-5">1–5</option>
                            </select>
                          </div>
                        )}
                      </div>

                      {item.mode === 'Batas Aman' && (
                        <div className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-3">
                          <div className="w-40">
                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                              Nilai Batas Aman (Skala {getScaleLabel(item.score_scale)})
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              min={0}
                              max={getScaleMax(item.score_scale)}
                              value={item.passing_score}
                              onChange={(e) =>
                                updateDraftItem(item.id, {
                                  passing_score: Number(e.target.value),
                                })
                              }
                              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono tabular-nums"
                            />
                          </div>
                          {item.score_scale !== '0-100' && (
                            <p className="pb-1.5 text-xs text-slate-600 dark:text-slate-400">
                              Setara{' '}
                              <strong className="font-mono text-orange-600 dark:text-orange-400">
                                {toNormalized100(item.passing_score, item.score_scale).toFixed(1)}
                              </strong>{' '}
                              / 100
                            </p>
                          )}
                        </div>
                      )}

                      {item.mode === 'Matriks Interval' && (
                        <div className="space-y-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                              Rentang Interval Skor (Skala {getScaleLabel(item.score_scale)})
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                updateDraftItem(item.id, {
                                  intervals: [
                                    ...item.intervals,
                                    {
                                      id: newUuid(),
                                      min_score: 0,
                                      max_score: getScaleMax(item.score_scale),
                                      label: 'Predikat Baru',
                                      is_passing: true,
                                    },
                                  ],
                                })
                              }
                              className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              + Interval
                            </button>
                          </div>
                          {item.intervals.map((inv, invIdx) => (
                            <div key={inv.id} className="space-y-1">
                              <div className="grid grid-cols-12 gap-2 items-center text-xs">
                                <input
                                  type="number"
                                  step="0.01"
                                  min={0}
                                  max={getScaleMax(item.score_scale)}
                                  value={inv.min_score}
                                  onChange={(e) => {
                                    const next = [...item.intervals];
                                    next[invIdx] = {
                                      ...inv,
                                      min_score: Number(e.target.value),
                                    };
                                    updateDraftItem(item.id, { intervals: next });
                                  }}
                                  className="col-span-2 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1 font-mono tabular-nums"
                                />
                                <input
                                  type="number"
                                  step="0.01"
                                  min={0}
                                  max={getScaleMax(item.score_scale)}
                                  value={inv.max_score}
                                  onChange={(e) => {
                                    const next = [...item.intervals];
                                    next[invIdx] = {
                                      ...inv,
                                      max_score: Number(e.target.value),
                                    };
                                    updateDraftItem(item.id, { intervals: next });
                                  }}
                                  className="col-span-2 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1 font-mono tabular-nums"
                                />
                                <input
                                  type="text"
                                  value={inv.label}
                                  onChange={(e) => {
                                    const next = [...item.intervals];
                                    next[invIdx] = { ...inv, label: e.target.value };
                                    updateDraftItem(item.id, { intervals: next });
                                  }}
                                  className="col-span-5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1"
                                />
                                <label className="col-span-2 flex items-center gap-1 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={inv.is_passing}
                                    onChange={(e) => {
                                      const next = [...item.intervals];
                                      next[invIdx] = {
                                        ...inv,
                                        is_passing: e.target.checked,
                                      };
                                      updateDraftItem(item.id, { intervals: next });
                                    }}
                                    className="accent-orange-600"
                                  />
                                  Lulus
                                </label>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteTarget({
                                      type: 'interval',
                                      id: inv.id,
                                      itemId: item.id,
                                      label: `Interval ${inv.min_score}–${inv.max_score} (${inv.label})`,
                                    })
                                  }
                                  className="col-span-1 text-red-500 dark:text-red-400 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              {item.score_scale !== '0-100' && (
                                <p className="text-[10px] text-slate-500 dark:text-slate-400 pl-0.5 font-mono">
                                  Setara {toNormalized100(inv.min_score, item.score_scale).toFixed(1)}–
                                  {toNormalized100(inv.max_score, item.score_scale).toFixed(1)} / 100
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {item.mode === 'Psikotest / Profiling Dimensi' && (
                        <PsychometricConfigBuilder
                          questionGroups={db.question_groups}
                          intervals={item.intervals}
                          config={
                            item.psychometric_config ||
                            createDefaultPsychometricConfig(db.question_groups)
                          }
                          onChangeIntervals={(nextIntervals) =>
                            updateDraftItem(item.id, { intervals: nextIntervals })
                          }
                          onChangeConfig={(nextCfg) =>
                            updateDraftItem(item.id, { psychometric_config: nextCfg })
                          }
                          onRequestDeleteInterval={(inv) =>
                            setDeleteTarget({
                              type: 'interval',
                              id: inv.id,
                              itemId: item.id,
                              label: `Interval ${inv.min_score}–${inv.max_score} (${inv.label})`,
                            })
                          }
                        />
                      )}

                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 p-3 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={item.use_group_standards}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                if (
                                  checked &&
                                  item.question_group_standards.length === 0 &&
                                  formState.assessment_group_id
                                ) {
                                  const fromGroup = loadGroupStandardsFromAssessmentGroup(
                                    formState.assessment_group_id,
                                    item.score_scale
                                  );
                                  updateDraftItem(item.id, {
                                    use_group_standards: true,
                                    question_group_standards: fromGroup,
                                  });
                                } else {
                                  updateDraftItem(item.id, {
                                    use_group_standards: checked,
                                  });
                                }
                              }}
                              className="h-4 w-4 accent-orange-600 rounded"
                            />
                            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                              Aktifkan Standar per Kelompok Pertanyaan (A1, A2, A3)
                            </span>
                          </label>
                          {item.use_group_standards && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {(db.assessment_groups.find(
                                (g) => g.id === formState.assessment_group_id
                              )?.default_question_group_ids?.length || 0) > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const fromGroup = loadGroupStandardsFromAssessmentGroup(
                                      formState.assessment_group_id,
                                      item.score_scale
                                    );
                                    const existingIds = new Set(
                                      item.question_group_standards.map(
                                        (r) => r.question_group_id
                                      )
                                    );
                                    const additions = fromGroup.filter(
                                      (d) => !existingIds.has(d.question_group_id)
                                    );
                                    if (additions.length === 0) {
                                      showToast(
                                        'Sudah Sinkron',
                                        'Semua kelompok soal acuan dari Kelompok Penilaian sudah masuk.',
                                        'info'
                                      );
                                      return;
                                    }
                                    updateDraftItem(item.id, {
                                      question_group_standards: [
                                        ...item.question_group_standards,
                                        ...additions,
                                      ],
                                    });
                                    showToast(
                                      'Kelompok Ditambahkan',
                                      `${additions.length} kelompok soal acuan ditambahkan dari Kelompok Penilaian.`
                                    );
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  <RefreshCw className="h-3 w-3" />
                                  Ambil dari Kelompok
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  const usedIds = new Set(
                                    item.question_group_standards.map(
                                      (r) => r.question_group_id
                                    )
                                  );
                                  const nextQg = db.question_groups.find(
                                    (g) => !usedIds.has(g.id)
                                  );
                                  updateDraftItem(item.id, {
                                    question_group_standards: [
                                      ...item.question_group_standards,
                                      {
                                        id: newUuid(),
                                        question_group_id: nextQg?.id || '',
                                        rule_type: 'custom',
                                        mode: undefined,
                                        score_scale: undefined,
                                        passing_score: getDefaultPassingScore(
                                          item.score_scale
                                        ),
                                        intervals: createDefaultIntervals(
                                          item.score_scale
                                        ),
                                        note: '',
                                      },
                                    ],
                                  });
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 px-2.5 py-1 text-[11px] font-semibold text-orange-700 dark:text-orange-400 hover:bg-orange-100 dark:hover:bg-orange-900/50 cursor-pointer"
                              >
                                <Plus className="h-3 w-3" />
                                Tambah Kelompok
                              </button>
                            </div>
                          )}
                        </div>

                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Kelulusan akhir tetap mengikuti <strong>Standar Utama (A)</strong>.
                          Pilih Kelompok Pertanyaan di sini sebagai acuan Kelompok Penilaian
                          dan indikator capaian — tiap baris dapat memakai mode{' '}
                          <strong>Batas Aman</strong>, <strong>Matriks Interval</strong>, atau{' '}
                          <strong>Psikotest / Profiling Dimensi</strong> secara independen.
                        </p>

                        {item.use_group_standards && (
                          <label className="inline-flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={syncGroupBlueprint}
                              onChange={(e) => setSyncGroupBlueprint(e.target.checked)}
                              className="h-3.5 w-3.5 accent-orange-600 rounded"
                            />
                            <span>
                              Perbarui daftar kelompok soal acuan di{' '}
                              <strong>Kelompok Penilaian</strong> saat disimpan (otomatis
                              mengisi blok soal Master Penilaian baru)
                            </span>
                          </label>
                        )}

                        {item.use_group_standards && (
                          <div className="space-y-2.5">
                            {item.question_group_standards.length === 0 ? (
                              <p className="rounded-md border border-dashed border-slate-300 dark:border-slate-700 px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                                Belum ada kelompok pertanyaan dipilih. Klik{' '}
                                <strong>+ Tambah Kelompok</strong> untuk memilih langsung.
                              </p>
                            ) : (
                              item.question_group_standards.map((gr, gIdx) => {
                                const effectiveRuleMode: StandardMode =
                                  gr.mode || item.mode;
                                const isGroupPsych =
                                  gr.rule_type === 'custom' &&
                                  effectiveRuleMode === 'Psikotest / Profiling Dimensi';
                                const effectiveRuleScale =
                                  gr.score_scale || item.score_scale;
                                const ruleScaleMax = getScaleMax(effectiveRuleScale);
                                const ruleIntervals =
                                  gr.intervals && gr.intervals.length > 0
                                    ? gr.intervals
                                    : isGroupPsych
                                      ? createDefaultPsychometricIntervals('normalized_100')
                                      : createDefaultIntervals(effectiveRuleScale);
                                const isPsychExpanded = expandedGroupPsychIds.includes(
                                  gr.id
                                );
                                const togglePsychExpanded = () => {
                                  setExpandedGroupPsychIds((prev) =>
                                    prev.includes(gr.id)
                                      ? prev.filter((id) => id !== gr.id)
                                      : [...prev, gr.id]
                                  );
                                };

                                const updateRule = (
                                  patch: Partial<QuestionGroupStandardRule>
                                ) => {
                                  const nextRules = [...item.question_group_standards];
                                  nextRules[gIdx] = { ...gr, ...patch };
                                  updateDraftItem(item.id, {
                                    question_group_standards: nextRules,
                                  });
                                };

                                const groupObj = db.question_groups.find(
                                  (qg) => qg.id === gr.question_group_id
                                );
                                const groupDimCount = groupObj?.enable_sub_categories
                                  ? groupObj.sub_categories?.length || 0
                                  : 0;

                                return (
                                  <div
                                    key={gr.id}
                                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 space-y-2"
                                  >
                                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 items-end">
                                      <div className="sm:col-span-4">
                                        <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                                          Kelompok Pertanyaan (A{gIdx + 1})
                                        </label>
                                        <SearchableSelect
                                          ariaLabel={`Kelompok Pertanyaan A${gIdx + 1}`}
                                          value={gr.question_group_id}
                                          onChange={(val) =>
                                            updateRule({
                                              question_group_id: val,
                                              psychometric_config: gr.psychometric_config
                                                ? {
                                                    ...gr.psychometric_config,
                                                    question_group_id: val,
                                                  }
                                                : gr.psychometric_config,
                                            })
                                          }
                                          options={db.question_groups.map((qg) => ({
                                            value: qg.id,
                                            label: qg.name,
                                          }))}
                                          searchPlaceholder="Cari kelompok pertanyaan..."
                                        />
                                      </div>
                                      <div className="sm:col-span-3">
                                        <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                                          Aturan Standar
                                        </label>
                                        <select
                                          value={gr.rule_type}
                                          onChange={(e) => {
                                            const nextType = e.target
                                              .value as QuestionGroupStandardRuleType;
                                            updateRule({
                                              rule_type: nextType,
                                              passing_score:
                                                gr.passing_score ??
                                                getDefaultPassingScore(
                                                  effectiveRuleScale
                                                ),
                                              intervals:
                                                gr.intervals && gr.intervals.length > 0
                                                  ? gr.intervals
                                                  : createDefaultIntervals(
                                                      effectiveRuleScale
                                                    ),
                                            });
                                          }}
                                          className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-2 text-xs"
                                        >
                                          <option value="custom">Standar Khusus</option>
                                          <option value="inherit_main">
                                            Ikuti Standar Utama
                                          </option>
                                          <option value="excluded_qualitative">
                                            Kualitatif / Esai (Tanpa Standar)
                                          </option>
                                        </select>
                                      </div>
                                      <div className="sm:col-span-3">
                                        {gr.rule_type === 'custom' && (
                                          <>
                                            <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                                              Mode Standar
                                            </label>
                                            <select
                                              value={gr.mode || ''}
                                              onChange={(e) => {
                                                const raw = e.target.value;
                                                const nextMode = raw
                                                  ? (raw as StandardMode)
                                                  : undefined;
                                                const resolvedMode: StandardMode =
                                                  nextMode || item.mode;
                                                const patch: Partial<QuestionGroupStandardRule> = {
                                                  mode: nextMode,
                                                };
                                                if (
                                                  resolvedMode ===
                                                  'Psikotest / Profiling Dimensi'
                                                ) {
                                                  if (!gr.psychometric_config) {
                                                    patch.psychometric_config =
                                                      createDefaultPsychometricConfig(
                                                        db.question_groups,
                                                        gr.question_group_id
                                                      );
                                                  } else if (
                                                    gr.question_group_id &&
                                                    gr.psychometric_config
                                                      .question_group_id !==
                                                      gr.question_group_id
                                                  ) {
                                                    patch.psychometric_config = {
                                                      ...gr.psychometric_config,
                                                      question_group_id:
                                                        gr.question_group_id,
                                                    };
                                                  }
                                                  if (
                                                    !gr.intervals ||
                                                    gr.intervals.length === 0
                                                  ) {
                                                    patch.intervals =
                                                      createDefaultPsychometricIntervals(
                                                        'normalized_100'
                                                      );
                                                  }
                                                  setExpandedGroupPsychIds((prev) =>
                                                    prev.includes(gr.id)
                                                      ? prev
                                                      : [...prev, gr.id]
                                                  );
                                                } else if (
                                                  resolvedMode === 'Batas Aman'
                                                ) {
                                                  patch.passing_score =
                                                    gr.passing_score ??
                                                    getDefaultPassingScore(
                                                      effectiveRuleScale
                                                    );
                                                } else if (
                                                  resolvedMode === 'Matriks Interval' &&
                                                  (!gr.intervals ||
                                                    gr.intervals.length === 0)
                                                ) {
                                                  patch.intervals =
                                                    createDefaultIntervals(
                                                      effectiveRuleScale
                                                    );
                                                }
                                                updateRule(patch);
                                              }}
                                              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-2 text-xs"
                                            >
                                              <option value="">
                                                Utama (
                                                {item.mode ===
                                                'Psikotest / Profiling Dimensi'
                                                  ? 'Psikotest'
                                                  : item.mode}
                                                )
                                              </option>
                                              <option value="Batas Aman">
                                                Batas Aman
                                              </option>
                                              <option value="Matriks Interval">
                                                Matriks Interval
                                              </option>
                                              <option value="Psikotest / Profiling Dimensi">
                                                Psikotest / Profiling Dimensi
                                              </option>
                                            </select>
                                          </>
                                        )}
                                      </div>
                                      <div className="sm:col-span-1">
                                        {gr.rule_type === 'custom' && !isGroupPsych && (
                                          <>
                                            <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                                              Skala
                                            </label>
                                            <select
                                              value={gr.score_scale || ''}
                                              onChange={(e) => {
                                                const raw = e.target.value;
                                                const nextScale = raw
                                                  ? (raw as StandardScoreScale)
                                                  : undefined;
                                                const targetScale =
                                                  nextScale || item.score_scale;
                                                const currentPs =
                                                  gr.passing_score ??
                                                  getDefaultPassingScore(
                                                    effectiveRuleScale
                                                  );
                                                updateRule({
                                                  score_scale: nextScale,
                                                  passing_score:
                                                    convertValueBetweenScales(
                                                      currentPs,
                                                      effectiveRuleScale,
                                                      targetScale
                                                    ),
                                                  intervals: convertIntervalsScale(
                                                    ruleIntervals,
                                                    effectiveRuleScale,
                                                    targetScale
                                                  ),
                                                });
                                              }}
                                              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-1.5 py-2 text-[11px]"
                                            >
                                              <option value="">
                                                {getScaleLabel(item.score_scale)}
                                              </option>
                                              <option value="0-100">0–100</option>
                                              <option value="1-4">1–4</option>
                                              <option value="1-5">1–5</option>
                                            </select>
                                          </>
                                        )}
                                      </div>
                                      <div className="sm:col-span-1 flex justify-end pb-1">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateDraftItem(item.id, {
                                              question_group_standards:
                                                item.question_group_standards.filter(
                                                  (r) => r.id !== gr.id
                                                ),
                                            })
                                          }
                                          title="Hapus kelompok ini"
                                          className="rounded-md p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                    </div>

                                    {gr.rule_type === 'custom' &&
                                      effectiveRuleMode === 'Batas Aman' && (
                                        <div className="flex flex-wrap items-center gap-3 pl-0.5">
                                          <div className="flex items-center gap-2">
                                            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                              Batas Lulus ({getScaleLabel(effectiveRuleScale)}):
                                            </span>
                                            <input
                                              type="number"
                                              step="0.01"
                                              min={0}
                                              max={ruleScaleMax}
                                              value={
                                                gr.passing_score ??
                                                getDefaultPassingScore(effectiveRuleScale)
                                              }
                                              onChange={(e) =>
                                                updateRule({
                                                  passing_score: Number(e.target.value),
                                                })
                                              }
                                              className="w-24 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-mono tabular-nums"
                                            />
                                          </div>
                                          {effectiveRuleScale !== '0-100' && (
                                            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                                              Setara{' '}
                                              {toNormalized100(
                                                gr.passing_score ??
                                                  getDefaultPassingScore(effectiveRuleScale),
                                                effectiveRuleScale
                                              ).toFixed(1)}{' '}
                                              / 100
                                            </span>
                                          )}
                                        </div>
                                      )}

                                    {gr.rule_type === 'custom' &&
                                      effectiveRuleMode === 'Matriks Interval' && (
                                        <div className="space-y-1.5 rounded border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-2">
                                          <div className="flex items-center justify-between">
                                            <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-400">
                                              Interval ({getScaleLabel(effectiveRuleScale)})
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                updateRule({
                                                  intervals: [
                                                    ...ruleIntervals,
                                                    {
                                                      id: newUuid(),
                                                      min_score: 0,
                                                      max_score: ruleScaleMax,
                                                      label: 'Predikat Baru',
                                                      is_passing: true,
                                                    },
                                                  ],
                                                })
                                              }
                                              className="text-[10px] font-semibold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                                            >
                                              + Interval
                                            </button>
                                          </div>
                                          {ruleIntervals.map((inv, invIdx) => (
                                            <div
                                              key={inv.id}
                                              className="grid grid-cols-12 gap-1.5 items-center text-[11px]"
                                            >
                                              <input
                                                type="number"
                                                step="0.01"
                                                min={0}
                                                max={ruleScaleMax}
                                                value={inv.min_score}
                                                onChange={(e) => {
                                                  const nextInv = [...ruleIntervals];
                                                  nextInv[invIdx] = {
                                                    ...inv,
                                                    min_score: Number(e.target.value),
                                                  };
                                                  updateRule({ intervals: nextInv });
                                                }}
                                                className="col-span-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-0.5 font-mono tabular-nums"
                                              />
                                              <input
                                                type="number"
                                                step="0.01"
                                                min={0}
                                                max={ruleScaleMax}
                                                value={inv.max_score}
                                                onChange={(e) => {
                                                  const nextInv = [...ruleIntervals];
                                                  nextInv[invIdx] = {
                                                    ...inv,
                                                    max_score: Number(e.target.value),
                                                  };
                                                  updateRule({ intervals: nextInv });
                                                }}
                                                className="col-span-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-0.5 font-mono tabular-nums"
                                              />
                                              <input
                                                type="text"
                                                value={inv.label}
                                                onChange={(e) => {
                                                  const nextInv = [...ruleIntervals];
                                                  nextInv[invIdx] = {
                                                    ...inv,
                                                    label: e.target.value,
                                                  };
                                                  updateRule({ intervals: nextInv });
                                                }}
                                                className="col-span-5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-0.5"
                                              />
                                              <label className="col-span-2 flex items-center gap-1 cursor-pointer">
                                                <input
                                                  type="checkbox"
                                                  checked={inv.is_passing}
                                                  onChange={(e) => {
                                                    const nextInv = [...ruleIntervals];
                                                    nextInv[invIdx] = {
                                                      ...inv,
                                                      is_passing: e.target.checked,
                                                    };
                                                    updateRule({ intervals: nextInv });
                                                  }}
                                                  className="accent-orange-600"
                                                />
                                                Lulus
                                              </label>
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  updateRule({
                                                    intervals: ruleIntervals.filter(
                                                      (x) => x.id !== inv.id
                                                    ),
                                                  })
                                                }
                                                className="col-span-1 text-red-500 cursor-pointer"
                                              >
                                                <Trash2 className="h-3 w-3" />
                                              </button>
                                            </div>
                                          ))}
                                        </div>
                                      )}

                                    {isGroupPsych && (
                                      <div className="space-y-2 rounded-lg border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-2">
                                        <button
                                          type="button"
                                          onClick={togglePsychExpanded}
                                          className="flex w-full items-center justify-between gap-2 text-left text-[11px] font-semibold text-indigo-800 dark:text-indigo-300 cursor-pointer"
                                        >
                                          <span className="inline-flex items-center gap-1.5">
                                            {isPsychExpanded ? (
                                              <ChevronDown className="h-3.5 w-3.5" />
                                            ) : (
                                              <ChevronRight className="h-3.5 w-3.5" />
                                            )}
                                            Konfigurasi Psikotest / Profiling Dimensi (
                                            {groupObj?.name || 'Kelompok belum dipilih'}
                                            {groupDimCount > 0
                                              ? ` · ${groupDimCount} Dimensi`
                                              : ''}
                                            )
                                          </span>
                                          <span className="text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                                            {isPsychExpanded
                                              ? 'Tutup'
                                              : 'Buka Pengaturan'}
                                          </span>
                                        </button>
                                        {isPsychExpanded && (
                                          <PsychometricConfigBuilder
                                            questionGroups={db.question_groups}
                                            lockedQuestionGroupId={gr.question_group_id}
                                            intervals={
                                              gr.intervals && gr.intervals.length > 0
                                                ? gr.intervals
                                                : createDefaultPsychometricIntervals(
                                                    'normalized_100'
                                                  )
                                            }
                                            config={
                                              gr.psychometric_config ||
                                              createDefaultPsychometricConfig(
                                                db.question_groups,
                                                gr.question_group_id
                                              )
                                            }
                                            onChangeIntervals={(nextIntervals) =>
                                              updateRule({ intervals: nextIntervals })
                                            }
                                            onChangeConfig={(nextCfg) =>
                                              updateRule({
                                                psychometric_config: {
                                                  ...nextCfg,
                                                  question_group_id:
                                                    gr.question_group_id,
                                                },
                                              })
                                            }
                                          />
                                        )}
                                      </div>
                                    )}

                                    {gr.rule_type === 'excluded_qualitative' && (
                                      <input
                                        type="text"
                                        value={gr.note || ''}
                                        onChange={(e) =>
                                          updateRule({ note: e.target.value })
                                        }
                                        placeholder="Catatan kualitatif (opsional, mis. Dinilai manual oleh penilai)"
                                        className="w-full rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px]"
                                      />
                                    )}
                                  </div>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {!editingId && (
                <button
                  type="button"
                  onClick={handleAddDraftItem}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-orange-300 dark:border-orange-700 bg-orange-50/40 dark:bg-orange-950/30 px-4 py-2.5 text-xs font-semibold text-orange-700 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/40 cursor-pointer transition-colors whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Standar Posisi / Jenis Karyawan
                </button>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
              >
                {editingId
                  ? 'Simpan Perubahan'
                  : formState.items.length > 1
                    ? `Simpan ${formState.items.length} Standar`
                    : 'Simpan Standar'}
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
          deleteTarget?.type === 'interval'
            ? 'Hapus Interval Skor'
            : 'Hapus Standar Penilaian'
        }
        itemName={deleteTarget?.label}
      />
    </div>
  );
};

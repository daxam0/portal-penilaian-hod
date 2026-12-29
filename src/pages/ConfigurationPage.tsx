import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SearchableSelect } from '../components/SearchableSelect';
import {
  Check,
  Copy,
  Database,
  Edit2,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import {
  formatAreaLabel,
  formatDivisionLabel,
  formatLocationTypeLabel,
  formatPositionLabel,
  formatStoreLabel,
} from '../utils/formatters';
import type {
  Area,
  AssessmentGroup,
  Division,
  EmploymentStatusConfig,
  LocationType,
  Position,
  PresenceRubric,
  PresenceScoreScale,
  Store,
} from '../types';
import { getRubricScale, normalizePresenceScore } from '../utils/scoringEngine';
import { softDeleteMainEntity } from '../utils/trashVault';
import { SUPABASE_SQL_SCHEMA } from '../data/supabaseSchema';
import {
  Card,
  ConfirmDeleteModal,
  Modal,
  PageHeader,
  SemanticStatusText,
} from '../components/UIPrimitives';
import {
  EmptyTableRow,
  matchesMultiFilter,
  parseMultiFilter,
  TablePaginationFooter,
  TableToolbar,
  useTableState,
  type TableFilterField,
} from '../components/TableControls';
import {
  RowActionMenu,
  SortableTh,
  sortRowsByState,
  useColumnSort,
} from '../components/TableActions';

import type { ConfigTab } from '../utils/routes';

export const ConfigurationPage: React.FC = () => {
  const {
    db,
    currentUser,
    mutateDb,
    connectionMode,
    missingTables,
    tableErrors,
    refreshFromSupabase,
    activeConfigTab: activeTab,
    setActiveConfigTab: setActiveTab,
    pendingNavTarget,
    clearPendingNavTarget,
  } = useApp();
  const { showToast } = useToast();

  const [copiedSql, setCopiedSql] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    type:
      | 'area'
      | 'location_type'
      | 'division'
      | 'store'
      | 'position'
      | 'employment_status'
      | 'presence_rubric';
    id: string;
    label: string;
  } | null>(null);

  // Simple CRUD Modal State for Area / LocationType / Division / Store / Position / EmploymentStatus
  const [simpleModalOpen, setSimpleModalOpen] = useState(false);
  const [simpleEditingId, setSimpleEditingId] = useState<string | null>(null);
  const [fieldCode, setFieldCode] = useState('');
  const [fieldName, setFieldName] = useState('');
  const [fieldAreaId, setFieldAreaId] = useState('');
  const [fieldLocationTypeId, setFieldLocationTypeId] = useState('');
  const [fieldDivisionId, setFieldDivisionId] = useState('');
  const [fieldDesc, setFieldDesc] = useState('');
  const simpleTopInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (simpleModalOpen) {
      const timer = window.setTimeout(() => {
        simpleTopInputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    }
  }, [simpleModalOpen, activeTab]);

  // Presence Rubric Modal
  const [rubricOpen, setRubricOpen] = useState(false);
  const [editingRubricId, setEditingRubricId] = useState<string | null>(null);
  const [rubricState, setRubricState] = useState<PresenceRubric>({
    id: '',
    name: '',
    max_late_count: 0,
    max_unexcused_absence: 0,
    month_range_label: '3 Bulan (Triwulan)',
    score: 100,
    score_scale: '0-100',
    notes: '',
  });

  // --- AREA / LOCATION TYPE / DIVISION / STORE / POSITION HANDLERS ---
  const locationTypes = db.location_types || [];
  const divisions = db.divisions || [];

  const openSimpleCreate = () => {
    setSimpleEditingId(null);
    setFieldCode('');
    setFieldName('');
    setFieldAreaId(db.areas[0]?.id || '');
    setFieldLocationTypeId(locationTypes[0]?.id || '');
    setFieldDivisionId(divisions[0]?.id || '');
    setFieldDesc('');
    setSimpleModalOpen(true);
  };

  const openSimpleEdit = (
    id: string,
    name: string,
    desc: string,
    areaId?: string,
    code?: string,
    locationTypeId?: string,
    divisionId?: string
  ) => {
    setSimpleEditingId(id);
    const hasCodeField =
      activeTab === 'areas' ||
      activeTab === 'location-types' ||
      activeTab === 'divisions' ||
      activeTab === 'stores' ||
      activeTab === 'positions';
    if (hasCodeField && !code && name.includes(' - ')) {
      const [prefix, ...rest] = name.split(' - ');
      setFieldCode(prefix.trim());
      setFieldName(rest.join(' - ').trim());
    } else {
      setFieldCode(code || '');
      setFieldName(name);
    }
    setFieldDesc(desc);
    setFieldAreaId(areaId || '');
    setFieldLocationTypeId(locationTypeId || '');
    setFieldDivisionId(divisionId || '');
    setSimpleModalOpen(true);
  };

  const handleSaveSimple = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedCode = fieldCode.trim();
    const trimmedName = fieldName.trim();
    const trimmedDesc = fieldDesc.trim();
    if (!trimmedName) return;

    const hasCodeField =
      activeTab === 'areas' ||
      activeTab === 'location-types' ||
      activeTab === 'divisions' ||
      activeTab === 'stores' ||
      activeTab === 'positions';
    if (hasCodeField && !trimmedCode) {
      showToast('Kode Wajib Diisi', 'Mohon isi kode singkat terlebih dahulu.', 'error');
      return;
    }

    if (activeTab === 'areas') {
      mutateDb((prev) => ({
        ...prev,
        areas: simpleEditingId
          ? prev.areas.map((a) =>
              a.id === simpleEditingId
                ? { ...a, code: trimmedCode, name: trimmedName, description: trimmedDesc }
                : a
            )
          : [
              ...prev.areas,
              { id: newUuid(), code: trimmedCode, name: trimmedName, description: trimmedDesc },
            ],
      }));
    } else if (activeTab === 'location-types') {
      const dup = locationTypes.some(
        (lt) =>
          lt.id !== simpleEditingId &&
          (lt.code || '').trim().toLowerCase() === trimmedCode.toLowerCase()
      );
      if (dup) {
        showToast(
          'Kode Sudah Ada',
          `Jenis Lokasi dengan kode "${trimmedCode}" sudah terdaftar.`,
          'error'
        );
        return;
      }
      mutateDb((prev) => {
        const list = prev.location_types || [];
        return {
          ...prev,
          location_types: simpleEditingId
            ? list.map((lt) =>
                lt.id === simpleEditingId
                  ? { ...lt, code: trimmedCode, name: trimmedName, description: trimmedDesc }
                  : lt
              )
            : [
                ...list,
                { id: newUuid(), code: trimmedCode, name: trimmedName, description: trimmedDesc },
              ],
        };
      });
    } else if (activeTab === 'divisions') {
      const dup = divisions.some(
        (d) =>
          d.id !== simpleEditingId &&
          (d.code || '').trim().toLowerCase() === trimmedCode.toLowerCase()
      );
      if (dup) {
        showToast(
          'Kode Sudah Ada',
          `Divisi dengan kode "${trimmedCode}" sudah terdaftar.`,
          'error'
        );
        return;
      }
      if (!simpleEditingId && !fieldLocationTypeId) {
        showToast(
          'Jenis Lokasi Wajib Dipilih',
          'Pilih Jenis Lokasi induk untuk Divisi baru.',
          'error'
        );
        return;
      }
      mutateDb((prev) => {
        const list = prev.divisions || [];
        return {
          ...prev,
          divisions: simpleEditingId
            ? list.map((d) =>
                d.id === simpleEditingId
                  ? {
                      ...d,
                      code: trimmedCode,
                      name: trimmedName,
                      location_type_id: fieldLocationTypeId || '',
                      description: trimmedDesc,
                    }
                  : d
              )
            : [
                ...list,
                {
                  id: newUuid(),
                  code: trimmedCode,
                  name: trimmedName,
                  location_type_id: fieldLocationTypeId || '',
                  description: trimmedDesc,
                },
              ],
        };
      });
    } else if (activeTab === 'stores') {
      if (!simpleEditingId && !fieldLocationTypeId) {
        showToast(
          'Jenis Lokasi Wajib Dipilih',
          'Pilih Jenis Lokasi untuk Lokasi Penempatan baru.',
          'error'
        );
        return;
      }
      const nextAreaId = fieldAreaId.trim();
      mutateDb((prev) => {
        const prevStore = simpleEditingId
          ? prev.stores.find((s) => s.id === simpleEditingId)
          : undefined;
        const areaChanged = Boolean(
          prevStore && (prevStore.area_id || '').trim() !== nextAreaId
        );
        const locTypeChanged = Boolean(
          prevStore && (prevStore.location_type_id || '') !== (fieldLocationTypeId || '')
        );
        return {
          ...prev,
          stores: simpleEditingId
            ? prev.stores.map((s) =>
                s.id === simpleEditingId
                  ? {
                      ...s,
                      code: trimmedCode,
                      name: trimmedName,
                      area_id: nextAreaId,
                      location_type_id: fieldLocationTypeId || '',
                      description: trimmedDesc,
                    }
                  : s
              )
            : [
                ...prev.stores,
                {
                  id: newUuid(),
                  code: trimmedCode,
                  name: trimmedName,
                  area_id: nextAreaId,
                  location_type_id: fieldLocationTypeId || '',
                  description: trimmedDesc,
                },
              ],
          employees:
            simpleEditingId && (areaChanged || (locTypeChanged && fieldLocationTypeId))
              ? prev.employees.map((emp) =>
                  emp.store_id === simpleEditingId
                    ? {
                        ...emp,
                        area_id: areaChanged ? nextAreaId : emp.area_id,
                        ...(locTypeChanged && fieldLocationTypeId
                          ? { location_type_id: fieldLocationTypeId }
                          : {}),
                      }
                    : emp
                )
              : prev.employees,
        };
      });
    } else if (activeTab === 'positions') {
      if (!simpleEditingId && !fieldDivisionId) {
        showToast(
          'Divisi Wajib Dipilih',
          'Pilih Divisi induk untuk Posisi baru.',
          'error'
        );
        return;
      }
      mutateDb((prev) => ({
        ...prev,
        positions: simpleEditingId
          ? prev.positions.map((p) =>
              p.id === simpleEditingId
                ? {
                    ...p,
                    code: trimmedCode,
                    name: trimmedName,
                    division_id: fieldDivisionId || '',
                    description: trimmedDesc,
                  }
                : p
            )
          : [
              ...prev.positions,
              {
                id: newUuid(),
                code: trimmedCode,
                name: trimmedName,
                division_id: fieldDivisionId || '',
                description: trimmedDesc,
              },
            ],
      }));
    } else if (activeTab === 'employment-statuses') {
      const normalizedNewName = trimmedName.toLowerCase();
      const duplicate = db.employment_statuses.some(
        (es) => es.id !== simpleEditingId && es.name.trim().toLowerCase() === normalizedNewName
      );
      if (duplicate) {
        showToast(
          'Nama Status Sudah Ada',
          `Status Karyawan "${trimmedName}" sudah terdaftar.`,
          'error'
        );
        return;
      }
      mutateDb((prev) => ({
        ...prev,
        employment_statuses: simpleEditingId
          ? prev.employment_statuses.map((es) =>
              es.id === simpleEditingId
                ? { ...es, name: trimmedName, description: trimmedDesc }
                : es
            )
          : [
              ...prev.employment_statuses,
              { id: newUuid(), name: trimmedName, description: trimmedDesc },
            ],
      }));
    }

    setSimpleModalOpen(false);
    showToast('Data Disimpan', 'Perubahan konfigurasi master berhasil disimpan.');
  };

  // --- TABLE SEARCH / FILTER / PAGINATION HOOKS ---
  const areaFilterFn = useCallback((a: Area, searchLower: string) => {
    if (!searchLower) return true;
    return (
      formatAreaLabel(a).toLowerCase().includes(searchLower) ||
      (a.description || '').toLowerCase().includes(searchLower)
    );
  }, []);
  const areaSort = useColumnSort<'label' | 'description'>();
  const sortedAreas = useMemo(
    () =>
      sortRowsByState(db.areas, areaSort.sort, {
        label: (a) => formatAreaLabel(a),
        description: (a) => a.description || '',
      }),
    [db.areas, areaSort.sort]
  );
  const areasTable = useTableState(sortedAreas, { filterFn: areaFilterFn });

  const locationTypeFilterFn = useCallback((lt: LocationType, searchLower: string) => {
    if (!searchLower) return true;
    return (
      formatLocationTypeLabel(lt).toLowerCase().includes(searchLower) ||
      (lt.description || '').toLowerCase().includes(searchLower)
    );
  }, []);
  const locationTypeSort = useColumnSort<'label' | 'relations' | 'description'>();
  const sortedLocationTypes = useMemo(
    () =>
      sortRowsByState(locationTypes, locationTypeSort.sort, {
        label: (lt) => formatLocationTypeLabel(lt),
        relations: (lt) =>
          divisions.filter((d) => d.location_type_id === lt.id).length +
          db.stores.filter((s) => s.location_type_id === lt.id).length,
        description: (lt) => lt.description || '',
      }),
    [locationTypes, locationTypeSort.sort, divisions, db.stores]
  );
  const locationTypesTable = useTableState(sortedLocationTypes, {
    filterFn: locationTypeFilterFn,
  });

  const divisionFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'location_type_id',
        label: 'Jenis Lokasi',
        options: [
          ...locationTypes.map((lt) => ({
            value: lt.id,
            label: formatLocationTypeLabel(lt),
          })),
          { value: '__unset__', label: 'Belum diset' },
        ],
        multi: true,
      },
    ],
    [locationTypes]
  );
  const divisionFilterFn = useCallback(
    (d: Division, searchLower: string, filters: Record<string, string>) => {
      if (
        !matchesMultiFilter(
          filters.location_type_id,
          (d.location_type_id || '').trim() || '__unset__'
        )
      ) {
        return false;
      }
      if (!searchLower) return true;
      const lt = locationTypes.find((x) => x.id === d.location_type_id);
      const ltText = lt ? formatLocationTypeLabel(lt) : '';
      return (
        formatDivisionLabel(d).toLowerCase().includes(searchLower) ||
        ltText.toLowerCase().includes(searchLower) ||
        (d.description || '').toLowerCase().includes(searchLower)
      );
    },
    [locationTypes]
  );
  const divisionSort = useColumnSort<'label' | 'location_type' | 'positions' | 'description'>();
  const sortedDivisions = useMemo(
    () =>
      sortRowsByState(divisions, divisionSort.sort, {
        label: (d) => formatDivisionLabel(d),
        location_type: (d) => {
          const lt = locationTypes.find((x) => x.id === d.location_type_id);
          return lt ? formatLocationTypeLabel(lt) : '';
        },
        positions: (d) => db.positions.filter((p) => p.division_id === d.id).length,
        description: (d) => d.description || '',
      }),
    [divisions, divisionSort.sort, locationTypes, db.positions]
  );
  const divisionsTable = useTableState(sortedDivisions, { filterFn: divisionFilterFn });

  const storeFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'area_id',
        label: 'Area',
        multi: true,
        options: [
          ...db.areas.map((a) => ({ value: a.id, label: formatAreaLabel(a) })),
          { value: '__unset__', label: 'Tanpa Area' },
        ],
      },
      {
        key: 'location_type_id',
        label: 'Jenis Lokasi',
        multi: true,
        options: [
          ...locationTypes.map((lt) => ({
            value: lt.id,
            label: formatLocationTypeLabel(lt),
          })),
          { value: '__unset__', label: 'Belum diset' },
        ],
      },
    ],
    [db.areas, locationTypes]
  );
  const storeFilterFn = useCallback(
    (s: Store, searchLower: string, filters: Record<string, string>) => {
      const storeAreaId = (s.area_id || '').trim();
      if (!matchesMultiFilter(filters.area_id, storeAreaId || '__unset__')) {
        return false;
      }
      if (
        !matchesMultiFilter(
          filters.location_type_id,
          (s.location_type_id || '').trim() || '__unset__'
        )
      ) {
        return false;
      }
      if (!searchLower) return true;
      const areaObj = storeAreaId ? db.areas.find((a) => a.id === storeAreaId) : undefined;
      const areaText = areaObj ? formatAreaLabel(areaObj) : 'Tanpa Area';
      const ltObj = locationTypes.find((lt) => lt.id === s.location_type_id);
      const ltText = ltObj ? formatLocationTypeLabel(ltObj) : '';
      return (
        formatStoreLabel(s).toLowerCase().includes(searchLower) ||
        areaText.toLowerCase().includes(searchLower) ||
        ltText.toLowerCase().includes(searchLower) ||
        (s.description || '').toLowerCase().includes(searchLower)
      );
    },
    [db.areas, locationTypes]
  );
  const storeSort = useColumnSort<'label' | 'area' | 'location_type' | 'description'>();
  const sortedStores = useMemo(
    () =>
      sortRowsByState(db.stores, storeSort.sort, {
        label: (s) => formatStoreLabel(s),
        area: (s) => {
          const a = db.areas.find((x) => x.id === s.area_id);
          return a ? formatAreaLabel(a) : '';
        },
        location_type: (s) => {
          const lt = locationTypes.find((x) => x.id === s.location_type_id);
          return lt ? formatLocationTypeLabel(lt) : '';
        },
        description: (s) => s.description || '',
      }),
    [db.stores, storeSort.sort, db.areas, locationTypes]
  );
  const storesTable = useTableState(sortedStores, { filterFn: storeFilterFn });

  const positionFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'location_type_id',
        label: 'Jenis Lokasi',
        multi: true,
        options: locationTypes.map((lt) => ({
          value: lt.id,
          label: formatLocationTypeLabel(lt),
        })),
      },
      {
        key: 'division_id',
        label: 'Divisi',
        multi: true,
        dependsOn: ['location_type_id'],
        options: [
          ...divisions.map((d) => ({
            value: d.id,
            label: formatDivisionLabel(d),
          })),
          { value: '__unset__', label: 'Belum diset' },
        ],
        getOptions: (draft) => {
          const selLocTypes = parseMultiFilter(draft.location_type_id);
          const filtered =
            selLocTypes.length === 0
              ? divisions
              : divisions.filter((d) =>
                  selLocTypes.includes((d.location_type_id || '').trim())
                );
          return [
            ...filtered.map((d) => ({
              value: d.id,
              label: formatDivisionLabel(d),
            })),
            ...(selLocTypes.length === 0
              ? [{ value: '__unset__', label: 'Belum diset' }]
              : []),
          ];
        },
      },
    ],
    [locationTypes, divisions]
  );
  const positionFilterFn = useCallback(
    (pos: Position, searchLower: string, filters: Record<string, string>) => {
      const divObj = divisions.find((d) => d.id === pos.division_id);
      if (
        !matchesMultiFilter(
          filters.location_type_id,
          (divObj?.location_type_id || '').trim()
        )
      ) {
        return false;
      }
      if (
        !matchesMultiFilter(
          filters.division_id,
          (pos.division_id || '').trim() || '__unset__'
        )
      ) {
        return false;
      }
      if (!searchLower) return true;
      const divText = divObj ? formatDivisionLabel(divObj) : '';
      const ltObj = divObj
        ? locationTypes.find((lt) => lt.id === divObj.location_type_id)
        : undefined;
      const ltText = ltObj ? formatLocationTypeLabel(ltObj) : '';
      return (
        formatPositionLabel(pos).toLowerCase().includes(searchLower) ||
        divText.toLowerCase().includes(searchLower) ||
        ltText.toLowerCase().includes(searchLower) ||
        (pos.description || '').toLowerCase().includes(searchLower)
      );
    },
    [divisions, locationTypes]
  );
  const positionSort = useColumnSort<'label' | 'division' | 'description'>();
  const sortedPositions = useMemo(
    () =>
      sortRowsByState(db.positions, positionSort.sort, {
        label: (pos) => formatPositionLabel(pos),
        division: (pos) => {
          const div = divisions.find((d) => d.id === pos.division_id);
          return div ? formatDivisionLabel(div) : '';
        },
        description: (pos) => pos.description || '',
      }),
    [db.positions, positionSort.sort, divisions]
  );
  const positionsTable = useTableState(sortedPositions, { filterFn: positionFilterFn });

  const empStatusFilterFn = useCallback(
    (es: EmploymentStatusConfig, searchLower: string) => {
      if (!searchLower) return true;
      return (
        es.name.toLowerCase().includes(searchLower) ||
        (es.description || '').toLowerCase().includes(searchLower)
      );
    },
    []
  );
  const empStatusSort = useColumnSort<'name' | 'description'>();
  const sortedEmpStatuses = useMemo(
    () =>
      sortRowsByState(db.employment_statuses, empStatusSort.sort, {
        name: (es) => es.name,
        description: (es) => es.description || '',
      }),
    [db.employment_statuses, empStatusSort.sort]
  );
  const empStatusesTable = useTableState(sortedEmpStatuses, {
    filterFn: empStatusFilterFn,
  });

  const rubricFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'score_scale',
        label: 'Skala Skor',
        options: [
          { value: '0-100', label: 'Skala 0–100' },
          { value: '1-4', label: 'Skala 1–4' },
        ],
      },
    ],
    []
  );
  const rubricFilterFn = useCallback(
    (r: PresenceRubric, searchLower: string, filters: Record<string, string>) => {
      const scale = getRubricScale(r);
      if (filters.score_scale && scale !== filters.score_scale) return false;
      if (!searchLower) return true;
      return (
        r.name.toLowerCase().includes(searchLower) ||
        (r.notes || '').toLowerCase().includes(searchLower) ||
        (r.month_range_label || '').toLowerCase().includes(searchLower) ||
        scale.toLowerCase().includes(searchLower)
      );
    },
    []
  );
  const rubricSort = useColumnSort<
    'name' | 'max_late' | 'max_absence' | 'month_range' | 'scale' | 'score'
  >();
  const sortedRubrics = useMemo(
    () =>
      sortRowsByState(db.presence_rubrics, rubricSort.sort, {
        name: (r) => r.name,
        max_late: (r) => r.max_late_count,
        max_absence: (r) => r.max_unexcused_absence,
        month_range: (r) => r.month_range_label || '',
        scale: (r) => getRubricScale(r),
        score: (r) => r.score,
      }),
    [db.presence_rubrics, rubricSort.sort]
  );
  const rubricsTable = useTableState(sortedRubrics, { filterFn: rubricFilterFn });

  const accessGroupFilterFn = useCallback(
    (ag: AssessmentGroup, searchLower: string) => {
      if (!searchLower) return true;
      return (
        ag.name.toLowerCase().includes(searchLower) ||
        (ag.notes || '').toLowerCase().includes(searchLower)
      );
    },
    []
  );
  const accessGroupSort = useColumnSort<
    'name' | 'su_view' | 'admin_view' | 'admin_score'
  >();
  const sortedAccessGroups = useMemo(
    () =>
      sortRowsByState(db.assessment_groups, accessGroupSort.sort, {
        name: (ag) => ag.name,
        su_view: (ag) =>
          (db.assessor_visibility_configs.superuser_allowed_assessor_group_ids || []).includes(ag.id)
            ? 1
            : 0,
        admin_view: (ag) =>
          (db.assessor_visibility_configs.admin_allowed_assessor_group_ids || []).includes(ag.id)
            ? 1
            : 0,
        admin_score: (ag) =>
          (db.assessor_visibility_configs.admin_allowed_assessment_group_ids || []).includes(ag.id)
            ? 1
            : 0,
      }),
    [db.assessment_groups, db.assessor_visibility_configs, accessGroupSort.sort]
  );
  const accessGroupsTable = useTableState(sortedAccessGroups, {
    filterFn: accessGroupFilterFn,
  });

  useEffect(() => {
    if (!pendingNavTarget || pendingNavTarget.menu !== 'configuration') return;
    const tab = pendingNavTarget.configTab || activeTab;
    const q = pendingNavTarget.searchQuery || '';
    if (q) {
      if (tab === 'areas') areasTable.setSearch(q);
      else if (tab === 'location-types') locationTypesTable.setSearch(q);
      else if (tab === 'divisions') divisionsTable.setSearch(q);
      else if (tab === 'stores') storesTable.setSearch(q);
      else if (tab === 'positions') positionsTable.setSearch(q);
      else if (tab === 'employment-statuses') empStatusesTable.setSearch(q);
      else if (tab === 'presence-rubrics') rubricsTable.setSearch(q);
      else if (tab === 'assessor-access') accessGroupsTable.setSearch(q);
    }
    clearPendingNavTarget(pendingNavTarget.nonce);
  }, [pendingNavTarget, clearPendingNavTarget, activeTab]);

  // --- PRESENCE RUBRIC HANDLERS ---
  const openRubricCreate = () => {
    setEditingRubricId(null);
    setRubricState({
      id: newUuid(),
      name: '',
      max_late_count: 0,
      max_unexcused_absence: 0,
      month_range_label: '3 Bulan (Triwulan)',
      score: 100,
      score_scale: '0-100',
      notes: '',
    });
    setRubricOpen(true);
  };

  const handleRubricScaleChange = (nextScale: PresenceScoreScale) => {
    const currentScale = getRubricScale(rubricState);
    if (currentScale === nextScale) return;

    let convertedScore = rubricState.score;
    if (nextScale === '1-4') {
      const ratio = Math.max(0, Math.min(100, Number(rubricState.score) || 0)) / 100;
      convertedScore = Math.max(1, Math.min(4, Number((ratio * 4).toFixed(2))));
    } else {
      const bounded = Math.max(1, Math.min(4, Number(rubricState.score) || 4));
      convertedScore = Math.max(0, Math.min(100, Number(((bounded / 4) * 100).toFixed(2))));
    }

    setRubricState({
      ...rubricState,
      score_scale: nextScale,
      score: convertedScore,
    });
  };

  const handleSaveRubric = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rubricState.name.trim()) return;
    const scale = getRubricScale(rubricState);
    const numericScore = Number(rubricState.score);
    if (
      Number.isNaN(numericScore) ||
      (scale === '1-4' && (numericScore < 1 || numericScore > 4)) ||
      (scale === '0-100' && (numericScore < 0 || numericScore > 100))
    ) {
      showToast(
        'Skor Tidak Valid',
        scale === '1-4'
          ? 'Untuk Skala 1–4, nilai skor harus berada di antara 1 sampai 4.'
          : 'Untuk Skala 0–100, nilai skor harus berada di antara 0 sampai 100.',
        'error'
      );
      return;
    }

    const payload: PresenceRubric = {
      ...rubricState,
      name: rubricState.name.trim(),
      score_scale: scale,
      score: numericScore,
    };

    mutateDb((prev) => ({
      ...prev,
      presence_rubrics: editingRubricId
        ? prev.presence_rubrics.map((r) =>
            r.id === editingRubricId ? payload : r
          )
        : [...prev.presence_rubrics, payload],
    }));
    setRubricOpen(false);
    showToast('Rubrik Presensi Disimpan', `"${payload.name}" berhasil diperbarui.`);
  };

  const copySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SQL_SCHEMA);
      setCopiedSql(true);
      showToast('SQL Disalin', 'Skrip migrasi Supabase SQL siap dijalankan di SQL Editor.');
      setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      showToast('Gagal Menyalin', 'Salin manual dari kotak SQL di bawah.', 'warning');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Konfigurasi Sistem"
        subtitle="Pengaturan master Area, Jenis Lokasi, Divisi, Lokasi Penempatan, Posisi, Status Karyawan, Nilai Presensi, Hak Akses Penilai, serta Skema Supabase."
      />

      {/* 8 Sub-Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 w-full">
        {[
          { id: 'areas', label: 'Area' },
          { id: 'location-types', label: 'Jenis Lokasi' },
          { id: 'divisions', label: 'Divisi' },
          { id: 'stores', label: 'Lokasi Penempatan' },
          { id: 'positions', label: 'Posisi' },
          { id: 'employment-statuses', label: 'Status Karyawan' },
          { id: 'presence-rubrics', label: 'Nilai Presensi' },
          { id: 'assessor-access', label: 'Hak Akses & Supabase' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id as ConfigTab)}
            className={`flex-auto text-center rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === t.id
                ? 'bg-orange-600 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: AREA */}
      {activeTab === 'areas' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={openSimpleCreate}
              aria-label="Tambah Area"
              title="Tambah Area"
              className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-orange-600 sm:px-3.5 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer transition-colors"
            >
              <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              <span className="hidden sm:inline">Tambah Area</span>
            </button>
          </div>
          <Card className="overflow-hidden">
            <TableToolbar
              leftContent={<h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Daftar Area</h2>}
              search={areasTable.search}
              onSearchChange={areasTable.setSearch}
              searchPlaceholder="Cari kode, nama area, keterangan..."
            />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                <tr>
                  <SortableTh
                    label="Area"
                    sortKey="label"
                    sort={areaSort.sort}
                    onToggle={areaSort.toggleSort}
                    className="min-w-[260px] px-4 py-3"
                  />
                  <SortableTh
                    label="Keterangan"
                    sortKey="description"
                    sort={areaSort.sort}
                    onToggle={areaSort.toggleSort}
                    className="min-w-[200px] w-[33%] px-4 py-3"
                  />
                  <th className="min-w-[72px] w-20 px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {areasTable.paginatedItems.length === 0 ? (
                  <EmptyTableRow
                    colSpan={3}
                    message={
                      db.areas.length === 0
                        ? 'Belum ada data Area.'
                        : 'Tidak ada Area yang cocok dengan pencarian.'
                    }
                    onReset={db.areas.length > 0 ? areasTable.resetAll : undefined}
                  />
                ) : (
                  areasTable.paginatedItems.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 align-top">
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100 break-words">
                        {formatAreaLabel(a)}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400 break-words">
                        {a.description}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex justify-end">
                          <RowActionMenu
                            ariaLabel={`Aksi untuk ${formatAreaLabel(a)}`}
                            items={[
                              {
                                key: 'edit',
                                label: 'Ubah',
                                icon: <Edit2 className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                                onClick: () =>
                                  openSimpleEdit(a.id, a.name, a.description, undefined, a.code),
                              },
                              {
                                key: 'delete',
                                label: 'Hapus',
                                icon: <Trash2 className="h-3.5 w-3.5" />,
                                danger: true,
                                dividerBefore: true,
                                onClick: () =>
                                  setDeleteTarget({
                                    type: 'area',
                                    id: a.id,
                                    label: formatAreaLabel(a),
                                  }),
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
            page={areasTable.page}
            pageSize={areasTable.pageSize}
            totalItems={areasTable.totalItems}
            onPageChange={areasTable.setPage}
            onPageSizeChange={areasTable.setPageSize}
          />
          </Card>
        </div>
      )}

      {/* TAB: JENIS LOKASI */}
      {activeTab === 'location-types' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Kelompokkan jenis penempatan seperti <span className="font-semibold text-slate-700 dark:text-slate-300">PST - Pusat</span>, <span className="font-semibold text-slate-700 dark:text-slate-300">TKO - Toko</span>, atau <span className="font-semibold text-slate-700 dark:text-slate-300">ONL - Online</span>.
            </p>
            <button
              type="button"
              onClick={openSimpleCreate}
              aria-label="Tambah Jenis Lokasi"
              title="Tambah Jenis Lokasi"
              className="inline-flex h-9 w-9 sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-lg bg-orange-600 sm:px-3.5 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer transition-colors"
            >
              <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              <span className="hidden sm:inline">Tambah Jenis Lokasi</span>
            </button>
          </div>
          <Card className="overflow-hidden">
            <TableToolbar
              leftContent={<h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Daftar Jenis Lokasi</h2>}
              search={locationTypesTable.search}
              onSearchChange={locationTypesTable.setSearch}
              searchPlaceholder="Cari kode, nama jenis lokasi..."
            />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[660px] border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                  <tr>
                    <SortableTh
                      label="Jenis Lokasi"
                      sortKey="label"
                      sort={locationTypeSort.sort}
                      onToggle={locationTypeSort.toggleSort}
                      className="min-w-[220px] px-4 py-3"
                    />
                    <SortableTh
                      label="Relasi Aktif"
                      sortKey="relations"
                      sort={locationTypeSort.sort}
                      onToggle={locationTypeSort.toggleSort}
                      className="min-w-[160px] w-[24%] px-4 py-3"
                    />
                    <SortableTh
                      label="Keterangan"
                      sortKey="description"
                      sort={locationTypeSort.sort}
                      onToggle={locationTypeSort.toggleSort}
                      className="min-w-[180px] w-[28%] px-4 py-3"
                    />
                    <th className="min-w-[72px] w-20 px-4 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {locationTypesTable.paginatedItems.length === 0 ? (
                    <EmptyTableRow
                      colSpan={4}
                      message={
                        locationTypes.length === 0
                          ? 'Belum ada data Jenis Lokasi. Tambahkan misalnya PST - Pusat, TKO - Toko, atau ONL - Online.'
                          : 'Tidak ada Jenis Lokasi yang cocok dengan pencarian.'
                      }
                      onReset={locationTypes.length > 0 ? locationTypesTable.resetAll : undefined}
                    />
                  ) : (
                    locationTypesTable.paginatedItems.map((lt) => {
                      const divCount = divisions.filter((d) => d.location_type_id === lt.id).length;
                      const locCount = db.stores.filter((s) => s.location_type_id === lt.id).length;
                      return (
                        <tr key={lt.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 align-top">
                          <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100 break-words">
                            {formatLocationTypeLabel(lt)}
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {divCount} Divisi · {locCount} Lokasi
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-400 break-words">
                            {lt.description || '-'}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex justify-end">
                              <RowActionMenu
                                ariaLabel={`Aksi untuk ${formatLocationTypeLabel(lt)}`}
                                items={[
                                  {
                                    key: 'edit',
                                    label: 'Ubah',
                                    icon: <Edit2 className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                                    onClick: () =>
                                      openSimpleEdit(lt.id, lt.name, lt.description, undefined, lt.code),
                                  },
                                  {
                                    key: 'delete',
                                    label: 'Hapus',
                                    icon: <Trash2 className="h-3.5 w-3.5" />,
                                    danger: true,
                                    dividerBefore: true,
                                    onClick: () =>
                                      setDeleteTarget({
                                        type: 'location_type',
                                        id: lt.id,
                                        label: formatLocationTypeLabel(lt),
                                      }),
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
              page={locationTypesTable.page}
              pageSize={locationTypesTable.pageSize}
              totalItems={locationTypesTable.totalItems}
              onPageChange={locationTypesTable.setPage}
              onPageSizeChange={locationTypesTable.setPageSize}
            />
          </Card>
        </div>
      )}

      {/* TAB: DIVISI */}
      {activeTab === 'divisions' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Setiap Divisi terhubung ke satu Jenis Lokasi induk (contoh: <span className="font-semibold text-slate-700 dark:text-slate-300">OPR - Operational → TKO - Toko</span>).
            </p>
            <button
              type="button"
              onClick={openSimpleCreate}
              aria-label="Tambah Divisi"
              title="Tambah Divisi"
              className="inline-flex h-9 w-9 sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-lg bg-orange-600 sm:px-3.5 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer transition-colors"
            >
              <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              <span className="hidden sm:inline">Tambah Divisi</span>
            </button>
          </div>
          <Card className="overflow-hidden">
            <TableToolbar
              leftContent={<h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Daftar Divisi</h2>}
              search={divisionsTable.search}
              onSearchChange={divisionsTable.setSearch}
              searchPlaceholder="Cari kode, nama divisi, jenis lokasi..."
              filterFields={divisionFilterFields}
              appliedFilters={divisionsTable.appliedFilters}
              onApplyFilters={divisionsTable.setAppliedFilters}
              onResetFilters={divisionsTable.resetFilters}
            />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                  <tr>
                    <SortableTh
                      label="Divisi"
                      sortKey="label"
                      sort={divisionSort.sort}
                      onToggle={divisionSort.toggleSort}
                      className="min-w-[200px] px-4 py-3"
                    />
                    <SortableTh
                      label="Jenis Lokasi"
                      sortKey="location_type"
                      sort={divisionSort.sort}
                      onToggle={divisionSort.toggleSort}
                      className="min-w-[160px] w-[22%] px-4 py-3"
                    />
                    <SortableTh
                      label="Posisi"
                      sortKey="positions"
                      sort={divisionSort.sort}
                      onToggle={divisionSort.toggleSort}
                      className="min-w-[100px] w-[14%] px-4 py-3"
                    />
                    <SortableTh
                      label="Keterangan"
                      sortKey="description"
                      sort={divisionSort.sort}
                      onToggle={divisionSort.toggleSort}
                      className="min-w-[170px] w-[24%] px-4 py-3"
                    />
                    <th className="min-w-[72px] w-20 px-4 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {divisionsTable.paginatedItems.length === 0 ? (
                    <EmptyTableRow
                      colSpan={5}
                      message={
                        divisions.length === 0
                          ? 'Belum ada data Divisi.'
                          : 'Tidak ada Divisi yang cocok dengan pencarian atau filter.'
                      }
                      onReset={divisions.length > 0 ? divisionsTable.resetAll : undefined}
                    />
                  ) : (
                    divisionsTable.paginatedItems.map((d) => {
                      const lt = locationTypes.find((x) => x.id === d.location_type_id);
                      const posCount = db.positions.filter((p) => p.division_id === d.id).length;
                      return (
                        <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 align-top">
                          <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100 break-words">
                            {formatDivisionLabel(d)}
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300 break-words">
                            {lt ? (
                              formatLocationTypeLabel(lt)
                            ) : (
                              <span className="italic text-slate-400 dark:text-slate-500">Belum diset</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {posCount} Posisi
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-400 break-words">
                            {d.description || '-'}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex justify-end">
                              <RowActionMenu
                                ariaLabel={`Aksi untuk ${formatDivisionLabel(d)}`}
                                items={[
                                  {
                                    key: 'edit',
                                    label: 'Ubah',
                                    icon: <Edit2 className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                                    onClick: () =>
                                      openSimpleEdit(
                                        d.id,
                                        d.name,
                                        d.description,
                                        undefined,
                                        d.code,
                                        d.location_type_id
                                      ),
                                  },
                                  {
                                    key: 'delete',
                                    label: 'Hapus',
                                    icon: <Trash2 className="h-3.5 w-3.5" />,
                                    danger: true,
                                    dividerBefore: true,
                                    onClick: () =>
                                      setDeleteTarget({
                                        type: 'division',
                                        id: d.id,
                                        label: formatDivisionLabel(d),
                                      }),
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
              page={divisionsTable.page}
              pageSize={divisionsTable.pageSize}
              totalItems={divisionsTable.totalItems}
              onPageChange={divisionsTable.setPage}
              onPageSizeChange={divisionsTable.setPageSize}
            />
          </Card>
        </div>
      )}

      {/* TAB: LOKASI PENEMPATAN (STORES) */}
      {activeTab === 'stores' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Setiap Lokasi Penempatan terhubung ke Jenis Lokasi dan opsional ke Area (kosongkan untuk lokasi non-toko seperti Pusat). Saat memilih lokasi di form Karyawan, Area otomatis menyesuaikan.
            </p>
            <button
              type="button"
              onClick={openSimpleCreate}
              aria-label="Tambah Lokasi Penempatan"
              title="Tambah Lokasi Penempatan"
              className="inline-flex h-9 w-9 sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-lg bg-orange-600 sm:px-3.5 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer transition-colors"
            >
              <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              <span className="hidden sm:inline">Tambah Lokasi Penempatan</span>
            </button>
          </div>
          <Card className="overflow-hidden">
            <TableToolbar
              leftContent={
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Daftar Lokasi Penempatan
                </h2>
              }
              search={storesTable.search}
              onSearchChange={storesTable.setSearch}
              searchPlaceholder="Cari kode, lokasi, area, jenis lokasi..."
              filterFields={storeFilterFields}
              appliedFilters={storesTable.appliedFilters}
              onApplyFilters={storesTable.setAppliedFilters}
              onResetFilters={storesTable.resetFilters}
            />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                <tr>
                  <SortableTh
                    label="Lokasi Penempatan"
                    sortKey="label"
                    sort={storeSort.sort}
                    onToggle={storeSort.toggleSort}
                    className="min-w-[220px] px-4 py-3"
                  />
                  <SortableTh
                    label="Area"
                    sortKey="area"
                    sort={storeSort.sort}
                    onToggle={storeSort.toggleSort}
                    className="min-w-[140px] w-[18%] px-4 py-3"
                  />
                  <SortableTh
                    label="Jenis Lokasi"
                    sortKey="location_type"
                    sort={storeSort.sort}
                    onToggle={storeSort.toggleSort}
                    className="min-w-[150px] w-[18%] px-4 py-3"
                  />
                  <SortableTh
                    label="Keterangan"
                    sortKey="description"
                    sort={storeSort.sort}
                    onToggle={storeSort.toggleSort}
                    className="min-w-[160px] w-[22%] px-4 py-3"
                  />
                  <th className="min-w-[72px] w-20 px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {storesTable.paginatedItems.length === 0 ? (
                  <EmptyTableRow
                    colSpan={5}
                    message={
                      db.stores.length === 0
                        ? 'Belum ada data Lokasi Penempatan.'
                        : 'Tidak ada Lokasi Penempatan yang cocok dengan pencarian atau filter.'
                    }
                    onReset={db.stores.length > 0 ? storesTable.resetAll : undefined}
                  />
                ) : (
                  storesTable.paginatedItems.map((s) => {
                    const area = db.areas.find((a) => a.id === s.area_id);
                    const lt = locationTypes.find((x) => x.id === s.location_type_id);
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 align-top">
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100 break-words">
                          {formatStoreLabel(s)}
                        </td>
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-300 break-words">
                          {area ? (
                            formatAreaLabel(area)
                          ) : (
                            <span className="italic text-slate-400 dark:text-slate-500">Tanpa Area</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-300 break-words">
                          {lt ? (
                            formatLocationTypeLabel(lt)
                          ) : (
                            <span className="italic text-slate-400 dark:text-slate-500">Belum diset</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-400 break-words">
                          {s.description || '-'}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex justify-end">
                            <RowActionMenu
                              ariaLabel={`Aksi untuk ${formatStoreLabel(s)}`}
                              items={[
                                {
                                  key: 'edit',
                                  label: 'Ubah',
                                  icon: <Edit2 className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                                  onClick: () =>
                                    openSimpleEdit(
                                      s.id,
                                      s.name,
                                      s.description,
                                      s.area_id,
                                      s.code,
                                      s.location_type_id
                                    ),
                                },
                                {
                                  key: 'delete',
                                  label: 'Hapus',
                                  icon: <Trash2 className="h-3.5 w-3.5" />,
                                  danger: true,
                                  dividerBefore: true,
                                  onClick: () =>
                                    setDeleteTarget({
                                      type: 'store',
                                      id: s.id,
                                      label: formatStoreLabel(s),
                                    }),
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
            page={storesTable.page}
            pageSize={storesTable.pageSize}
            totalItems={storesTable.totalItems}
            onPageChange={storesTable.setPage}
            onPageSizeChange={storesTable.setPageSize}
          />
          </Card>
        </div>
      )}

      {/* TAB: POSISI */}
      {activeTab === 'positions' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={openSimpleCreate}
              aria-label="Tambah Posisi"
              title="Tambah Posisi"
              className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-orange-600 sm:px-3.5 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer transition-colors"
            >
              <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              <span className="hidden sm:inline">Tambah Posisi</span>
            </button>
          </div>
          <Card className="overflow-hidden">
            <TableToolbar
              leftContent={
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Daftar Posisi / Jabatan</h2>
              }
              search={positionsTable.search}
              onSearchChange={positionsTable.setSearch}
              searchPlaceholder="Cari kode, posisi, divisi, jenis lokasi..."
              filterFields={positionFilterFields}
              appliedFilters={positionsTable.appliedFilters}
              onApplyFilters={positionsTable.setAppliedFilters}
              onResetFilters={positionsTable.resetFilters}
            />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                <tr>
                  <SortableTh
                    label="Posisi"
                    sortKey="label"
                    sort={positionSort.sort}
                    onToggle={positionSort.toggleSort}
                    className="min-w-[220px] px-4 py-3"
                  />
                  <SortableTh
                    label="Divisi"
                    sortKey="division"
                    sort={positionSort.sort}
                    onToggle={positionSort.toggleSort}
                    className="min-w-[180px] w-[24%] px-4 py-3"
                  />
                  <SortableTh
                    label="Keterangan"
                    sortKey="description"
                    sort={positionSort.sort}
                    onToggle={positionSort.toggleSort}
                    className="min-w-[180px] w-[26%] px-4 py-3"
                  />
                  <th className="min-w-[72px] w-20 px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {positionsTable.paginatedItems.length === 0 ? (
                  <EmptyTableRow
                    colSpan={4}
                    message={
                      db.positions.length === 0
                        ? 'Belum ada data Posisi.'
                        : 'Tidak ada Posisi yang cocok dengan pencarian atau filter.'
                    }
                    onReset={db.positions.length > 0 ? positionsTable.resetAll : undefined}
                  />
                ) : (
                  positionsTable.paginatedItems.map((pos) => {
                    const div = divisions.find((d) => d.id === pos.division_id);
                    const lt = div
                      ? locationTypes.find((x) => x.id === div.location_type_id)
                      : undefined;
                    return (
                      <tr key={pos.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 align-top">
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100 break-words">
                          {formatPositionLabel(pos)}
                        </td>
                        <td className="px-4 py-3 break-words">
                          {div ? (
                            <div className="space-y-0.5">
                              <p className="font-medium text-slate-800 dark:text-slate-200">
                                {formatDivisionLabel(div)}
                              </p>
                              {lt && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {formatLocationTypeLabel(lt)}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="italic text-slate-400 dark:text-slate-500">Belum diset</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-400 break-words">
                          {pos.description || '-'}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex justify-end">
                            <RowActionMenu
                              ariaLabel={`Aksi untuk ${formatPositionLabel(pos)}`}
                              items={[
                                {
                                  key: 'edit',
                                  label: 'Ubah',
                                  icon: <Edit2 className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                                  onClick: () =>
                                    openSimpleEdit(
                                      pos.id,
                                      pos.name,
                                      pos.description,
                                      undefined,
                                      pos.code,
                                      undefined,
                                      pos.division_id
                                    ),
                                },
                                {
                                  key: 'delete',
                                  label: 'Hapus',
                                  icon: <Trash2 className="h-3.5 w-3.5" />,
                                  danger: true,
                                  dividerBefore: true,
                                  onClick: () =>
                                    setDeleteTarget({
                                      type: 'position',
                                      id: pos.id,
                                      label: formatPositionLabel(pos),
                                    }),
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
            page={positionsTable.page}
            pageSize={positionsTable.pageSize}
            totalItems={positionsTable.totalItems}
            onPageChange={positionsTable.setPage}
            onPageSizeChange={positionsTable.setPageSize}
          />
          </Card>
        </div>
      )}

      {/* TAB 3b: STATUS KARYAWAN */}
      {activeTab === 'employment-statuses' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={openSimpleCreate}
              aria-label="Tambah Status"
              title="Tambah Status"
              className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-orange-600 sm:px-3.5 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer transition-colors"
            >
              <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              <span className="hidden sm:inline">Tambah Status</span>
            </button>
          </div>
          <Card className="overflow-hidden">
            <TableToolbar
              leftContent={
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Daftar Status Karyawan</h2>
              }
              search={empStatusesTable.search}
              onSearchChange={empStatusesTable.setSearch}
              searchPlaceholder="Cari status karyawan atau keterangan..."
            />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                <tr>
                  <SortableTh
                    label="Status Karyawan"
                    sortKey="name"
                    sort={empStatusSort.sort}
                    onToggle={empStatusSort.toggleSort}
                    className="min-w-[260px] px-4 py-3"
                  />
                  <SortableTh
                    label="Keterangan"
                    sortKey="description"
                    sort={empStatusSort.sort}
                    onToggle={empStatusSort.toggleSort}
                    className="min-w-[200px] w-[33%] px-4 py-3"
                  />
                  <th className="min-w-[72px] w-20 px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {db.employment_statuses.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                      Belum ada data di tabel <code className="font-mono">employment_statuses</code>. Klik{' '}
                      <strong>Tambah Status</strong> atau jalankan skrip SQL di tab{' '}
                      <strong>Hak Akses Penilai &amp; Supabase</strong>.
                    </td>
                  </tr>
                ) : empStatusesTable.paginatedItems.length === 0 ? (
                  <EmptyTableRow colSpan={3} onReset={empStatusesTable.resetAll} />
                ) : (
                  empStatusesTable.paginatedItems.map((es) => (
                    <tr key={es.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 align-top">
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100 break-words">
                        {es.name}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400 break-words">
                        {es.description}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex justify-end">
                          <RowActionMenu
                            ariaLabel={`Aksi untuk ${es.name}`}
                            items={[
                              {
                                key: 'edit',
                                label: 'Ubah',
                                icon: <Edit2 className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                                onClick: () => openSimpleEdit(es.id, es.name, es.description),
                              },
                              {
                                key: 'delete',
                                label: 'Hapus',
                                icon: <Trash2 className="h-3.5 w-3.5" />,
                                danger: true,
                                dividerBefore: true,
                                onClick: () =>
                                  setDeleteTarget({
                                    type: 'employment_status',
                                    id: es.id,
                                    label: es.name,
                                  }),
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
            page={empStatusesTable.page}
            pageSize={empStatusesTable.pageSize}
            totalItems={empStatusesTable.totalItems}
            onPageChange={empStatusesTable.setPage}
            onPageSizeChange={empStatusesTable.setPageSize}
          />
          </Card>
        </div>
      )}

      {/* TAB 4: NILAI PRESENSI */}
      {activeTab === 'presence-rubrics' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={openRubricCreate}
              aria-label="Tambah Rubrik"
              title="Tambah Rubrik"
              className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-orange-600 sm:px-3.5 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer transition-colors"
            >
              <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              <span className="hidden sm:inline">Tambah Rubrik</span>
            </button>
          </div>
          <Card className="overflow-hidden">
            <TableToolbar
              leftContent={
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Rubrik Skor Nilai Presensi
                </h2>
              }
              search={rubricsTable.search}
              onSearchChange={rubricsTable.setSearch}
              searchPlaceholder="Cari nama rubrik, rentang bulan, catatan..."
              filterFields={rubricFilterFields}
              appliedFilters={rubricsTable.appliedFilters}
              onApplyFilters={rubricsTable.setAppliedFilters}
              onResetFilters={rubricsTable.resetFilters}
            />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                <tr>
                  <SortableTh
                    label="Nama Rubrik"
                    sortKey="name"
                    sort={rubricSort.sort}
                    onToggle={rubricSort.toggleSort}
                    className="min-w-[230px] px-4 py-3"
                  />
                  <SortableTh
                    label="Maks. Terlambat"
                    sortKey="max_late"
                    sort={rubricSort.sort}
                    onToggle={rubricSort.toggleSort}
                    align="right"
                    className="min-w-[115px] px-4 py-3"
                  />
                  <SortableTh
                    label="Maks. Tanpa Kabar"
                    sortKey="max_absence"
                    sort={rubricSort.sort}
                    onToggle={rubricSort.toggleSort}
                    align="right"
                    className="min-w-[135px] px-4 py-3"
                  />
                  <SortableTh
                    label="Rentang Bulan"
                    sortKey="month_range"
                    sort={rubricSort.sort}
                    onToggle={rubricSort.toggleSort}
                    className="min-w-[130px] px-4 py-3"
                  />
                  <SortableTh
                    label="Skala"
                    sortKey="scale"
                    sort={rubricSort.sort}
                    onToggle={rubricSort.toggleSort}
                    align="center"
                    className="min-w-[80px] px-4 py-3"
                  />
                  <SortableTh
                    label="Skor"
                    sortKey="score"
                    sort={rubricSort.sort}
                    onToggle={rubricSort.toggleSort}
                    align="right"
                    className="min-w-[80px] px-4 py-3"
                  />
                  <th className="min-w-[72px] w-20 px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {rubricsTable.paginatedItems.length === 0 ? (
                  <EmptyTableRow
                    colSpan={7}
                    message={
                      db.presence_rubrics.length === 0
                        ? 'Belum ada rubrik presensi.'
                        : 'Tidak ada rubrik presensi yang cocok dengan pencarian.'
                    }
                    onReset={db.presence_rubrics.length > 0 ? rubricsTable.resetAll : undefined}
                  />
                ) : (
                  rubricsTable.paginatedItems.map((r) => {
                    const scale = getRubricScale(r);
                    return (
                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 align-top">
                      <td className="px-4 py-3 whitespace-normal break-words">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{r.notes}</p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {r.max_late_count}x
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {r.max_unexcused_absence}x
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{r.month_range_label}</td>
                      <td className="px-4 py-3 text-center">
                        <span className="inline-block rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          {scale === '1-4' ? '1–4' : '0–100'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        <span className="font-bold text-orange-600 dark:text-orange-400">{r.score}</span>
                        {scale === '1-4' && (
                          <span className="block text-[10px] text-slate-400 dark:text-slate-500">
                            ({normalizePresenceScore(r.score, '1-4')}/100)
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex justify-end">
                          <RowActionMenu
                            ariaLabel={`Aksi untuk ${r.name}`}
                            items={[
                              {
                                key: 'edit',
                                label: 'Ubah',
                                icon: <Edit2 className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                                onClick: () => {
                                  setEditingRubricId(r.id);
                                  setRubricState({
                                    ...structuredClone(r),
                                    score_scale: getRubricScale(r),
                                  });
                                  setRubricOpen(true);
                                },
                              },
                              {
                                key: 'delete',
                                label: 'Hapus',
                                icon: <Trash2 className="h-3.5 w-3.5" />,
                                danger: true,
                                dividerBefore: true,
                                onClick: () =>
                                  setDeleteTarget({
                                    type: 'presence_rubric',
                                    id: r.id,
                                    label: r.name,
                                  }),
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
            page={rubricsTable.page}
            pageSize={rubricsTable.pageSize}
            totalItems={rubricsTable.totalItems}
            onPageChange={rubricsTable.setPage}
            onPageSizeChange={rubricsTable.setPageSize}
          />
          </Card>
        </div>
      )}

      {/* TAB 6: HAK AKSES PENILAI & SUPABASE */}
      {activeTab === 'assessor-access' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-6 p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Hak Akses Penilai per Kelompok Penilaian
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Pengaturan berlaku otomatis untuk seluruh periode di bawah Kelompok Penilaian terkait (misal TW1/TW2/TW3). Jika tidak diizinkan, nama penilai disamarkan menjadi Penilai 1, Penilai 2 (Anonim).
              </p>
            </div>

            {db.assessment_groups.length === 0 ? (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada Kelompok Penilaian. Tambahkan terlebih dahulu di menu Kelompok Penilaian.
              </div>
            ) : (
              <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <TableToolbar
                  search={accessGroupsTable.search}
                  onSearchChange={accessGroupsTable.setSearch}
                  searchPlaceholder="Cari kelompok penilaian..."
                />
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[620px] border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                      <tr>
                        <SortableTh
                          label="Kelompok Penilaian"
                          sortKey="name"
                          sort={accessGroupSort.sort}
                          onToggle={accessGroupSort.toggleSort}
                          className="min-w-[200px] px-3.5 py-2.5"
                        />
                        <SortableTh
                          label="SuperUser Lihat Penilai"
                          sortKey="su_view"
                          sort={accessGroupSort.sort}
                          onToggle={accessGroupSort.toggleSort}
                          align="center"
                          className="min-w-[140px] px-3 py-2.5"
                        />
                        <SortableTh
                          label="Admin Lihat Penilai"
                          sortKey="admin_view"
                          sort={accessGroupSort.sort}
                          onToggle={accessGroupSort.toggleSort}
                          align="center"
                          className="min-w-[130px] px-3 py-2.5"
                        />
                        <SortableTh
                          label="Admin Akses Skor"
                          sortKey="admin_score"
                          sort={accessGroupSort.sort}
                          onToggle={accessGroupSort.toggleSort}
                          align="center"
                          className="min-w-[130px] px-3 py-2.5"
                        />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 bg-white dark:bg-slate-900">
                      {accessGroupsTable.paginatedItems.length === 0 ? (
                        <EmptyTableRow colSpan={4} onReset={accessGroupsTable.resetAll} />
                      ) : (
                        accessGroupsTable.paginatedItems.map((ag) => {
                          const suCanView = (
                            db.assessor_visibility_configs
                              .superuser_allowed_assessor_group_ids || []
                          ).includes(ag.id);
                          const adminCanView = (
                            db.assessor_visibility_configs
                              .admin_allowed_assessor_group_ids || []
                          ).includes(ag.id);
                          const adminCanAccessGroup = (
                            db.assessor_visibility_configs
                              .admin_allowed_assessment_group_ids || []
                          ).includes(ag.id);

                          const toggleGroupId = (
                            field:
                              | 'superuser_allowed_assessor_group_ids'
                              | 'admin_allowed_assessor_group_ids'
                              | 'admin_allowed_assessment_group_ids',
                            enabled: boolean,
                            label: string
                          ) => {
                            mutateDb((prev) => {
                              const currentList =
                                prev.assessor_visibility_configs[field] || [];
                              const nextIds = enabled
                                ? Array.from(new Set([...currentList, ag.id]))
                                : currentList.filter((id) => id !== ag.id);
                              return {
                                ...prev,
                                assessor_visibility_configs: {
                                  ...prev.assessor_visibility_configs,
                                  [field]: nextIds,
                                },
                              };
                            });
                            showToast(
                              'Hak Akses Diperbarui',
                              `${ag.name}: ${label} ${enabled ? 'diizinkan' : 'disamarkan / dibatasi'}.`
                            );
                          };

                          return (
                            <tr key={ag.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                              <td className="px-3.5 py-2.5">
                                <p className="font-semibold text-slate-900 dark:text-slate-100">{ag.name}</p>
                                {ag.notes && (
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                                    {ag.notes}
                                  </p>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-center">
                                <input
                                  type="checkbox"
                                  aria-label={`SuperUser lihat penilai ${ag.name}`}
                                  checked={suCanView}
                                  onChange={(e) =>
                                    toggleGroupId(
                                      'superuser_allowed_assessor_group_ids',
                                      e.target.checked,
                                      'SuperUser lihat penilai'
                                    )
                                  }
                                  className="h-4 w-4 accent-orange-600 cursor-pointer"
                                />
                              </td>
                              <td className="px-3 py-2.5 text-center">
                                <input
                                  type="checkbox"
                                  aria-label={`Admin lihat penilai ${ag.name}`}
                                  checked={adminCanView}
                                  onChange={(e) =>
                                    toggleGroupId(
                                      'admin_allowed_assessor_group_ids',
                                      e.target.checked,
                                      'Admin lihat penilai'
                                    )
                                  }
                                  className="h-4 w-4 accent-orange-600 cursor-pointer"
                                />
                              </td>
                              <td className="px-3 py-2.5 text-center">
                                <input
                                  type="checkbox"
                                  aria-label={`Admin akses skor ${ag.name}`}
                                  checked={adminCanAccessGroup}
                                  onChange={(e) =>
                                    toggleGroupId(
                                      'admin_allowed_assessment_group_ids',
                                      e.target.checked,
                                      'Akses skor Admin'
                                    )
                                  }
                                  className="h-4 w-4 accent-orange-600 cursor-pointer"
                                />
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                <TablePaginationFooter
                  page={accessGroupsTable.page}
                  pageSize={accessGroupsTable.pageSize}
                  totalItems={accessGroupsTable.totalItems}
                  onPageChange={accessGroupsTable.setPage}
                  onPageSizeChange={accessGroupsTable.setPageSize}
                />
              </div>
            )}

            <div className="border-t border-slate-100 dark:border-slate-800/70 pt-4 flex items-center justify-between gap-3">
              <div className="text-xs">
                <p className="font-semibold text-slate-800 dark:text-slate-200">Sinkronisasi Database Supabase</p>
                <p className="text-slate-500 dark:text-slate-400">
                  Muat ulang seluruh data terbaru langsung dari server Supabase.
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await refreshFromSupabase();
                  showToast('Sinkronisasi Selesai', 'Data terbaru berhasil dimuat dari Supabase.');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
                Muat Ulang
              </button>
            </div>
          </Card>

          <Card className="lg:col-span-6 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-orange-600 dark:text-orange-400" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Integrasi Supabase & Skema SQL
                </h2>
              </div>
              <SemanticStatusText
                tone={connectionMode === 'supabase' ? 'success' : 'danger'}
                label={
                  connectionMode === 'supabase'
                    ? 'Terhubung Supabase'
                    : 'Belum Terkonfigurasi'
                }
              />
            </div>

            {missingTables.length > 0 && (
              <div className="rounded-lg border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-400 space-y-1">
                <p className="font-bold">Tabel Supabase Belum Dibuat ({missingTables.length} tabel):</p>
                <p className="font-mono text-[11px] break-all">{missingTables.join(', ')}</p>
                <p>
                  Salin skrip SQL di bawah lalu jalankan di <strong>Supabase SQL Editor</strong> agar seluruh data dapat disimpan dan dimuat penuh.
                </p>
              </div>
            )}

            {missingTables.length === 0 && tableErrors.length > 0 && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-800 dark:text-amber-300 space-y-1">
                <p className="font-bold">Catatan Akses Supabase:</p>
                <p className="text-[11px]">{tableErrors[0]}</p>
                <p>Pastikan kebijakan RLS pada skrip SQL di bawah sudah dijalankan di Supabase SQL Editor.</p>
              </div>
            )}

            {missingTables.length === 0 && tableErrors.length === 0 && connectionMode === 'supabase' && (
              <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-800 dark:text-emerald-300">
                Seluruh tabel Supabase siap digunakan. Semua perubahan data otomatis tersinkronisasi langsung ke Supabase.
              </div>
            )}

            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Isi variabel lingkungan{' '}
              <code className="font-mono">VITE_SUPABASE_URL</code> dan{' '}
              <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> pada Environment Variables
              (termasuk di Vercel) untuk mengaktifkan autentikasi & PostgreSQL Supabase langsung dari browser.
            </p>

            <div className="rounded-lg border border-orange-200 dark:border-orange-800/70 bg-orange-50/70 dark:bg-orange-950/40 p-3 text-xs text-slate-700 dark:text-slate-300 space-y-1">
              <p className="font-bold text-slate-900 dark:text-slate-100">Pengaturan Akun Master (Non-Karyawan):</p>
              <p>
                Buat user di <strong>Supabase Authentication → Users</strong> lalu isi{' '}
                <strong>User Metadata / App Metadata</strong> dengan{' '}
                <code className="font-mono">{`{"role":"SuperAdmin","is_master":true}`}</code> agar dapat masuk sebagai{' '}
                <strong>SuperAdmin</strong> tanpa masuk tabel karyawan.
              </p>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={copySql}
                className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
              >
                {copiedSql ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedSql ? 'Skrip SQL Tersalin' : 'Salin Skrip SQL Migrasi'}
              </button>
            </div>

            <pre className="max-h-72 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-900 dark:bg-slate-950 p-3 text-[11px] font-mono text-slate-100">
              {SUPABASE_SQL_SCHEMA}
            </pre>
          </Card>
        </div>
      )}

      {/* Modal: Area / Jenis Lokasi / Divisi / Lokasi Penempatan / Posisi / Status Karyawan */}
      <Modal
        open={simpleModalOpen}
        onClose={() => setSimpleModalOpen(false)}
        title={
          activeTab === 'areas'
            ? 'Konfigurasi Area'
            : activeTab === 'location-types'
              ? 'Konfigurasi Jenis Lokasi'
              : activeTab === 'divisions'
                ? 'Konfigurasi Divisi'
                : activeTab === 'stores'
                  ? 'Konfigurasi Lokasi Penempatan'
                  : activeTab === 'positions'
                    ? 'Konfigurasi Posisi'
                    : 'Konfigurasi Status Karyawan'
        }
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveSimple} className="space-y-4">
          {(activeTab === 'areas' ||
            activeTab === 'location-types' ||
            activeTab === 'divisions' ||
            activeTab === 'stores' ||
            activeTab === 'positions') && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Kode *
              </label>
              <input
                ref={simpleTopInputRef}
                autoFocus
                type="text"
                value={fieldCode}
                onChange={(e) => setFieldCode(e.target.value)}
                placeholder={
                  activeTab === 'areas'
                    ? 'Contoh: PW'
                    : activeTab === 'location-types'
                      ? 'Contoh: TKO'
                      : activeTab === 'divisions'
                        ? 'Contoh: OPR'
                        : activeTab === 'stores'
                          ? 'Contoh: DGO'
                          : 'Contoh: SPV'
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                required
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {activeTab === 'areas'
                ? 'Nama Area *'
                : activeTab === 'location-types'
                  ? 'Nama Jenis Lokasi *'
                  : activeTab === 'divisions'
                    ? 'Nama Divisi *'
                    : activeTab === 'stores'
                      ? 'Nama Lokasi Penempatan *'
                      : activeTab === 'positions'
                        ? 'Nama Posisi *'
                        : 'Nama Status *'}
            </label>
            <input
              ref={
                activeTab === 'employment-statuses' ? simpleTopInputRef : undefined
              }
              autoFocus={activeTab === 'employment-statuses'}
              type="text"
              value={fieldName}
              onChange={(e) => setFieldName(e.target.value)}
              placeholder={
                activeTab === 'areas'
                  ? 'Contoh: Wonder'
                  : activeTab === 'location-types'
                    ? 'Contoh: Toko'
                    : activeTab === 'divisions'
                      ? 'Contoh: Operational'
                      : activeTab === 'stores'
                        ? 'Contoh: Donatello Dago'
                        : activeTab === 'positions'
                          ? 'Contoh: Supervisor Toko'
                          : 'Contoh: Training'
              }
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
              required
            />
          </div>
          {activeTab === 'divisions' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Jenis Lokasi {!simpleEditingId ? '*' : ''}
              </label>
              <SearchableSelect
                ariaLabel="Jenis Lokasi"
                value={fieldLocationTypeId}
                onChange={(val) => setFieldLocationTypeId(val)}
                options={[
                  {
                    value: '',
                    label:
                      locationTypes.length === 0
                        ? 'Belum ada Jenis Lokasi — tambahkan dahulu'
                        : simpleEditingId
                          ? '— Belum diset —'
                          : 'Pilih Jenis Lokasi...',
                  },
                  ...locationTypes.map((lt) => ({
                    value: lt.id,
                    label: formatLocationTypeLabel(lt),
                  })),
                ]}
                searchPlaceholder="Cari jenis lokasi..."
                searchable={true}
              />
            </div>
          )}
          {activeTab === 'stores' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Area <span className="font-normal text-slate-400 dark:text-slate-500">(opsional)</span>
                </label>
                <SearchableSelect
                  ariaLabel="Area"
                  value={fieldAreaId}
                  onChange={(val) => setFieldAreaId(val)}
                  options={[
                    { value: '', label: '— Tanpa Area —' },
                    ...db.areas.map((a) => ({
                      value: a.id,
                      label: formatAreaLabel(a),
                    })),
                  ]}
                  searchPlaceholder="Cari area..."
                  searchable={true}
                />
                <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400">
                  Biarkan kosong jika lokasi tidak terafiliasi dengan Area toko (misalnya PST / Pusat).
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Jenis Lokasi {!simpleEditingId ? '*' : ''}
                </label>
                <SearchableSelect
                  ariaLabel="Jenis Lokasi"
                  value={fieldLocationTypeId}
                  onChange={(val) => setFieldLocationTypeId(val)}
                  options={[
                    {
                      value: '',
                      label:
                        locationTypes.length === 0
                          ? 'Belum ada Jenis Lokasi — tambahkan dahulu'
                          : simpleEditingId
                            ? '— Belum diset —'
                            : 'Pilih Jenis Lokasi...',
                    },
                    ...locationTypes.map((lt) => ({
                      value: lt.id,
                      label: formatLocationTypeLabel(lt),
                    })),
                  ]}
                  searchPlaceholder="Cari jenis lokasi..."
                  searchable={true}
                />
              </div>
              {simpleEditingId && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Jika Area diubah, seluruh karyawan pada lokasi ini otomatis mengikuti Area terbaru.
                </p>
              )}
            </>
          )}
          {activeTab === 'positions' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Divisi {!simpleEditingId ? '*' : ''}
              </label>
              <SearchableSelect
                ariaLabel="Divisi"
                value={fieldDivisionId}
                onChange={(val) => setFieldDivisionId(val)}
                options={[
                  {
                    value: '',
                    label:
                      divisions.length === 0
                        ? 'Belum ada Divisi — tambahkan dahulu'
                        : simpleEditingId
                          ? '— Belum diset —'
                          : 'Pilih Divisi...',
                  },
                  ...divisions.map((d) => {
                    const lt = locationTypes.find((x) => x.id === d.location_type_id);
                    return {
                      value: d.id,
                      label: formatDivisionLabel(d),
                      secondaryLabel: lt ? `(${formatLocationTypeLabel(lt)})` : undefined,
                    };
                  }),
                ]}
                searchPlaceholder="Cari divisi..."
                searchable={true}
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Keterangan
            </label>
            <textarea
              rows={2}
              value={fieldDesc}
              onChange={(e) => setFieldDesc(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSimpleModalOpen(false)}
              className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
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

      {/* Modal: Rubrik Presensi */}
      <Modal
        open={rubricOpen}
        onClose={() => setRubricOpen(false)}
        title={editingRubricId ? 'Ubah Rubrik Presensi' : 'Tambah Rubrik Presensi'}
        maxWidthClass="max-w-md"
      >
        {(() => {
          const activeScale = getRubricScale(rubricState);
          return (
            <form onSubmit={handleSaveRubric} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nama Rubrik *
                </label>
                <input
                  type="text"
                  value={rubricState.name}
                  onChange={(e) =>
                    setRubricState({ ...rubricState, name: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Skala Skor
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleRubricScaleChange('0-100')}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      activeScale === '0-100'
                        ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-400'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    Skala 0–100
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRubricScaleChange('1-4')}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      activeScale === '1-4'
                        ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-400'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    Skala 1–4
                  </button>
                </div>
              </div>

              <div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Maks Terlambat
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={rubricState.max_late_count}
                      onChange={(e) =>
                        setRubricState({
                          ...rubricState,
                          max_late_count: Number(e.target.value),
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Maks Alpa
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={rubricState.max_unexcused_absence}
                      onChange={(e) =>
                        setRubricState({
                          ...rubricState,
                          max_unexcused_absence: Number(e.target.value),
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {activeScale === '1-4' ? 'Skor (1–4)' : 'Skor (0–100)'}
                    </label>
                    <input
                      type="number"
                      min={activeScale === '1-4' ? 1 : 0}
                      max={activeScale === '1-4' ? 4 : 100}
                      step="0.01"
                      value={rubricState.score}
                      onChange={(e) =>
                        setRubricState({
                          ...rubricState,
                          score: Number(e.target.value),
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-2 text-xs font-mono"
                    />
                  </div>
                </div>
                {activeScale === '1-4' && (
                  <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Setara{' '}
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                      {normalizePresenceScore(rubricState.score, '1-4')}/100
                    </span>{' '}
                    pada kalkulasi nilai akhir (80/20% atau setara 1 soal n+1 sesuai mode jadwal).
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Rentang Bulan
                </label>
                <input
                  type="text"
                  value={rubricState.month_range_label}
                  onChange={(e) =>
                    setRubricState({
                      ...rubricState,
                      month_range_label: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Catatan
                </label>
                <input
                  type="text"
                  value={rubricState.notes}
                  onChange={(e) =>
                    setRubricState({ ...rubricState, notes: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRubricOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
                >
                  Simpan Rubrik
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>
      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          const target = deleteTarget;
          if (target.type === 'location_type') {
            const usedByDiv = (db.divisions || []).filter(
              (d) => d.location_type_id === target.id
            ).length;
            const usedByStore = db.stores.filter(
              (s) => s.location_type_id === target.id
            ).length;
            if (usedByDiv > 0 || usedByStore > 0) {
              showToast(
                'Tidak Dapat Dihapus',
                `"${target.label}" masih digunakan oleh ${usedByDiv} Divisi dan ${usedByStore} Lokasi Penempatan.`,
                'error'
              );
              setDeleteTarget(null);
              return;
            }
          }
          if (target.type === 'division') {
            const usedByPos = db.positions.filter(
              (p) => p.division_id === target.id
            ).length;
            if (usedByPos > 0) {
              showToast(
                'Tidak Dapat Dihapus',
                `"${target.label}" masih digunakan oleh ${usedByPos} Posisi aktif.`,
                'error'
              );
              setDeleteTarget(null);
              return;
            }
          }
          mutateDb((prev) =>
            softDeleteMainEntity(prev, target.type, target.id, currentUser)
          );
          showToast(
            'Dipindahkan ke Data Terhapus',
            `"${target.label}" dipindah ke Data Terhapus (Riwayat Perubahan).`,
            'info'
          );
        }}
        itemName={deleteTarget?.label}
      />
    </div>
  );
};

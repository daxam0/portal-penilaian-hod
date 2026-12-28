import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  MapPin,
  Search,
  Square,
  Trash2,
  Users,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { AppDatabaseState, Assessment, Employee, Store } from '../types';
import {
  getEmployeeEffectiveAssessmentStoreId,
  hasActiveAssessmentStoreOverride,
  isEmployeeAssessable,
  isEmployeeCanAssess,
} from '../utils/scoringEngine';
import { hasActiveParallelRole } from '../utils/formatters';
import {
  computeDefaultMassAssessorScope,
  getEmployeeLocationTypeId,
  getStoreLocationTypeId,
  isEmployeeRefresh,
} from '../utils/massPlacement';
import { MultiSelectDropdown } from './MultiSelectDropdown';

export interface MassTargetConfig {
  nip: string;
  roleContext: 'official' | 'parallel';
  locationTypeIds: string[];
  storeIds: string[];
  sourceHint: 'handling' | 'effective_store' | 'all';
}

interface MassPlacementConfirmationPanelProps {
  db: AppDatabaseState;
  assessment: Assessment;
  visibleStoreIds: string[] | null;
  configs: MassTargetConfig[];
  onChangeConfigs: React.Dispatch<React.SetStateAction<MassTargetConfig[]>>;
  detectDefaultTargetContext: (
    emp?: Employee,
    asm?: Assessment
  ) => 'official' | 'parallel';
  formatStoreLabel: (st?: Store) => string;
}

const NO_LOC_TYPE_KEY = '__NO_LOC_TYPE__';

export function buildMassTargetConfig(
  emp: Employee,
  db: AppDatabaseState,
  assessment: Assessment,
  visibleStoreIds: string[] | null,
  detectDefaultTargetContext: (
    emp?: Employee,
    asm?: Assessment
  ) => 'official' | 'parallel'
): MassTargetConfig {
  const scope = computeDefaultMassAssessorScope(emp, db, visibleStoreIds);
  return {
    nip: emp.nip,
    roleContext: detectDefaultTargetContext(emp, assessment),
    locationTypeIds: scope.locationTypeIds,
    storeIds: scope.storeIds,
    sourceHint: scope.sourceHint,
  };
}

export function getAssessorsForTarget(
  db: AppDatabaseState,
  targetNip: string,
  storeIds: string[]
): Employee[] {
  const storeSet = new Set(storeIds);
  if (storeSet.size === 0) return [];
  const seen = new Set<string>();
  const result: Employee[] = [];
  for (const em of db.employees) {
    if (!isEmployeeCanAssess(em)) continue;
    if (em.nip === targetNip) continue;
    if (seen.has(em.nip)) continue;
    const effStoreId = getEmployeeEffectiveAssessmentStoreId(em);
    if (!storeSet.has(effStoreId)) continue;
    seen.add(em.nip);
    result.push(em);
  }
  return result;
}

export const MassPlacementConfirmationPanel: React.FC<
  MassPlacementConfirmationPanelProps
> = ({
  db,
  assessment,
  visibleStoreIds,
  configs,
  onChangeConfigs,
  detectDefaultTargetContext,
  formatStoreLabel,
}) => {
  // Stage A filter state (changing filters never removes already-selected targets)
  const [filterLocTypeIds, setFilterLocTypeIds] = useState<string[]>([]);
  const [filterStoreIds, setFilterStoreIds] = useState<string[]>([]);
  const [filterEmpStatuses, setFilterEmpStatuses] = useState<string[]>([]);
  const [filterPositionIds, setFilterPositionIds] = useState<string[]>([]);
  const [candidateSearch, setCandidateSearch] = useState('');
  const [submittedFilters, setSubmittedFilters] = useState<{
    locTypeIds: string[];
    storeIds: string[];
    empStatuses: string[];
    positionIds: string[];
    search: string;
  }>({
    locTypeIds: [],
    storeIds: [],
    empStatuses: [],
    positionIds: [],
    search: '',
  });
  const [hasSearched, setHasSearched] = useState(false);

  // Stage B UI state per target card
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});
  const [storeSearchMap, setStoreSearchMap] = useState<Record<string, string>>({});
  const [previewAssessorsMap, setPreviewAssessorsMap] = useState<
    Record<string, boolean>
  >({});

  const allowedStores = useMemo(
    () =>
      db.stores.filter(
        (st) => !visibleStoreIds || visibleStoreIds.includes(st.id)
      ),
    [db.stores, visibleStoreIds]
  );

  const hasStoresWithoutLocType = useMemo(
    () => allowedStores.some((st) => !getStoreLocationTypeId(st)),
    [allowedStores]
  );

  const empStatusOptions = useMemo(() => {
    const seen = new Map<string, string>();
    const pushLabel = (raw?: string) => {
      const clean = (raw || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) seen.set(key, clean);
    };
    for (const s of db.employment_statuses || []) pushLabel(s.name);
    for (const em of db.employees) {
      pushLabel(em.employment_status);
      if (hasActiveParallelRole(em)) {
        pushLabel(em.parallel_role_type);
      }
    }
    return Array.from(seen.entries()).map(([value, label]) => ({
      value,
      label,
    }));
  }, [db.employment_statuses, db.employees]);

  const locTypeOptions = useMemo(() => {
    const items = (db.location_types || []).map((lt) => ({
      id: lt.id,
      label: lt.code?.trim() ? `${lt.code.trim()} - ${lt.name}` : lt.name,
    }));
    if (hasStoresWithoutLocType) {
      items.push({ id: NO_LOC_TYPE_KEY, label: 'Tanpa Jenis Lokasi' });
    }
    return items;
  }, [db.location_types, hasStoresWithoutLocType]);

  const assessorCountByStore = useMemo(() => {
    const counts = new Map<string, number>();
    for (const em of db.employees) {
      if (!isEmployeeCanAssess(em)) continue;
      const sid = getEmployeeEffectiveAssessmentStoreId(em);
      if (!sid) continue;
      counts.set(sid, (counts.get(sid) || 0) + 1);
    }
    return counts;
  }, [db.employees]);

  const selectedNipSet = useMemo(
    () => new Set(configs.map((c) => c.nip)),
    [configs]
  );

  const isSameStringList = (a: string[], b: string[]) => {
    if (a.length !== b.length) return false;
    const setB = new Set(b);
    return a.every((v) => setB.has(v));
  };

  const hasPendingFilterChanges =
    hasSearched &&
    (!isSameStringList(filterLocTypeIds, submittedFilters.locTypeIds) ||
      !isSameStringList(filterStoreIds, submittedFilters.storeIds) ||
      !isSameStringList(filterEmpStatuses, submittedFilters.empStatuses) ||
      !isSameStringList(filterPositionIds, submittedFilters.positionIds) ||
      candidateSearch !== submittedFilters.search);

  const shouldShowCandidates = hasSearched;

  const handleExecuteSearch = () => {
    setSubmittedFilters({
      locTypeIds: [...filterLocTypeIds],
      storeIds: [...filterStoreIds],
      empStatuses: [...filterEmpStatuses],
      positionIds: [...filterPositionIds],
      search: candidateSearch,
    });
    setHasSearched(true);
  };

  const handleResetFilters = () => {
    setFilterLocTypeIds([]);
    setFilterStoreIds([]);
    setFilterEmpStatuses([]);
    setFilterPositionIds([]);
    setCandidateSearch('');
    setSubmittedFilters({
      locTypeIds: [],
      storeIds: [],
      empStatuses: [],
      positionIds: [],
      search: '',
    });
    setHasSearched(false);
  };

  // Filter Stage A candidates only after Cari is clicked
  // Matches primary (status, position) OR active parallel (role_type, position) pairs!
  const filteredCandidates = useMemo(() => {
    if (!shouldShowCandidates) return [];
    const q = submittedFilters.search.trim().toLowerCase();
    const locTypeSet = new Set(submittedFilters.locTypeIds);
    const storeSet = new Set(submittedFilters.storeIds);
    const empStatusSet = new Set(submittedFilters.empStatuses);
    const positionSet = new Set(submittedFilters.positionIds);
    return db.employees.filter((emp) => {
      if (!isEmployeeAssessable(emp)) return false;
      const effStoreId = getEmployeeEffectiveAssessmentStoreId(emp);
      if (visibleStoreIds && !visibleStoreIds.includes(effStoreId)) {
        return false;
      }
      if (locTypeSet.size > 0) {
        const ltId = getEmployeeLocationTypeId(emp, db.stores) || NO_LOC_TYPE_KEY;
        if (!locTypeSet.has(ltId)) return false;
      }
      if (storeSet.size > 0 && !storeSet.has(effStoreId)) {
        return false;
      }
      if (empStatusSet.size > 0) {
        const primaryStatus = (emp.employment_status || '').trim().toLowerCase();
        const parallelStatus = hasActiveParallelRole(emp)
          ? (emp.parallel_role_type || '').trim().toLowerCase()
          : '';
        if (
          !empStatusSet.has(primaryStatus) &&
          !(parallelStatus && empStatusSet.has(parallelStatus))
        ) {
          return false;
        }
      }
      if (positionSet.size > 0) {
        const matchesPrimaryPos = positionSet.has(emp.position_id);
        const matchesParallelPos =
          hasActiveParallelRole(emp) &&
          !!emp.parallel_position_id &&
          positionSet.has(emp.parallel_position_id);
        if (!matchesPrimaryPos && !matchesParallelPos) return false;
      }
      if (q) {
        const pos = db.positions.find((p) => p.id === emp.position_id);
        const parPos = emp.parallel_position_id
          ? db.positions.find((p) => p.id === emp.parallel_position_id)
          : undefined;
        const hay = `${emp.name} ${emp.nickname || ''} ${emp.nip} ${pos?.code || ''} ${pos?.name || ''} ${parPos?.code || ''} ${parPos?.name || ''} ${emp.employment_status} ${emp.parallel_role_type || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    shouldShowCandidates,
    db.employees,
    db.positions,
    db.stores,
    visibleStoreIds,
    submittedFilters,
  ]);

  const filterStoresForStageA = useMemo(() => {
    if (filterLocTypeIds.length === 0) return allowedStores;
    const locTypeSet = new Set(filterLocTypeIds);
    return allowedStores.filter((st) =>
      locTypeSet.has(getStoreLocationTypeId(st) || NO_LOC_TYPE_KEY)
    );
  }, [allowedStores, filterLocTypeIds]);

  const toggleTarget = (emp: Employee) => {
    if (selectedNipSet.has(emp.nip)) {
      onChangeConfigs((prev) => prev.filter((c) => c.nip !== emp.nip));
      return;
    }
    const nextCfg = buildMassTargetConfig(
      emp,
      db,
      assessment,
      visibleStoreIds,
      detectDefaultTargetContext
    );
    onChangeConfigs((prev) => {
      const updated = [...prev, nextCfg];
      // Auto-expand card when user has few targets
      if (updated.length <= 4) {
        setExpandedMap((em) => ({ ...em, [emp.nip]: true }));
      }
      return updated;
    });
  };

  const handleSelectAllFilteredNonRefresh = () => {
    onChangeConfigs((prev) => {
      const existingSet = new Set(prev.map((c) => c.nip));
      const additions: MassTargetConfig[] = [];
      for (const emp of filteredCandidates) {
        if (existingSet.has(emp.nip)) continue;
        // Confirmed rule: Refresh employees stay unchecked automatically
        if (isEmployeeRefresh(emp)) continue;
        additions.push(
          buildMassTargetConfig(
            emp,
            db,
            assessment,
            visibleStoreIds,
            detectDefaultTargetContext
          )
        );
      }
      return additions.length > 0 ? [...prev, ...additions] : prev;
    });
  };

  const handleClearFilteredFromSelection = () => {
    const filteredSet = new Set(filteredCandidates.map((e) => e.nip));
    onChangeConfigs((prev) => prev.filter((c) => !filteredSet.has(c.nip)));
  };

  const updateConfig = (
    nip: string,
    updater: (prev: MassTargetConfig) => MassTargetConfig
  ) => {
    onChangeConfigs((prev) =>
      prev.map((c) => (c.nip === nip ? updater(c) : c))
    );
  };

  const handleToggleLocTypeForTarget = (nip: string, ltId: string) => {
    updateConfig(nip, (cfg) => {
      const hasLt = cfg.locationTypeIds.includes(ltId);
      const nextLtIds = hasLt
        ? cfg.locationTypeIds.filter((x) => x !== ltId)
        : [...cfg.locationTypeIds, ltId];
      // Keep only selected stores whose location type is still active
      const ltSet = new Set(nextLtIds);
      const nextStoreIds = cfg.storeIds.filter((sid) => {
        const st = allowedStores.find((s) => s.id === sid);
        const stLt = getStoreLocationTypeId(st) || NO_LOC_TYPE_KEY;
        return ltSet.has(stLt);
      });
      return {
        ...cfg,
        locationTypeIds: nextLtIds,
        storeIds: nextStoreIds,
      };
    });
  };

  const handleToggleStoreForTarget = (nip: string, storeId: string) => {
    updateConfig(nip, (cfg) => {
      const exists = cfg.storeIds.includes(storeId);
      return {
        ...cfg,
        storeIds: exists
          ? cfg.storeIds.filter((id) => id !== storeId)
          : [...cfg.storeIds, storeId],
      };
    });
  };

  const handleCopyFromPrevious = (targetNip: string, prevCfg: MassTargetConfig) => {
    updateConfig(targetNip, (cfg) => ({
      ...cfg,
      locationTypeIds: [...prevCfg.locationTypeIds],
      storeIds: [...prevCfg.storeIds],
    }));
  };

  const totalSummary = useMemo(() => {
    let totalTasks = 0;
    let invalidCount = 0;
    for (const cfg of configs) {
      const assessors = getAssessorsForTarget(db, cfg.nip, cfg.storeIds);
      totalTasks += assessors.length;
      if (cfg.storeIds.length === 0 || assessors.length === 0) {
        invalidCount += 1;
      }
    }
    return { totalSchedules: configs.length, totalTasks, invalidCount };
  }, [configs, db]);

  const getPositionLabel = (posId?: string) => {
    if (!posId) return '-';
    const p = db.positions.find((x) => x.id === posId);
    return p ? (p.code?.trim() ? p.code.trim() : p.name) : '-';
  };

  const refreshInFilteredCount = useMemo(
    () => filteredCandidates.filter((e) => isEmployeeRefresh(e)).length,
    [filteredCandidates]
  );

  const isCardExpanded = (nip: string) => {
    if (expandedMap[nip] !== undefined) return expandedMap[nip];
    return configs.length <= 3;
  };

  return (
    <div className="space-y-4">
      {/* Header banner */}
      <div className="rounded-xl border border-orange-200 dark:border-orange-800/70 bg-orange-50/40 dark:bg-orange-950/25 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Mode: Penilai Massal per Penempatan (Konfirmasi 2 Tahap)
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
              1 jadwal dibuat untuk setiap orang dinilai agar seluruh riwayat, rapor, dan edit/hapus tetap selaras.
            </p>
          </div>
          <div className="text-right tabular-nums">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-orange-200 dark:border-orange-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-slate-800 dark:text-slate-200">
              <Users className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
              {totalSummary.totalSchedules} Jadwal · {totalSummary.totalTasks}{' '}
              Tugas Penilai
            </span>
          </div>
        </div>
      </div>

      {/* STAGE A: Pilih & Konfirmasi Daftar Dinilai */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Tahap 1 · Set &amp; Konfirmasi Daftar Dinilai
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Ganti filter kapan saja tanpa menghapus orang yang sudah dicentang. Status <strong>Refresh</strong> otomatis tidak dicentang.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleSelectAllFilteredNonRefresh}
              disabled={filteredCandidates.length === 0}
              className="rounded-lg border border-orange-200 dark:border-orange-800/70 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-orange-700 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/40 disabled:opacity-40 cursor-pointer"
            >
              Pilih yang Tampil{refreshInFilteredCount > 0 ? ' (Non-Refresh)' : ''}
            </button>
            <button
              type="button"
              onClick={handleClearFilteredFromSelection}
              disabled={filteredCandidates.length === 0}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              Lepas yang Tampil
            </button>
          </div>
        </div>

        {/* Filters: 3 fixed-track rows (50%/50%, 40%/60%, 70%/30%) so long selections truncate cleanly */}
        <div className="space-y-2">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <MultiSelectDropdown
              compact
              showSelectedSummary={false}
              selectedValues={filterLocTypeIds}
              onChange={(nextLocTypeIds) => {
                setFilterLocTypeIds(nextLocTypeIds);
                if (nextLocTypeIds.length > 0) {
                  const nextLtSet = new Set(nextLocTypeIds);
                  setFilterStoreIds((prev) =>
                    prev.filter((sid) => {
                      const st = allowedStores.find((s) => s.id === sid);
                      return (
                        !!st &&
                        nextLtSet.has(getStoreLocationTypeId(st) || NO_LOC_TYPE_KEY)
                      );
                    })
                  );
                }
              }}
              placeholder="Semua Jenis Lokasi"
              searchPlaceholder="Cari jenis lokasi..."
              emptyText="Tidak ada jenis lokasi."
              ariaLabel="Filter Jenis Lokasi Target"
              options={locTypeOptions.map((lt) => ({
                value: lt.id,
                label: lt.label,
              }))}
            />
            <MultiSelectDropdown
              compact
              showSelectedSummary={false}
              selectedValues={filterStoreIds}
              onChange={setFilterStoreIds}
              placeholder="Semua Lokasi Penempatan"
              searchPlaceholder="Cari lokasi..."
              emptyText="Tidak ada lokasi."
              ariaLabel="Filter Lokasi Penempatan Target"
              options={filterStoresForStageA.map((st) => ({
                value: st.id,
                label: formatStoreLabel(st),
              }))}
            />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <MultiSelectDropdown
              compact
              showSelectedSummary={false}
              selectedValues={filterEmpStatuses}
              onChange={setFilterEmpStatuses}
              placeholder="Semua Jenis Karyawan"
              searchPlaceholder="Cari jenis karyawan..."
              emptyText="Tidak ada jenis karyawan."
              ariaLabel="Filter Jenis Karyawan Target"
              options={empStatusOptions}
            />
            <MultiSelectDropdown
              compact
              showSelectedSummary={false}
              selectedValues={filterPositionIds}
              onChange={setFilterPositionIds}
              placeholder="Semua Jabatan"
              searchPlaceholder="Cari jabatan..."
              emptyText="Tidak ada jabatan."
              ariaLabel="Filter Jabatan Target (Utama + Paralel)"
              options={db.positions.map((p) => ({
                value: p.id,
                label: p.code?.trim() ? `${p.code.trim()} - ${p.name}` : p.name,
              }))}
            />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,7fr)_minmax(0,3fr)]">
            <div className="relative min-w-0">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={candidateSearch}
                onChange={(e) => setCandidateSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleExecuteSearch();
                  }
                }}
                placeholder="Cari nama, panggilan, NIP..."
                className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-2.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
              />
            </div>
            <button
              type="button"
              onClick={handleExecuteSearch}
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-orange-600 px-3 text-xs font-semibold text-white hover:bg-orange-700 transition-colors cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" />
              Cari
            </button>
          </div>
          {hasPendingFilterChanges && (
            <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
              Filter berubah — klik <strong>Cari</strong> untuk memperbarui daftar kandidat.
            </p>
          )}
        </div>

        {/* Candidate List */}
        <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          {!shouldShowCandidates ? (
            <div className="p-5 text-center">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Atur filter atau kata kunci di atas, lalu klik{' '}
                <strong className="text-slate-900 dark:text-slate-100">Cari</strong>{' '}
                untuk menampilkan daftar kandidat.
              </p>
              <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                Klik Cari tanpa filter jika ingin menampilkan seluruh kandidat.
              </p>
            </div>
          ) : filteredCandidates.length === 0 ? (
            <p className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
              Tidak ada karyawan aktif berizin Bisa Dinilai yang cocok dengan filter.
            </p>
          ) : (
            filteredCandidates.map((emp) => {
              const checked = selectedNipSet.has(emp.nip);
              const refreshFlag = isEmployeeRefresh(emp);
              const hasPar = hasActiveParallelRole(emp);
              const effStoreId = getEmployeeEffectiveAssessmentStoreId(emp);
              const effStore = db.stores.find((s) => s.id === effStoreId);
              const hasOverride = hasActiveAssessmentStoreOverride(emp);
              const primaryPos = getPositionLabel(emp.position_id);
              const parPos = hasPar
                ? getPositionLabel(emp.parallel_position_id)
                : '';

              return (
                <label
                  key={emp.nip}
                  className={`flex items-start gap-2.5 px-3 py-2 cursor-pointer transition-colors ${
                    checked
                      ? 'bg-orange-50/70 dark:bg-orange-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleTarget(emp)}
                    className="accent-orange-600 h-4 w-4 mt-0.5 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {emp.name}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {emp.nip}
                      </span>
                      <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        · {primaryPos}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                          emp.employment_status.toLowerCase() === 'refresh'
                            ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {emp.employment_status}
                      </span>
                      {hasPar && (
                        <span
                          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                            (emp.parallel_role_type || '').toLowerCase() ===
                            'refresh'
                              ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                              : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                          }`}
                        >
                          Paralel: {emp.parallel_role_type} {parPos}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>
                        Penempatan: {effStore ? formatStoreLabel(effStore) : '-'}
                      </span>
                      {hasOverride && (
                        <span className="text-orange-700 dark:text-orange-400 font-medium">
                          (Override toko penilaian aktif)
                        </span>
                      )}
                      {refreshFlag && !checked && (
                        <span className="text-rose-600 dark:text-rose-400">
                          · Status Refresh (otomatis dilewati)
                        </span>
                      )}
                    </div>
                  </div>
                </label>
              );
            })
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
          <p>
            {shouldShowCandidates ? (
              <>Menampilkan {filteredCandidates.length} kandidat · </>
            ) : (
              <>Daftar kandidat menunggu filter · </>
            )}
            <strong className="text-slate-800 dark:text-slate-200">
              {configs.length} orang
            </strong>{' '}
            dikonfirmasi untuk dinilai.
          </p>
          {shouldShowCandidates && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="font-semibold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
            >
              Reset &amp; Sembunyikan
            </button>
          )}
        </div>
      </div>

      {/* STAGE B: Kartu Konfirmasi Penilai per Orang Terpilih */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
            Tahap 2 · Konfirmasi Cakupan Penilai per Orang ({configs.length})
          </p>
          {configs.length > 0 && (
            <button
              type="button"
              onClick={() => onChangeConfigs([])}
              className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
            >
              Kosongkan Semua Target
            </button>
          )}
        </div>

        {configs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/50 p-5 text-center text-xs text-slate-500 dark:text-slate-400">
            Centang minimal 1 orang pada <strong>Tahap 1</strong> di atas untuk mengatur Jenis Lokasi dan Lokasi Penempatan penilainya.
          </div>
        ) : (
          <div className="space-y-2.5">
            {configs.map((cfg, idx) => {
              const emp = db.employees.find((e) => e.nip === cfg.nip);
              if (!emp) return null;
              const expanded = isCardExpanded(cfg.nip);
              const hasPar = hasActiveParallelRole(emp);
              const assessors = getAssessorsForTarget(db, cfg.nip, cfg.storeIds);
              const isValid = cfg.storeIds.length > 0 && assessors.length > 0;
              const prevCfg = idx > 0 ? configs[idx - 1] : undefined;
              const prevEmp = prevCfg
                ? db.employees.find((e) => e.nip === prevCfg.nip)
                : undefined;

              const locTypeSet = new Set(cfg.locationTypeIds);
              const storeSearch = (storeSearchMap[cfg.nip] || '')
                .trim()
                .toLowerCase();

              const candidateAssessorStores = allowedStores.filter((st) => {
                const lt = getStoreLocationTypeId(st) || NO_LOC_TYPE_KEY;
                if (!locTypeSet.has(lt)) return false;
                if (storeSearch) {
                  const lbl = formatStoreLabel(st).toLowerCase();
                  if (!lbl.includes(storeSearch)) return false;
                }
                return true;
              });

              const effStoreId = getEmployeeEffectiveAssessmentStoreId(emp);
              const effStore = db.stores.find((s) => s.id === effStoreId);
              const hasOverride = hasActiveAssessmentStoreOverride(emp);

              const activeContextPos =
                cfg.roleContext === 'parallel' && hasPar
                  ? getPositionLabel(emp.parallel_position_id)
                  : getPositionLabel(emp.position_id);
              const activeContextStatus =
                cfg.roleContext === 'parallel' && hasPar
                  ? emp.parallel_role_type || emp.employment_status
                  : emp.employment_status;

              const selectAllVisibleStores = () => {
                const visibleIds = candidateAssessorStores.map((s) => s.id);
                updateConfig(cfg.nip, (prev) => ({
                  ...prev,
                  storeIds: Array.from(new Set([...prev.storeIds, ...visibleIds])),
                }));
              };

              const clearVisibleStores = () => {
                const visibleSet = new Set(
                  candidateAssessorStores.map((s) => s.id)
                );
                updateConfig(cfg.nip, (prev) => ({
                  ...prev,
                  storeIds: prev.storeIds.filter((id) => !visibleSet.has(id)),
                }));
              };

              return (
                <div
                  key={cfg.nip}
                  className={`rounded-xl border transition-colors bg-white dark:bg-slate-900 ${
                    isValid
                      ? 'border-slate-200 dark:border-slate-800'
                      : 'border-rose-300 dark:border-rose-800'
                  }`}
                >
                  {/* Card Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedMap((em) => ({
                          ...em,
                          [cfg.nip]: !expanded,
                        }))
                      }
                      className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                    >
                      {isValid ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            {idx + 1}. {emp.name}
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {emp.nip}
                          </span>
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {activeContextStatus} · {activeContextPos}
                          </span>
                          {hasOverride && (
                            <span className="text-[10px] font-semibold text-orange-700 dark:text-orange-400">
                              Override Toko Aktif
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                          {cfg.locationTypeIds.length} Jenis Lokasi ·{' '}
                          <strong className="text-slate-700 dark:text-slate-200">
                            {cfg.storeIds.length} Lokasi Penilai
                          </strong>{' '}
                          ·{' '}
                          <strong
                            className={
                              assessors.length > 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }
                          >
                            {assessors.length} Penilai Aktif
                          </strong>
                          {cfg.sourceHint === 'handling'
                            ? ' · Default: Toko Tanggungan'
                            : cfg.sourceHint === 'effective_store'
                              ? ` · Default: ${effStore ? formatStoreLabel(effStore) : 'Toko Penempatan'}`
                              : ' · Default: Semua Lokasi'}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedMap((em) => ({
                            ...em,
                            [cfg.nip]: !expanded,
                          }))
                        }
                        className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        aria-label={expanded ? 'Lipat kartu' : 'Buka kartu'}
                      >
                        {expanded ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onChangeConfigs((prev) =>
                            prev.filter((c) => c.nip !== cfg.nip)
                          )
                        }
                        className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        aria-label={`Hapus ${emp.name} dari daftar`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Card Body */}
                  {expanded && (
                    <div className="border-t border-slate-100 dark:border-slate-800 px-3.5 py-3 space-y-3 bg-slate-50/50 dark:bg-slate-800/30 rounded-b-xl">
                      {/* Parallel role context switcher */}
                      {hasPar && (
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            Dinilai sebagai:
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateConfig(cfg.nip, (prev) => ({
                                ...prev,
                                roleContext: 'official',
                              }))
                            }
                            className={`rounded-md border px-2 py-1 font-semibold cursor-pointer ${
                              cfg.roleContext === 'official'
                                ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            Utama: {emp.employment_status} ·{' '}
                            {getPositionLabel(emp.position_id)}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateConfig(cfg.nip, (prev) => ({
                                ...prev,
                                roleContext: 'parallel',
                              }))
                            }
                            className={`rounded-md border px-2 py-1 font-semibold cursor-pointer ${
                              cfg.roleContext === 'parallel'
                                ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            Paralel: {emp.parallel_role_type} ·{' '}
                            {getPositionLabel(emp.parallel_position_id)}
                          </button>
                        </div>
                      )}

                      {/* Copy scope from previous target */}
                      {prevCfg && prevEmp && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyFromPrevious(cfg.nip, prevCfg)
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Copy className="h-3 w-3 text-orange-600 dark:text-orange-400" />
                            Samakan dengan {prevEmp.name}
                          </button>
                        </div>
                      )}

                      {/* Step 1: Multi-select Jenis Lokasi */}
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                          <p className="text-[11px] font-bold text-slate-800 dark:text-slate-200">
                            1. Jenis Lokasi Penilai (Multi-Select)
                          </p>
                          <div className="flex items-center gap-2 text-[11px]">
                            <button
                              type="button"
                              onClick={() =>
                                updateConfig(cfg.nip, (prev) => ({
                                  ...prev,
                                  locationTypeIds: locTypeOptions.map(
                                    (lt) => lt.id
                                  ),
                                }))
                              }
                              className="font-semibold text-orange-700 dark:text-orange-400 hover:underline cursor-pointer"
                            >
                              Semua
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateConfig(cfg.nip, (prev) => ({
                                  ...prev,
                                  locationTypeIds: [],
                                  storeIds: [],
                                }))
                              }
                              className="font-semibold text-slate-500 hover:underline cursor-pointer"
                            >
                              Kosongkan
                            </button>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {locTypeOptions.map((lt) => {
                            const active = cfg.locationTypeIds.includes(lt.id);
                            return (
                              <button
                                key={lt.id}
                                type="button"
                                onClick={() =>
                                  handleToggleLocTypeForTarget(cfg.nip, lt.id)
                                }
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors ${
                                  active
                                    ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/40 text-orange-800 dark:text-orange-300'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                              >
                                {active ? (
                                  <CheckSquare className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
                                ) : (
                                  <Square className="h-3.5 w-3.5 text-slate-400" />
                                )}
                                {lt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Step 2: Multi-select Lokasi Penempatan */}
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                          <p className="text-[11px] font-bold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 text-slate-500" />
                            2. Lokasi Penempatan Penilai ({cfg.storeIds.length}{' '}
                            dipilih)
                          </p>
                          <div className="flex items-center gap-2 text-[11px]">
                            <button
                              type="button"
                              onClick={selectAllVisibleStores}
                              disabled={candidateAssessorStores.length === 0}
                              className="font-semibold text-orange-700 dark:text-orange-400 hover:underline disabled:opacity-40 cursor-pointer"
                            >
                              Pilih Semua
                            </button>
                            <button
                              type="button"
                              onClick={clearVisibleStores}
                              disabled={candidateAssessorStores.length === 0}
                              className="font-semibold text-slate-500 hover:underline disabled:opacity-40 cursor-pointer"
                            >
                              Kosongkan
                            </button>
                          </div>
                        </div>

                        {cfg.locationTypeIds.length === 0 ? (
                          <p className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-[11px] text-slate-500 dark:text-slate-400 text-center">
                            Pilih minimal 1 <strong>Jenis Lokasi</strong> terlebih dahulu untuk menampilkan daftar Lokasi Penempatan.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            <div className="relative">
                              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                              <input
                                type="text"
                                value={storeSearchMap[cfg.nip] || ''}
                                onChange={(e) =>
                                  setStoreSearchMap((prev) => ({
                                    ...prev,
                                    [cfg.nip]: e.target.value,
                                  }))
                                }
                                placeholder="Cari lokasi penempatan..."
                                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                              />
                            </div>
                            <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                              {candidateAssessorStores.length === 0 ? (
                                <p className="col-span-full py-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
                                  Tidak ada lokasi sesuai filter/pencarian.
                                </p>
                              ) : (
                                candidateAssessorStores.map((st) => {
                                  const checked = cfg.storeIds.includes(st.id);
                                  const rawCount =
                                    assessorCountByStore.get(st.id) || 0;
                                  const targetInThisStore =
                                    isEmployeeCanAssess(emp) &&
                                    getEmployeeEffectiveAssessmentStoreId(emp) ===
                                      st.id;
                                  const count = Math.max(
                                    0,
                                    rawCount - (targetInThisStore ? 1 : 0)
                                  );
                                  return (
                                    <label
                                      key={st.id}
                                      className={`flex items-center gap-2 rounded-md border px-2 py-1.5 text-[11px] cursor-pointer transition-colors ${
                                        checked
                                          ? 'border-orange-300 dark:border-orange-700 bg-orange-50/70 dark:bg-orange-950/30 text-slate-900 dark:text-slate-100'
                                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-600 dark:text-slate-300'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() =>
                                          handleToggleStoreForTarget(
                                            cfg.nip,
                                            st.id
                                          )
                                        }
                                        className="accent-orange-600 h-3.5 w-3.5 shrink-0"
                                      />
                                      <span className="truncate flex-1 font-medium">
                                        {formatStoreLabel(st)}
                                      </span>
                                      <span className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                                        {count}
                                      </span>
                                    </label>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Preview assessors */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                        <span className="text-slate-600 dark:text-slate-400 tabular-nums">
                          Total penilai aktif (mengecualikan {emp.name}):{' '}
                          <strong className="text-slate-900 dark:text-slate-100">
                            {assessors.length} orang
                          </strong>
                        </span>
                        {assessors.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewAssessorsMap((prev) => ({
                                ...prev,
                                [cfg.nip]: !prev[cfg.nip],
                              }))
                            }
                            className="font-semibold text-orange-700 dark:text-orange-400 hover:underline cursor-pointer"
                          >
                            {previewAssessorsMap[cfg.nip]
                              ? 'Sembunyikan daftar penilai'
                              : `Lihat daftar ${assessors.length} penilai`}
                          </button>
                        )}
                      </div>
                      {previewAssessorsMap[cfg.nip] && assessors.length > 0 && (
                        <div className="max-h-32 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-[11px] text-slate-600 dark:text-slate-300 grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1">
                          {assessors.map((as) => {
                            const asStore = db.stores.find(
                              (s) =>
                                s.id ===
                                getEmployeeEffectiveAssessmentStoreId(as)
                            );
                            return (
                              <div key={as.nip} className="truncate">
                                <span className="font-medium text-slate-800 dark:text-slate-200">
                                  {as.name}
                                </span>{' '}
                                <span className="text-slate-400 tabular-nums">
                                  ({asStore?.code?.trim() || asStore?.name || as.nip})
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {totalSummary.invalidCount > 0 && (
        <div className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-[11px] font-medium text-rose-700 dark:text-rose-300">
          Ada {totalSummary.invalidCount} orang dinilai yang belum memiliki lokasi penilai aktif (minimal 1 penilai). Lengkapi sebelum menyimpan.
        </div>
      )}
    </div>
  );
};

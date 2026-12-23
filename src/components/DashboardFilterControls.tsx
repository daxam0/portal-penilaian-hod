import React, { useMemo } from 'react';
import type { AppDatabaseState, Employee, Position, Store } from '../types';
import type { StandaloneScoreRow } from '../utils/scoringEngine';
import {
  formatAreaLabel,
  formatDivisionLabel,
  formatPositionLabel,
  formatStoreLabel,
  hasActiveParallelRole,
} from '../utils/formatters';
import { SearchableSelect } from './SearchableSelect';

export interface RelationalAssessmentFilter {
  areaId: string;
  divisionId: string;
  storeId: string;
  positionId: string;
  employeeNip: string;
  assessmentGroupId: string;
  assessmentId: string;
  year: string;
  periodLabel: string;
  stageLabel: string;
  trackingMonth: string;
}

export const EMPTY_RELATIONAL_FILTER: RelationalAssessmentFilter = {
  areaId: 'ALL',
  divisionId: 'ALL',
  storeId: 'ALL',
  positionId: 'ALL',
  employeeNip: 'ALL',
  assessmentGroupId: 'ALL',
  assessmentId: 'ALL',
  year: 'ALL',
  periodLabel: 'ALL',
  stageLabel: 'ALL',
  trackingMonth: 'ALL',
};

export function hasActiveRelationalFilter(filter: RelationalAssessmentFilter): boolean {
  return (
    filter.areaId !== 'ALL' ||
    filter.divisionId !== 'ALL' ||
    filter.storeId !== 'ALL' ||
    filter.positionId !== 'ALL' ||
    filter.employeeNip !== 'ALL' ||
    filter.assessmentGroupId !== 'ALL' ||
    filter.assessmentId !== 'ALL' ||
    filter.year !== 'ALL' ||
    filter.periodLabel !== 'ALL' ||
    filter.stageLabel !== 'ALL' ||
    filter.trackingMonth !== 'ALL'
  );
}

export function countActiveRelationalFilter(
  filter: RelationalAssessmentFilter
): number {
  let count = 0;
  if (filter.areaId !== 'ALL') count += 1;
  if (filter.divisionId !== 'ALL') count += 1;
  if (filter.storeId !== 'ALL') count += 1;
  if (filter.positionId !== 'ALL') count += 1;
  if (filter.employeeNip !== 'ALL') count += 1;
  if (filter.assessmentGroupId !== 'ALL') count += 1;
  if (filter.assessmentId !== 'ALL') count += 1;
  if (filter.year !== 'ALL') count += 1;
  if (filter.periodLabel !== 'ALL') count += 1;
  if (filter.stageLabel !== 'ALL') count += 1;
  if (filter.trackingMonth !== 'ALL') count += 1;
  return count;
}

export function resolveEmployeeAreaId(emp: Employee, stores: Store[]): string {
  const st = stores.find((s) => s.id === emp.store_id);
  return st ? (st.area_id || '').trim() : (emp.area_id || '').trim();
}

export function resolveEmployeeDivisionId(
  emp: Employee,
  positions: Position[]
): string {
  const explicit = (emp.division_id || '').trim();
  if (explicit) return explicit;
  const pos = positions.find((p) => p.id === emp.position_id);
  return (pos?.division_id || '').trim();
}

export function resolveRowAreaId(row: StandaloneScoreRow, stores: Store[]): string {
  return resolveEmployeeAreaId(row.employee, stores);
}

export function resolveRowDivisionId(
  row: StandaloneScoreRow,
  positions: Position[]
): string {
  const pos = positions.find((p) => p.id === row.effectivePositionId);
  if (pos?.division_id?.trim()) return pos.division_id.trim();
  return resolveEmployeeDivisionId(row.employee, positions);
}

export function matchesRelationalFilter(
  row: StandaloneScoreRow,
  filter: RelationalAssessmentFilter,
  db: AppDatabaseState,
  options?: { ignorePeriodFields?: boolean }
): boolean {
  if (filter.areaId !== 'ALL') {
    const rowAreaId = resolveRowAreaId(row, db.stores);
    if (rowAreaId !== filter.areaId) return false;
  }
  if (filter.divisionId !== 'ALL') {
    const rowDivId = resolveRowDivisionId(row, db.positions);
    if (rowDivId !== filter.divisionId) return false;
  }
  if (filter.storeId !== 'ALL' && row.employee.store_id !== filter.storeId) {
    return false;
  }
  if (filter.positionId !== 'ALL' && row.effectivePositionId !== filter.positionId) {
    return false;
  }
  if (filter.employeeNip !== 'ALL' && row.employee.nip !== filter.employeeNip) {
    return false;
  }
  if (
    filter.assessmentGroupId !== 'ALL' &&
    row.assessmentGroupId !== filter.assessmentGroupId
  ) {
    return false;
  }
  if (filter.assessmentId !== 'ALL' && row.assessmentId !== filter.assessmentId) {
    return false;
  }

  if (options?.ignorePeriodFields) return true;

  if (filter.year !== 'ALL' && String(row.year) !== filter.year) {
    return false;
  }
  if (filter.periodLabel !== 'ALL' && row.periodLabel !== filter.periodLabel) {
    return false;
  }
  if (filter.stageLabel !== 'ALL' && (row.stageLabel || '') !== filter.stageLabel) {
    return false;
  }
  if (
    filter.trackingMonth !== 'ALL' &&
    String(row.trackingMonthNumber ?? '') !== filter.trackingMonth
  ) {
    return false;
  }
  return true;
}

export interface RelationalFilterOptions {
  areas: AppDatabaseState['areas'];
  divisions: AppDatabaseState['divisions'];
  stores: Store[];
  positions: Position[];
  employees: Employee[];
  assessmentGroups: AppDatabaseState['assessment_groups'];
  assessments: AppDatabaseState['assessments'];
  years: string[];
  periods: string[];
  stages: string[];
  trackingMonths: number[];
}

export function computeRelationalFilterOptions(
  filter: RelationalAssessmentFilter,
  db: AppDatabaseState,
  scopedStores: Store[],
  rows: StandaloneScoreRow[]
): RelationalFilterOptions {
  const allowedAreaIds = new Set(
    scopedStores.map((s) => (s.area_id || '').trim()).filter(Boolean)
  );
  const areas = db.areas.filter((a) => allowedAreaIds.has(a.id));

  const divisions = db.divisions || [];

  const stores = scopedStores.filter((s) => {
    if (filter.areaId !== 'ALL' && (s.area_id || '').trim() !== filter.areaId) {
      return false;
    }
    return true;
  });
  const storeIdSet = new Set(stores.map((s) => s.id));

  const positions = db.positions.filter((p) => {
    if (
      filter.divisionId !== 'ALL' &&
      (p.division_id || '').trim() !== filter.divisionId
    ) {
      return false;
    }
    return true;
  });
  const positionIdSet = new Set(positions.map((p) => p.id));

  const employees = db.employees.filter((emp) => {
    if (!storeIdSet.has(emp.store_id)) return false;
    if (filter.storeId !== 'ALL' && emp.store_id !== filter.storeId) return false;
    if (filter.areaId !== 'ALL') {
      const empArea = resolveEmployeeAreaId(emp, db.stores);
      if (empArea !== filter.areaId) return false;
    }
    if (filter.divisionId !== 'ALL') {
      const empDiv = resolveEmployeeDivisionId(emp, db.positions);
      const hasDivMatch = empDiv === filter.divisionId;
      const parallelPos =
        hasActiveParallelRole(emp) && emp.parallel_position_id
          ? db.positions.find((p) => p.id === emp.parallel_position_id)
          : undefined;
      const hasParallelDivMatch =
        (parallelPos?.division_id || '').trim() === filter.divisionId;
      if (!hasDivMatch && !hasParallelDivMatch) return false;
    }
    if (filter.positionId !== 'ALL') {
      const matchesOfficial = emp.position_id === filter.positionId;
      const matchesParallel =
        hasActiveParallelRole(emp) && emp.parallel_position_id === filter.positionId;
      if (!matchesOfficial && !matchesParallel) return false;
    } else if (filter.divisionId !== 'ALL' && positionIdSet.size > 0) {
      const matchesOfficial = positionIdSet.has(emp.position_id);
      const matchesParallel =
        hasActiveParallelRole(emp) &&
        Boolean(emp.parallel_position_id && positionIdSet.has(emp.parallel_position_id));
      if (!matchesOfficial && !matchesParallel && resolveEmployeeDivisionId(emp, db.positions) !== filter.divisionId) {
        return false;
      }
    }
    return true;
  });

  const assessmentGroups = db.assessment_groups;
  const assessments = db.assessments.filter(
    (a) =>
      filter.assessmentGroupId === 'ALL' ||
      a.assessment_group_id === filter.assessmentGroupId
  );

  // Dynamic period options computed ONLY from rows matching non-period filters
  const baseRows = rows.filter((r) =>
    matchesRelationalFilter(r, filter, db, { ignorePeriodFields: true })
  );

  const yearSet = new Set<string>();
  const periodSet = new Set<string>();
  const stageSet = new Set<string>();
  const monthSet = new Set<number>();

  for (const r of baseRows) {
    if (r.year && Number.isFinite(r.year)) {
      yearSet.add(String(r.year));
    }
    if (r.periodLabel) {
      periodSet.add(r.periodLabel);
    }
    if (r.stageLabel?.trim()) {
      stageSet.add(r.stageLabel.trim());
    }
    if (typeof r.trackingMonthNumber === 'number' && r.trackingMonthNumber >= 1) {
      monthSet.add(r.trackingMonthNumber);
    }
  }

  // Also include stage/month options from matching rows filtered by selected year/period
  // so dropdowns stay tightly coupled when a user picks a specific Tahun or Periode.
  const narrowedPeriodRows =
    filter.year !== 'ALL' || filter.periodLabel !== 'ALL'
      ? baseRows.filter(
          (r) =>
            (filter.year === 'ALL' || String(r.year) === filter.year) &&
            (filter.periodLabel === 'ALL' || r.periodLabel === filter.periodLabel)
        )
      : baseRows;

  if (narrowedPeriodRows !== baseRows) {
    stageSet.clear();
    monthSet.clear();
    for (const r of narrowedPeriodRows) {
      if (r.stageLabel?.trim()) stageSet.add(r.stageLabel.trim());
      if (typeof r.trackingMonthNumber === 'number' && r.trackingMonthNumber >= 1) {
        monthSet.add(r.trackingMonthNumber);
      }
    }
  }

  const years = Array.from(yearSet).sort((a, b) => Number(b) - Number(a));
  const periods = Array.from(periodSet);
  const stages = Array.from(stageSet).sort((a, b) =>
    a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' })
  );
  const trackingMonths = Array.from(monthSet).sort((a, b) => a - b);

  return {
    areas,
    divisions,
    stores,
    positions,
    employees,
    assessmentGroups,
    assessments,
    years,
    periods,
    stages,
    trackingMonths,
  };
}

export function applyRelationalFilterChange(
  prev: RelationalAssessmentFilter,
  patch: Partial<RelationalAssessmentFilter>,
  db: AppDatabaseState,
  scopedStores: Store[],
  rows: StandaloneScoreRow[]
): RelationalAssessmentFilter {
  const next: RelationalAssessmentFilter = { ...prev, ...patch };
  const opts = computeRelationalFilterOptions(next, db, scopedStores, rows);

  if (next.storeId !== 'ALL' && !opts.stores.some((s) => s.id === next.storeId)) {
    next.storeId = 'ALL';
  }
  if (
    next.positionId !== 'ALL' &&
    !opts.positions.some((p) => p.id === next.positionId)
  ) {
    next.positionId = 'ALL';
  }

  // Re-evaluate employees after clearing store/position if needed
  const optsAfterOrg = computeRelationalFilterOptions(next, db, scopedStores, rows);
  if (
    next.employeeNip !== 'ALL' &&
    !optsAfterOrg.employees.some((e) => e.nip === next.employeeNip)
  ) {
    next.employeeNip = 'ALL';
  }
  if (
    next.assessmentId !== 'ALL' &&
    !optsAfterOrg.assessments.some((a) => a.id === next.assessmentId)
  ) {
    next.assessmentId = 'ALL';
  }

  const optsAfterAsm = computeRelationalFilterOptions(next, db, scopedStores, rows);
  if (next.year !== 'ALL' && !optsAfterAsm.years.includes(next.year)) {
    next.year = 'ALL';
  }
  if (
    next.periodLabel !== 'ALL' &&
    !optsAfterAsm.periods.includes(next.periodLabel)
  ) {
    next.periodLabel = 'ALL';
  }
  const optsAfterPeriod = computeRelationalFilterOptions(next, db, scopedStores, rows);
  if (next.stageLabel !== 'ALL' && !optsAfterPeriod.stages.includes(next.stageLabel)) {
    next.stageLabel = 'ALL';
  }
  if (
    next.trackingMonth !== 'ALL' &&
    !optsAfterPeriod.trackingMonths.includes(Number(next.trackingMonth))
  ) {
    next.trackingMonth = 'ALL';
  }

  return next;
}

export function formatSlotAutoLabel(
  filter: RelationalAssessmentFilter,
  db: AppDatabaseState
): string {
  const parts: string[] = [];

  if (filter.employeeNip !== 'ALL') {
    const emp = db.employees.find((e) => e.nip === filter.employeeNip);
    parts.push(emp ? emp.nickname?.trim() || emp.name : filter.employeeNip);
  } else {
    if (filter.storeId !== 'ALL') {
      const st = db.stores.find((s) => s.id === filter.storeId);
      parts.push(st ? st.code?.trim() || st.name : filter.storeId);
    } else if (filter.areaId !== 'ALL') {
      const area = db.areas.find((a) => a.id === filter.areaId);
      parts.push(area ? formatAreaLabel(area) : filter.areaId);
    }

    if (filter.divisionId !== 'ALL') {
      const div = (db.divisions || []).find((d) => d.id === filter.divisionId);
      parts.push(div ? div.code?.trim() || div.name : filter.divisionId);
    }

    if (filter.positionId !== 'ALL') {
      const pos = db.positions.find((p) => p.id === filter.positionId);
      parts.push(pos ? pos.code?.trim() || pos.name : filter.positionId);
    }
  }

  if (filter.assessmentId !== 'ALL') {
    const asm = db.assessments.find((a) => a.id === filter.assessmentId);
    parts.push(asm ? asm.initial?.trim() || asm.name : filter.assessmentId);
  } else if (filter.assessmentGroupId !== 'ALL') {
    const ag = db.assessment_groups.find((g) => g.id === filter.assessmentGroupId);
    parts.push(ag ? ag.name : filter.assessmentGroupId);
  }

  if (filter.stageLabel !== 'ALL') parts.push(filter.stageLabel);
  if (filter.trackingMonth !== 'ALL') parts.push(`Bln ke-${filter.trackingMonth}`);
  if (filter.periodLabel !== 'ALL') {
    parts.push(filter.periodLabel);
  } else if (filter.year !== 'ALL') {
    parts.push(filter.year);
  }

  return parts.length > 0 ? parts.join(' · ') : 'Semua Data';
}

export function formatSlotEmployeeLabel(
  nip: string,
  db: AppDatabaseState
): string {
  const emp = db.employees.find((e) => e.nip === nip);
  if (!emp) return nip;
  const st = db.stores.find((s) => s.id === emp.store_id);
  const storeCode = st?.code?.trim() || st?.name?.trim() || emp.store_id?.trim() || '';
  return storeCode
    ? `${emp.nip} - ${emp.name} - ${storeCode}`
    : `${emp.nip} - ${emp.name}`;
}

export function formatSlotAssessmentPeriodSubtitle(
  filter: RelationalAssessmentFilter,
  db: AppDatabaseState
): string {
  const parts: string[] = [];
  if (filter.assessmentId !== 'ALL') {
    const asm = db.assessments.find((a) => a.id === filter.assessmentId);
    parts.push(asm ? asm.initial?.trim() || asm.name : filter.assessmentId);
  } else if (filter.assessmentGroupId !== 'ALL') {
    const ag = db.assessment_groups.find((g) => g.id === filter.assessmentGroupId);
    parts.push(ag ? ag.name : filter.assessmentGroupId);
  }
  if (filter.stageLabel !== 'ALL') parts.push(filter.stageLabel);
  if (filter.trackingMonth !== 'ALL') parts.push(`Bln ke-${filter.trackingMonth}`);
  if (filter.periodLabel !== 'ALL') {
    parts.push(filter.periodLabel);
  } else if (filter.year !== 'ALL') {
    parts.push(filter.year);
  }
  return parts.join(' · ');
}

interface SearchableEmployeeSelectProps {
  value: string;
  employees: Employee[];
  onChange: (nip: string) => void;
  compact?: boolean;
}

export const SearchableEmployeeSelect: React.FC<SearchableEmployeeSelectProps> = ({
  value,
  employees,
  onChange,
  compact = false,
}) => {
  const options = useMemo(
    () => [
      { value: 'ALL', label: 'Semua Karyawan' },
      ...employees.map((emp) => ({
        value: emp.nip,
        label: emp.name,
        secondaryLabel: emp.nickname?.trim() ? `(${emp.nickname.trim()})` : undefined,
        sublabel: emp.nip,
        searchText: `${emp.name} ${emp.nickname || ''} ${emp.nip}`,
      })),
    ],
    [employees]
  );

  return (
    <SearchableSelect
      value={value}
      onChange={onChange}
      options={options}
      placeholder="Semua Karyawan"
      searchPlaceholder="Cari nama, panggilan, NIP..."
      emptyText="Tidak ada karyawan yang cocok."
      searchable={true}
      compact={compact}
      ariaLabel="Nama Karyawan"
      minPopoverWidth={250}
    />
  );
};

interface RelationalFilterFieldsProps {
  filter: RelationalAssessmentFilter;
  options: RelationalFilterOptions;
  onPatch: (patch: Partial<RelationalAssessmentFilter>) => void;
  layout?: 'bar' | 'slot';
}

export const RelationalFilterFields: React.FC<RelationalFilterFieldsProps> = ({
  filter,
  options,
  onPatch,
  layout = 'bar',
}) => {
  const isSlot = layout === 'slot';
  const labelClass = 'block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1';
  const periodLabelClass =
    'block text-[11px] font-semibold text-[#ad540d] dark:text-orange-400 mb-1';

  const renderSelect = (
    label: string,
    val: string,
    allLabel: string,
    items: { value: string; label: string }[],
    onChange: (next: string) => void,
    optionsConfig?: { isDynamicPeriod?: boolean; searchable?: boolean }
  ) => {
    const isDynamicPeriod = Boolean(optionsConfig?.isDynamicPeriod);
    return (
      <div className="min-w-0">
        <label className={isDynamicPeriod ? periodLabelClass : labelClass}>{label}</label>
        <SearchableSelect
          ariaLabel={label}
          value={val}
          onChange={onChange}
          options={[{ value: 'ALL', label: allLabel }, ...items]}
          placeholder={allLabel}
          searchPlaceholder={`Cari ${label.toLowerCase()}...`}
          searchable={optionsConfig?.searchable}
          compact={isSlot}
          accent={isDynamicPeriod}
        />
      </div>
    );
  };

  return (
    <div
      className={
        isSlot
          ? 'grid grid-cols-1 gap-2.5 sm:grid-cols-2'
          : 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4'
      }
    >
      {renderSelect(
        'Area',
        filter.areaId,
        'Semua Area',
        options.areas.map((a) => ({ value: a.id, label: formatAreaLabel(a) })),
        (areaId) => onPatch({ areaId }),
        { searchable: true }
      )}

      {renderSelect(
        'Divisi',
        filter.divisionId,
        'Semua Divisi',
        options.divisions.map((d) => ({ value: d.id, label: formatDivisionLabel(d) })),
        (divisionId) => onPatch({ divisionId }),
        { searchable: true }
      )}

      {renderSelect(
        'Penempatan',
        filter.storeId,
        'Semua Lokasi',
        options.stores.map((s) => ({ value: s.id, label: formatStoreLabel(s) })),
        (storeId) => onPatch({ storeId }),
        { searchable: true }
      )}

      {renderSelect(
        'Posisi',
        filter.positionId,
        'Semua Posisi',
        options.positions.map((p) => ({ value: p.id, label: formatPositionLabel(p) })),
        (positionId) => onPatch({ positionId }),
        { searchable: true }
      )}

      <div className={isSlot ? 'sm:col-span-2 min-w-0' : 'min-w-0'}>
        <label className={labelClass}>Nama Karyawan</label>
        <SearchableEmployeeSelect
          value={filter.employeeNip}
          employees={options.employees}
          onChange={(employeeNip) => onPatch({ employeeNip })}
          compact={isSlot}
        />
      </div>

      {renderSelect(
        'Kelompok Penilaian',
        filter.assessmentGroupId,
        'Semua Kelompok',
        options.assessmentGroups.map((ag) => ({ value: ag.id, label: ag.name })),
        (assessmentGroupId) => onPatch({ assessmentGroupId }),
        { searchable: true }
      )}

      {renderSelect(
        'Penilaian',
        filter.assessmentId,
        'Semua Penilaian',
        options.assessments.map((a) => ({ value: a.id, label: a.name })),
        (assessmentId) => onPatch({ assessmentId }),
        { searchable: true }
      )}

      {options.years.length > 0 &&
        renderSelect(
          'Tahun',
          filter.year,
          'Semua Tahun',
          options.years.map((y) => ({ value: y, label: y })),
          (year) => onPatch({ year }),
          { isDynamicPeriod: true }
        )}

      {options.periods.length > 0 &&
        renderSelect(
          'Periode',
          filter.periodLabel,
          'Semua Periode',
          options.periods.map((p) => ({ value: p, label: p })),
          (periodLabel) => onPatch({ periodLabel }),
          { isDynamicPeriod: true }
        )}

      {options.stages.length > 0 &&
        renderSelect(
          'Urutan / Magang Ke-',
          filter.stageLabel,
          'Semua Tahap',
          options.stages.map((st) => ({ value: st, label: st })),
          (stageLabel) => onPatch({ stageLabel }),
          { isDynamicPeriod: true }
        )}

      {options.trackingMonths.length > 0 &&
        renderSelect(
          'Bulan ke-',
          filter.trackingMonth,
          'Semua Bulan',
          options.trackingMonths.map((m) => ({
            value: String(m),
            label: `Bulan ke-${m}`,
          })),
          (trackingMonth) => onPatch({ trackingMonth }),
          { isDynamicPeriod: true }
        )}
    </div>
  );
};

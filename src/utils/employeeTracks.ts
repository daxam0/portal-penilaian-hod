import type {
  AppDatabaseState,
  Employee,
  EmployeeRoleTrack,
  EmployeeRoleTrackCategory,
  Position,
  Store,
} from '../types';
import {
  formatPositionCode,
  formatPositionLabel,
  formatStoreLabel,
  hasActiveParallelRole,
} from './formatters';
import { newUuid } from './uuid';

export const TRACK_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

const INF_DATE = '9999-12-31';

export type TrackLane = 'primary' | 'parallel';

export type TrackAdjustmentAction =
  | 'trimmed_end'
  | 'shifted_start'
  | 'split'
  | 'removed';

export interface TrackAdjustmentItem {
  action: TrackAdjustmentAction;
  before: EmployeeRoleTrack;
  after: EmployeeRoleTrack | null;
  extraAfter?: EmployeeRoleTrack;
}

export interface ResolvedTimelineResult {
  nextAllTracks: EmployeeRoleTrack[];
  nextEmpTracks: EmployeeRoleTrack[];
  adjustments: TrackAdjustmentItem[];
  removedTracks: EmployeeRoleTrack[];
}

export interface DerivedEmployeeResult {
  nextEmployee: Employee;
  primaryChanged: boolean;
  parallelChanged: boolean;
  changedSummaries: string[];
  parallelBlockedByStatus: boolean;
}

export interface TrackMonthSegment {
  track: EmployeeRoleTrack;
  label: string;
  storeLabel: string;
  dateRangeLabel: string;
}

export interface TrackMonthCell {
  monthIndex: number; // 0..11
  monthLabel: string;
  displayText: string;
  utamaText: string;
  parallelText: string;
  segments: TrackMonthSegment[];
}

export interface YearlyTrackRow {
  year: number;
  months: TrackMonthCell[];
}

export function classifyTrackLane(category: EmployeeRoleTrackCategory): TrackLane {
  return category === 'Utama' ? 'primary' : 'parallel';
}

function normalizeDate(dateStr?: string | null): string {
  return (dateStr || '').trim().slice(0, 10);
}

function endOrInf(dateStr?: string | null): string {
  const clean = normalizeDate(dateStr);
  return clean || INF_DATE;
}

function parseYearMonthIndex(dateStr?: string | null): {
  year: number;
  month: number;
  ymIndex: number;
} | null {
  const clean = normalizeDate(dateStr);
  const match = /^(\d{4})-(\d{2})/.exec(clean);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  if (!Number.isFinite(year) || month < 0 || month > 11) return null;
  return { year, month, ymIndex: year * 12 + month };
}

export function shiftDays(dateStr: string, deltaDays: number): string {
  const clean = normalizeDate(dateStr);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!match) return clean;
  const d = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  );
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function formatTrackDateDisplay(dateStr?: string | null): string {
  const clean = normalizeDate(dateStr);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!match) return clean || '-';
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const day = match[3];
  const mon = TRACK_MONTH_NAMES[monthIdx] || match[2];
  return `${day} ${mon} ${year}`;
}

export function formatTrackRangeDisplay(
  track: Pick<EmployeeRoleTrack, 'start_date' | 'end_date'>
): string {
  return `${formatTrackDateDisplay(track.start_date)} – ${
    track.end_date ? formatTrackDateDisplay(track.end_date) : 'Masih Berlangsung'
  }`;
}

export function formatTrackEntryLabel(
  track: Pick<
    EmployeeRoleTrack,
    'employment_status' | 'position_id' | 'track_category'
  >,
  positions: Position[],
  concise = true
): string {
  const status =
    (track.employment_status || '').trim() ||
    (track.track_category !== 'Utama' ? track.track_category : 'Karyawan');
  const pos = track.position_id
    ? positions.find((p) => p.id === track.position_id)
    : undefined;
  if (!pos) return status;
  const posLabel = concise ? formatPositionCode(pos) : formatPositionLabel(pos);
  if (!posLabel) return status;
  return `${status} (${posLabel})`;
}

export function buildBaselineTracksFromEmployee(
  emp: Employee,
  useRealIds = false
): EmployeeRoleTrack[] {
  const lower = (emp.employment_status || '').trim().toLowerCase();
  const baseCategory: EmployeeRoleTrackCategory =
    lower === 'magang'
      ? 'Magang'
      : lower === 'refresh'
        ? 'Refresh'
        : lower === 'plt'
          ? 'PLT'
          : 'Utama';

  const result: EmployeeRoleTrack[] = [
    {
      id: useRealIds ? newUuid() : `preview-base-${emp.nip}`,
      employee_nip: emp.nip,
      track_category: baseCategory,
      employment_status: emp.employment_status,
      position_id: emp.position_id,
      store_id: emp.store_id,
      start_date: emp.join_date || new Date().toISOString().slice(0, 10),
      end_date: null,
      notes: useRealIds
        ? 'Riwayat awal otomatis dari data profil karyawan'
        : 'Otomatis dari profil aktif karyawan',
      source_type: 'backfill',
    },
  ];

  if (hasActiveParallelRole(emp)) {
    result.push({
      id: useRealIds ? newUuid() : `preview-parallel-${emp.nip}`,
      employee_nip: emp.nip,
      track_category: emp.parallel_role_type as 'Magang' | 'Refresh' | 'PLT',
      employment_status: emp.parallel_role_type as string,
      position_id: emp.parallel_position_id,
      store_id: emp.store_id,
      start_date:
        emp.parallel_start_date ||
        emp.join_date ||
        new Date().toISOString().slice(0, 10),
      end_date: emp.parallel_end_date || null,
      notes: `Penugasan paralel ${emp.parallel_role_type} aktif`,
      source_type: 'backfill',
    });
  }

  return result;
}

/**
 * Idempotent runtime backfill: ensure every existing employee has a persisted
 * baseline track record for their primary role and (when applicable) active
 * parallel assignment (Magang / Refresh / PLT). Uses deterministic IDs
 * matching the SQL migration (`init-<NIP>`, `init-parallel-<NIP>`) and skips
 * any record currently present in `deleted_records` so intentional deletions
 * are never resurrected.
 */
export function backfillMissingEmployeeTracks(
  state: Pick<
    AppDatabaseState,
    'employees' | 'employee_role_tracks' | 'deleted_records'
  >,
  extraDeletedTrackIds?: Iterable<string>
): { tracks: EmployeeRoleTrack[]; addedCount: number } {
  const existingTracks = state.employee_role_tracks || [];
  const existingIds = new Set(existingTracks.map((t) => t.id));
  const tracksByNip = new Map<string, EmployeeRoleTrack[]>();
  for (const t of existingTracks) {
    const list = tracksByNip.get(t.employee_nip) || [];
    list.push(t);
    tracksByNip.set(t.employee_nip, list);
  }

  const deletedTrackIds = new Set<string>(extraDeletedTrackIds || []);
  for (const dr of state.deleted_records || []) {
    if (dr.entity_type === 'employee_role_track' && dr.entity_key) {
      deletedTrackIds.add(dr.entity_key);
    } else if (
      dr.entity_type === 'employee' &&
      Array.isArray(dr.payload?.role_tracks)
    ) {
      for (const rt of dr.payload.role_tracks as EmployeeRoleTrack[]) {
        if (rt?.id) deletedTrackIds.add(rt.id);
      }
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const toAdd: EmployeeRoleTrack[] = [];

  for (const emp of state.employees || []) {
    if (!emp?.nip) continue;
    const empTracks = tracksByNip.get(emp.nip) || [];

    const lower = (emp.employment_status || '').trim().toLowerCase();
    const baseCategory: EmployeeRoleTrackCategory =
      lower === 'magang'
        ? 'Magang'
        : lower === 'refresh'
          ? 'Refresh'
          : lower === 'plt'
            ? 'PLT'
            : 'Utama';

    const baseId = `init-${emp.nip}`;
    const hasPrimaryOrBase = empTracks.some(
      (t) =>
        t.track_category === baseCategory ||
        classifyTrackLane(t.track_category) === 'primary'
    );
    if (
      !hasPrimaryOrBase &&
      !existingIds.has(baseId) &&
      !deletedTrackIds.has(baseId)
    ) {
      toAdd.push({
        id: baseId,
        employee_nip: emp.nip,
        track_category: baseCategory,
        employment_status: emp.employment_status,
        position_id: emp.position_id,
        store_id: emp.store_id,
        start_date: normalizeDate(emp.join_date) || today,
        end_date: null,
        notes: 'Riwayat awal otomatis dari data profil karyawan',
        source_type: 'backfill',
      });
      existingIds.add(baseId);
    }

    if (hasActiveParallelRole(emp)) {
      const parallelId = `init-parallel-${emp.nip}`;
      const pStart =
        normalizeDate(emp.parallel_start_date) ||
        normalizeDate(emp.join_date) ||
        today;
      const rawPEnd = normalizeDate(emp.parallel_end_date);
      const safePEnd = rawPEnd && rawPEnd >= pStart ? rawPEnd : rawPEnd ? pStart : null;

      const hasMatchingParallel = empTracks.some(
        (t) =>
          classifyTrackLane(t.track_category) === 'parallel' &&
          t.position_id === emp.parallel_position_id &&
          endOrInf(t.end_date) >= pStart
      );

      if (
        !hasMatchingParallel &&
        !existingIds.has(parallelId) &&
        !deletedTrackIds.has(parallelId)
      ) {
        toAdd.push({
          id: parallelId,
          employee_nip: emp.nip,
          track_category: emp.parallel_role_type as 'Magang' | 'Refresh' | 'PLT',
          employment_status: emp.parallel_role_type as string,
          position_id: emp.parallel_position_id,
          store_id: emp.store_id,
          start_date: pStart,
          end_date: safePEnd,
          notes: `Riwayat paralel otomatis dari data profil karyawan`,
          source_type: 'backfill',
        });
        existingIds.add(parallelId);
      }
    }
  }

  if (toAdd.length === 0) {
    return { tracks: existingTracks, addedCount: 0 };
  }
  return { tracks: [...existingTracks, ...toAdd], addedCount: toAdd.length };
}

/**
 * Resolve automatic forward trimming, backward shifting, middle splitting,
 * and full-cover replacement within the same timeline lane:
 * - Lane 'primary': Utama
 * - Lane 'parallel': Magang, Refresh, PLT (mutually exclusive lane)
 */
export function resolveTrackTimelineChange(
  allTracks: EmployeeRoleTrack[],
  candidate: EmployeeRoleTrack,
  options?: {
    fallbackEmployee?: Employee | null;
    editingTrackId?: string | null;
  }
): ResolvedTimelineResult {
  const empNip = candidate.employee_nip;
  const otherTracks = allTracks.filter((t) => t.employee_nip !== empNip);
  const existingRaw = allTracks.filter((t) => t.employee_nip === empNip);

  // If employee has no persisted tracks yet, materialize baseline from current profile
  // so adding a new history row cleanly trims/shifts the initial profile record.
  const baseEmpTracks: EmployeeRoleTrack[] =
    existingRaw.length === 0 && options?.fallbackEmployee
      ? buildBaselineTracksFromEmployee(options.fallbackEmployee, true)
      : existingRaw;

  const targetLane = classifyTrackLane(candidate.track_category);
  const cStart = normalizeDate(candidate.start_date);
  const cEnd = endOrInf(candidate.end_date);
  const editingId = options?.editingTrackId || null;

  const nextEmpTracks: EmployeeRoleTrack[] = [];
  const adjustments: TrackAdjustmentItem[] = [];
  const removedTracks: EmployeeRoleTrack[] = [];

  const sortedBase = [...baseEmpTracks].sort((a, b) =>
    normalizeDate(a.start_date).localeCompare(normalizeDate(b.start_date))
  );

  for (const existing of sortedBase) {
    if (existing.id === candidate.id || (editingId && existing.id === editingId)) {
      continue;
    }

    if (classifyTrackLane(existing.track_category) !== targetLane) {
      nextEmpTracks.push(existing);
      continue;
    }

    const eStart = normalizeDate(existing.start_date);
    const eEnd = endOrInf(existing.end_date);

    // Disjoint — no overlap
    const overlaps = eStart <= cEnd && eEnd >= cStart;
    if (!overlaps) {
      nextEmpTracks.push(existing);
      continue;
    }

    // 1. Full cover: candidate covers the entire existing range
    if (cStart <= eStart && cEnd >= eEnd) {
      removedTracks.push(existing);
      adjustments.push({
        action: 'removed',
        before: existing,
        after: null,
      });
      continue;
    }

    // 2. Middle split: candidate falls strictly inside existing range
    if (cStart > eStart && cEnd < eEnd) {
      const leftPiece: EmployeeRoleTrack = {
        ...existing,
        end_date: shiftDays(cStart, -1),
      };
      const rightPiece: EmployeeRoleTrack = {
        ...existing,
        id: newUuid(),
        start_date: shiftDays(cEnd, 1),
        end_date: existing.end_date || null,
      };
      nextEmpTracks.push(leftPiece, rightPiece);
      adjustments.push({
        action: 'split',
        before: existing,
        after: leftPiece,
        extraAfter: rightPiece,
      });
      continue;
    }

    // 3. Forward overlap: candidate starts after existing and covers existing's tail
    if (cStart > eStart && cEnd >= eEnd) {
      const trimmed: EmployeeRoleTrack = {
        ...existing,
        end_date: shiftDays(cStart, -1),
      };
      nextEmpTracks.push(trimmed);
      adjustments.push({
        action: 'trimmed_end',
        before: existing,
        after: trimmed,
      });
      continue;
    }

    // 4. Backward overlap: candidate covers existing's head and ends before existing's end
    const shifted: EmployeeRoleTrack = {
      ...existing,
      start_date: shiftDays(cEnd, 1),
    };
    nextEmpTracks.push(shifted);
    adjustments.push({
      action: 'shifted_start',
      before: existing,
      after: shifted,
    });
  }

  const normalizedCandidate: EmployeeRoleTrack = {
    ...candidate,
    start_date: cStart,
    end_date: normalizeDate(candidate.end_date) || null,
  };
  nextEmpTracks.push(normalizedCandidate);

  return {
    nextAllTracks: [...otherTracks, ...nextEmpTracks],
    nextEmpTracks,
    adjustments,
    removedTracks,
  };
}

/**
 * Derive official and active parallel Employee profile fields from the employee's
 * persisted Track Record timeline so Track Record & Employee stay 1-to-1 in sync.
 */
export function deriveEmployeeProfileFromTracks(
  emp: Employee,
  empTracks: EmployeeRoleTrack[],
  stores: Store[],
  positions: Position[],
  todayStr = new Date().toISOString().slice(0, 10)
): DerivedEmployeeResult {
  const today = normalizeDate(todayStr) || new Date().toISOString().slice(0, 10);
  let nextEmp: Employee = { ...emp };
  const changedSummaries: string[] = [];

  // 1. Primary lane (Utama)
  const primaryTracks = empTracks
    .filter((t) => classifyTrackLane(t.track_category) === 'primary')
    .sort((a, b) => {
      const startCmp = normalizeDate(b.start_date).localeCompare(
        normalizeDate(a.start_date)
      );
      if (startCmp !== 0) return startCmp;
      return endOrInf(b.end_date).localeCompare(endOrInf(a.end_date));
    });

  const activePrimary =
    primaryTracks.find((t) => {
      const s = normalizeDate(t.start_date);
      const e = endOrInf(t.end_date);
      return s <= today && e >= today;
    }) ||
    primaryTracks.find((t) => !normalizeDate(t.end_date)) ||
    primaryTracks.find((t) => normalizeDate(t.start_date) <= today) ||
    null;

  let primaryChanged = false;
  if (activePrimary) {
    const nextStatus = (activePrimary.employment_status || '').trim() || emp.employment_status;
    const nextPosId = (activePrimary.position_id || '').trim() || emp.position_id;
    const nextStoreId = (activePrimary.store_id || '').trim() || emp.store_id;

    if (nextStatus !== emp.employment_status) {
      nextEmp.employment_status = nextStatus;
      primaryChanged = true;
      changedSummaries.push(`Status resmi → ${nextStatus}`);
    }
    if (nextPosId !== (emp.position_id || '')) {
      nextEmp.position_id = nextPosId;
      primaryChanged = true;
      const posObj = positions.find((p) => p.id === nextPosId);
      changedSummaries.push(
        `Posisi resmi → ${posObj ? formatPositionLabel(posObj) : nextPosId || 'Kosong'}`
      );
    }
    if (nextStoreId !== (emp.store_id || '')) {
      nextEmp.store_id = nextStoreId;
      primaryChanged = true;
      const stObj = stores.find((s) => s.id === nextStoreId);
      if (stObj) {
        nextEmp.area_id = (stObj.area_id || '').trim();
        if ((stObj.location_type_id || '').trim()) {
          nextEmp.location_type_id = (stObj.location_type_id || '').trim();
        }
      }
      changedSummaries.push(
        `Lokasi → ${stObj ? formatStoreLabel(stObj) : nextStoreId || 'Kosong'}`
      );
    }
    // Keep division aligned with derived position when available
    if (nextPosId !== (emp.position_id || '')) {
      const posObj = positions.find((p) => p.id === nextPosId);
      if (posObj && (posObj.division_id || '').trim()) {
        nextEmp.division_id = (posObj.division_id || '').trim();
      }
    }
  }

  // 2. Parallel lane (Magang / Refresh / PLT)
  const parallelTracks = empTracks
    .filter((t) => classifyTrackLane(t.track_category) === 'parallel')
    .sort((a, b) => {
      const startCmp = normalizeDate(b.start_date).localeCompare(
        normalizeDate(a.start_date)
      );
      if (startCmp !== 0) return startCmp;
      return endOrInf(b.end_date).localeCompare(endOrInf(a.end_date));
    });

  const activeParallel =
    parallelTracks.find((t) => {
      const s = normalizeDate(t.start_date);
      const e = endOrInf(t.end_date);
      return s <= today && e >= today;
    }) ||
    parallelTracks.find((t) => !normalizeDate(t.end_date)) ||
    null;

  const isPrimaryKaryawan =
    (nextEmp.employment_status || '').trim().toLowerCase() === 'karyawan';
  let parallelChanged = false;
  let parallelBlockedByStatus = false;

  if (activeParallel && !isPrimaryKaryawan) {
    parallelBlockedByStatus = true;
  }

  const targetParallelType: Employee['parallel_role_type'] =
    activeParallel && isPrimaryKaryawan
      ? (activeParallel.track_category as 'Magang' | 'Refresh' | 'PLT')
      : '';
  const targetParallelPosId =
    activeParallel && isPrimaryKaryawan ? (activeParallel.position_id || '').trim() : '';
  const targetParallelStart =
    activeParallel && isPrimaryKaryawan ? normalizeDate(activeParallel.start_date) : '';
  const targetParallelEnd =
    activeParallel && isPrimaryKaryawan ? normalizeDate(activeParallel.end_date) : '';

  const prevType = emp.parallel_role_type || '';
  const prevPos = (emp.parallel_position_id || '').trim();
  const prevStart = normalizeDate(emp.parallel_start_date);
  const prevEnd = normalizeDate(emp.parallel_end_date);

  if (
    targetParallelType !== prevType ||
    targetParallelPosId !== prevPos ||
    targetParallelStart !== prevStart ||
    targetParallelEnd !== prevEnd
  ) {
    nextEmp = {
      ...nextEmp,
      parallel_role_type: targetParallelType,
      parallel_position_id: targetParallelPosId,
      parallel_start_date: targetParallelStart,
      parallel_end_date: targetParallelEnd,
    };
    parallelChanged = true;

    if (targetParallelType) {
      const pPos = positions.find((p) => p.id === targetParallelPosId);
      const pLabel = pPos ? formatPositionLabel(pPos) : targetParallelPosId;
      changedSummaries.push(
        `Paralel aktif → ${targetParallelType} (${pLabel}) · ${formatTrackDateDisplay(
          targetParallelStart
        )} – ${targetParallelEnd ? formatTrackDateDisplay(targetParallelEnd) : 'Masih Berlangsung'}`
      );
    } else if (prevType) {
      changedSummaries.push(`Paralel aktif (${prevType}) → Dikosongkan / Berakhir`);
    }
  }

  return {
    nextEmployee: nextEmp,
    primaryChanged,
    parallelChanged,
    changedSummaries,
    parallelBlockedByStatus,
  };
}

export function computeYearlyTrackMatrix(
  rawTracks: EmployeeRoleTrack[],
  positions: Position[],
  stores: Store[],
  fallbackEmployee?: Employee | null
): {
  years: YearlyTrackRow[];
  isSyntheticFallback: boolean;
  resolvedTracks: EmployeeRoleTrack[];
} {
  const isSyntheticFallback = rawTracks.length === 0 && Boolean(fallbackEmployee);
  const resolvedTracks = isSyntheticFallback
    ? buildBaselineTracksFromEmployee(fallbackEmployee!)
    : rawTracks;

  if (resolvedTracks.length === 0) {
    return { years: [], isSyntheticFallback: false, resolvedTracks: [] };
  }

  const now = new Date();
  const currentYmIdx = now.getFullYear() * 12 + now.getMonth();

  const normalized = resolvedTracks
    .map((t) => {
      const startParsed = parseYearMonthIndex(t.start_date);
      if (!startParsed) return null;
      const endParsed = t.end_date ? parseYearMonthIndex(t.end_date) : null;
      const endYmIdx = endParsed
        ? Math.max(startParsed.ymIndex, endParsed.ymIndex)
        : Math.max(currentYmIdx, startParsed.ymIndex);
      return {
        track: t,
        startYmIdx: startParsed.ymIndex,
        endYmIdx,
        startYear: startParsed.year,
        endYear: Math.floor(endYmIdx / 12),
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  if (normalized.length === 0) {
    return { years: [], isSyntheticFallback, resolvedTracks };
  }

  const minYear = Math.min(...normalized.map((n) => n.startYear));
  const maxYear = Math.max(...normalized.map((n) => n.endYear));

  const years: YearlyTrackRow[] = [];
  for (let y = maxYear; y >= minYear; y--) {
    const months: TrackMonthCell[] = [];
    for (let m = 0; m < 12; m++) {
      const cellYmIdx = y * 12 + m;
      const overlapping = normalized
        .filter((n) => n.startYmIdx <= cellYmIdx && cellYmIdx <= n.endYmIdx)
        .map((n) => n.track)
        .sort((a, b) => a.start_date.localeCompare(b.start_date));

      const utamaTracks = overlapping.filter((t) => t.track_category === 'Utama');
      const parallelTracks = overlapping.filter((t) => t.track_category !== 'Utama');

      const dedupePush = (list: string[], val: string) => {
        if (val && list[list.length - 1] !== val) list.push(val);
      };

      const utamaLabels: string[] = [];
      for (const t of utamaTracks) {
        dedupePush(utamaLabels, formatTrackEntryLabel(t, positions, true));
      }

      const parallelLabels: string[] = [];
      for (const t of parallelTracks) {
        const lbl = formatTrackEntryLabel(t, positions, true);
        if (lbl && !parallelLabels.includes(lbl)) parallelLabels.push(lbl);
      }

      const utamaText = utamaLabels.join(' | ');
      const parallelText = parallelLabels.join(' + ');
      const displayText = [utamaText, parallelText].filter(Boolean).join(' + ');

      const segments: TrackMonthSegment[] = overlapping.map((t) => {
        const st = t.store_id ? stores.find((s) => s.id === t.store_id) : undefined;
        return {
          track: t,
          label: formatTrackEntryLabel(t, positions, false),
          storeLabel: st ? formatStoreLabel(st) : '',
          dateRangeLabel: formatTrackRangeDisplay(t),
        };
      });

      months.push({
        monthIndex: m,
        monthLabel: TRACK_MONTH_NAMES[m],
        displayText,
        utamaText,
        parallelText,
        segments,
      });
    }
    years.push({ year: y, months });
  }

  return { years, isSyntheticFallback, resolvedTracks };
}

/**
 * Automatically keep `employee_role_tracks` synchronized whenever an employee
 * is created or edited (status/position/store transition or Magang/Refresh/PLT start/end),
 * reusing the same overlap-trimming resolver as the Track Record form.
 */
export function syncEmployeeTracksOnSave(
  prevTracks: EmployeeRoleTrack[],
  prevEmp: Employee | undefined,
  nextEmp: Employee,
  effectiveDate: string
): EmployeeRoleTrack[] {
  const effDate =
    normalizeDate(effectiveDate) || new Date().toISOString().slice(0, 10);

  const lowerStatus = (nextEmp.employment_status || '').trim().toLowerCase();
  const nextPrimaryCat: EmployeeRoleTrackCategory =
    lowerStatus === 'magang'
      ? 'Magang'
      : lowerStatus === 'refresh'
        ? 'Refresh'
        : lowerStatus === 'plt'
          ? 'PLT'
          : 'Utama';

  let workingTracks = [...prevTracks];

  // New employee creation: record Utama + active Parallel immediately
  if (!prevEmp) {
    const primaryRow: EmployeeRoleTrack = {
      id: newUuid(),
      employee_nip: nextEmp.nip,
      track_category: nextPrimaryCat,
      employment_status: nextEmp.employment_status,
      position_id: nextEmp.position_id,
      store_id: nextEmp.store_id,
      start_date: normalizeDate(nextEmp.join_date) || effDate,
      end_date: null,
      notes: 'Riwayat awal karyawan baru',
      source_type: 'employee_create',
    };
    workingTracks.push(primaryRow);

    if (hasActiveParallelRole(nextEmp)) {
      const parallelRow: EmployeeRoleTrack = {
        id: newUuid(),
        employee_nip: nextEmp.nip,
        track_category: nextEmp.parallel_role_type as 'Magang' | 'Refresh' | 'PLT',
        employment_status: nextEmp.parallel_role_type as string,
        position_id: nextEmp.parallel_position_id,
        store_id: nextEmp.store_id,
        start_date:
          normalizeDate(nextEmp.parallel_start_date) ||
          normalizeDate(nextEmp.join_date) ||
          effDate,
        end_date: normalizeDate(nextEmp.parallel_end_date) || null,
        notes: `Penugasan paralel ${nextEmp.parallel_role_type}`,
        source_type: 'employee_create',
      };
      workingTracks = resolveTrackTimelineChange(workingTracks, parallelRow).nextAllTracks;
    }

    return workingTracks;
  }

  // Existing employee: materialize baseline if empty before recording transition
  const existingEmpTracks = workingTracks.filter(
    (t) => t.employee_nip === nextEmp.nip
  );
  if (existingEmpTracks.length === 0) {
    workingTracks = [
      ...workingTracks,
      ...buildBaselineTracksFromEmployee(prevEmp, true),
    ];
  }

  const primaryChanged =
    prevEmp.employment_status !== nextEmp.employment_status ||
    prevEmp.position_id !== nextEmp.position_id ||
    prevEmp.store_id !== nextEmp.store_id;

  if (primaryChanged) {
    const newPrimary: EmployeeRoleTrack = {
      id: newUuid(),
      employee_nip: nextEmp.nip,
      track_category: nextPrimaryCat,
      employment_status: nextEmp.employment_status,
      position_id: nextEmp.position_id,
      store_id: nextEmp.store_id,
      start_date: effDate,
      end_date: null,
      notes:
        prevEmp.store_id !== nextEmp.store_id &&
        prevEmp.position_id === nextEmp.position_id &&
        prevEmp.employment_status === nextEmp.employment_status
          ? 'Mutasi toko penempatan'
          : 'Perubahan status / posisi utama',
      source_type: 'employee_update',
    };
    workingTracks = resolveTrackTimelineChange(workingTracks, newPrimary).nextAllTracks;
  }

  const prevParallelOn = hasActiveParallelRole(prevEmp);
  const nextParallelOn = hasActiveParallelRole(nextEmp);
  const parallelChanged =
    prevParallelOn !== nextParallelOn ||
    prevEmp.parallel_role_type !== nextEmp.parallel_role_type ||
    prevEmp.parallel_position_id !== nextEmp.parallel_position_id ||
    normalizeDate(prevEmp.parallel_start_date) !==
      normalizeDate(nextEmp.parallel_start_date) ||
    normalizeDate(prevEmp.parallel_end_date) !==
      normalizeDate(nextEmp.parallel_end_date);

  if (parallelChanged) {
    const sameTypeAndPos =
      prevParallelOn &&
      nextParallelOn &&
      prevEmp.parallel_role_type === nextEmp.parallel_role_type &&
      prevEmp.parallel_position_id === nextEmp.parallel_position_id;

    if (sameTypeAndPos) {
      const empParallelRows = workingTracks
        .filter(
          (t) =>
            t.employee_nip === nextEmp.nip &&
            classifyTrackLane(t.track_category) === 'parallel' &&
            t.track_category === nextEmp.parallel_role_type &&
            t.position_id === nextEmp.parallel_position_id
        )
        .sort((a, b) =>
          normalizeDate(b.start_date).localeCompare(normalizeDate(a.start_date))
        );
      const targetRow = empParallelRows[0];
      if (targetRow) {
        const updatedParallel: EmployeeRoleTrack = {
          ...targetRow,
          start_date: normalizeDate(nextEmp.parallel_start_date) || targetRow.start_date,
          end_date: normalizeDate(nextEmp.parallel_end_date) || null,
          store_id: nextEmp.store_id,
          source_type: 'employee_update',
        };
        workingTracks = resolveTrackTimelineChange(
          workingTracks,
          updatedParallel,
          { editingTrackId: targetRow.id }
        ).nextAllTracks;
      } else {
        const newParallel: EmployeeRoleTrack = {
          id: newUuid(),
          employee_nip: nextEmp.nip,
          track_category: nextEmp.parallel_role_type as 'Magang' | 'Refresh' | 'PLT',
          employment_status: nextEmp.parallel_role_type as string,
          position_id: nextEmp.parallel_position_id,
          store_id: nextEmp.store_id,
          start_date: normalizeDate(nextEmp.parallel_start_date) || effDate,
          end_date: normalizeDate(nextEmp.parallel_end_date) || null,
          notes: `Penugasan paralel ${nextEmp.parallel_role_type}`,
          source_type: 'employee_update',
        };
        workingTracks = resolveTrackTimelineChange(
          workingTracks,
          newParallel
        ).nextAllTracks;
      }
    } else if (nextParallelOn) {
      const newParallel: EmployeeRoleTrack = {
        id: newUuid(),
        employee_nip: nextEmp.nip,
        track_category: nextEmp.parallel_role_type as 'Magang' | 'Refresh' | 'PLT',
        employment_status: nextEmp.parallel_role_type as string,
        position_id: nextEmp.parallel_position_id,
        store_id: nextEmp.store_id,
        start_date: normalizeDate(nextEmp.parallel_start_date) || effDate,
        end_date: normalizeDate(nextEmp.parallel_end_date) || null,
        notes: `Penugasan paralel ${nextEmp.parallel_role_type}`,
        source_type: 'employee_update',
      };
      workingTracks = resolveTrackTimelineChange(
        workingTracks,
        newParallel
      ).nextAllTracks;
    } else {
      // Parallel turned off: close any ongoing parallel track cleanly
      const closeDate =
        normalizeDate(nextEmp.parallel_end_date) ||
        normalizeDate(prevEmp.parallel_end_date) ||
        shiftDays(effDate, -1);
      workingTracks = workingTracks.map((t) => {
        if (
          t.employee_nip === nextEmp.nip &&
          classifyTrackLane(t.track_category) === 'parallel' &&
          !normalizeDate(t.end_date)
        ) {
          return {
            ...t,
            end_date:
              closeDate >= normalizeDate(t.start_date) ? closeDate : t.start_date,
          };
        }
        return t;
      });
    }
  }

  return workingTracks;
}

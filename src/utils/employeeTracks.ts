import type {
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

function parseYearMonthIndex(dateStr?: string | null): {
  year: number;
  month: number;
  ymIndex: number;
} | null {
  const clean = (dateStr || '').trim().slice(0, 10);
  const match = /^(\d{4})-(\d{2})/.exec(clean);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  if (!Number.isFinite(year) || month < 0 || month > 11) return null;
  return { year, month, ymIndex: year * 12 + month };
}

function shiftDays(dateStr: string, deltaDays: number): string {
  const clean = (dateStr || '').trim().slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!match) return clean;
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function formatTrackDateDisplay(dateStr?: string | null): string {
  const clean = (dateStr || '').trim().slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!match) return clean || '-';
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const day = match[3];
  const mon = TRACK_MONTH_NAMES[monthIdx] || match[2];
  return `${day} ${mon} ${year}`;
}

export function formatTrackEntryLabel(
  track: Pick<EmployeeRoleTrack, 'employment_status' | 'position_id' | 'track_category'>,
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

export function buildBaselineTracksFromEmployee(emp: Employee): EmployeeRoleTrack[] {
  const lower = (emp.employment_status || '').trim().toLowerCase();
  const baseCategory: EmployeeRoleTrackCategory =
    lower === 'magang' ? 'Magang' : lower === 'plt' ? 'PLT' : 'Utama';

  const result: EmployeeRoleTrack[] = [
    {
      id: `preview-base-${emp.nip}`,
      employee_nip: emp.nip,
      track_category: baseCategory,
      employment_status: emp.employment_status,
      position_id: emp.position_id,
      store_id: emp.store_id,
      start_date: emp.join_date || new Date().toISOString().slice(0, 10),
      end_date: null,
      notes: 'Otomatis dari profil aktif karyawan',
    },
  ];

  if (hasActiveParallelRole(emp)) {
    result.push({
      id: `preview-parallel-${emp.nip}`,
      employee_nip: emp.nip,
      track_category: emp.parallel_role_type as 'Magang' | 'PLT',
      employment_status: emp.parallel_role_type as string,
      position_id: emp.parallel_position_id,
      store_id: emp.store_id,
      start_date:
        emp.parallel_start_date ||
        emp.join_date ||
        new Date().toISOString().slice(0, 10),
      end_date: emp.parallel_end_date || null,
      notes: `Penugasan paralel ${emp.parallel_role_type} aktif`,
    });
  }

  return result;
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
        const startText = formatTrackDateDisplay(t.start_date);
        const endText = t.end_date
          ? formatTrackDateDisplay(t.end_date)
          : 'Masih Berlangsung';
        return {
          track: t,
          label: formatTrackEntryLabel(t, positions, false),
          storeLabel: st ? formatStoreLabel(st) : '',
          dateRangeLabel: `${startText} – ${endText}`,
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
 * is created or edited (status/position/store transition or Magang/PLT start/end),
 * preserving existing historical records intact.
 */
export function syncEmployeeTracksOnSave(
  prevTracks: EmployeeRoleTrack[],
  prevEmp: Employee | undefined,
  nextEmp: Employee,
  effectiveDate: string
): EmployeeRoleTrack[] {
  const effDate = (effectiveDate || '').trim().slice(0, 10) || new Date().toISOString().slice(0, 10);
  const empTracks = prevTracks.filter((t) => t.employee_nip === nextEmp.nip);
  const otherTracks = prevTracks.filter((t) => t.employee_nip !== nextEmp.nip);

  const lowerStatus = (nextEmp.employment_status || '').trim().toLowerCase();
  const nextPrimaryCat: EmployeeRoleTrackCategory =
    lowerStatus === 'magang' ? 'Magang' : lowerStatus === 'plt' ? 'PLT' : 'Utama';

  let updatedEmpTracks = [...empTracks];

  if (!prevEmp) {
    updatedEmpTracks.push({
      id: newUuid(),
      employee_nip: nextEmp.nip,
      track_category: nextPrimaryCat,
      employment_status: nextEmp.employment_status,
      position_id: nextEmp.position_id,
      store_id: nextEmp.store_id,
      start_date: nextEmp.join_date || effDate,
      end_date: null,
      notes: 'Riwayat awal karyawan baru',
    });

    if (hasActiveParallelRole(nextEmp)) {
      updatedEmpTracks.push({
        id: newUuid(),
        employee_nip: nextEmp.nip,
        track_category: nextEmp.parallel_role_type as 'Magang' | 'PLT',
        employment_status: nextEmp.parallel_role_type as string,
        position_id: nextEmp.parallel_position_id,
        store_id: nextEmp.store_id,
        start_date: nextEmp.parallel_start_date || nextEmp.join_date || effDate,
        end_date: nextEmp.parallel_end_date || null,
        notes: `Penugasan paralel ${nextEmp.parallel_role_type}`,
      });
    }

    return [...otherTracks, ...updatedEmpTracks];
  }

  // Existing employee: ensure baseline history exists if empty before recording transition
  if (updatedEmpTracks.length === 0) {
    const prevLower = (prevEmp.employment_status || '').trim().toLowerCase();
    const prevCat: EmployeeRoleTrackCategory =
      prevLower === 'magang' ? 'Magang' : prevLower === 'plt' ? 'PLT' : 'Utama';
    updatedEmpTracks.push({
      id: newUuid(),
      employee_nip: prevEmp.nip,
      track_category: prevCat,
      employment_status: prevEmp.employment_status,
      position_id: prevEmp.position_id,
      store_id: prevEmp.store_id,
      start_date: prevEmp.join_date || effDate,
      end_date: null,
      notes: 'Riwayat awal profil sebelumnya',
    });
  }

  const primaryChanged =
    prevEmp.employment_status !== nextEmp.employment_status ||
    prevEmp.position_id !== nextEmp.position_id ||
    prevEmp.store_id !== nextEmp.store_id;

  if (primaryChanged) {
    updatedEmpTracks = updatedEmpTracks.map((t) => {
      if (t.track_category === 'Utama' && !t.end_date) {
        const closedEnd =
          t.start_date < effDate ? shiftDays(effDate, -1) : effDate;
        return { ...t, end_date: closedEnd };
      }
      return t;
    });
    updatedEmpTracks.push({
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
    });
  }

  const prevParallelOn = hasActiveParallelRole(prevEmp);
  const nextParallelOn = hasActiveParallelRole(nextEmp);
  const parallelChanged =
    prevParallelOn !== nextParallelOn ||
    prevEmp.parallel_role_type !== nextEmp.parallel_role_type ||
    prevEmp.parallel_position_id !== nextEmp.parallel_position_id ||
    (prevEmp.parallel_start_date || '') !== (nextEmp.parallel_start_date || '') ||
    (prevEmp.parallel_end_date || '') !== (nextEmp.parallel_end_date || '');

  if (parallelChanged) {
    const sameTypeAndPos =
      prevParallelOn &&
      nextParallelOn &&
      prevEmp.parallel_role_type === nextEmp.parallel_role_type &&
      prevEmp.parallel_position_id === nextEmp.parallel_position_id;

    if (sameTypeAndPos) {
      // Update latest matching parallel track dates cleanly
      const idx = [...updatedEmpTracks]
        .reverse()
        .findIndex(
          (t) =>
            t.track_category === nextEmp.parallel_role_type &&
            t.position_id === nextEmp.parallel_position_id
        );
      if (idx >= 0) {
        const realIdx = updatedEmpTracks.length - 1 - idx;
        updatedEmpTracks[realIdx] = {
          ...updatedEmpTracks[realIdx],
          start_date:
            nextEmp.parallel_start_date || updatedEmpTracks[realIdx].start_date,
          end_date: nextEmp.parallel_end_date || null,
        };
      }
    } else {
      // Close any ongoing parallel track
      const closeDate =
        nextEmp.parallel_end_date ||
        prevEmp.parallel_end_date ||
        shiftDays(effDate, -1);
      updatedEmpTracks = updatedEmpTracks.map((t) => {
        if ((t.track_category === 'Magang' || t.track_category === 'PLT') && !t.end_date) {
          return {
            ...t,
            end_date: closeDate >= t.start_date ? closeDate : t.start_date,
          };
        }
        return t;
      });

      if (nextParallelOn) {
        updatedEmpTracks.push({
          id: newUuid(),
          employee_nip: nextEmp.nip,
          track_category: nextEmp.parallel_role_type as 'Magang' | 'PLT',
          employment_status: nextEmp.parallel_role_type as string,
          position_id: nextEmp.parallel_position_id,
          store_id: nextEmp.store_id,
          start_date: nextEmp.parallel_start_date || effDate,
          end_date: nextEmp.parallel_end_date || null,
          notes: `Penugasan paralel ${nextEmp.parallel_role_type}`,
        });
      }
    }
  }

  return [...otherTracks, ...updatedEmpTracks];
}

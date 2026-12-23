import type { Employee, EmployeeRoleTrack } from '../types';
import {
  buildBaselineTracksFromEmployee,
  TRACK_MONTH_NAMES,
} from './employeeTracks';
import {
  getEmployeeEffectiveAssessmentStoreId,
  hasActiveAssessmentStoreOverride,
} from './scoringEngine';

export interface QuarterMonthWindow {
  monthIndex: number; // 0..11
  monthLabel: string;
  monthStart: string; // YYYY-MM-DD
  monthEnd: string; // YYYY-MM-DD
}

export interface QuarterlyEmployeeRoleResolution {
  nip: string;
  year: number;
  quarter: 1 | 2 | 3 | 4;
  // Assessor ("Menilai sebagai")
  assessorPositionId: string;
  assessorStatus: string; // actual status at end of M3
  assessorSourceCategory: EmployeeRoleTrack['track_category'];
  // Target ("Dinilai sebagai" & Standar Penilaian)
  targetPositionId: string;
  targetStatus: string;
  targetStoreId: string;
  hasAssessmentStoreOverride: boolean;
  // Monthly trace for preview clarity
  monthlyPositionIds: (string | null)[];
  differsFromTarget: boolean;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toUtcDayNumber(dateStr: string): number {
  const clean = (dateStr || '').trim().slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!match) return Number.NaN;
  return Math.floor(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86400000
  );
}

function overlapDaysInclusive(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): number {
  const sA = toUtcDayNumber(aStart);
  const eA = toUtcDayNumber(aEnd);
  const sB = toUtcDayNumber(bStart);
  const eB = toUtcDayNumber(bEnd);
  if (
    Number.isNaN(sA) ||
    Number.isNaN(eA) ||
    Number.isNaN(sB) ||
    Number.isNaN(eB)
  ) {
    return 0;
  }
  const start = Math.max(sA, sB);
  const end = Math.min(eA, eB);
  return end >= start ? end - start + 1 : 0;
}

export function getQuarterMonthWindows(
  year: number,
  quarter: 1 | 2 | 3 | 4
): QuarterMonthWindow[] {
  const startMonth = (quarter - 1) * 3;
  const windows: QuarterMonthWindow[] = [];
  for (let offset = 0; offset < 3; offset++) {
    const monthIndex = startMonth + offset;
    const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
    windows.push({
      monthIndex,
      monthLabel: TRACK_MONTH_NAMES[monthIndex] || String(monthIndex + 1),
      monthStart: `${year}-${pad2(monthIndex + 1)}-01`,
      monthEnd: `${year}-${pad2(monthIndex + 1)}-${pad2(lastDay)}`,
    });
  }
  return windows;
}

export function getQuarterMonthsSummary(quarter: 1 | 2 | 3 | 4): string {
  switch (quarter) {
    case 1:
      return 'Jan–Mar';
    case 2:
      return 'Apr–Jun';
    case 3:
      return 'Jul–Sep';
    case 4:
      return 'Okt–Des';
  }
}

export function getCurrentCalendarQuarter(date = new Date()): 1 | 2 | 3 | 4 {
  return (Math.floor(date.getMonth() / 3) + 1) as 1 | 2 | 3 | 4;
}

export function resolveEmployeeQuarterlyRoles(
  employee: Employee,
  allTracks: EmployeeRoleTrack[] | undefined,
  year: number,
  quarter: 1 | 2 | 3 | 4
): QuarterlyEmployeeRoleResolution {
  const windows = getQuarterMonthWindows(year, quarter);
  const empRawTracks = (allTracks || []).filter(
    (t) => t.employee_nip === employee.nip
  );
  const resolvedTracks =
    empRawTracks.length > 0
      ? empRawTracks
      : buildBaselineTracksFromEmployee(employee);

  const utamaTracks = resolvedTracks.filter((t) => t.track_category === 'Utama');
  const effectivePrimaryTracks =
    utamaTracks.length > 0 ? utamaTracks : resolvedTracks;
  const parallelTracks =
    utamaTracks.length > 0
      ? resolvedTracks.filter(
          (t) =>
            t.track_category !== 'Utama' &&
            Boolean((t.position_id || '').trim())
        )
      : [];

  // 1. Target ("Dinilai sebagai"): actual Utama track in the last month (M3)
  const m3 = windows[2];
  const m3PrimaryMatches = effectivePrimaryTracks
    .map((t) => ({
      track: t,
      days: overlapDaysInclusive(
        t.start_date,
        t.end_date || '9999-12-31',
        m3.monthStart,
        m3.monthEnd
      ),
    }))
    .filter((x) => x.days > 0)
    .sort((a, b) => {
      const aAtEnd = (a.track.end_date || '9999-12-31') >= m3.monthEnd ? 1 : 0;
      const bAtEnd = (b.track.end_date || '9999-12-31') >= m3.monthEnd ? 1 : 0;
      if (aAtEnd !== bAtEnd) return bAtEnd - aAtEnd;
      const startCmp = b.track.start_date.localeCompare(a.track.start_date);
      if (startCmp !== 0) return startCmp;
      return (b.track.end_date || '9999-12-31').localeCompare(
        a.track.end_date || '9999-12-31'
      );
    });

  let chosenTargetTrack = m3PrimaryMatches[0]?.track;
  if (!chosenTargetTrack) {
    // Fallback to latest primary track starting on or before end of M3
    const priorPrimary = effectivePrimaryTracks
      .filter((t) => t.start_date <= m3.monthEnd)
      .sort((a, b) => b.start_date.localeCompare(a.start_date));
    chosenTargetTrack = priorPrimary[0];
  }

  const targetPositionId = (
    chosenTargetTrack?.position_id ||
    employee.position_id ||
    ''
  ).trim();
  const targetStatus = (
    chosenTargetTrack?.employment_status ||
    employee.employment_status ||
    ''
  ).trim();
  const hasStoreOverride = hasActiveAssessmentStoreOverride(employee);
  const targetStoreId = (
    hasStoreOverride
      ? getEmployeeEffectiveAssessmentStoreId(employee)
      : chosenTargetTrack?.store_id || employee.store_id || ''
  ).trim();

  // 2. Assessor ("Menilai sebagai"): evaluate M1, M2, M3 per month (Parallel > Utama)
  const monthlyResolved: {
    posId: string | null;
    category: EmployeeRoleTrack['track_category'];
  }[] = windows.map((w) => {
    const parallelHits = parallelTracks
      .map((t) => ({
        track: t,
        days: overlapDaysInclusive(
          t.start_date,
          t.end_date || '9999-12-31',
          w.monthStart,
          w.monthEnd
        ),
      }))
      .filter((x) => x.days > 0)
      .sort((a, b) => {
        if (b.days !== a.days) return b.days - a.days;
        return a.track.start_date.localeCompare(b.track.start_date);
      });

    if (parallelHits.length > 0 && parallelHits[0].track.position_id) {
      return {
        posId: parallelHits[0].track.position_id.trim(),
        category: parallelHits[0].track.track_category,
      };
    }

    const primaryHits = effectivePrimaryTracks
      .map((t) => ({
        track: t,
        days: overlapDaysInclusive(
          t.start_date,
          t.end_date || '9999-12-31',
          w.monthStart,
          w.monthEnd
        ),
      }))
      .filter((x) => x.days > 0)
      .sort((a, b) => {
        if (b.days !== a.days) return b.days - a.days;
        return a.track.start_date.localeCompare(b.track.start_date);
      });

    if (primaryHits.length > 0) {
      const posId = (
        primaryHits[0].track.position_id ||
        employee.position_id ||
        ''
      ).trim();
      return {
        posId: posId || null,
        category: primaryHits[0].track.track_category,
      };
    }

    return { posId: null, category: 'Utama' };
  });

  // Aggregate counts per position_id; tie-breaker = earliest month in the quarter
  const counts = new Map<
    string,
    {
      count: number;
      firstIdx: number;
      category: EmployeeRoleTrack['track_category'];
    }
  >();

  monthlyResolved.forEach((entry, idx) => {
    if (!entry.posId) return;
    const existing = counts.get(entry.posId);
    if (existing) {
      existing.count += 1;
      if (existing.category === 'Utama' && entry.category !== 'Utama') {
        existing.category = entry.category;
      }
    } else {
      counts.set(entry.posId, {
        count: 1,
        firstIdx: idx,
        category: entry.category,
      });
    }
  });

  let assessorPositionId = targetPositionId;
  let assessorSourceCategory: EmployeeRoleTrack['track_category'] = 'Utama';

  if (counts.size > 0) {
    const sorted = Array.from(counts.entries()).sort((a, b) => {
      if (b[1].count !== a[1].count) return b[1].count - a[1].count;
      return a[1].firstIdx - b[1].firstIdx; // earliest month wins on tie
    });
    assessorPositionId = sorted[0][0];
    assessorSourceCategory = sorted[0][1].category;
  }

  return {
    nip: employee.nip,
    year,
    quarter,
    assessorPositionId,
    assessorStatus: targetStatus,
    assessorSourceCategory,
    targetPositionId,
    targetStatus,
    targetStoreId,
    hasAssessmentStoreOverride: hasStoreOverride,
    monthlyPositionIds: monthlyResolved.map((m) => m.posId),
    differsFromTarget:
      Boolean(assessorPositionId) &&
      Boolean(targetPositionId) &&
      assessorPositionId !== targetPositionId,
  };
}

export function buildQuarterlyResolutionMap(
  employees: Employee[],
  allTracks: EmployeeRoleTrack[] | undefined,
  year: number,
  quarter: 1 | 2 | 3 | 4
): Map<string, QuarterlyEmployeeRoleResolution> {
  const map = new Map<string, QuarterlyEmployeeRoleResolution>();
  for (const emp of employees) {
    if (!emp.is_active) continue;
    map.set(emp.nip, resolveEmployeeQuarterlyRoles(emp, allTracks, year, quarter));
  }
  return map;
}

import type {
  AppDatabaseState,
  Employee,
  PresenceRubric,
  ScheduledAssessment,
  UserRole,
} from '../types';
import { getEmployeeParallelBadgeLabel, isEmployeeRefresh } from './followUpEngine';
import { getEmployeeEffectiveAssessmentStoreId, getRubricScale, normalizePresenceScore } from './scoringEngine';
import { hasActiveParallelRole } from './formatters';

export interface PresenceCandidateInfo {
  employee: Employee;
  isSameStore: boolean;
  isHandlesStore: boolean;
  isRefresh: boolean;
  parallelLabel: string | null;
  matchedPositionName: string;
  matchedTier: 'definitive' | 'parallel' | 'other';
  leaderRank: number;
}

export interface StorePresenceResolution {
  storeId: string;
  candidates: PresenceCandidateInfo[];
  recommendedNip: string;
  skippedRefreshNames: string[];
}

function scorePositionAsStoreLeader(codeOrName: string): number {
  const s = codeOrName.toLowerCase();
  if (/\bspv\b|supervisor|kepala toko|store manager|\bsm\b/.test(s) && !/\bjs\b|junior|asst|asisten/.test(s)) {
    return 1;
  }
  if (/\bjs\b|junior supervisor|asst\.?\s*spv|asisten\s*spv/.test(s)) {
    return 2;
  }
  if (/\bas\b|area\s*supervisor|\bam\b|area\s*manager|koordinator|\bhod\b/.test(s)) {
    return 3;
  }
  if (/\badmin\b|leader|senior|koord/.test(s)) {
    return 4;
  }
  return 10;
}

export function getTodayLocalIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isPresencePeriodActive(
  schedule: Pick<ScheduledAssessment, 'end_date'>,
  todayIso: string = getTodayLocalIso()
): boolean {
  if (!schedule.end_date) return true;
  return todayIso <= schedule.end_date;
}

/**
 * Resolves ranked candidates and 1 recommended PIC for filling Presensi at a store.
 * Rules:
 * - Same-store active leaders prioritized first
 * - Definitive position beats active parallel role (Magang/PLT) within each tier
 * - Refresh employees are automatically skipped from recommendation,
 *   but remain selectable manually by Admin
 */
export function resolveStorePresenceCandidates(
  db: AppDatabaseState,
  storeId: string
): StorePresenceResolution {
  const posMap = new Map(db.positions.map((p) => [p.id, p]));
  const handledNipsForStore = new Set(
    (db.employee_handling_stores || [])
      .filter((h) => Boolean(storeId) && h.store_id === storeId)
      .map((h) => h.employee_nip)
  );
  const activeEmployees = db.employees.filter((e) => e.is_active !== false);

  const candidates: PresenceCandidateInfo[] = activeEmployees.map((emp) => {
    const effStoreId = getEmployeeEffectiveAssessmentStoreId(emp);
    const isSameStore = Boolean(storeId && effStoreId === storeId);
    const isHandlesStore = Boolean(storeId && handledNipsForStore.has(emp.nip));
    const isRefresh = isEmployeeRefresh(emp);
    const parallelActive = hasActiveParallelRole(emp);
    const parallelLabel = getEmployeeParallelBadgeLabel(emp, db.positions);

    const primaryPos = posMap.get(emp.position_id);
    const primaryLabel = `${primaryPos?.code || ''} ${primaryPos?.name || ''}`;
    const primaryRank = scorePositionAsStoreLeader(primaryLabel);

    const parallelPos =
      parallelActive && emp.parallel_position_id
        ? posMap.get(emp.parallel_position_id)
        : undefined;
    const parallelPosLabel = `${parallelPos?.code || ''} ${parallelPos?.name || ''}`;
    const parallelRank =
      parallelPos && emp.parallel_role_type !== 'Refresh'
        ? scorePositionAsStoreLeader(parallelPosLabel)
        : 99;

    let leaderRank = Math.min(primaryRank, 10);
    let matchedTier: 'definitive' | 'parallel' | 'other' =
      primaryRank < 10 ? 'definitive' : 'other';
    let matchedPositionName = primaryPos?.name || primaryPos?.code || emp.position_id;

    if (parallelRank < primaryRank && parallelPos) {
      leaderRank = parallelRank;
      matchedTier = 'parallel';
      matchedPositionName = parallelPos.name || parallelPos.code || emp.parallel_position_id || '';
    } else if (
      leaderRank >= 10 &&
      (emp.role === 'SuperUser' || emp.role === 'Admin' || emp.role === 'SuperAdmin')
    ) {
      leaderRank = emp.role === 'SuperUser' ? 3.5 : 4.5;
      matchedTier = 'definitive';
    }

    return {
      employee: emp,
      isSameStore,
      isHandlesStore,
      isRefresh,
      parallelLabel,
      matchedPositionName,
      matchedTier,
      leaderRank,
    };
  });

  candidates.sort((a, b) => {
    // 1. Same store -> handling store -> other
    const locA = a.isSameStore ? 0 : a.isHandlesStore ? 1 : 2;
    const locB = b.isSameStore ? 0 : b.isHandlesStore ? 1 : 2;
    if (locA !== locB) return locA - locB;

    // 2. Non-Refresh before Refresh
    if (a.isRefresh !== b.isRefresh) return a.isRefresh ? 1 : -1;

    // 3. Leader rank (SPV=1, JS=2, AM/AS/HOD=3, SuperUser=3.5, Admin=4, other=10)
    if (a.leaderRank !== b.leaderRank) return a.leaderRank - b.leaderRank;

    // 4. Definitive before parallel (Magang/PLT)
    const tierScore = (t: PresenceCandidateInfo['matchedTier']) =>
      t === 'definitive' ? 0 : t === 'parallel' ? 1 : 2;
    const tDiff = tierScore(a.matchedTier) - tierScore(b.matchedTier);
    if (tDiff !== 0) return tDiff;

    return a.employee.name.localeCompare(b.employee.name, 'id');
  });

  // Collect Refresh leaders in this store that were skipped
  const skippedRefreshNames = candidates
    .filter((c) => c.isSameStore && c.isRefresh && c.leaderRank <= 4)
    .map((c) => c.employee.name);

  // Recommend #1 non-Refresh leader at same store, fallback to handling-area non-Refresh leader
  const recommended =
    candidates.find((c) => c.isSameStore && !c.isRefresh && c.leaderRank <= 4) ||
    candidates.find((c) => c.isHandlesStore && !c.isRefresh && c.leaderRank <= 4) ||
    candidates.find((c) => c.isSameStore && !c.isRefresh) ||
    null;

  return {
    storeId,
    candidates,
    recommendedNip: recommended?.employee.nip || '',
    skippedRefreshNames,
  };
}

export function getPresenceTargetEntriesForSchedule(
  db: AppDatabaseState,
  schedule: ScheduledAssessment
): Array<{ nip: string; storeId: string; name: string }> {
  const empMap = new Map(db.employees.map((e) => [e.nip, e]));
  const map = new Map<string, { nip: string; storeId: string; name: string }>();

  const assignments = db.assessment_assignments.filter(
    (a) => a.scheduled_assessment_id === schedule.id
  );
  for (const a of assignments) {
    if (map.has(a.target_employee_nip)) continue;
    const emp = empMap.get(a.target_employee_nip);
    const storeId =
      a.target_store_id_snapshot ||
      (emp ? getEmployeeEffectiveAssessmentStoreId(emp) : '') ||
      schedule.target_store_id ||
      '';
    map.set(a.target_employee_nip, {
      nip: a.target_employee_nip,
      storeId,
      name: emp?.name || a.target_employee_nip,
    });
  }

  return Array.from(map.values());
}

export function getPresenceStoreIdsForSchedule(
  db: AppDatabaseState,
  schedule: ScheduledAssessment
): string[] {
  const set = new Set<string>();
  for (const t of getPresenceTargetEntriesForSchedule(db, schedule)) {
    if (t.storeId) set.add(t.storeId);
  }
  if (set.size === 0 && schedule.target_store_id) {
    set.add(schedule.target_store_id);
  }
  return Array.from(set);
}

export function getAssignedPresenceAssessorNip(
  schedule: ScheduledAssessment,
  storeId: string
): string | undefined {
  const map = schedule.presence_assessor_by_store;
  if (!map || typeof map !== 'object') return undefined;
  return map[storeId] || undefined;
}

export function canUserFillPresenceForStore(
  user: { nip: string; role: UserRole } | null | undefined,
  schedule: ScheduledAssessment,
  storeId: string
): boolean {
  if (!user || !schedule.include_presence) return false;
  const map = schedule.presence_assessor_by_store;
  const hasAnyAssignment = Boolean(map && Object.keys(map).length > 0);
  if (hasAnyAssignment) {
    const assignedNip = map?.[storeId];
    if (assignedNip) {
      return user.nip === assignedNip;
    }
    // Store has no specific PIC assigned yet -> allow Admin/SuperAdmin fallback
    return user.role === 'SuperAdmin' || user.role === 'Admin';
  }
  // Legacy schedule with no PIC map configured
  return (
    user.role === 'SuperAdmin' ||
    user.role === 'Admin' ||
    user.role === 'SuperUser'
  );
}

export interface PresenceTaskCardData {
  schedule: ScheduledAssessment;
  storeIds: string[];
  targetEntries: Array<{ nip: string; storeId: string; name: string }>;
  filledCount: number;
  totalCount: number;
  isPeriodActive: boolean;
}

export function getPresenceTasksForUser(
  db: AppDatabaseState,
  userNip: string
): PresenceTaskCardData[] {
  const result: PresenceTaskCardData[] = [];
  for (const sch of db.scheduled_assessments) {
    if (!sch.include_presence) continue;
    const map = sch.presence_assessor_by_store;
    if (!map || typeof map !== 'object') continue;
    const assignedStoreIds = Object.entries(map)
      .filter(([, nip]) => nip === userNip)
      .map(([storeId]) => storeId);
    if (assignedStoreIds.length === 0) continue;

    const assignedSet = new Set(assignedStoreIds);
    const targetEntries = getPresenceTargetEntriesForSchedule(db, sch).filter((t) =>
      assignedSet.has(t.storeId)
    );
    const targetNips = new Set(targetEntries.map((t) => t.nip));
    const filledCount = db.store_presence_entries.filter(
      (p) => p.scheduled_assessment_id === sch.id && targetNips.has(p.target_employee_nip)
    ).length;

    result.push({
      schedule: sch,
      storeIds: assignedStoreIds,
      targetEntries,
      filledCount,
      totalCount: targetEntries.length,
      isPeriodActive: isPresencePeriodActive(sch),
    });
  }

  // Sort active first, then newest end_date / created_at
  result.sort((a, b) => {
    if (a.isPeriodActive !== b.isPeriodActive) return a.isPeriodActive ? -1 : 1;
    return String(b.schedule.created_at || '').localeCompare(
      String(a.schedule.created_at || '')
    );
  });

  return result;
}

export function previewPresenceRubricAndScore(
  rubrics: PresenceRubric[],
  lateCount: number,
  unexcusedAbsence: number
): { matchedRubric?: PresenceRubric; scale: '0-100' | '1-4'; normalizedScore: number } {
  const sorted = [...rubrics].sort((a, b) => a.max_late_count - b.max_late_count);
  const matchedRubric =
    sorted.find(
      (r) => lateCount <= r.max_late_count && unexcusedAbsence <= r.max_unexcused_absence
    ) || sorted[sorted.length - 1];
  const scale = matchedRubric ? getRubricScale(matchedRubric) : '0-100';
  const normalizedScore = matchedRubric
    ? normalizePresenceScore(matchedRubric.score, scale)
    : 75;
  return { matchedRubric, scale, normalizedScore };
}

import type {
  AppDatabaseState,
  Assessment,
  AssessmentAssignment,
  Employee,
  FollowUpAssessorScope,
  FollowUpSelectionStrategy,
  Position,
  Question,
  ScheduledAssessment,
} from '../types';
import { hasActiveParallelRole } from './formatters';
import {
  getEmployeeEffectiveAssessmentStoreId,
  isEmployeeCanAssess,
  resolveAssignedQuestions,
} from './scoringEngine';
import {
  computeCaseStudyAverageScore,
  isCaseStudyEssay,
} from './essayHelpers';

const MAX_CHAIN_DEPTH = 5;

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function addDaysIso(dateStr: string, days: number): string {
  const base = new Date(dateStr || new Date().toISOString());
  if (Number.isNaN(base.getTime())) {
    const fallback = new Date();
    fallback.setDate(fallback.getDate() + Math.max(1, days));
    return fallback.toISOString().slice(0, 10);
  }
  base.setDate(base.getDate() + Math.max(1, days));
  return base.toISOString().slice(0, 10);
}

/**
 * Prevent self-links or circular follow-up chains (e.g. A -> B -> A).
 */
export function wouldCreateFollowUpCycle(
  assessments: Assessment[],
  sourceAssessmentId: string,
  candidateTargetId: string
): boolean {
  if (!candidateTargetId) return false;
  if (sourceAssessmentId && candidateTargetId === sourceAssessmentId) return true;

  const byId = new Map(assessments.map((a) => [a.id, a]));
  const visited = new Set<string>();
  let currId: string | undefined = candidateTargetId;
  while (currId) {
    if (sourceAssessmentId && currId === sourceAssessmentId) return true;
    if (visited.has(currId)) return true;
    visited.add(currId);
    currId = byId.get(currId)?.follow_up_assessment_id;
  }
  return false;
}

export function computeAssignmentScoreSummary(
  assignment: AssessmentAssignment,
  questions: Question[]
): {
  averageScore: number | null;
  gradedCount: number;
  totalQuestions: number;
  hasPendingEssay: boolean;
} {
  const totalQuestions = assignment.assigned_question_ids.length;
  if (assignment.status !== 'completed') {
    return {
      averageScore: null,
      gradedCount: 0,
      totalQuestions,
      hasPendingEssay: false,
    };
  }

  let sum = 0;
  let gradedCount = 0;
  let hasPendingEssay = false;
  const qMap = new Map(questions.map((q) => [q.id, q]));

  for (const ans of assignment.answers || []) {
    const q = qMap.get(ans.question_id);
    if (q?.type === 'Essay') {
      if (isCaseStudyEssay(q)) {
        const avgRes = computeCaseStudyAverageScore(
          q.essay_sub_questions || [],
          ans.essay_sub_answers || []
        );
        if (avgRes.allGraded && avgRes.average !== undefined) {
          sum += avgRes.average;
          gradedCount += 1;
        } else {
          hasPendingEssay = true;
        }
      } else if (
        ans.is_essay_graded &&
        typeof ans.numeric_score === 'number' &&
        Number.isFinite(ans.numeric_score)
      ) {
        sum += ans.numeric_score;
        gradedCount += 1;
      } else {
        hasPendingEssay = true;
      }
    } else if (
      typeof ans.numeric_score === 'number' &&
      Number.isFinite(ans.numeric_score)
    ) {
      sum += ans.numeric_score;
      gradedCount += 1;
    }
  }

  return {
    averageScore:
      gradedCount > 0 ? Math.round((sum / gradedCount) * 100) / 100 : null,
    gradedCount,
    totalQuestions,
    hasPendingEssay,
  };
}

/**
 * Check whether an employee currently carries a Refresh status
 * (either as primary employment_status or active parallel_role_type).
 */
export function isEmployeeRefresh(emp: Employee): boolean {
  if ((emp.employment_status || '').trim().toLowerCase() === 'refresh') {
    return true;
  }
  return (
    hasActiveParallelRole(emp) && emp.parallel_role_type === 'Refresh'
  );
}

/**
 * Check whether an employee holds an active non-Refresh parallel role (Magang / PLT)
 * matching a specific position ID.
 */
function employeeMatchesDefinitivePosition(
  emp: Employee,
  positionId: string
): boolean {
  return emp.position_id === positionId;
}

function employeeMatchesParallelPosition(
  emp: Employee,
  positionId: string
): boolean {
  return (
    hasActiveParallelRole(emp) &&
    emp.parallel_role_type !== 'Refresh' &&
    emp.parallel_position_id === positionId
  );
}

export function getEmployeeParallelBadgeLabel(
  emp: Employee,
  positions: Position[]
): string | null {
  if (
    !hasActiveParallelRole(emp) ||
    !emp.parallel_position_id ||
    !emp.parallel_role_type
  ) {
    return null;
  }
  const parPos = positions.find((p) => p.id === emp.parallel_position_id);
  const posLabel = parPos ? parPos.code?.trim() || parPos.name : '';
  return posLabel
    ? `${emp.parallel_role_type} ${posLabel}`
    : emp.parallel_role_type;
}

function getAssessorSourceCategory(
  emp: Employee,
  targetPosId?: string
): 'Utama' | 'Magang' | 'Refresh' | 'PLT' {
  if (hasActiveParallelRole(emp)) {
    if (
      emp.parallel_role_type === 'Refresh' &&
      (!targetPosId || emp.parallel_position_id === targetPosId)
    ) {
      return 'Refresh';
    }
    if (targetPosId && emp.parallel_position_id === targetPosId) {
      return emp.parallel_role_type as 'Magang' | 'PLT';
    }
  }
  if ((emp.employment_status || '').trim().toLowerCase() === 'refresh') {
    return 'Refresh';
  }
  return 'Utama';
}

function employeeMatchesScope(
  candidate: Employee,
  target: Employee,
  targetStoreId: string,
  scope: FollowUpAssessorScope,
  db: AppDatabaseState
): boolean {
  if (scope === 'all_locations') return true;
  const candidateEffStoreId = getEmployeeEffectiveAssessmentStoreId(candidate);
  if (scope === 'same_store') {
    return Boolean(targetStoreId) && candidateEffStoreId === targetStoreId;
  }
  // handling_area: candidate handles the target's store OR shares the target's area
  const handlesTargetStore = (db.employee_handling_stores || []).some(
    (hs) => hs.employee_nip === candidate.nip && hs.store_id === targetStoreId
  );
  if (handlesTargetStore) return true;
  const targetStore = db.stores.find((s) => s.id === targetStoreId);
  const targetAreaId = targetStore?.area_id || target.area_id || '';
  if (!targetAreaId) return false;
  const candidateStore = db.stores.find((s) => s.id === candidateEffStoreId);
  const candidateAreaId = candidateStore?.area_id || candidate.area_id || '';
  return candidateAreaId === targetAreaId;
}

export interface FollowUpCandidateResolution {
  winningTierPositionId: string | null;
  winningTierIndex: number; // 0-based priority tier index, -1 if fallback/all
  winningLayer: 'definitive' | 'parallel' | 'fallback' | 'none';
  candidates: Employee[]; // filtered non-Refresh candidates within winning tier & layer
  allEligibleCandidates: Employee[]; // all non-Refresh scoped candidates (ignoring tier cut)
  skippedRefreshCandidates: Employee[]; // scoped candidates skipped automatically due to Refresh status
  manualCandidatePool: Employee[]; // all active eligible non-self candidates (including Refresh)
}

/**
 * Evaluate ordered position priority (#1 SPV -> #2 JS -> ...).
 * - Automatically skips Refresh employees (primary or active parallel).
 * - Within each priority tier, prefers definitive position holders FIRST,
 *   then active parallel holders (Magang / PLT) if definitive tier is empty/Refresh.
 * - If tier #1 produces >=1 candidate, lower-priority positions do NOT collide.
 */
export function resolveFollowUpCandidates(
  db: AppDatabaseState,
  sourceAssessment: Pick<
    Assessment,
    'follow_up_assessor_position_ids' | 'follow_up_assessor_scope'
  >,
  targetEmployee: Employee,
  targetStoreIdOverride?: string,
  scopeOverride?: FollowUpAssessorScope
): FollowUpCandidateResolution {
  const scope: FollowUpAssessorScope =
    scopeOverride || sourceAssessment.follow_up_assessor_scope || 'same_store';
  const priorityPositions = (
    sourceAssessment.follow_up_assessor_position_ids || []
  ).filter(Boolean);
  const targetStoreId =
    targetStoreIdOverride ||
    getEmployeeEffectiveAssessmentStoreId(targetEmployee) ||
    '';

  const manualCandidatePool = db.employees.filter(
    (emp) => isEmployeeCanAssess(emp) && emp.nip !== targetEmployee.nip
  );

  const scopedAll = manualCandidatePool.filter((emp) =>
    employeeMatchesScope(emp, targetEmployee, targetStoreId, scope, db)
  );

  const skippedRefreshCandidates: Employee[] = [];
  const scopedEligible: Employee[] = [];

  for (const emp of scopedAll) {
    if (isEmployeeRefresh(emp)) {
      skippedRefreshCandidates.push(emp);
    } else {
      scopedEligible.push(emp);
    }
  }

  if (priorityPositions.length === 0) {
    return {
      winningTierPositionId: null,
      winningTierIndex: -1,
      winningLayer: scopedEligible.length > 0 ? 'fallback' : 'none',
      candidates: scopedEligible,
      allEligibleCandidates: scopedEligible,
      skippedRefreshCandidates,
      manualCandidatePool,
    };
  }

  const tierSkippedRefresh: Employee[] = [];

  for (let i = 0; i < priorityPositions.length; i++) {
    const posId = priorityPositions[i];

    // Track Refresh employees who would have matched this tier for transparent notes
    for (const refEmp of skippedRefreshCandidates) {
      if (
        (refEmp.position_id === posId ||
          (hasActiveParallelRole(refEmp) &&
            refEmp.parallel_position_id === posId)) &&
        !tierSkippedRefresh.some((x) => x.nip === refEmp.nip)
      ) {
        tierSkippedRefresh.push(refEmp);
      }
    }

    // Layer 1: definitive position holders (non-Refresh)
    const definitiveMatches = scopedEligible.filter((emp) =>
      employeeMatchesDefinitivePosition(emp, posId)
    );
    if (definitiveMatches.length > 0) {
      return {
        winningTierPositionId: posId,
        winningTierIndex: i,
        winningLayer: 'definitive',
        candidates: definitiveMatches,
        allEligibleCandidates: scopedEligible,
        skippedRefreshCandidates:
          tierSkippedRefresh.length > 0
            ? tierSkippedRefresh
            : skippedRefreshCandidates,
        manualCandidatePool,
      };
    }

    // Layer 2: active parallel holders (Magang / PLT, non-Refresh)
    const parallelMatches = scopedEligible.filter((emp) =>
      employeeMatchesParallelPosition(emp, posId)
    );
    if (parallelMatches.length > 0) {
      return {
        winningTierPositionId: posId,
        winningTierIndex: i,
        winningLayer: 'parallel',
        candidates: parallelMatches,
        allEligibleCandidates: scopedEligible,
        skippedRefreshCandidates:
          tierSkippedRefresh.length > 0
            ? tierSkippedRefresh
            : skippedRefreshCandidates,
        manualCandidatePool,
      };
    }
  }

  return {
    winningTierPositionId: null,
    winningTierIndex: -1,
    winningLayer: 'none',
    candidates: [],
    allEligibleCandidates: scopedEligible,
    skippedRefreshCandidates:
      tierSkippedRefresh.length > 0
        ? tierSkippedRefresh
        : skippedRefreshCandidates,
    manualCandidatePool,
  };
}

export function pickFollowUpAssessors(
  db: AppDatabaseState,
  sourceAssessment: Pick<
    Assessment,
    | 'follow_up_assessor_position_ids'
    | 'follow_up_assessor_scope'
    | 'follow_up_assessor_quota'
    | 'follow_up_selection_strategy'
  >,
  targetEmployee: Employee,
  targetStoreIdOverride?: string,
  scopeOverride?: FollowUpAssessorScope
): {
  selectedAssessors: Employee[];
  assignmentNote: string;
  needsManualAssignment: boolean;
  candidatePool: Employee[];
  winningLayer: 'definitive' | 'parallel' | 'fallback' | 'none';
  skippedRefreshNames: string[];
} {
  const quota = Math.max(1, sourceAssessment.follow_up_assessor_quota ?? 1);
  const strategy: FollowUpSelectionStrategy =
    sourceAssessment.follow_up_selection_strategy || 'priority';
  const scope: FollowUpAssessorScope =
    scopeOverride || sourceAssessment.follow_up_assessor_scope || 'same_store';

  const resolution = resolveFollowUpCandidates(
    db,
    sourceAssessment,
    targetEmployee,
    targetStoreIdOverride,
    scopeOverride
  );
  const tierPos = resolution.winningTierPositionId
    ? db.positions.find((p) => p.id === resolution.winningTierPositionId)
    : undefined;
  const tierLabel = tierPos
    ? tierPos.code?.trim() || tierPos.name
    : 'Sesuai cakupan';
  const scopeLabel =
    scope === 'same_store'
      ? 'lokasi sama'
      : scope === 'handling_area'
        ? 'handling / area'
        : 'lintas lokasi';
  const skippedRefreshNames = resolution.skippedRefreshCandidates.map(
    (e) => e.name
  );
  const skipNote =
    skippedRefreshNames.length > 0
      ? ` (Melewati status Refresh: ${skippedRefreshNames.slice(0, 3).join(', ')}${
          skippedRefreshNames.length > 3
            ? ` +${skippedRefreshNames.length - 3}`
            : ''
        })`
      : '';

  if (resolution.candidates.length === 0) {
    return {
      selectedAssessors: [],
      assignmentNote: `Perlu penetapan manual: tidak ditemukan penilai aktif non-Refresh (${scopeLabel}) yang sesuai prioritas jabatan.${skipNote}`,
      needsManualAssignment: true,
      candidatePool: resolution.allEligibleCandidates,
      winningLayer: 'none',
      skippedRefreshNames,
    };
  }

  if (strategy === 'manual' && resolution.candidates.length > quota) {
    return {
      selectedAssessors: [],
      assignmentNote: `Perlu penetapan manual: ditemukan ${resolution.candidates.length} kandidat (${tierLabel}, ${scopeLabel}). Pilih tepat ${quota} pengoreksi.${skipNote}`,
      needsManualAssignment: true,
      candidatePool: resolution.candidates,
      winningLayer: resolution.winningLayer,
      skippedRefreshNames,
    };
  }

  let pool = [...resolution.candidates];
  if (strategy === 'random') {
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
  } else {
    pool.sort((a, b) => a.name.localeCompare(b.name));
  }

  const picked = pool.slice(0, quota);
  const layerSuffix =
    resolution.winningLayer === 'parallel' ? ' · Peran Paralel' : '';
  const priorityNote =
    resolution.winningTierIndex >= 0
      ? `Prioritas #${resolution.winningTierIndex + 1} (${tierLabel}${layerSuffix})`
      : tierLabel;
  const stratNote =
    strategy === 'random'
      ? 'acak'
      : strategy === 'manual'
        ? 'tunggal otomatis'
        : 'prioritas';

  return {
    selectedAssessors: picked,
    assignmentNote: `Dipilih otomatis (${stratNote}): ${picked
      .map((e) => {
        const badge =
          resolution.winningLayer === 'parallel'
            ? getEmployeeParallelBadgeLabel(e, db.positions)
            : null;
        return badge ? `${e.name} [${badge}]` : e.name;
      })
      .join(', ')} · ${priorityNote}, ${scopeLabel}.${skipNote}`,
    needsManualAssignment: false,
    candidatePool: resolution.candidates,
    winningLayer: resolution.winningLayer,
    skippedRefreshNames,
  };
}

export function formatFollowUpRulePreview(
  config: Pick<
    Assessment,
    | 'follow_up_assessment_id'
    | 'follow_up_label'
    | 'follow_up_assessor_position_ids'
    | 'follow_up_assessor_scope'
    | 'follow_up_assessor_quota'
    | 'follow_up_selection_strategy'
    | 'follow_up_due_days'
  >,
  targetAssessment: Assessment | undefined,
  positions: Position[]
): string {
  if (!config.follow_up_assessment_id || !targetAssessment) return '';
  const quota = Math.max(1, config.follow_up_assessor_quota ?? 1);
  const scopeLabel =
    config.follow_up_assessor_scope === 'handling_area'
      ? 'penanganan/area target'
      : config.follow_up_assessor_scope === 'all_locations'
        ? 'lintas semua lokasi'
        : 'penempatan sama dengan target';
  const posIds = (config.follow_up_assessor_position_ids || []).filter(Boolean);
  const posLabels = posIds
    .map((id) => {
      const p = positions.find((x) => x.id === id);
      return p ? p.code?.trim() || p.name : id;
    })
    .filter(Boolean);

  const priorityText =
    posLabels.length === 0
      ? 'dari kandidat aktif mana pun yang memenuhi cakupan'
      : posLabels.length === 1
        ? `jabatan ${posLabels[0]}`
        : `utamakan ${posLabels[0]}; jika kosong, turun ke ${posLabels
            .slice(1)
            .join(' → ')}`;

  const strategyText =
    config.follow_up_selection_strategy === 'manual'
      ? ' (tahan untuk pilih manual jika kandidat lebih dari kuota)'
      : config.follow_up_selection_strategy === 'random'
        ? ' (dipilih acak jika lebih dari kuota)'
        : '';

  const days = Math.max(1, config.follow_up_due_days ?? 7);
  const relLabel = config.follow_up_label?.trim()
    ? ` "${config.follow_up_label.trim()}"`
    : '';

  return `Saat selesai disubmit, sistem otomatis membuat jadwal "${targetAssessment.name}"${relLabel} untuk ${quota} pengoreksi dari ${scopeLabel} — ${priorityText}${strategyText}, tenggat +${days} hari.`;
}

export interface BuildFollowUpResult {
  createdSchedule: ScheduledAssessment | null;
  createdAssignments: AssessmentAssignment[];
  needsManualAssignment: boolean;
  assignedNames: string[];
  targetAssessmentName?: string;
}

/**
 * Pure & idempotent trigger invoked after an assignment is marked completed.
 * Only fires once all assignments for `parentSchedule.id` are completed.
 */
export function buildFollowUpScheduleOnComplete(
  stateAfterSubmit: AppDatabaseState,
  completedAssignment: AssessmentAssignment,
  createdByNip: string
): BuildFollowUpResult {
  const empty: BuildFollowUpResult = {
    createdSchedule: null,
    createdAssignments: [],
    needsManualAssignment: false,
    assignedNames: [],
  };

  const parentSchedule = stateAfterSubmit.scheduled_assessments.find(
    (s) => s.id === completedAssignment.scheduled_assessment_id
  );
  if (!parentSchedule) return empty;

  const sourceAssessment = stateAfterSubmit.assessments.find(
    (a) => a.id === parentSchedule.assessment_id
  );
  if (!sourceAssessment) return empty;

  const effectiveTargetAssessmentId =
    parentSchedule.follow_up_assessment_id_override ||
    sourceAssessment.follow_up_assessment_id;
  if (!effectiveTargetAssessmentId) return empty;

  const currentStep = Math.max(1, parentSchedule.follow_up_step ?? 1);
  if (currentStep >= MAX_CHAIN_DEPTH) return empty;

  const targetAssessment = stateAfterSubmit.assessments.find(
    (a) => a.id === effectiveTargetAssessmentId
  );
  if (!targetAssessment || !targetAssessment.is_active) return empty;

  const isMultiTargetParent = !parentSchedule.target_employee_nip;
  const targetNip = isMultiTargetParent
    ? completedAssignment.target_employee_nip
    : parentSchedule.target_employee_nip || completedAssignment.target_employee_nip;

  // Idempotency guard per (parent schedule, target employee, target assessment)
  const alreadyExists = stateAfterSubmit.scheduled_assessments.some(
    (s) =>
      s.parent_scheduled_assessment_id === parentSchedule.id &&
      s.assessment_id === targetAssessment.id &&
      (!s.target_employee_nip || s.target_employee_nip === targetNip)
  );
  if (alreadyExists) return empty;

  // For multi-target schedules (e.g. bulk Self Asesment), trigger per target as soon as that target finishes.
  // For single-target schedules, wait until all sibling assignments for that schedule are completed.
  const siblingAsgs = stateAfterSubmit.assessment_assignments.filter(
    (a) =>
      a.scheduled_assessment_id === parentSchedule.id &&
      (!isMultiTargetParent || a.target_employee_nip === targetNip)
  );
  if (
    siblingAsgs.length === 0 ||
    siblingAsgs.some((a) => a.status !== 'completed')
  ) {
    return empty;
  }

  const targetEmployee = stateAfterSubmit.employees.find(
    (e) => e.nip === targetNip
  );
  if (!targetEmployee) return empty;

  const targetStoreId =
    completedAssignment.target_store_id_snapshot ||
    parentSchedule.target_store_id ||
    getEmployeeEffectiveAssessmentStoreId(targetEmployee) ||
    '';

  const manualOverrideNips = (
    parentSchedule.follow_up_assessor_overrides?.[targetNip] || []
  ).filter(Boolean);
  const manualOverrideEmployees = manualOverrideNips
    .map((nip) => stateAfterSubmit.employees.find((e) => e.nip === nip))
    .filter((e): e is Employee => Boolean(e && e.is_active && e.nip !== targetNip));

  const scopeOverride = parentSchedule.follow_up_assessor_scope_override;

  const pick =
    manualOverrideEmployees.length > 0
      ? {
          selectedAssessors: manualOverrideEmployees,
          assignmentNote: `Ditetapkan spesifik saat pembuatan jadwal: ${manualOverrideEmployees
            .map((e) => {
              const parBadge = getEmployeeParallelBadgeLabel(
                e,
                stateAfterSubmit.positions
              );
              const refTag = isEmployeeRefresh(e) ? ' · Status Refresh' : '';
              return parBadge
                ? `${e.name} [${parBadge}${refTag}]`
                : refTag
                  ? `${e.name} [Status Refresh]`
                  : e.name;
            })
            .join(', ')}.`,
          needsManualAssignment: false,
          candidatePool: manualOverrideEmployees,
          winningLayer: 'fallback' as const,
          skippedRefreshNames: [] as string[],
        }
      : pickFollowUpAssessors(
          stateAfterSubmit,
          sourceAssessment,
          targetEmployee,
          targetStoreId,
          scopeOverride
        );

  const nowIso = new Date().toISOString();
  const dueDays = Math.max(1, sourceAssessment.follow_up_due_days ?? 7);
  const newScheduleId = generateUuid();
  const rootId = parentSchedule.root_scheduled_assessment_id || parentSchedule.id;
  const followUpLabel =
    sourceAssessment.follow_up_label?.trim() ||
    parentSchedule.follow_up_stage_label_override?.trim() ||
    undefined;
  const resolvedChildStageLabel =
    parentSchedule.follow_up_stage_label_override?.trim() ||
    targetAssessment.stage_options?.[0] ||
    parentSchedule.stage_label;

  const createdSchedule: ScheduledAssessment = {
    id: newScheduleId,
    assessment_id: targetAssessment.id,
    period_label: parentSchedule.period_label,
    period_type: parentSchedule.period_type,
    year: parentSchedule.year,
    quarter: parentSchedule.quarter,
    semester: parentSchedule.semester,
    month: parentSchedule.month,
    scheduling_mode: targetAssessment.scheduling_mode,
    target_employee_nip: targetEmployee.nip,
    assessor_nips: pick.selectedAssessors.map((e) => e.nip),
    target_employment_status:
      completedAssignment.target_employment_status_snapshot ||
      targetEmployee.employment_status,
    target_store_id: targetStoreId || undefined,
    target_position_id:
      completedAssignment.target_position_id_snapshot ||
      parentSchedule.target_position_id ||
      targetEmployee.position_id,
    include_presence: false,
    start_date: nowIso.slice(0, 10),
    end_date: addDaysIso(nowIso, dueDays),
    detail: followUpLabel
      ? `Tindak lanjut (${followUpLabel}) dari ${sourceAssessment.name}`
      : `Tindak lanjut otomatis dari ${sourceAssessment.name}`,
    stage_label: resolvedChildStageLabel,
    parent_scheduled_assessment_id: parentSchedule.id,
    root_scheduled_assessment_id: rootId,
    parent_assignment_id: completedAssignment.id,
    follow_up_step: currentStep + 1,
    follow_up_label: followUpLabel,
    follow_up_assignment_note: pick.assignmentNote,
    created_by_nip: createdByNip || 'MASTER',
    created_at: nowIso,
  };

  const targetPosId =
    createdSchedule.target_position_id || targetEmployee.position_id;

  const createdAssignments: AssessmentAssignment[] = pick.selectedAssessors.map(
    (assessor) => ({
      id: generateUuid(),
      scheduled_assessment_id: newScheduleId,
      assessment_id: targetAssessment.id,
      target_employee_nip: targetEmployee.nip,
      assessor_nip: assessor.nip,
      assigned_question_ids: resolveAssignedQuestions(
        targetAssessment,
        targetPosId,
        stateAfterSubmit.questions
      ),
      status: 'pending',
      answers: [],
      target_position_id_snapshot: targetPosId,
      target_store_id_snapshot: targetStoreId || undefined,
      target_employment_status_snapshot:
        createdSchedule.target_employment_status ||
        targetEmployee.employment_status,
      assessor_position_id_snapshot: assessor.position_id,
      assessor_employment_status_snapshot: assessor.employment_status,
      assessor_source_category: getAssessorSourceCategory(
        assessor,
        targetPosId
      ),
    })
  );

  return {
    createdSchedule,
    createdAssignments,
    needsManualAssignment: pick.needsManualAssignment,
    assignedNames: pick.selectedAssessors.map((e) => e.name),
    targetAssessmentName: targetAssessment.name,
  };
}

/**
 * Retrieve all linked schedules belonging to the same follow-up chain, sorted by step.
 * When `targetEmployeeNip` is provided, multi-target sibling children of other employees are excluded.
 */
export function getLinkedScheduleChain(
  db: AppDatabaseState,
  scheduleId: string,
  targetEmployeeNip?: string
): ScheduledAssessment[] {
  const start = db.scheduled_assessments.find((s) => s.id === scheduleId);
  if (!start) return [];

  const rootId = start.root_scheduled_assessment_id || start.id;
  const filterNip = targetEmployeeNip || start.target_employee_nip || undefined;
  const collected = new Map<string, ScheduledAssessment>();

  for (const s of db.scheduled_assessments) {
    const belongs =
      s.id === rootId ||
      s.root_scheduled_assessment_id === rootId ||
      s.parent_scheduled_assessment_id === scheduleId ||
      s.id === start.parent_scheduled_assessment_id;
    if (!belongs) continue;
    if (
      filterNip &&
      s.target_employee_nip &&
      s.target_employee_nip !== filterNip &&
      s.id !== start.id
    ) {
      continue;
    }
    collected.set(s.id, s);
  }

  return Array.from(collected.values()).sort((a, b) => {
    const stepDiff = (a.follow_up_step ?? 1) - (b.follow_up_step ?? 1);
    if (stepDiff !== 0) return stepDiff;
    return a.created_at.localeCompare(b.created_at);
  });
}

export function getParentReferenceForSchedule(
  db: AppDatabaseState,
  schedule: ScheduledAssessment | undefined
): {
  parentSchedule: ScheduledAssessment;
  parentAssessment: Assessment;
  parentAssignments: AssessmentAssignment[];
  shouldShowAnswers: boolean;
} | null {
  if (!schedule?.parent_scheduled_assessment_id) return null;
  const parentSchedule = db.scheduled_assessments.find(
    (s) => s.id === schedule.parent_scheduled_assessment_id
  );
  if (!parentSchedule) return null;
  const parentAssessment = db.assessments.find(
    (a) => a.id === parentSchedule.assessment_id
  );
  if (!parentAssessment) return null;
  const parentAssignments = db.assessment_assignments.filter(
    (a) =>
      a.scheduled_assessment_id === parentSchedule.id && a.status === 'completed'
  );
  return {
    parentSchedule,
    parentAssessment,
    parentAssignments,
    shouldShowAnswers: parentAssessment.follow_up_show_parent_answers !== false,
  };
}

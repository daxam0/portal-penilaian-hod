import type {
  AppDatabaseState,
  Assessment,
  AssessmentAssignment,
  Employee,
  GroupAdhocTriggerRule,
  GroupAssessment,
  GroupAssessmentComponent,
  SchedulePeriodType,
  ScheduledAssessment,
} from '../types';
import { formatPositionLabel, formatStoreLabel, hasActiveParallelRole } from './formatters';
import { doesScheduleMatchQuarter } from './periodHelpers';
import {
  computeStandaloneRecap,
  createAssessorBalanceState,
  getEmployeeEffectiveAssessmentStoreId,
  getVisibleStoreIdsForUser,
  isEmployeeAssessable,
  isEmployeeSelfAssessable,
  pickRandomAssessors,
  resolveAssignedQuestions,
} from './scoringEngine';
import { newUuid } from './uuid';

export interface AdhocComponentPreview {
  component: GroupAssessmentComponent;
  assessmentGroupName: string;
  instrument: Assessment | null;
  schedulingMode: 'Penilai Random sesuai Komposisi' | 'Self Asesment' | null;
  assignedQuestionIds: string[];
  assessors: Employee[];
  blockerReason?: string;
}

export interface AdhocQueueItem {
  key: string; // `${gaId}|${empNip}|${periodLabel}|${ruleId}`
  groupAssessment: GroupAssessment;
  employee: Employee;
  effectivePositionId: string;
  effectivePositionLabel: string;
  effectiveStoreId: string;
  storeName: string;
  periodLabel: string;
  year: number;
  quarter: 1 | 2 | 3 | 4;
  triggerCount: number;
  triggerSourceNames: string[];
  triggerPeriodScore: number;
  matchedRule: GroupAdhocTriggerRule;
  defaultDueDays: number;
  coveredComponentCount: number;
  totalComponentCount: number;
  targets: AdhocComponentPreview[];
  readyTargetsCount: number;
  hasBlockers: boolean;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const base = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(base.getTime())) return getTodayIsoDate();
  base.setDate(base.getDate() + Math.max(0, Math.round(days)));
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildAdhocDismissKey(
  gaId: string,
  empNip: string,
  periodLabel: string,
  ruleId: string
): string {
  return `${gaId}|${empNip}|${periodLabel}|${ruleId}`;
}

function matchesQuarter(
  rowPeriodLabel: string,
  rowYear: number,
  rowQuarter: number | undefined,
  rowMonth: number | undefined,
  targetPeriodLabel: string,
  targetYear: number,
  targetQuarter: 1 | 2 | 3 | 4,
  rowSemester?: number,
  rowPeriodType?: SchedulePeriodType
): boolean {
  return doesScheduleMatchQuarter(
    {
      periodLabel: rowPeriodLabel,
      periodType: rowPeriodType,
      year: rowYear,
      quarter: rowQuarter,
      month: rowMonth,
      semester: rowSemester,
    },
    targetPeriodLabel,
    targetYear,
    targetQuarter
  );
}

function pickDefaultInstrumentForGroup(
  db: AppDatabaseState,
  assessmentGroupId: string,
  positionId: string
): Assessment | null {
  const active = db.assessments.filter(
    (a) => a.is_active && a.assessment_group_id === assessmentGroupId
  );
  if (active.length === 0) return null;

  const matchingPos = active.find((a) =>
    a.question_blocks.some((b) => {
      const ids = b.position_ids?.length
        ? b.position_ids
        : b.position_id
          ? [b.position_id]
          : [];
      return ids.includes(positionId);
    })
  );
  return matchingPos || active[0];
}

function resolvePreviewForComponent(
  db: AppDatabaseState,
  comp: GroupAssessmentComponent,
  emp: Employee,
  effectivePositionId: string,
  effectiveStoreId: string,
  balanceState: ReturnType<typeof createAssessorBalanceState>
): AdhocComponentPreview {
  const agName =
    db.assessment_groups.find((g) => g.id === comp.assessment_group_id)?.name ||
    comp.assessment_group_id;

  const instrument = pickDefaultInstrumentForGroup(
    db,
    comp.assessment_group_id,
    effectivePositionId
  );

  if (!instrument) {
    return {
      component: comp,
      assessmentGroupName: agName,
      instrument: null,
      schedulingMode: null,
      assignedQuestionIds: [],
      assessors: [],
      blockerReason: 'Belum ada instrumen aktif di kelompok penilaian ini.',
    };
  }

  if (
    instrument.scheduling_mode !== 'Penilai Random sesuai Komposisi' &&
    instrument.scheduling_mode !== 'Self Asesment'
  ) {
    return {
      component: comp,
      assessmentGroupName: agName,
      instrument,
      schedulingMode: null,
      assignedQuestionIds: [],
      assessors: [],
      blockerReason: `Instrumen "${instrument.name}" memakai mode ${instrument.scheduling_mode}. Gunakan mode Penilai Random sesuai Komposisi atau Self Asesment agar bisa diterbitkan otomatis.`,
    };
  }

  if (!isEmployeeAssessable(emp)) {
    return {
      component: comp,
      assessmentGroupName: agName,
      instrument,
      schedulingMode: instrument.scheduling_mode,
      assignedQuestionIds: [],
      assessors: [],
      blockerReason: 'Karyawan tidak aktif atau izin Bisa Dinilai sedang non-aktif.',
    };
  }

  const assignedQuestionIds = resolveAssignedQuestions(
    instrument,
    effectivePositionId,
    db.questions
  );

  if (assignedQuestionIds.length === 0) {
    return {
      component: comp,
      assessmentGroupName: agName,
      instrument,
      schedulingMode: instrument.scheduling_mode,
      assignedQuestionIds: [],
      assessors: [],
      blockerReason: `Belum ada pertanyaan siap pakai untuk jabatan ini pada "${instrument.name}".`,
    };
  }

  let assessors: Employee[] = [];
  if (instrument.scheduling_mode === 'Self Asesment') {
    if (isEmployeeSelfAssessable(emp)) {
      assessors = [emp];
    } else {
      return {
        component: comp,
        assessmentGroupName: agName,
        instrument,
        schedulingMode: 'Self Asesment',
        assignedQuestionIds,
        assessors: [],
        blockerReason: 'Karyawan belum mengaktifkan izin Bisa Menilai untuk Self Asesment.',
      };
    }
  } else {
    assessors = pickRandomAssessors(
      emp,
      {
        target_store_id: effectiveStoreId,
        target_position_id: effectivePositionId,
      },
      instrument,
      db,
      effectivePositionId,
      undefined,
      balanceState
    );
    if (assessors.length === 0) {
      return {
        component: comp,
        assessmentGroupName: agName,
        instrument,
        schedulingMode: 'Penilai Random sesuai Komposisi',
        assignedQuestionIds,
        assessors: [],
        blockerReason: `Belum ada penilai aktif yang memenuhi komposisi aturan "${instrument.name}".`,
      };
    }
  }

  return {
    component: comp,
    assessmentGroupName: agName,
    instrument,
    schedulingMode: instrument.scheduling_mode,
    assignedQuestionIds,
    assessors,
  };
}

/**
 * Computes the live Admin confirmation queue for Ad-Hoc assessments triggered by
 * tiered Trigger rules inside Group Assessments.
 *
 * Guarantees:
 * - If ALL components of the Group Assessment are already covered (scored or scheduled)
 *   in the triggered quarter, NO Ad-Hoc item is emitted.
 * - Dismissed items (saved inside `grup_asesments.trigger_rules.dismissed_adhoc_keys`)
 *   do not re-appear.
 */
export function computeAdhocTriggerQueue(
  db: AppDatabaseState,
  currentUser: Employee
): AdhocQueueItem[] {
  if (currentUser.role === 'User') return [];

  const visibleStoreIds = getVisibleStoreIdsForUser(currentUser, db);
  const allStandalone = computeStandaloneRecap(db, currentUser);
  const assessmentById = new Map(db.assessments.map((a) => [a.id, a]));
  const scheduleById = new Map(db.scheduled_assessments.map((s) => [s.id, s]));

  // Pre-index existing scheduled assignments by target employee NIP for O(1) coverage lookup
  const assignmentsByTargetNip = new Map<string, AssessmentAssignment[]>();
  for (const asg of db.assessment_assignments) {
    if (!assignmentsByTargetNip.has(asg.target_employee_nip)) {
      assignmentsByTargetNip.set(asg.target_employee_nip, []);
    }
    assignmentsByTargetNip.get(asg.target_employee_nip)!.push(asg);
  }

  const queue: AdhocQueueItem[] = [];

  for (const ga of db.group_assessments) {
    if (!ga.is_active) continue;
    const triggerComponents = ga.components.filter((c) => c.is_trigger);
    const rules = (ga.adhoc_rules || []).filter((r) => r.trigger_count >= 1);
    if (triggerComponents.length === 0 || rules.length === 0) continue;

    const sortedRulesDesc = [...rules].sort(
      (a, b) => b.trigger_count - a.trigger_count
    );
    const dismissedKeys = new Set(
      (ga.dismissed_adhoc_keys || []).map((d) => d.key)
    );

    const targetEmployees = db.employees.filter((emp) => {
      if (!emp.is_active) return false;
      const matchesOfficial = ga.position_ids.includes(emp.position_id);
      const matchesParallel =
        hasActiveParallelRole(emp) &&
        ga.position_ids.includes(emp.parallel_position_id || '');
      const hasScopedScores = allStandalone.some(
        (s) =>
          s.employee.nip === emp.nip &&
          ga.position_ids.includes(s.effectivePositionId)
      );
      if (!matchesOfficial && !matchesParallel && !hasScopedScores) return false;
      if (visibleStoreIds && !visibleStoreIds.includes(emp.store_id)) return false;
      return true;
    });

    const quarters: { label: string; year: number; quarter: 1 | 2 | 3 | 4 }[] = [
      { label: `TW1 ${ga.start_year}`, year: ga.start_year, quarter: 1 },
      { label: `TW2 ${ga.start_year}`, year: ga.start_year, quarter: 2 },
      { label: `TW3 ${ga.start_year}`, year: ga.start_year, quarter: 3 },
      { label: `TW4 ${ga.start_year}`, year: ga.start_year, quarter: 4 },
      ...(ga.max_reset_years >= 2
        ? [
            { label: `TW1 ${ga.start_year + 1}`, year: ga.start_year + 1, quarter: 1 as const },
            { label: `TW2 ${ga.start_year + 1}`, year: ga.start_year + 1, quarter: 2 as const },
            { label: `TW3 ${ga.start_year + 1}`, year: ga.start_year + 1, quarter: 3 as const },
            { label: `TW4 ${ga.start_year + 1}`, year: ga.start_year + 1, quarter: 4 as const },
          ]
        : []),
    ];

    for (const emp of targetEmployees) {
      const empScores = allStandalone.filter(
        (s) =>
          s.employee.nip === emp.nip &&
          (ga.position_ids.length === 0 || ga.position_ids.includes(s.effectivePositionId))
      );
      const empAssignments = assignmentsByTargetNip.get(emp.nip) || [];

      const matchedPosId = ga.position_ids.includes(emp.position_id)
        ? emp.position_id
        : hasActiveParallelRole(emp) &&
            ga.position_ids.includes(emp.parallel_position_id || '')
          ? emp.parallel_position_id!
          : empScores[0]?.effectivePositionId || emp.position_id;

      const effectiveStoreId = getEmployeeEffectiveAssessmentStoreId(emp);
      const store = db.stores.find((s) => s.id === effectiveStoreId);
      const pos = db.positions.find((p) => p.id === matchedPosId);

      let cumulativeTriggers = 0;

      for (const q of quarters) {
        // 1. Evaluate trigger components in this quarter
        const triggerCompScores: { agName: string; avgScore: number }[] = [];
        for (const tc of triggerComponents) {
          const matchingRows = empScores.filter(
            (r) =>
              r.assessmentGroupId === tc.assessment_group_id &&
              matchesQuarter(
                r.periodLabel,
                r.year,
                r.quarter,
                r.month,
                q.label,
                q.year,
                q.quarter,
                r.semester,
                r.periodType
              )
          );
          if (matchingRows.length > 0) {
            const avg =
              matchingRows.reduce((sum, r) => sum + r.finalScore, 0) /
              matchingRows.length;
            const agName =
              db.assessment_groups.find((g) => g.id === tc.assessment_group_id)
                ?.name || tc.assessment_group_id;
            triggerCompScores.push({ agName, avgScore: avg });
          }
        }

        if (triggerCompScores.length === 0) continue;

        const periodTriggerScore = Number(
          (
            triggerCompScores.reduce((sum, c) => sum + c.avgScore, 0) /
            triggerCompScores.length
          ).toFixed(2)
        );
        const matchedMatrix = ga.eligibility_matrix.find(
          (m) =>
            periodTriggerScore >= m.min_score && periodTriggerScore <= m.max_score
        );
        const isTriggerHit = matchedMatrix
          ? matchedMatrix.triggers_sanction
          : periodTriggerScore < 70;

        if (!isTriggerHit) continue;
        cumulativeTriggers += 1;

        // 2. Match highest applicable tiered rule
        const matchedRule = sortedRulesDesc.find(
          (r) => cumulativeTriggers >= r.trigger_count
        );
        if (!matchedRule || matchedRule.action_mode === 'note_only') continue;

        // 3. Check if already dismissed
        const key = buildAdhocDismissKey(ga.id, emp.nip, q.label, matchedRule.id);
        if (dismissedKeys.has(key)) continue;

        // 4. Determine coverage of EVERY component in this Group Assessment for this quarter
        const coveredComponentIds = new Set<string>();
        for (const comp of ga.components) {
          const hasScore = empScores.some(
            (r) =>
              r.assessmentGroupId === comp.assessment_group_id &&
              matchesQuarter(
                r.periodLabel,
                r.year,
                r.quarter,
                r.month,
                q.label,
                q.year,
                q.quarter,
                r.semester,
                r.periodType
              )
          );
          if (hasScore) {
            coveredComponentIds.add(comp.id);
            continue;
          }

          const hasSchedule = empAssignments.some((asg) => {
            const sch = scheduleById.get(asg.scheduled_assessment_id);
            if (!sch) return false;
            const asm = assessmentById.get(asg.assessment_id);
            if (!asm || asm.assessment_group_id !== comp.assessment_group_id) {
              return false;
            }
            return matchesQuarter(
              sch.period_label,
              sch.year,
              sch.quarter,
              sch.month,
              q.label,
              q.year,
              q.quarter,
              sch.semester,
              sch.period_type
            );
          });
          if (hasSchedule) {
            coveredComponentIds.add(comp.id);
          }
        }

        // CRITICAL USER RULE: If ALL components in the quarter are already complete, Ad-Hoc is NOT needed.
        const allMissingComponents = ga.components.filter(
          (c) => !coveredComponentIds.has(c.id)
        );
        if (allMissingComponents.length === 0) continue;

        const targetComponents =
          matchedRule.action_mode === 'selected_components'
            ? allMissingComponents.filter((c) =>
                matchedRule.target_component_ids.includes(c.id)
              )
            : allMissingComponents;

        if (targetComponents.length === 0) continue;

        const balanceState = createAssessorBalanceState();
        const targets = targetComponents.map((comp) =>
          resolvePreviewForComponent(
            db,
            comp,
            emp,
            matchedPosId,
            effectiveStoreId,
            balanceState
          )
        );

        const readyTargetsCount = targets.filter((t) => !t.blockerReason).length;

        queue.push({
          key,
          groupAssessment: ga,
          employee: emp,
          effectivePositionId: matchedPosId,
          effectivePositionLabel: pos ? formatPositionLabel(pos) : matchedPosId,
          effectiveStoreId,
          storeName: store ? formatStoreLabel(store) : effectiveStoreId,
          periodLabel: q.label,
          year: q.year,
          quarter: q.quarter,
          triggerCount: cumulativeTriggers,
          triggerSourceNames: triggerCompScores.map((c) => c.agName),
          triggerPeriodScore: periodTriggerScore,
          matchedRule,
          defaultDueDays: matchedRule.default_due_days || 14,
          coveredComponentCount: coveredComponentIds.size,
          totalComponentCount: ga.components.length,
          targets,
          readyTargetsCount,
          hasBlockers: targets.some((t) => Boolean(t.blockerReason)),
        });
      }
    }
  }

  return queue;
}

export function buildAdhocSchedulesAndAssignments(
  items: AdhocQueueItem[],
  startDate: string,
  endDate: string,
  currentUser: Employee
): {
  newSchedules: ScheduledAssessment[];
  newAssignments: AssessmentAssignment[];
  publishedComponents: number;
  skippedComponents: number;
} {
  const newSchedules: ScheduledAssessment[] = [];
  const newAssignments: AssessmentAssignment[] = [];
  let publishedComponents = 0;
  let skippedComponents = 0;
  const nowIso = new Date().toISOString();

  for (const item of items) {
    for (const target of item.targets) {
      if (
        target.blockerReason ||
        !target.instrument ||
        !target.schedulingMode ||
        target.assessors.length === 0 ||
        target.assignedQuestionIds.length === 0
      ) {
        skippedComponents += 1;
        continue;
      }

      const scheduleId = newUuid();
      const triggerNames = item.triggerSourceNames.join(', ');
      const schedule: ScheduledAssessment = {
        id: scheduleId,
        assessment_id: target.instrument.id,
        period_label: item.periodLabel,
        year: item.year,
        quarter: item.quarter,
        month: undefined,
        scheduling_mode: target.schedulingMode,
        target_employee_nip: item.employee.nip,
        target_employment_status: item.employee.employment_status,
        target_store_id: item.effectiveStoreId,
        target_position_id: item.effectivePositionId,
        include_presence: false,
        start_date: startDate,
        end_date: endDate,
        detail: `Ad-Hoc · Pemicu ${triggerNames} (${item.triggerCount}x di bawah standar · ${item.matchedRule.label}) · ${item.periodLabel}`,
        stage_label: 'Ad-Hoc',
        created_by_nip: currentUser.nip,
        created_at: nowIso,
      };
      newSchedules.push(schedule);

      for (const assessor of target.assessors) {
        newAssignments.push({
          id: newUuid(),
          scheduled_assessment_id: scheduleId,
          assessment_id: target.instrument.id,
          target_employee_nip: item.employee.nip,
          assessor_nip: assessor.nip,
          assigned_question_ids: target.assignedQuestionIds,
          status: 'pending',
          answers: [],
          target_position_id_snapshot: item.effectivePositionId,
          target_store_id_snapshot: item.effectiveStoreId,
          target_employment_status_snapshot: item.employee.employment_status,
          assessor_position_id_snapshot: assessor.position_id,
          assessor_employment_status_snapshot: assessor.employment_status,
        });
      }
      publishedComponents += 1;
    }
  }

  return { newSchedules, newAssignments, publishedComponents, skippedComponents };
}

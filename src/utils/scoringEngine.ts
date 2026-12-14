import type {
  AppDatabaseState,
  AssessmentAssignment,
  AssessmentStandard,
  CycleYearOutput,
  Employee,
  GroupAssessment,
  PresenceRubric,
  PresenceScoreScale,
  Question,
  SanctionType,
  ScheduledAssessment,
} from '../types';
import {
  formatAreaLabel,
  formatPositionLabel,
  formatStoreLabel,
  hasActiveParallelRole,
} from './formatters';

export interface EmployeeRolePair {
  status: string;
  position_id: string;
  isParallel: boolean;
}

/**
 * Returns active (status, position_id) identity pairs for an employee:
 * 1) Official primary track
 * 2) Active parallel track (Magang / PLT) if status is Karyawan
 */
export function getEmployeeActiveRolePairs(emp: Employee): EmployeeRolePair[] {
  const pairs: EmployeeRolePair[] = [
    {
      status: emp.employment_status || '',
      position_id: emp.position_id || '',
      isParallel: false,
    },
  ];
  if (hasActiveParallelRole(emp)) {
    pairs.push({
      status: emp.parallel_role_type || '',
      position_id: emp.parallel_position_id || '',
      isParallel: true,
    });
  }
  return pairs;
}

/**
 * Check whether any active role pair of an employee matches a status and/or position filter
 * without cross-contaminating official status with parallel position.
 */
export function matchEmployeeRolePair(
  emp: Employee,
  statusFilter?: string,
  positionFilter?: string
): EmployeeRolePair | undefined {
  const cleanStatus = (statusFilter || '').trim().toLowerCase();
  const cleanPos = (positionFilter || '').trim();
  return getEmployeeActiveRolePairs(emp).find((pair) => {
    const statusOk =
      !cleanStatus ||
      cleanStatus === 'all' ||
      pair.status.trim().toLowerCase() === cleanStatus;
    const posOk =
      !cleanPos || cleanPos === 'ALL' || pair.position_id === cleanPos;
    return statusOk && posOk;
  });
}

export interface StandaloneScoreRow {
  employee: Employee;
  storeName: string;
  areaName: string;
  positionName: string;
  assessmentId: string;
  assessmentName: string;
  assessmentGroupId: string;
  assessmentGroupName: string;
  scheduleId: string;
  stageLabel?: string;
  effectivePositionId: string;
  effectiveEmploymentStatus: string;
  periodLabel: string;
  year: number;
  quarter?: number;
  month?: number;
  questionnaireScore: number; // 0-100 normalized
  presenceScore: number | null; // 0-100 if included
  finalScore: number; // 0-100
  isPassing: boolean;
  standardLabel: string;
  assessorCount: number;
  completedCount: number;
  pendingEssayCount: number;
  assessors: { nip: string; name: string; score: number | null }[];
  isShared: boolean;
  rank: number;
}

export interface GroupPeriodCell {
  periodLabel: string;
  score: number | null;
  isEligible: boolean | null;
  triggeredSanction: boolean;
  usedComponents: string[];
  redistributedWeightNote?: string;
}

export interface GroupAssessmentMatrixRow {
  employee: Employee;
  storeName: string;
  areaName: string;
  effectivePositionId: string;
  positionName: string;
  groupAssessment: GroupAssessment;
  periodCells: Record<string, GroupPeriodCell>;
  year1Average: number | null;
  year2Average: number | null;
  cycleFinalScore: number | null;
  triggerCount: number;
  activeSanction: SanctionType | null;
  recoveryStatus: string;
  recommendation: CycleYearOutput | 'Pertahankan / Promosi';
  monthlyLogsSummary: string;
}

/**
 * Normalize a raw score on any question scale (1-4, 1-5, PG max) to 0-100.
 */
export function normalizeQuestionScore(
  question: Question,
  rawNumericScore: number,
  answerOptions: AppDatabaseState['answer_options']
): number {
  if (question.type === 'Essay') {
    // Manual essay scores are entered directly on a 0-100 scale
    return Math.max(0, Math.min(100, rawNumericScore));
  }
  if (question.answer_source === 'custom') {
    const customOpts = question.custom_options || [];
    const maxCustomScore =
      question.custom_scoring_mode === 'key'
        ? Number(question.custom_correct_score ?? 100)
        : customOpts.length > 0
          ? Math.max(...customOpts.map((o) => Number(o.score || 0)), 0)
          : 0;
    if (maxCustomScore <= 0) return 0;
    return Math.max(0, Math.min(100, (rawNumericScore / maxCustomScore) * 100));
  }
  const opts = answerOptions.filter((o) => question.answer_option_ids.includes(o.id));
  const maxOptionScore =
    opts.length > 0
      ? Math.max(...opts.map((o) => o.score))
      : question.type === 'Kuesioner (5)'
        ? 5
        : 4;
  if (maxOptionScore <= 0) return 0;
  return Math.max(0, Math.min(100, (rawNumericScore / maxOptionScore) * 100));
}

export function getRubricScale(
  rubric: Pick<PresenceRubric, 'score' | 'score_scale'>
): PresenceScoreScale {
  if (rubric.score_scale === '1-4' || rubric.score_scale === '0-100') {
    return rubric.score_scale;
  }
  return rubric.score > 0 && rubric.score <= 4 ? '1-4' : '0-100';
}

export function normalizePresenceScore(
  score: number,
  scale: PresenceScoreScale
): number {
  if (scale === '1-4') {
    const clamped = Math.max(1, Math.min(4, score));
    return Number(((clamped / 4) * 100).toFixed(2));
  }
  return Number(Math.max(0, Math.min(100, score)).toFixed(2));
}

/**
 * Compute normalized 0-100 score for a single completed assignment.
 * Ungraded Essay questions are excluded from the numeric average denominator.
 */
export function scoreAssignment(
  assignment: AssessmentAssignment,
  db: AppDatabaseState
): { score: number | null; pendingEssayCount: number } {
  if (assignment.status !== 'completed' || assignment.answers.length === 0) {
    return { score: null, pendingEssayCount: 0 };
  }

  let total = 0;
  let count = 0;
  let pendingEssayCount = 0;

  for (const ans of assignment.answers) {
    const q = db.questions.find((item) => item.id === ans.question_id);
    if (!q) continue;

    if (q.type === 'Essay') {
      if (ans.is_essay_graded && typeof ans.numeric_score === 'number') {
        total += normalizeQuestionScore(q, ans.numeric_score, db.answer_options);
        count += 1;
      } else {
        pendingEssayCount += 1;
      }
    } else if (typeof ans.numeric_score === 'number') {
      total += normalizeQuestionScore(q, ans.numeric_score, db.answer_options);
      count += 1;
    }
  }

  return {
    score: count > 0 ? Number((total / count).toFixed(2)) : null,
    pendingEssayCount,
  };
}

export function isAllYearsStandard(
  standard: Pick<AssessmentStandard, 'year' | 'is_all_years'>
): boolean {
  return Boolean(
    standard.is_all_years || standard.year === null || standard.year === undefined
  );
}

export function resolveAssessmentStandard(
  standards: AssessmentStandard[],
  assessmentGroupId: string,
  positionId: string,
  scheduleYear: number,
  employee?: Pick<Employee, 'employment_status' | 'internship_type'> | string
): AssessmentStandard | undefined {
  const empCandidates =
    typeof employee === 'string'
      ? [employee.trim().toLowerCase()].filter(Boolean)
      : [
          employee?.employment_status?.trim().toLowerCase() || '',
          employee?.internship_type?.trim().toLowerCase() || '',
        ].filter(Boolean);

  const matchingScope = standards.filter(
    (st) =>
      st.assessment_group_id === assessmentGroupId && st.position_id === positionId
  );

  const isExactEmp = (st: AssessmentStandard) => {
    const stdEmp = (st.employment_status || '').trim().toLowerCase();
    return Boolean(stdEmp && empCandidates.includes(stdEmp));
  };

  const isAllEmp = (st: AssessmentStandard) =>
    !(st.employment_status || '').trim();

  // Prioritas 1: Jenis Karyawan spesifik + Tahun spesifik
  if (empCandidates.length > 0) {
    const p1 = matchingScope.find(
      (st) => isExactEmp(st) && !isAllYearsStandard(st) && st.year === scheduleYear
    );
    if (p1) return p1;
  }

  // Prioritas 2: Semua Jenis Karyawan + Tahun spesifik
  const p2 = matchingScope.find(
    (st) => isAllEmp(st) && !isAllYearsStandard(st) && st.year === scheduleYear
  );
  if (p2) return p2;

  // Prioritas 3: Jenis Karyawan spesifik + Semua Periode Tahun
  if (empCandidates.length > 0) {
    const p3 = matchingScope.find((st) => isExactEmp(st) && isAllYearsStandard(st));
    if (p3) return p3;
  }

  // Prioritas 4 (Fallback umum): Semua Jenis Karyawan + Semua Periode Tahun
  return matchingScope.find((st) => isAllEmp(st) && isAllYearsStandard(st));
}

export function evaluateStandard(
  score: number,
  standard: AssessmentStandard | undefined
): { isPassing: boolean; label: string } {
  if (!standard) {
    return {
      isPassing: score >= 70,
      label: score >= 70 ? 'Memenuhi Standar Umum' : 'Di Bawah Standar Umum',
    };
  }

  if (standard.mode === 'Batas Aman') {
    const threshold = standard.passing_score ?? 75;
    // Support threshold stored as 1-4 scale (e.g. 3.5 -> 87.5) or 0-100 scale
    const normalizedThreshold = threshold <= 5 ? (threshold / 4) * 100 : threshold;
    const isPassing = score >= normalizedThreshold;
    return {
      isPassing,
      label: isPassing
        ? `Lulus (Batas Aman >= ${normalizedThreshold.toFixed(1)})`
        : `Tidak Lulus (< ${normalizedThreshold.toFixed(1)})`,
    };
  }

  const matched = standard.intervals.find(
    (inv) => score >= inv.min_score && score <= inv.max_score
  );
  if (matched) {
    return { isPassing: matched.is_passing, label: matched.label };
  }
  return {
    isPassing: score >= 70,
    label: score >= 70 ? 'Memenuhi Standar' : 'Perlu Pembinaan',
  };
}

export function getVisibleStoreIdsForUser(
  user: Employee,
  db: AppDatabaseState
): string[] | null {
  if (user.role === 'SuperAdmin') return null; // null = all stores
  if (user.role === 'Admin' || user.role === 'SuperUser') {
    const handled = db.employee_handling_stores
      .filter((h) => h.employee_nip === user.nip)
      .map((h) => h.store_id);
    if (handled.length > 0) return handled;
    return [user.store_id];
  }
  return [user.store_id];
}

export function canUserViewAssessorNames(
  user: Pick<Employee, 'role'>,
  assessmentGroupId: string | undefined,
  db: Pick<AppDatabaseState, 'assessor_visibility_configs'>
): boolean {
  if (user.role === 'SuperAdmin') return true;
  if (user.role === 'User' || !assessmentGroupId) return false;
  if (user.role === 'SuperUser') {
    return (
      db.assessor_visibility_configs.superuser_allowed_assessor_group_ids || []
    ).includes(assessmentGroupId);
  }
  if (user.role === 'Admin') {
    return (
      db.assessor_visibility_configs.admin_allowed_assessor_group_ids || []
    ).includes(assessmentGroupId);
  }
  return false;
}

export function computeStandaloneRecap(
  db: AppDatabaseState,
  currentUser: Employee
): StandaloneScoreRow[] {
  const visibleStoreIds = getVisibleStoreIdsForUser(currentUser, db);
  const rows: StandaloneScoreRow[] = [];

  // Group assignments by (scheduled_assessment_id, target_employee_nip)
  const grouped = new Map<string, AssessmentAssignment[]>();
  for (const asg of db.assessment_assignments) {
    const key = `${asg.scheduled_assessment_id}__${asg.target_employee_nip}`;
    const list = grouped.get(key) || [];
    list.push(asg);
    grouped.set(key, list);
  }

  for (const [key, assignments] of grouped.entries()) {
    const [scheduleId, targetNip] = key.split('__');
    const schedule = db.scheduled_assessments.find((s) => s.id === scheduleId);
    const employee = db.employees.find((e) => e.nip === targetNip);
    if (!schedule || !employee) continue;

    // Role scope check
    if (currentUser.role === 'User' && employee.nip !== currentUser.nip) continue;
    if (visibleStoreIds && !visibleStoreIds.includes(employee.store_id)) continue;

    const assessment = db.assessments.find((a) => a.id === schedule.assessment_id);
    if (!assessment) continue;

    // Admin assessment group visibility check
    if (
      currentUser.role === 'Admin' &&
      db.assessor_visibility_configs.admin_allowed_assessment_group_ids.length > 0 &&
      !db.assessor_visibility_configs.admin_allowed_assessment_group_ids.includes(
        assessment.assessment_group_id
      )
    ) {
      continue;
    }

    const isShared = db.assessment_share_logs.some(
      (log) =>
        log.period_label === schedule.period_label &&
        log.target_employee_nips.includes(employee.nip)
    );

    // User role can only see shared results
    if (currentUser.role === 'User' && !isShared) continue;

    const assessorEntries: { nip: string; name: string; score: number | null }[] = [];
    let scoreSum = 0;
    let scoreCount = 0;
    let pendingEssayCount = 0;
    let completedCount = 0;

    for (const asg of assignments) {
      const assessor = db.employees.find((e) => e.nip === asg.assessor_nip);
      const res = scoreAssignment(asg, db);
      if (asg.status === 'completed') completedCount += 1;
      pendingEssayCount += res.pendingEssayCount;
      if (res.score !== null) {
        scoreSum += res.score;
        scoreCount += 1;
      }
      assessorEntries.push({
        nip: asg.assessor_nip,
        name: assessor ? assessor.name : asg.assessor_nip,
        score: res.score,
      });
    }

    if (scoreCount === 0) continue;

    const questionnaireScore = Number((scoreSum / scoreCount).toFixed(2));
    const presenceEntry = schedule.include_presence
      ? db.store_presence_entries.find(
          (p) =>
            p.scheduled_assessment_id === schedule.id &&
            p.target_employee_nip === employee.nip
        )
      : undefined;

    const linkedRubric = presenceEntry?.rubric_id
      ? db.presence_rubrics.find((r) => r.id === presenceEntry.rubric_id)
      : undefined;
    const presenceScore = presenceEntry
      ? linkedRubric &&
        getRubricScale(linkedRubric) === '1-4' &&
        presenceEntry.presence_score > 0 &&
        presenceEntry.presence_score <= 4
        ? normalizePresenceScore(presenceEntry.presence_score, '1-4')
        : presenceEntry.presence_score
      : null;
    const finalScore =
      presenceScore !== null
        ? Number((questionnaireScore * 0.8 + presenceScore * 0.2).toFixed(2))
        : questionnaireScore;

    const frozenPositionId =
      assignments.find((a) => a.target_position_id_snapshot)?.target_position_id_snapshot ||
      schedule.target_position_id ||
      employee.position_id;

    const frozenEmploymentStatus =
      assignments.find((a) => a.target_employment_status_snapshot)
        ?.target_employment_status_snapshot ||
      schedule.target_employment_status ||
      employee.employment_status;

    const standard = resolveAssessmentStandard(
      db.assessment_standards,
      assessment.assessment_group_id,
      frozenPositionId,
      schedule.year,
      frozenEmploymentStatus
    );
    const evalResult = evaluateStandard(finalScore, standard);

    const store = db.stores.find((s) => s.id === employee.store_id);
    const area = db.areas.find((a) => a.id === employee.area_id);
    const position = db.positions.find((p) => p.id === frozenPositionId);
    const ag = db.assessment_groups.find((g) => g.id === assessment.assessment_group_id);

    rows.push({
      employee,
      storeName: store ? formatStoreLabel(store) : employee.store_id,
      areaName: area ? formatAreaLabel(area) : employee.area_id,
      positionName: position ? formatPositionLabel(position) : frozenPositionId,
      assessmentId: assessment.id,
      assessmentName: assessment.name,
      assessmentGroupId: assessment.assessment_group_id,
      assessmentGroupName: ag?.name || assessment.assessment_group_id,
      scheduleId: schedule.id,
      stageLabel: schedule.stage_label?.trim() || undefined,
      effectivePositionId: frozenPositionId,
      effectiveEmploymentStatus: frozenEmploymentStatus,
      periodLabel: schedule.period_label,
      year: schedule.year,
      quarter: schedule.quarter,
      month: schedule.month,
      questionnaireScore,
      presenceScore,
      finalScore,
      isPassing: evalResult.isPassing,
      standardLabel: evalResult.label,
      assessorCount: assignments.length,
      completedCount,
      pendingEssayCount,
      assessors: assessorEntries,
      isShared,
      rank: 0,
    });
  }

  return assignRanks(rows);
}

export function assignRanks(rows: StandaloneScoreRow[]): StandaloneScoreRow[] {
  const sorted = [...rows].sort((a, b) => b.finalScore - a.finalScore);
  return sorted.map((row, idx) => ({
    ...row,
    rank: idx + 1,
  }));
}

/**
 * Group Assessment Engine:
 * - Cross-frequency roll-up (monthly assessments rolled up into quarterly periods based on available months)
 * - Dynamic weight redistribution across available components in each period
 * - Cycle reset & year output evaluation + trigger sanction escalation
 */
export function computeGroupAssessmentMatrix(
  db: AppDatabaseState,
  currentUser: Employee,
  groupAssessmentId: string
): GroupAssessmentMatrixRow[] {
  const ga = db.group_assessments.find((g) => g.id === groupAssessmentId);
  if (!ga) return [];

  const visibleStoreIds = getVisibleStoreIdsForUser(currentUser, db);
  const allStandalone = computeStandaloneRecap(db, {
    ...currentUser,
    role: currentUser.role === 'User' ? 'User' : currentUser.role,
  });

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
    if (currentUser.role === 'User') return emp.nip === currentUser.nip;
    if (visibleStoreIds && !visibleStoreIds.includes(emp.store_id)) return false;
    return true;
  });

  const periods = [
    `TW1 ${ga.start_year}`,
    `TW2 ${ga.start_year}`,
    `TW3 ${ga.start_year}`,
    `TW4 ${ga.start_year}`,
    ...(ga.max_reset_years >= 2
      ? [
          `TW1 ${ga.start_year + 1}`,
          `TW2 ${ga.start_year + 1}`,
          `TW3 ${ga.start_year + 1}`,
          `TW4 ${ga.start_year + 1}`,
        ]
      : []),
  ];

  const rows: GroupAssessmentMatrixRow[] = [];

  for (const emp of targetEmployees) {
    const empScores = allStandalone.filter(
      (s) =>
        s.employee.nip === emp.nip &&
        (ga.position_ids.length === 0 || ga.position_ids.includes(s.effectivePositionId))
    );
    const periodCells: Record<string, GroupPeriodCell> = {};

    let triggerCount = 0;
    const year1Scores: number[] = [];
    const year2Scores: number[] = [];

    for (const pLabel of periods) {
      const [qStr, yrStr] = pLabel.split(' ');
      const quarterNum = Number(qStr.replace('TW', ''));
      const yrNum = Number(yrStr);

      // Cross-frequency roll-up: match exact TW period OR any monthly schedules falling within this quarter
      const availableComponentScores: {
        compId: string;
        agId: string;
        agName: string;
        weight: number;
        score: number;
        isTrigger: boolean;
      }[] = [];

      for (const comp of ga.components) {
        const matchingRows = empScores.filter((row) => {
          if (row.assessmentGroupId !== comp.assessment_group_id) return false;
          if (row.periodLabel === pLabel) return true;
          if (row.year === yrNum && row.month) {
            const qFromMonth = Math.ceil(row.month / 3);
            return qFromMonth === quarterNum;
          }
          return false;
        });

        if (matchingRows.length > 0) {
          const avgComp =
            matchingRows.reduce((acc, cur) => acc + cur.finalScore, 0) /
            matchingRows.length;
          const agName =
            db.assessment_groups.find((g) => g.id === comp.assessment_group_id)?.name ||
            comp.assessment_group_id;
          availableComponentScores.push({
            compId: comp.id,
            agId: comp.assessment_group_id,
            agName,
            weight: comp.base_weight,
            score: avgComp,
            isTrigger: comp.is_trigger,
          });
        }
      }

      if (availableComponentScores.length === 0) {
        periodCells[pLabel] = {
          periodLabel: pLabel,
          score: null,
          isEligible: null,
          triggeredSanction: false,
          usedComponents: [],
        };
        continue;
      }

      // Dynamic weight redistribution
      const totalAvailableWeight = availableComponentScores.reduce(
        (sum, c) => sum + c.weight,
        0
      );
      const weightedSum = availableComponentScores.reduce((sum, c) => {
        const effectiveWeight =
          totalAvailableWeight > 0 ? (c.weight / totalAvailableWeight) * 100 : 0;
        return sum + (c.score * effectiveWeight) / 100;
      }, 0);

      const finalPeriodScore = Number(weightedSum.toFixed(2));
      const matchedMatrix = ga.eligibility_matrix.find(
        (m) => finalPeriodScore >= m.min_score && finalPeriodScore <= m.max_score
      );
      const isEligible = matchedMatrix ? matchedMatrix.is_eligible : finalPeriodScore >= 70;
      const triggeredSanction = matchedMatrix ? matchedMatrix.triggers_sanction : !isEligible;

      if (triggeredSanction) triggerCount += 1;

      if (yrNum === ga.start_year) year1Scores.push(finalPeriodScore);
      if (yrNum === ga.start_year + 1) year2Scores.push(finalPeriodScore);

      const missingCount = ga.components.length - availableComponentScores.length;
      periodCells[pLabel] = {
        periodLabel: pLabel,
        score: finalPeriodScore,
        isEligible,
        triggeredSanction,
        usedComponents: availableComponentScores.map((c) => c.agName),
        redistributedWeightNote:
          missingCount > 0
            ? `Redistribusi bobot aktif (${availableComponentScores.length}/${ga.components.length} komponen)`
            : undefined,
      };
    }

    const year1Average =
      year1Scores.length > 0
        ? Number((year1Scores.reduce((a, b) => a + b, 0) / year1Scores.length).toFixed(2))
        : null;
    const year2Average =
      year2Scores.length > 0
        ? Number((year2Scores.reduce((a, b) => a + b, 0) / year2Scores.length).toFixed(2))
        : null;

    const allYearScores = [...year1Scores, ...year2Scores];
    const cycleFinalScore =
      allYearScores.length > 0
        ? Number((allYearScores.reduce((a, b) => a + b, 0) / allYearScores.length).toFixed(2))
        : null;

    // Determine sanction & recovery
    const refreshProgram = db.employee_refresh_programs.find(
      (rp) => rp.employee_nip === emp.nip && rp.group_assessment_id === ga.id
    );

    let activeSanction: SanctionType | null = null;
    if (refreshProgram && refreshProgram.status === 'Aktif') {
      activeSanction = refreshProgram.sanction_level;
    } else if (triggerCount >= 2) {
      const sortedRules = [...ga.sanction_rules].sort(
        (a, b) => b.trigger_count - a.trigger_count
      );
      const matchedRule = sortedRules.find((r) => triggerCount >= r.trigger_count);
      activeSanction = matchedRule ? matchedRule.sanction : null;
    }

    // Auto recovery check
    let consecutivePass = 0;
    for (const sc of allYearScores) {
      if (sc >= ga.recovery_min_score) {
        consecutivePass += 1;
      } else {
        consecutivePass = 0;
      }
    }
    const isRecovered =
      refreshProgram?.status === 'Pulih Permanen' ||
      (activeSanction === 'Refresh' &&
        consecutivePass >= ga.recovery_consecutive_periods);

    const recoveryStatus = isRecovered
      ? 'Pulih Permanen (Anulir Refresh)'
      : refreshProgram
        ? `${refreshProgram.status} (${refreshProgram.logs.length}/${refreshProgram.duration_months} Bulan)`
        : activeSanction
          ? `Terkena Trigger (${triggerCount}x)`
          : 'Normal / Stabil';

    const year1Config = ga.year_outputs.find((y) => y.year_index === 1)?.output || 'Evaluasi';
    const year2Config =
      ga.year_outputs.find((y) => y.year_index === 2)?.output || 'Keputusan Akhir / Rotasi';

    let recommendation: CycleYearOutput | 'Pertahankan / Promosi' = 'Pertahankan / Promosi';
    if (activeSanction && !isRecovered) {
      recommendation = year2Scores.length > 0 ? year2Config : year1Config;
    } else if (cycleFinalScore !== null && cycleFinalScore < 75) {
      recommendation = year1Config;
    }

    const monthlyLogsSummary = refreshProgram
      ? refreshProgram.logs.length > 0
        ? refreshProgram.logs
            .map((l) => `Bln ${l.month_number}: ${l.monthly_result}`)
            .join(' · ')
        : 'Belum ada log bulanan'
      : 'Tidak dalam program pembinaan';

    const store = db.stores.find((s) => s.id === emp.store_id);
    const area = db.areas.find((a) => a.id === emp.area_id);
    const matchedGroupPosId = ga.position_ids.includes(emp.position_id)
      ? emp.position_id
      : hasActiveParallelRole(emp) &&
          ga.position_ids.includes(emp.parallel_position_id || '')
        ? emp.parallel_position_id!
        : empScores[0]?.effectivePositionId || emp.position_id;
    const position = db.positions.find((p) => p.id === matchedGroupPosId);

    rows.push({
      employee: emp,
      storeName: store ? formatStoreLabel(store) : emp.store_id,
      areaName: area ? formatAreaLabel(area) : emp.area_id,
      effectivePositionId: matchedGroupPosId,
      positionName: position ? formatPositionLabel(position) : matchedGroupPosId,
      groupAssessment: ga,
      periodCells,
      year1Average,
      year2Average,
      cycleFinalScore,
      triggerCount,
      activeSanction: isRecovered ? null : activeSanction,
      recoveryStatus,
      recommendation,
      monthlyLogsSummary,
    });
  }

  return rows;
}

function shuffleCopy<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Resolve eligible random assessors for a target employee based on composition rules.
 * Distributes quota proportionally across selected assessor positions and redirects any
 * unfilled slot (e.g. when a position only contains the target employee) to the
 * position with the most remaining eligible candidates in the store.
 */
export function pickRandomAssessors(
  target: Employee,
  schedule: Pick<ScheduledAssessment, 'target_store_id' | 'target_position_id'>,
  assessment: AppDatabaseState['assessments'][number],
  db: AppDatabaseState,
  targetPositionOverride?: string
): Employee[] {
  const quota = Math.max(1, assessment.assessor_quota || 1);
  const effectiveTargetStore = target.store_id || schedule.target_store_id || '';
  const effectiveTargetPositionId =
    targetPositionOverride || schedule.target_position_id || target.position_id;
  const allPositionIds = db.positions.map((p) => p.id);

  if (assessment.assessor_rules.length === 0) {
    const fallbackCandidates = db.employees.filter((emp) => {
      if (!emp.is_active || emp.nip === target.nip) return false;
      if (!assessment.allow_cross_placement_assessor && emp.store_id !== effectiveTargetStore) {
        return false;
      }
      return emp.store_id === (schedule.target_store_id || target.store_id);
    });
    return shuffleCopy(fallbackCandidates).slice(0, quota);
  }

  const matchingRules = assessment.assessor_rules.filter(
    (rule) =>
      rule.target_position_ids.length === 0 ||
      rule.target_position_ids.includes(effectiveTargetPositionId)
  );

  if (matchingRules.length === 0) return [];

  const getRuleStores = (rule: AppDatabaseState['assessments'][number]['assessor_rules'][number]) => {
    if (rule.assessor_store_ids && rule.assessor_store_ids.length > 0) {
      return rule.assessor_store_ids;
    }
    return rule.assessor_store_id ? [rule.assessor_store_id] : ['ALL'];
  };

  const getRulePositions = (rule: AppDatabaseState['assessments'][number]['assessor_rules'][number]) => {
    const raw =
      rule.assessor_position_ids && rule.assessor_position_ids.length > 0
        ? rule.assessor_position_ids
        : rule.assessor_position_id && rule.assessor_position_id !== 'ALL'
          ? [rule.assessor_position_id]
          : [];
    if (raw.length === 0 || raw.includes('ALL')) {
      return allPositionIds;
    }
    return Array.from(new Set(raw));
  };

  // Evaluate each candidate's active (status, position_id) pairs independently
  // so official roles (e.g. Karyawan SA) and active parallel roles (Magang KAS / PLT SPV)
  // remain strictly isolated per rule.
  const matchedPositionsByNip = new Map<string, string[]>();
  const candidates: Employee[] = [];

  for (const emp of db.employees) {
    if (!emp.is_active || emp.nip === target.nip) continue;
    if (!assessment.allow_cross_placement_assessor && emp.store_id !== effectiveTargetStore) {
      continue;
    }

    const rolePairs = getEmployeeActiveRolePairs(emp);
    const qualifiedPosIds = new Set<string>();

    for (const rule of matchingRules) {
      const ruleStores = getRuleStores(rule);
      const storeMatch =
        ruleStores.length === 0 ||
        ruleStores.includes('ALL') ||
        ruleStores.includes(emp.store_id);
      if (!storeMatch) continue;

      const rulePositions = getRulePositions(rule);
      const cleanRuleStatus = (rule.assessor_employment_status || '').trim().toLowerCase();

      for (const pair of rolePairs) {
        const statusMatch =
          !cleanRuleStatus || pair.status.trim().toLowerCase() === cleanRuleStatus;
        const posMatch =
          rulePositions.length === 0 || rulePositions.includes(pair.position_id);
        if (statusMatch && posMatch && pair.position_id) {
          qualifiedPosIds.add(pair.position_id);
        }
      }
    }

    if (qualifiedPosIds.size > 0) {
      candidates.push(emp);
      matchedPositionsByNip.set(emp.nip, Array.from(qualifiedPosIds));
    }
  }

  if (candidates.length === 0) return [];

  const configuredPosSet = new Set<string>();
  for (const rule of matchingRules) {
    for (const pid of getRulePositions(rule)) {
      configuredPosSet.add(pid);
    }
  }
  const configuredPosIds = Array.from(configuredPosSet);
  if (configuredPosIds.length === 0) {
    return shuffleCopy(candidates).slice(0, quota);
  }

  // Group and randomly shuffle eligible candidates by their matched position(s)
  const buckets = new Map<string, Employee[]>();
  for (const emp of candidates) {
    const empMatchedPos = matchedPositionsByNip.get(emp.nip) || [emp.position_id];
    for (const posId of empMatchedPos) {
      const list = buckets.get(posId) || [];
      list.push(emp);
      buckets.set(posId, list);
    }
  }
  for (const [posId, list] of buckets.entries()) {
    buckets.set(posId, shuffleCopy(list));
  }

  const picked: Employee[] = [];
  const pickedNips = new Set<string>();

  const getAvailableForPos = (posId: string): Employee[] =>
    (buckets.get(posId) || []).filter((emp) => !pickedNips.has(emp.nip));

  // Stage 1: Initial proportional quota distribution across configured assessor positions
  const baseCount = Math.floor(quota / configuredPosIds.length);
  const remainder = quota % configuredPosIds.length;
  const initialAlloc = new Map<string, number>();

  for (const posId of configuredPosIds) {
    initialAlloc.set(posId, baseCount);
  }

  if (remainder > 0) {
    const rankedForRemainder = shuffleCopy(configuredPosIds).sort(
      (a, b) => getAvailableForPos(b).length - getAvailableForPos(a).length
    );
    for (let i = 0; i < remainder; i++) {
      const pid = rankedForRemainder[i];
      initialAlloc.set(pid, (initialAlloc.get(pid) || 0) + 1);
    }
  }

  // Stage 2: Draw up to initial allocation for each position
  for (const posId of configuredPosIds) {
    const targetSlots = initialAlloc.get(posId) || 0;
    if (targetSlots <= 0) continue;
    const pool = getAvailableForPos(posId);
    for (let i = 0; i < Math.min(targetSlots, pool.length); i++) {
      const chosen = pool[i];
      picked.push(chosen);
      pickedNips.add(chosen.nip);
    }
  }

  // Stage 3: Reallocate any deficit (e.g. position with 0 available staff)
  // to the assessor position with the most remaining eligible candidates
  while (picked.length < quota) {
    const rankedRemaining = shuffleCopy(configuredPosIds)
      .map((posId) => ({ posId, available: getAvailableForPos(posId) }))
      .filter((entry) => entry.available.length > 0)
      .sort((a, b) => b.available.length - a.available.length);

    if (rankedRemaining.length === 0) break;

    const chosen = rankedRemaining[0].available[0];
    picked.push(chosen);
    pickedNips.add(chosen.nip);
  }

  return picked;
}

/**
 * Resolve question IDs for an assignment based on block configuration (random leveled vs manual).
 */
export function resolveAssignedQuestions(
  assessment: AppDatabaseState['assessments'][number],
  targetPositionId: string,
  allQuestions: Question[]
): string[] {
  const resultIds: string[] = [];

  for (const block of assessment.question_blocks) {
    const blockPositionIds =
      block.position_ids && block.position_ids.length > 0
        ? block.position_ids
        : block.position_id
          ? [block.position_id]
          : [];
    if (blockPositionIds.length > 0 && !blockPositionIds.includes(targetPositionId)) {
      continue;
    }

    if (!block.is_random && block.selected_question_ids.length > 0) {
      resultIds.push(...block.selected_question_ids.slice(0, block.question_count));
      continue;
    }

    const pool = allQuestions.filter(
      (q) =>
        q.question_group_id === block.question_group_id &&
        (q.position_ids.length === 0 || q.position_ids.includes(targetPositionId))
    );

    const hasLeveled = block.easy_count + block.medium_count + block.hard_count > 0;
    if (hasLeveled) {
      const pickN = (lvl: 'Mudah' | 'Sedang' | 'Susah', n: number) =>
        pool
          .filter((q) => q.level === lvl)
          .sort(() => Math.random() - 0.5)
          .slice(0, n)
          .map((q) => q.id);

      resultIds.push(
        ...pickN('Mudah', block.easy_count),
        ...pickN('Sedang', block.medium_count),
        ...pickN('Susah', block.hard_count)
      );
    } else {
      resultIds.push(
        ...pool
          .sort(() => Math.random() - 0.5)
          .slice(0, block.question_count)
          .map((q) => q.id)
      );
    }
  }

  // Fallback if position filter yielded 0
  if (resultIds.length === 0) {
    for (const block of assessment.question_blocks) {
      const fallbackPool = allQuestions.filter(
        (q) => q.question_group_id === block.question_group_id
      );
      resultIds.push(...fallbackPool.slice(0, block.question_count).map((q) => q.id));
    }
  }

  const uniqueIds = Array.from(new Set(resultIds));
  if (assessment.randomize_question_order && uniqueIds.length > 1) {
    for (let i = uniqueIds.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [uniqueIds[i], uniqueIds[j]] = [uniqueIds[j], uniqueIds[i]];
    }
  }
  return uniqueIds;
}

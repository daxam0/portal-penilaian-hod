import type {
  AppDatabaseState,
  Assessment,
  AssessmentAssignment,
  AssessmentStandard,
  CycleYearOutput,
  Employee,
  GroupAssessment,
  PresenceRubric,
  PresenceScoreScale,
  PresenceScoringMode,
  PsychometricDimensionSummary,
  PsychometricDominanceMatchType,
  PsychometricProfileResult,
  PsychometricTotalScoreMode,
  Question,
  QuestionGroupScoreBreakdown,
  QuestionGroupStandardRule,
  QuestionLevel,
  QuestionSubCategory,
  SanctionType,
  SchedulePeriodType,
  ScheduledAssessment,
  StandardInterval,
  StandardMode,
  StandardScoreScale,
} from '../types';
import {
  formatAreaLabel,
  formatPositionLabel,
  formatStoreLabel,
  hasActiveParallelRole,
  normalizeQuestionLevel,
} from './formatters';
import { doesScheduleMatchQuarter } from './periodHelpers';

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

export function isEmployeeAssessable(emp: Employee): boolean {
  return Boolean(emp.is_active) && emp.can_be_assessed !== false;
}

export function isEmployeeCanAssess(emp: Employee): boolean {
  return Boolean(emp.is_active) && emp.can_assess !== false;
}

export function isEmployeeSelfAssessable(emp: Employee): boolean {
  return isEmployeeAssessable(emp) && isEmployeeCanAssess(emp);
}

export function getLocalTodayIsoDate(refDate = new Date()): string {
  const y = refDate.getFullYear();
  const m = String(refDate.getMonth() + 1).padStart(2, '0');
  const d = String(refDate.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns true if the employee has an assessment_store_id configured (different from store_id)
 * AND has an assessment_store_until date that is strictly in the past relative to refDateStr.
 */
export function isAssessmentStoreOverrideExpired(
  emp: Pick<Employee, 'store_id' | 'assessment_store_id' | 'assessment_store_until'>,
  refDateStr = getLocalTodayIsoDate()
): boolean {
  const overrideStore = (emp.assessment_store_id || '').trim();
  const until = (emp.assessment_store_until || '').trim().slice(0, 10);
  if (!overrideStore || overrideStore === emp.store_id) return false;
  if (!until) return false;
  return refDateStr > until;
}

/**
 * Returns true when an employee currently has an active assessment store override
 * (assessment_store_id differs from official store_id and has not expired).
 */
export function hasActiveAssessmentStoreOverride(
  emp: Pick<Employee, 'store_id' | 'assessment_store_id' | 'assessment_store_until'>,
  refDateStr = getLocalTodayIsoDate()
): boolean {
  const overrideStore = (emp.assessment_store_id || '').trim();
  if (!overrideStore || overrideStore === emp.store_id) return false;
  return !isAssessmentStoreOverrideExpired(emp, refDateStr);
}

/**
 * Resolves the effective store ID used for NEW assessment schedules (both as target and assessor).
 * Defaults to official store_id unless an active (non-expired) assessment_store_id override exists.
 */
export function getEmployeeEffectiveAssessmentStoreId(
  emp: Pick<Employee, 'store_id' | 'assessment_store_id' | 'assessment_store_until'>,
  refDateStr = getLocalTodayIsoDate()
): string {
  if (hasActiveAssessmentStoreOverride(emp, refDateStr)) {
    return (emp.assessment_store_id || '').trim();
  }
  return emp.store_id;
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
  trackingMonthNumber?: number;
  effectivePositionId: string;
  effectiveEmploymentStatus: string;
  periodLabel: string;
  periodType?: SchedulePeriodType;
  year: number;
  quarter?: number;
  semester?: number;
  month?: number;
  questionnaireScore: number; // 0-100 normalized
  presenceScore: number | null; // 0-100 if included
  finalScore: number; // 0-100 normalized (safe for charts, ranking & group roll-ups)
  rawScore?: number | null;
  rawMaxScore?: number | null;
  totalScoreMode?: PsychometricTotalScoreMode;
  psychometricProfile?: PsychometricProfileResult | null;
  isPassing: boolean;
  standardLabel: string;
  standardScale?: StandardScoreScale;
  finalScoreInStandardScale?: number | null;
  groupBreakdowns?: QuestionGroupScoreBreakdown[];
  failingGroupCount?: number;
  evaluatedGroupCount?: number;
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
  trackingBreakdown?: string[];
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

export function getQuestionMaxRawScore(
  question: Question,
  answerOptions: AppDatabaseState['answer_options']
): number {
  if (question.type === 'Essay') {
    return 100;
  }
  if (question.answer_source === 'custom') {
    const customOpts = question.custom_options || [];
    if (question.custom_scoring_mode === 'key') {
      return Number(question.custom_correct_score ?? 100);
    }
    return customOpts.length > 0
      ? Math.max(...customOpts.map((o) => Number(o.score || 0)), 0)
      : 0;
  }
  const opts = answerOptions.filter((o) => question.answer_option_ids.includes(o.id));
  return opts.length > 0
    ? Math.max(...opts.map((o) => o.score), 0)
    : question.type === 'Kuesioner (5)'
      ? 5
      : 4;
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
  const maxOptionScore = getQuestionMaxRawScore(question, answerOptions);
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
export function computeScoreWithPresence(
  questionnaireScore: number,
  presenceScore: number | null,
  scoredQuestionCount: number,
  mode: PresenceScoringMode = 'weighted_80_20'
): number {
  if (presenceScore === null) return questionnaireScore;
  if (mode === 'equal_question' && scoredQuestionCount > 0) {
    return Number(
      (
        (questionnaireScore * scoredQuestionCount + presenceScore) /
        (scoredQuestionCount + 1)
      ).toFixed(2)
    );
  }
  return Number((questionnaireScore * 0.8 + presenceScore * 0.2).toFixed(2));
}

export function scoreAssignment(
  assignment: AssessmentAssignment,
  db: AppDatabaseState
): { score: number | null; pendingEssayCount: number; scoredQuestionCount: number } {
  if (assignment.status !== 'completed' || assignment.answers.length === 0) {
    return { score: null, pendingEssayCount: 0, scoredQuestionCount: 0 };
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
    scoredQuestionCount: count,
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

function matchIntervalWithFallback(
  value: number,
  intervals: StandardInterval[]
): StandardInterval | undefined {
  if (!intervals || intervals.length === 0) return undefined;
  const sorted = [...intervals].sort((a, b) => a.min_score - b.min_score);
  const exact = sorted.find((inv) => value >= inv.min_score && value <= inv.max_score);
  if (exact) return exact;
  if (value < sorted[0].min_score) return sorted[0];
  if (value > sorted[sorted.length - 1].max_score) return sorted[sorted.length - 1];
  // Fallback for small gap between max_score and next min_score
  let closest = sorted[0];
  let bestDist = Infinity;
  for (const inv of sorted) {
    const mid = (inv.min_score + inv.max_score) / 2;
    const dist = Math.abs(value - mid);
    if (dist < bestDist) {
      bestDist = dist;
      closest = inv;
    }
  }
  return closest;
}

export function evaluatePsychometricProfile(
  completedAssignments: AssessmentAssignment[],
  db: AppDatabaseState,
  standard: AssessmentStandard,
  presenceScore: number | null,
  presenceScoringMode: PresenceScoringMode = 'weighted_80_20',
  filterQuestionGroupId?: string
): PsychometricProfileResult | null {
  const cfg = standard.psychometric_config;
  if (!cfg) return null;

  // Consolidate per-question raw and normalized scores across completed assessors
  const questionStats = new Map<
    string,
    { question: Question; rawValues: number[]; normValues: number[]; maxRaw: number }
  >();
  let excludedEssayCount = 0;

  for (const asg of completedAssignments) {
    for (const ans of asg.answers) {
      const q = db.questions.find((item) => item.id === ans.question_id);
      if (!q) continue;
      if (filterQuestionGroupId && q.question_group_id !== filterQuestionGroupId) {
        continue;
      }

      if (q.type === 'Essay') {
        if (cfg.exclude_essay_from_total) {
          excludedEssayCount += 1;
          continue;
        }
        if (!ans.is_essay_graded || typeof ans.numeric_score !== 'number') {
          continue;
        }
      }

      if (typeof ans.numeric_score !== 'number') continue;

      const rawVal = ans.numeric_score;
      const normVal = normalizeQuestionScore(q, rawVal, db.answer_options);
      const maxRaw = getQuestionMaxRawScore(q, db.answer_options);

      const entry = questionStats.get(q.id) || {
        question: q,
        rawValues: [],
        normValues: [],
        maxRaw,
      };
      entry.rawValues.push(rawVal);
      entry.normValues.push(normVal);
      questionStats.set(q.id, entry);
    }
  }

  const perQuestion = Array.from(questionStats.values()).map((item) => {
    const avgRaw =
      item.rawValues.reduce((sum, v) => sum + v, 0) / item.rawValues.length;
    const avgNorm =
      item.normValues.reduce((sum, v) => sum + v, 0) / item.normValues.length;
    return {
      question: item.question,
      rawScore: avgRaw,
      normScore: avgNorm,
      maxRaw: item.maxRaw,
    };
  });

  const rawTotalScore = Number(
    perQuestion.reduce((sum, q) => sum + q.rawScore, 0).toFixed(2)
  );
  const rawMaxScore = Number(
    perQuestion.reduce((sum, q) => sum + q.maxRaw, 0).toFixed(2)
  );
  const objectiveNormAvg =
    perQuestion.length > 0
      ? Number(
          (
            perQuestion.reduce((sum, q) => sum + q.normScore, 0) / perQuestion.length
          ).toFixed(2)
        )
      : 0;

  const normSum = perQuestion.reduce((sum, q) => sum + q.normScore, 0);
  const effectiveNormalizedTotal =
    presenceScore !== null && cfg.total_score_mode === 'normalized_100'
      ? presenceScoringMode === 'equal_question'
        ? Number(((normSum + presenceScore) / (perQuestion.length + 1)).toFixed(2))
        : computeScoreWithPresence(
            objectiveNormAvg,
            presenceScore,
            perQuestion.length,
            presenceScoringMode
          )
      : objectiveNormAvg;

  const scoreForOverallEval =
    cfg.total_score_mode === 'raw_sum' ? rawTotalScore : effectiveNormalizedTotal;

  const sortedTiers = [...(standard.intervals || [])].sort(
    (a, b) => a.min_score - b.min_score
  );
  const matchedTier = matchIntervalWithFallback(scoreForOverallEval, sortedTiers);

  let finalTierIdx = matchedTier
    ? sortedTiers.findIndex((t) => t.id === matchedTier.id)
    : -1;
  const initialReadinessLabel =
    matchedTier?.label ||
    (effectiveNormalizedTotal >= 70 ? 'Meet Requirement' : 'Not Recommended');
  let finalReadinessLabel = initialReadinessLabel;
  let isPassing = matchedTier
    ? matchedTier.is_passing
    : effectiveNormalizedTotal >= 70;
  let wasDowngradedByCritical = false;

  // Layer 2: Dimensions / Sub-Categories
  const sourceGroupId = filterQuestionGroupId || cfg.question_group_id;
  const sourceGroup = db.question_groups.find((g) => g.id === sourceGroupId);
  const orderedSubCategories: QuestionSubCategory[] = [
    ...(sourceGroup?.sub_categories || []),
  ].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

  // Ensure any question sub_category_id not present in sourceGroup is still accounted for
  const seenSubIds = new Set(orderedSubCategories.map((s) => s.id));
  for (const qItem of perQuestion) {
    const scId = qItem.question.sub_category_id;
    if (scId && !seenSubIds.has(scId)) {
      const qgFallback = db.question_groups.find(
        (g) => g.id === qItem.question.question_group_id
      );
      const foundSc = qgFallback?.sub_categories?.find((s) => s.id === scId);
      orderedSubCategories.push(
        foundSc || {
          id: scId,
          code: scId,
          name: scId,
        }
      );
      seenSubIds.add(scId);
    }
  }

  const criticalCfg = cfg.critical_factor_config;
  const criticalSet = new Set(
    criticalCfg?.enabled ? criticalCfg.critical_sub_category_ids || [] : []
  );

  const dimensions: PsychometricDimensionSummary[] = orderedSubCategories.map((sc) => {
    const dimQuestions = perQuestion.filter(
      (q) => q.question.sub_category_id === sc.id
    );
    const dimRawSum = Number(
      dimQuestions.reduce((sum, q) => sum + q.rawScore, 0).toFixed(2)
    );
    const dimMaxRawSum = Number(
      dimQuestions.reduce((sum, q) => sum + q.maxRaw, 0).toFixed(2)
    );
    const dimAvg =
      dimQuestions.length > 0
        ? Number((dimRawSum / dimQuestions.length).toFixed(2))
        : 0;
    const dimNorm =
      dimQuestions.length > 0
        ? Number(
            (
              dimQuestions.reduce((sum, q) => sum + q.normScore, 0) /
              dimQuestions.length
            ).toFixed(2)
          )
        : 0;

    const dimIntervals =
      cfg.dimension_standard_overrides?.[sc.id] ||
      cfg.dimension_default_intervals ||
      [];
    const matchedDimInterval =
      dimQuestions.length > 0
        ? matchIntervalWithFallback(dimAvg, dimIntervals)
        : undefined;

    const isCritical = criticalSet.has(sc.id);
    let criticalStatus: PsychometricDimensionSummary['critical_status'];
    if (isCritical && dimQuestions.length > 0 && criticalCfg) {
      const minSafe = criticalCfg.min_passing_avg ?? 2.5;
      const seriousGap = criticalCfg.serious_gap_avg ?? 1.75;
      if (dimAvg < seriousGap) {
        criticalStatus = 'Kesenjangan Serius';
      } else if (dimAvg < minSafe) {
        criticalStatus = 'Perlu Perhatian';
      } else if (dimAvg >= Math.max(3.25, minSafe + 0.75)) {
        criticalStatus = 'Kuat';
      } else {
        criticalStatus = 'Memenuhi Batas Minimum';
      }
    }

    return {
      sub_category_id: sc.id,
      code: sc.code,
      name: sc.name,
      answered_count: dimQuestions.length,
      raw_sum: dimRawSum,
      max_raw_sum: dimMaxRawSum,
      average_score: dimAvg,
      normalized_score: dimNorm,
      standard_label:
        dimQuestions.length > 0
          ? matchedDimInterval?.label || (dimAvg >= 2.5 ? 'Memenuhi' : 'Perlu Pengembangan')
          : 'Belum Ada Soal',
      is_passing_dimension: matchedDimInterval ? matchedDimInterval.is_passing : dimAvg >= 2.5,
      is_critical: isCritical,
      critical_status: criticalStatus,
    };
  });

  // Dominance & Combination Analysis
  const activeDims = [...dimensions]
    .filter((d) => d.answered_count > 0)
    .sort((a, b) => b.average_score - a.average_score);
  const closeness = cfg.closeness_threshold ?? 0.2;

  let dominantPatternType: PsychometricDominanceMatchType = 'balanced';
  let dominantIds: string[] = [];

  if (activeDims.length === 1) {
    dominantPatternType = 'single';
    dominantIds = [activeDims[0].sub_category_id];
  } else if (activeDims.length >= 2) {
    const highest = activeDims[0].average_score;
    const lowest = activeDims[activeDims.length - 1].average_score;
    if (highest - lowest <= closeness) {
      dominantPatternType = 'balanced';
      dominantIds = activeDims.map((d) => d.sub_category_id);
    } else {
      const topCluster = activeDims.filter(
        (d) => highest - d.average_score <= closeness
      );
      if (topCluster.length >= 2) {
        dominantPatternType = 'combination';
        dominantIds = topCluster.map((d) => d.sub_category_id);
      } else {
        dominantPatternType = 'single';
        dominantIds = [activeDims[0].sub_category_id];
      }
    }
  }

  // Match dominance_rules
  const rules = cfg.dominance_rules || [];
  const sameIdSet = (a: string[], b: string[]) => {
    if (a.length !== b.length) return false;
    const setB = new Set(b);
    return a.every((x) => setB.has(x));
  };

  let matchedRule =
    dominantPatternType === 'balanced'
      ? rules.find((r) => r.match_type === 'balanced')
      : dominantPatternType === 'single'
        ? rules.find(
            (r) =>
              r.match_type === 'single' &&
              r.sub_category_ids.length === 1 &&
              r.sub_category_ids[0] === dominantIds[0]
          )
        : rules.find(
            (r) =>
              r.match_type === 'combination' &&
              sameIdSet(r.sub_category_ids, dominantIds)
          );

  if (!matchedRule && dominantPatternType === 'combination' && dominantIds.length > 2) {
    const topPair = dominantIds.slice(0, 2);
    matchedRule = rules.find(
      (r) => r.match_type === 'combination' && sameIdSet(r.sub_category_ids, topPair)
    );
  }
  if (!matchedRule && dominantPatternType === 'combination' && dominantIds.length > 0) {
    matchedRule = rules.find(
      (r) =>
        r.match_type === 'single' &&
        r.sub_category_ids.length === 1 &&
        r.sub_category_ids[0] === dominantIds[0]
    );
  }

  const dominantDims = dominantIds
    .map((id) => dimensions.find((d) => d.sub_category_id === id))
    .filter((d): d is PsychometricDimensionSummary => Boolean(d));
  const weakDims = activeDims.filter((d) => !d.is_passing_dimension);

  const dominantTitle =
    matchedRule?.title?.trim() ||
    (dominantPatternType === 'balanced'
      ? activeDims.length > 0
        ? `Relatif Seimbang (${activeDims.map((d) => d.code).join(' – ')})`
        : 'Belum Ada Profil Dimensi'
      : dominantDims.map((d) => d.code).join(' – '));

  let interpretation = matchedRule?.interpretation?.trim() || '';
  if (!interpretation && activeDims.length > 0) {
    if (dominantPatternType === 'balanced') {
      interpretation = `Kandidat menunjukkan kecenderungan dimensi yang relatif berimbang pada ${activeDims
        .map((d) => `${d.code} (${d.average_score.toFixed(2)})`)
        .join(', ')}.`;
    } else {
      const strongText = dominantDims
        .map((d) => `${d.name} (${d.code}: ${d.average_score.toFixed(2)})`)
        .join(', ');
      const weakText =
        weakDims.length > 0
          ? ` Namun, dimensi ${weakDims
              .map((d) => `${d.code} (${d.average_score.toFixed(2)})`)
              .join(', ')} masih perlu diperkuat.`
          : '';
      interpretation = `Kandidat cenderung menonjol pada ${strongText}.${weakText}`;
    }
  }

  let recommendation = matchedRule?.recommendation?.trim() || '';
  if (!recommendation && activeDims.length > 0) {
    const tierNote = matchedTier?.description ? `${matchedTier.description} ` : '';
    const focusDev =
      weakDims.length > 0
        ? `Prioritaskan coaching dan evaluasi berkala pada dimensi ${weakDims
            .map((d) => d.name)
            .join(', ')}.`
        : 'Pertahankan konsistensi perilaku di seluruh dimensi yang sudah memenuhi standar.';
    recommendation = `${tierNote}${focusDev}`.trim();
  }

  // Optional expected priority alignment check
  let priorityAlignmentNote: string | undefined;
  const expectedOrder = (cfg.expected_priority_order || []).filter((id) =>
    dimensions.some((d) => d.sub_category_id === id && d.answered_count > 0)
  );
  if (expectedOrder.length > 0 && activeDims.length > 0) {
    const expectedTop = dimensions.find((d) => d.sub_category_id === expectedOrder[0]);
    const actualTop = activeDims[0];
    if (expectedTop) {
      if (dominantIds.includes(expectedTop.sub_category_id)) {
        priorityAlignmentNote = `Selaras dengan prioritas utama posisi (${expectedTop.code} — ${expectedTop.name}).`;
      } else {
        priorityAlignmentNote = `Kecenderungan tertinggi saat ini pada ${actualTop.code} (${actualTop.average_score.toFixed(
          2
        )}), sedangkan prioritas utama posisi yang diharapkan adalah ${expectedTop.code} (${expectedTop.average_score.toFixed(
          2
        )}).`;
      }
    }
  }

  // Critical Factor Guardrail Evaluation
  const criticalWarnings: string[] = [];
  if (criticalCfg?.enabled) {
    const minSafe = criticalCfg.min_passing_avg ?? 2.5;
    const seriousGap = criticalCfg.serious_gap_avg ?? 1.75;
    const failedCritical = dimensions.filter(
      (d) => d.is_critical && d.answered_count > 0 && d.average_score < minSafe
    );
    const seriousCritical = failedCritical.filter(
      (d) => d.average_score < seriousGap
    );

    if (failedCritical.length > 0) {
      criticalWarnings.push(
        `Perlu perhatian pada ${failedCritical.length} dimensi kritis di bawah batas ${minSafe.toFixed(
          2
        )}: ${failedCritical
          .map((d) => `${d.code} (${d.average_score.toFixed(2)})`)
          .join(', ')}.`
      );
    }
    if (seriousCritical.length > 0) {
      criticalWarnings.push(
        `Kesenjangan serius (< ${seriousGap.toFixed(2)}) pada: ${seriousCritical
          .map((d) => `${d.code} (${d.average_score.toFixed(2)})`)
          .join(', ')} — perlu evaluasi mendalam sebelum penugasan operasional.`
      );
    }

    const multiFailThreshold = criticalCfg.multi_fail_threshold ?? 0;
    const capLabel = (criticalCfg.capped_readiness_label || '').trim();

    if (multiFailThreshold > 0 && failedCritical.length >= multiFailThreshold && capLabel) {
      const capIdx = sortedTiers.findIndex(
        (t) => t.label.trim().toLowerCase() === capLabel.toLowerCase()
      );
      if (capIdx >= 0 && (finalTierIdx < 0 || finalTierIdx > capIdx)) {
        finalTierIdx = capIdx;
        finalReadinessLabel = sortedTiers[capIdx].label;
        isPassing = sortedTiers[capIdx].is_passing;
        wasDowngradedByCritical = true;
      } else if (capIdx < 0) {
        finalReadinessLabel = capLabel;
        wasDowngradedByCritical = true;
      }
    } else if (
      failedCritical.length >= 1 &&
      criticalCfg.block_top_tier_on_single_fail &&
      sortedTiers.length > 1 &&
      finalTierIdx === sortedTiers.length - 1
    ) {
      if (criticalCfg.top_tier_action === 'downgrade_one') {
        finalTierIdx = sortedTiers.length - 2;
        finalReadinessLabel = sortedTiers[finalTierIdx].label;
        isPassing = sortedTiers[finalTierIdx].is_passing;
        wasDowngradedByCritical = true;
      } else {
        finalReadinessLabel = `${initialReadinessLabel} – SUBJECT TO CRITICAL FACTORS`;
        wasDowngradedByCritical = true;
      }
    }
  }

  const displayTotalLabel =
    cfg.total_score_mode === 'raw_sum'
      ? `${rawTotalScore} / ${rawMaxScore}`
      : `${effectiveNormalizedTotal} / 100`;

  return {
    total_score_mode: cfg.total_score_mode,
    raw_total_score: rawTotalScore,
    raw_max_score: rawMaxScore,
    normalized_total_score: effectiveNormalizedTotal,
    display_total_label: displayTotalLabel,
    initial_readiness_label: initialReadinessLabel,
    final_readiness_label: finalReadinessLabel,
    is_passing: isPassing,
    show_profile_to_participant: Boolean(cfg.show_profile_to_participant),
    dimensions,
    dominant_dimension_ids: dominantIds,
    dominant_pattern_type: dominantPatternType,
    dominant_title: dominantTitle,
    interpretation,
    recommendation,
    priority_alignment_note: priorityAlignmentNote,
    critical_warnings: criticalWarnings,
    was_downgraded_by_critical: wasDowngradedByCritical,
    excluded_essay_count: excludedEssayCount,
  };
}

export function getScaleMax(scale: StandardScoreScale): number {
  if (scale === '1-4') return 4;
  if (scale === '1-5') return 5;
  return 100;
}

export function getScaleLabel(scale: StandardScoreScale): string {
  if (scale === '1-4') return '1–4';
  if (scale === '1-5') return '1–5';
  return '0–100';
}

export function resolveEffectiveStandardScale(
  standard?: Pick<AssessmentStandard, 'score_scale' | 'mode' | 'passing_score'> | null,
  explicitScale?: StandardScoreScale,
  modeOverride?: AssessmentStandard['mode'],
  sampleThreshold?: number
): StandardScoreScale {
  if (
    explicitScale === '0-100' ||
    explicitScale === '1-4' ||
    explicitScale === '1-5'
  ) {
    return explicitScale;
  }
  if (
    standard?.score_scale === '0-100' ||
    standard?.score_scale === '1-4' ||
    standard?.score_scale === '1-5'
  ) {
    return standard.score_scale;
  }
  const effectiveMode = modeOverride ?? standard?.mode;
  const threshold = sampleThreshold ?? standard?.passing_score;
  // Legacy backward compatibility: old Batas Aman values <= 5 without score_scale were treated as 1-4
  if (effectiveMode === 'Batas Aman' && typeof threshold === 'number' && threshold <= 5) {
    return '1-4';
  }
  return '0-100';
}

export function toNormalized100(value: number, scale: StandardScoreScale): number {
  if (!Number.isFinite(value)) return 0;
  const max = getScaleMax(scale);
  if (max <= 0) return 0;
  return Number(((value / max) * 100).toFixed(2));
}

export function fromNormalized100(
  score100: number,
  scale: StandardScoreScale
): number {
  if (!Number.isFinite(score100)) return 0;
  const max = getScaleMax(scale);
  return Number(((score100 / 100) * max).toFixed(2));
}

export function convertValueBetweenScales(
  value: number,
  fromScale: StandardScoreScale,
  toScale: StandardScoreScale
): number {
  if (!Number.isFinite(value)) return 0;
  if (fromScale === toScale) return Number(value.toFixed(2));
  const score100 = toNormalized100(value, fromScale);
  return fromNormalized100(score100, toScale);
}

export function formatScoreInScale(
  score100: number,
  scale: StandardScoreScale
): string {
  const max = getScaleMax(scale);
  if (scale === '0-100') return `${Number(score100.toFixed(2))}`;
  const converted = fromNormalized100(score100, scale);
  return `${converted.toFixed(2)} / ${max}`;
}

function evaluateRuleByMode(
  score100: number,
  mode: AssessmentStandard['mode'],
  scale: StandardScoreScale,
  passingScore: number | undefined,
  intervals: StandardInterval[] | undefined
): { isPassing: boolean; label: string; targetSummary: string } {
  const max = getScaleMax(scale);
  const eps = 0.01;

  if (mode === 'Batas Aman') {
    const fallbackThreshold = scale === '0-100' ? 75 : scale === '1-5' ? 3.75 : 3;
    const rawThreshold =
      typeof passingScore === 'number' && Number.isFinite(passingScore)
        ? passingScore
        : fallbackThreshold;
    const normalizedThreshold = toNormalized100(rawThreshold, scale);
    const isPassing = score100 + eps >= normalizedThreshold;
    const targetSummary =
      scale === '0-100'
        ? `≥ ${normalizedThreshold.toFixed(1)}`
        : `≥ ${rawThreshold.toFixed(2)} / ${max} (${normalizedThreshold.toFixed(1)})`;
    return {
      isPassing,
      label: isPassing
        ? `Lulus (Batas Aman ${targetSummary})`
        : `Tidak Lulus (< ${
            scale === '0-100'
              ? normalizedThreshold.toFixed(1)
              : `${rawThreshold.toFixed(2)} / ${max}`
          })`,
      targetSummary,
    };
  }

  const list = intervals || [];
  const matched = list.find((inv) => {
    const min100 = toNormalized100(inv.min_score, scale);
    const max100 = toNormalized100(inv.max_score, scale);
    return score100 + eps >= min100 && score100 - eps <= max100;
  });

  const passingInterval = list
    .filter((inv) => inv.is_passing)
    .sort((a, b) => a.min_score - b.min_score)[0];
  const targetSummary = passingInterval
    ? scale === '0-100'
      ? `Lulus: ≥ ${passingInterval.min_score}`
      : `Lulus: ≥ ${Number(passingInterval.min_score).toFixed(2)} / ${max} (${toNormalized100(passingInterval.min_score, scale).toFixed(1)})`
    : scale === '0-100'
      ? '≥ 70'
      : `≥ ${fromNormalized100(70, scale).toFixed(2)} / ${max} (70.0)`;

  if (matched) {
    return { isPassing: matched.is_passing, label: matched.label, targetSummary };
  }
  return {
    isPassing: score100 >= 70,
    label: score100 >= 70 ? 'Memenuhi Standar' : 'Perlu Pembinaan',
    targetSummary,
  };
}

export function evaluateStandard(
  score: number,
  standard: AssessmentStandard | undefined
): { isPassing: boolean; label: string; scale: StandardScoreScale } {
  if (!standard) {
    return {
      isPassing: score >= 70,
      label: score >= 70 ? 'Memenuhi Standar Umum' : 'Di Bawah Standar Umum',
      scale: '0-100',
    };
  }

  const scale = resolveEffectiveStandardScale(standard);
  const res = evaluateRuleByMode(
    score,
    standard.mode,
    scale,
    standard.passing_score,
    standard.intervals
  );
  return {
    isPassing: res.isPassing,
    label: res.label,
    scale,
  };
}

export function computeQuestionGroupBreakdowns(
  completedAssignments: AssessmentAssignment[],
  db: AppDatabaseState,
  standard: AssessmentStandard | undefined,
  assessment: Assessment
): QuestionGroupScoreBreakdown[] {
  if (!standard || !standard.use_group_standards) {
    return [];
  }

  const mainScale = resolveEffectiveStandardScale(standard);
  const configuredRules = standard.question_group_standards || [];
  const ruleMap = new Map<string, QuestionGroupStandardRule>();
  const orderedGroupIds: string[] = [];
  const addGroupId = (gid: string) => {
    const trimmed = (gid || '').trim();
    if (trimmed && !orderedGroupIds.includes(trimmed)) {
      orderedGroupIds.push(trimmed);
    }
  };

  for (const r of configuredRules) {
    if (!r.question_group_id) continue;
    ruleMap.set(r.question_group_id, r);
    addGroupId(r.question_group_id);
  }
  for (const blk of assessment.question_blocks || []) {
    addGroupId(blk.question_group_id);
  }

  const questionMap = new Map<string, Question>();
  for (const q of db.questions) {
    questionMap.set(q.id, q);
  }

  // Per group: average normalized 0-100 score per completed assignment, then average across assignments
  const assignmentGroupStats = new Map<
    string,
    { scoreSums: number[]; answeredCounts: number[]; excludedEssayCounts: number[]; allEssay: boolean }
  >();

  const ensureStat = (gid: string) => {
    let s = assignmentGroupStats.get(gid);
    if (!s) {
      s = { scoreSums: [], answeredCounts: [], excludedEssayCounts: [], allEssay: true };
      assignmentGroupStats.set(gid, s);
    }
    return s;
  };

  for (const asg of completedAssignments) {
    const perGroup = new Map<
      string,
      { total: number; count: number; excludedEssay: number; sawNonEssay: boolean }
    >();

    for (const ans of asg.answers || []) {
      const q = questionMap.get(ans.question_id);
      if (!q || !q.question_group_id) continue;
      addGroupId(q.question_group_id);

      let entry = perGroup.get(q.question_group_id);
      if (!entry) {
        entry = { total: 0, count: 0, excludedEssay: 0, sawNonEssay: false };
        perGroup.set(q.question_group_id, entry);
      }

      if (q.type === 'Essay') {
        if (ans.is_essay_graded && typeof ans.numeric_score === 'number') {
          entry.total += normalizeQuestionScore(q, ans.numeric_score, db.answer_options);
          entry.count += 1;
          entry.sawNonEssay = true;
        } else {
          entry.excludedEssay += 1;
        }
      } else {
        entry.sawNonEssay = true;
        if (typeof ans.numeric_score === 'number') {
          entry.total += normalizeQuestionScore(q, ans.numeric_score, db.answer_options);
          entry.count += 1;
        }
      }
    }

    for (const [gid, entry] of perGroup.entries()) {
      const st = ensureStat(gid);
      if (entry.sawNonEssay) st.allEssay = false;
      st.answeredCounts.push(entry.count);
      st.excludedEssayCounts.push(entry.excludedEssay);
      if (entry.count > 0) {
        st.scoreSums.push(entry.total / entry.count);
      }
    }
  }

  const breakdowns: QuestionGroupScoreBreakdown[] = [];

  for (const gid of orderedGroupIds) {
    const qg = db.question_groups.find((g) => g.id === gid);
    const groupName = qg?.name || gid;
    const rule = ruleMap.get(gid);
    const stat = assignmentGroupStats.get(gid);

    const groupQuestions = db.questions.filter((q) => q.question_group_id === gid);
    const groupIsOnlyEssay =
      groupQuestions.length > 0 && groupQuestions.every((q) => q.type === 'Essay');

    const effectiveRuleType =
      rule?.rule_type || (groupIsOnlyEssay ? 'excluded_qualitative' : 'inherit_main');

    const answeredCount = stat
      ? Math.round(
          stat.answeredCounts.reduce((a, b) => a + b, 0) /
            Math.max(1, stat.answeredCounts.length)
        )
      : 0;
    const excludedEssayCount = stat
      ? Math.round(
          stat.excludedEssayCounts.reduce((a, b) => a + b, 0) /
            Math.max(1, stat.excludedEssayCounts.length)
        )
      : 0;

    const avgScore100 =
      stat && stat.scoreSums.length > 0
        ? Number(
            (
              stat.scoreSums.reduce((a, b) => a + b, 0) / stat.scoreSums.length
            ).toFixed(2)
          )
        : null;

    const effectiveMode: StandardMode =
      effectiveRuleType === 'custom' && rule?.mode ? rule.mode : standard.mode;

    const ruleScale =
      effectiveMode === 'Psikotest / Profiling Dimensi'
        ? '0-100'
        : effectiveRuleType === 'custom'
          ? resolveEffectiveStandardScale(
              standard,
              rule?.score_scale,
              effectiveMode,
              rule?.passing_score
            )
          : mainScale;

    if (effectiveRuleType === 'excluded_qualitative') {
      breakdowns.push({
        question_group_id: gid,
        group_name: groupName,
        score: null,
        score_scale: ruleScale,
        score_in_scale: null,
        answered_count: answeredCount,
        excluded_essay_count: excludedEssayCount || (groupIsOnlyEssay ? groupQuestions.length : 0),
        rule_type: 'excluded_qualitative',
        effective_mode: effectiveMode,
        standard_label: 'Kualitatif (Tanpa Standar)',
        target_summary: rule?.note?.trim() || 'Penilaian kualitatif',
        is_passing: null,
      });
      continue;
    }

    // Per-group Psychometric / Profiling Dimensi evaluation (strictly isolated to this group's questions)
    if (effectiveMode === 'Psikotest / Profiling Dimensi') {
      const groupPsychCfg =
        effectiveRuleType === 'custom'
          ? rule?.psychometric_config
          : standard.psychometric_config;

      if (groupPsychCfg) {
        const syntheticStandard: AssessmentStandard = {
          ...standard,
          mode: 'Psikotest / Profiling Dimensi',
          score_scale: '0-100',
          intervals:
            effectiveRuleType === 'custom' && rule?.intervals && rule.intervals.length > 0
              ? rule.intervals
              : standard.intervals || [],
          psychometric_config: {
            ...groupPsychCfg,
            question_group_id: gid,
          },
        };
        const psychRes = evaluatePsychometricProfile(
          completedAssignments,
          db,
          syntheticStandard,
          null,
          'weighted_80_20',
          gid
        );
        if (psychRes && answeredCount > 0) {
          breakdowns.push({
            question_group_id: gid,
            group_name: groupName,
            score: psychRes.normalized_total_score,
            score_scale: '0-100',
            score_in_scale: psychRes.normalized_total_score,
            answered_count: answeredCount,
            excluded_essay_count: psychRes.excluded_essay_count || excludedEssayCount,
            rule_type: effectiveRuleType,
            effective_mode: 'Psikotest / Profiling Dimensi',
            standard_label: psychRes.final_readiness_label,
            target_summary:
              psychRes.total_score_mode === 'raw_sum'
                ? `Psikotest · Skor Mentah (${psychRes.display_total_label})`
                : 'Psikotest · Profiling Dimensi (0–100)',
            is_passing: psychRes.is_passing,
            psychometric_profile: psychRes,
          });
          continue;
        }
      }
    }

    if (avgScore100 === null) {
      breakdowns.push({
        question_group_id: gid,
        group_name: groupName,
        score: null,
        score_scale: ruleScale,
        score_in_scale: null,
        answered_count: answeredCount,
        excluded_essay_count: excludedEssayCount,
        rule_type: effectiveRuleType,
        effective_mode: effectiveMode,
        standard_label: 'Belum Ada Skor',
        target_summary: '-',
        is_passing: null,
      });
      continue;
    }

    const fallbackEvalMode: StandardMode =
      effectiveMode === 'Psikotest / Profiling Dimensi'
        ? 'Matriks Interval'
        : effectiveMode;

    const evalRes =
      effectiveRuleType === 'custom'
        ? evaluateRuleByMode(
            avgScore100,
            fallbackEvalMode,
            ruleScale,
            rule?.passing_score,
            rule?.intervals
          )
        : evaluateRuleByMode(
            avgScore100,
            standard.mode === 'Psikotest / Profiling Dimensi'
              ? 'Matriks Interval'
              : standard.mode,
            mainScale,
            standard.passing_score,
            standard.intervals
          );

    breakdowns.push({
      question_group_id: gid,
      group_name: groupName,
      score: avgScore100,
      score_scale: ruleScale,
      score_in_scale:
        ruleScale === '0-100' ? avgScore100 : fromNormalized100(avgScore100, ruleScale),
      answered_count: answeredCount,
      excluded_essay_count: excludedEssayCount,
      rule_type: effectiveRuleType,
      effective_mode: effectiveMode,
      standard_label: evalRes.label,
      target_summary: evalRes.targetSummary,
      is_passing: evalRes.isPassing,
    });
  }

  return breakdowns;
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

    const frozenStoreId =
      assignments.find((a) => a.target_store_id_snapshot)?.target_store_id_snapshot ||
      schedule.target_store_id ||
      employee.store_id;

    // Role scope check (visible to both the evaluated snapshot store and employee's current store)
    if (currentUser.role === 'User' && employee.nip !== currentUser.nip) continue;
    if (
      visibleStoreIds &&
      !visibleStoreIds.includes(employee.store_id) &&
      !visibleStoreIds.includes(frozenStoreId)
    ) {
      continue;
    }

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
    let scoredQuestionCountSum = 0;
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
        scoredQuestionCountSum += res.scoredQuestionCount;
      }
      assessorEntries.push({
        nip: asg.assessor_nip,
        name: assessor ? assessor.name : asg.assessor_nip,
        score: res.score,
      });
    }

    if (scoreCount === 0) continue;

    const questionnaireScore = Number((scoreSum / scoreCount).toFixed(2));
    const avgScoredQuestionCount = scoredQuestionCountSum / scoreCount;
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
    const presenceScoringMode: PresenceScoringMode =
      schedule.presence_scoring_mode === 'equal_question'
        ? 'equal_question'
        : 'weighted_80_20';
    const finalScore = computeScoreWithPresence(
      questionnaireScore,
      presenceScore,
      avgScoredQuestionCount,
      presenceScoringMode
    );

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

    const completedAssignments = assignments.filter((a) => a.status === 'completed');
    const psychometricProfile =
      standard?.mode === 'Psikotest / Profiling Dimensi' && standard.psychometric_config
        ? evaluatePsychometricProfile(
            completedAssignments,
            db,
            standard,
            presenceScore,
            presenceScoringMode
          )
        : null;

    const effectiveQuestionnaireScore = psychometricProfile
      ? psychometricProfile.normalized_total_score
      : questionnaireScore;
    const effectiveFinalScore = psychometricProfile
      ? psychometricProfile.normalized_total_score
      : finalScore;
    const effectiveStandardScale: StandardScoreScale = psychometricProfile
      ? '0-100'
      : resolveEffectiveStandardScale(standard);
    const evalResult = psychometricProfile
      ? {
          isPassing: psychometricProfile.is_passing,
          label: psychometricProfile.final_readiness_label,
          scale: '0-100' as StandardScoreScale,
        }
      : evaluateStandard(effectiveFinalScore, standard);
    const groupBreakdowns = computeQuestionGroupBreakdowns(
      completedAssignments,
      db,
      standard,
      assessment
    );
    const evaluatedGroupCount = groupBreakdowns.filter((b) => b.is_passing !== null).length;
    const failingGroupCount = groupBreakdowns.filter((b) => b.is_passing === false).length;

    const store = db.stores.find((s) => s.id === frozenStoreId);
    const resolvedAreaId = store
      ? (store.area_id || '').trim()
      : (employee.area_id || '').trim();
    const area = resolvedAreaId
      ? db.areas.find((a) => a.id === resolvedAreaId)
      : undefined;
    const position = db.positions.find((p) => p.id === frozenPositionId);
    const ag = db.assessment_groups.find((g) => g.id === assessment.assessment_group_id);

    rows.push({
      employee,
      storeName: store ? formatStoreLabel(store) : frozenStoreId,
      areaName: area ? formatAreaLabel(area) : resolvedAreaId || '',
      positionName: position ? formatPositionLabel(position) : frozenPositionId,
      assessmentId: assessment.id,
      assessmentName: assessment.name,
      assessmentGroupId: assessment.assessment_group_id,
      assessmentGroupName: ag?.name || assessment.assessment_group_id,
      scheduleId: schedule.id,
      stageLabel: schedule.stage_label?.trim() || undefined,
      trackingMonthNumber: schedule.tracking_month_number,
      effectivePositionId: frozenPositionId,
      effectiveEmploymentStatus: frozenEmploymentStatus,
      periodLabel: schedule.period_label,
      periodType: schedule.period_type,
      year: schedule.year,
      quarter: schedule.quarter,
      semester: schedule.semester,
      month: schedule.month,
      questionnaireScore: effectiveQuestionnaireScore,
      presenceScore,
      finalScore: effectiveFinalScore,
      rawScore: psychometricProfile?.raw_total_score ?? null,
      rawMaxScore: psychometricProfile?.raw_max_score ?? null,
      totalScoreMode: psychometricProfile?.total_score_mode,
      psychometricProfile,
      isPassing: evalResult.isPassing,
      standardLabel: evalResult.label,
      standardScale: effectiveStandardScale,
      finalScoreInStandardScale:
        effectiveStandardScale === '0-100'
          ? effectiveFinalScore
          : fromNormalized100(effectiveFinalScore, effectiveStandardScale),
      groupBreakdowns,
      failingGroupCount,
      evaluatedGroupCount,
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
  groupAssessmentId: string,
  options?: {
    stageLabel?: string;
    trackingMonthNumber?: number;
  }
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

  const filterStage = options?.stageLabel?.trim() || '';
  const filterTrackingMonth =
    options?.trackingMonthNumber && options.trackingMonthNumber >= 1
      ? options.trackingMonthNumber
      : undefined;

  for (const emp of targetEmployees) {
    const empScores = allStandalone.filter(
      (s) =>
        s.employee.nip === emp.nip &&
        (ga.position_ids.length === 0 || ga.position_ids.includes(s.effectivePositionId)) &&
        (!filterStage || (s.stageLabel || '') === filterStage) &&
        (!filterTrackingMonth || s.trackingMonthNumber === filterTrackingMonth)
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
        breakdownItems: string[];
      }[] = [];

      for (const comp of ga.components) {
        const matchingRows = empScores.filter((row) => {
          if (row.assessmentGroupId !== comp.assessment_group_id) return false;
          return doesScheduleMatchQuarter(
            {
              periodLabel: row.periodLabel,
              periodType: row.periodType,
              year: row.year,
              quarter: row.quarter,
              month: row.month,
              semester: row.semester,
            },
            pLabel,
            yrNum,
            quarterNum as 1 | 2 | 3 | 4
          );
        });

        if (matchingRows.length > 0) {
          const avgComp =
            matchingRows.reduce((acc, cur) => acc + cur.finalScore, 0) /
            matchingRows.length;
          const agName =
            db.assessment_groups.find((g) => g.id === comp.assessment_group_id)?.name ||
            comp.assessment_group_id;
          const sortedBreakdown = [...matchingRows]
            .filter((r) => Boolean(r.stageLabel) || Boolean(r.trackingMonthNumber))
            .sort(
              (a, b) =>
                (a.trackingMonthNumber ?? 999) - (b.trackingMonthNumber ?? 999)
            )
            .map((r) => {
              const tags = [
                r.stageLabel || '',
                r.trackingMonthNumber ? `Bulan ke-${r.trackingMonthNumber}` : '',
              ]
                .filter(Boolean)
                .join(' · ');
              return `${tags}: ${r.finalScore}`;
            });
          availableComponentScores.push({
            compId: comp.id,
            agId: comp.assessment_group_id,
            agName,
            weight: comp.base_weight,
            score: avgComp,
            isTrigger: comp.is_trigger,
            breakdownItems: sortedBreakdown,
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
      const trackingBreakdown = availableComponentScores.flatMap(
        (c) => c.breakdownItems
      );
      const redistributionText =
        missingCount > 0
          ? `Redistribusi bobot aktif (${availableComponentScores.length}/${ga.components.length} komponen)`
          : '';
      const breakdownText =
        trackingBreakdown.length > 0 ? trackingBreakdown.join(' | ') : '';
      const combinedNote = [redistributionText, breakdownText]
        .filter(Boolean)
        .join(' · ');

      periodCells[pLabel] = {
        periodLabel: pLabel,
        score: finalPeriodScore,
        isEligible,
        triggeredSanction,
        usedComponents: availableComponentScores.map((c) => c.agName),
        redistributedWeightNote: combinedNote || undefined,
        trackingBreakdown: trackingBreakdown.length > 0 ? trackingBreakdown : undefined,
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
    const resolvedAreaId = store
      ? (store.area_id || '').trim()
      : (emp.area_id || '').trim();
    const area = resolvedAreaId
      ? db.areas.find((a) => a.id === resolvedAreaId)
      : undefined;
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
      areaName: area ? formatAreaLabel(area) : resolvedAreaId || '',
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
export interface QuarterlyAssessorIdentity {
  status: string;
  position_id: string;
  store_id: string;
}

export interface AssessorBalanceState {
  positionPickCounts: Map<string, number>;
  employeePickCounts: Map<string, number>;
}

export function createAssessorBalanceState(): AssessorBalanceState {
  return {
    positionPickCounts: new Map<string, number>(),
    employeePickCounts: new Map<string, number>(),
  };
}

/**
 * Resolve eligible random assessors for a target employee based on composition rules.
 * - Enforces employee assessment permissions (`isEmployeeCanAssess`).
 * - Supports alternative position slots (`assessor_position_slots`, e.g. SPV / JS sharing 1 slot)
 *   picking randomly & proportionally across targets via `balanceState`.
 * - Redistributes unfilled slot deficits round-robin across remaining slots with candidates.
 */
export function pickRandomAssessors(
  target: Employee,
  schedule: Pick<ScheduledAssessment, 'target_store_id' | 'target_position_id'>,
  assessment: AppDatabaseState['assessments'][number],
  db: AppDatabaseState,
  targetPositionOverride?: string,
  assessorIdentityMap?: Map<string, QuarterlyAssessorIdentity>,
  balanceState?: AssessorBalanceState
): Employee[] {
  const balance = balanceState || createAssessorBalanceState();
  const quota = Math.max(1, assessment.assessor_quota || 1);
  const effectiveTargetStore =
    schedule.target_store_id || getEmployeeEffectiveAssessmentStoreId(target) || '';
  const effectiveTargetPositionId =
    targetPositionOverride || schedule.target_position_id || target.position_id;
  const allPositionIds = db.positions.map((p) => p.id);

  if (assessment.assessor_rules.length === 0) {
    const fallbackCandidates = shuffleCopy(
      db.employees.filter((emp) => {
        if (!isEmployeeCanAssess(emp) || emp.nip === target.nip) return false;
        const empStore =
          assessorIdentityMap?.get(emp.nip)?.store_id ||
          getEmployeeEffectiveAssessmentStoreId(emp);
        if (!assessment.allow_cross_placement_assessor && empStore !== effectiveTargetStore) {
          return false;
        }
        return empStore === effectiveTargetStore;
      })
    ).sort(
      (a, b) =>
        (balance.employeePickCounts.get(a.nip) || 0) -
        (balance.employeePickCounts.get(b.nip) || 0)
    );
    const chosenFallback = fallbackCandidates.slice(0, quota);
    for (const emp of chosenFallback) {
      balance.employeePickCounts.set(
        emp.nip,
        (balance.employeePickCounts.get(emp.nip) || 0) + 1
      );
    }
    return chosenFallback;
  }

  const matchingRules = assessment.assessor_rules.filter(
    (rule) =>
      rule.target_position_ids.length === 0 ||
      rule.target_position_ids.includes(effectiveTargetPositionId)
  );

  if (matchingRules.length === 0) return [];

  const getRuleStores = (
    rule: AppDatabaseState['assessments'][number]['assessor_rules'][number]
  ) => {
    if (rule.assessor_store_ids && rule.assessor_store_ids.length > 0) {
      return rule.assessor_store_ids;
    }
    return rule.assessor_store_id ? [rule.assessor_store_id] : ['ALL'];
  };

  const allPositionIdSet = new Set(allPositionIds);

  const getRulePositions = (
    rule: AppDatabaseState['assessments'][number]['assessor_rules'][number]
  ) => {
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

  const getRuleQualifiedPositions = (
    rule: AppDatabaseState['assessments'][number]['assessor_rules'][number]
  ) => {
    const qualified = new Set(getRulePositions(rule));
    for (const altGroup of rule.assessor_position_slots || []) {
      for (const pid of altGroup) {
        if (pid && allPositionIdSet.has(pid)) {
          qualified.add(pid);
        }
      }
    }
    return Array.from(qualified);
  };

  // Evaluate each candidate's active (status, position_id) pairs independently
  // so official roles (e.g. Karyawan ADM) and active parallel roles (Magang JS / PLT SPV)
  // remain strictly isolated per rule. When assessorIdentityMap is provided (TW mode),
  // use the resolved 3-month assessor position paired with actual M3 status & store.
  const matchedPositionsByNip = new Map<string, string[]>();
  const candidates: Employee[] = [];

  for (const emp of db.employees) {
    if (!isEmployeeCanAssess(emp) || emp.nip === target.nip) continue;
    const qIdentity = assessorIdentityMap?.get(emp.nip);
    const empStoreId =
      qIdentity?.store_id || getEmployeeEffectiveAssessmentStoreId(emp);
    if (!assessment.allow_cross_placement_assessor && empStoreId !== effectiveTargetStore) {
      continue;
    }

    const rolePairs: EmployeeRolePair[] = qIdentity
      ? [
          {
            status: qIdentity.status,
            position_id: qIdentity.position_id,
            isParallel: false,
          },
        ]
      : getEmployeeActiveRolePairs(emp);
    const qualifiedPosIds = new Set<string>();

    for (const rule of matchingRules) {
      const ruleStores = getRuleStores(rule);
      const storeMatch =
        ruleStores.length === 0 ||
        ruleStores.includes('ALL') ||
        ruleStores.includes(empStoreId);
      if (!storeMatch) continue;

      const rulePositions = getRuleQualifiedPositions(rule);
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

  // Build effective position slots from matching rules:
  // - Each primary position in `assessor_position_ids` acts as a slot anchor.
  // - If `assessor_position_slots` has an anchored group `[anchorPosId, alt1, ...]`,
  //   all listed positions (including master positions outside primary slots) share that 1 slot.
  // - Preserves legacy collapse when an older rule has more primary positions than quota.
  const effectiveSlots: string[][] = [];
  const coveredAnchors = new Set<string>();

  for (const rule of matchingRules) {
    const rulePosIds = getRulePositions(rule);
    const rulePosSet = new Set(rulePosIds);
    const altSlots = rule.assessor_position_slots || [];
    const isLegacyMergeMode = rulePosIds.length > quota;

    if (isLegacyMergeMode) {
      const legacyCovered = new Set<string>();
      for (const altGroup of altSlots) {
        const validMembers = Array.from(
          new Set(
            altGroup.filter((pid) => allPositionIdSet.has(pid) && !legacyCovered.has(pid))
          )
        );
        if (validMembers.length >= 2) {
          validMembers.forEach((pid) => {
            if (rulePosSet.has(pid)) legacyCovered.add(pid);
          });
          effectiveSlots.push(validMembers);
        }
      }
      for (const pid of rulePosIds) {
        if (!legacyCovered.has(pid) && !coveredAnchors.has(pid)) {
          coveredAnchors.add(pid);
          effectiveSlots.push([pid]);
        }
      }
      continue;
    }

    for (const anchorPid of rulePosIds) {
      if (coveredAnchors.has(anchorPid)) continue;
      coveredAnchors.add(anchorPid);
      const anchoredGroup = altSlots.find(
        (g) => g.length >= 2 && g[0] === anchorPid
      );
      if (anchoredGroup) {
        const slotMembers = Array.from(
          new Set(
            [anchorPid, ...anchoredGroup.slice(1)].filter((pid) =>
              allPositionIdSet.has(pid)
            )
          )
        );
        effectiveSlots.push(slotMembers.length > 0 ? slotMembers : [anchorPid]);
      } else {
        effectiveSlots.push([anchorPid]);
      }
    }
  }

  if (effectiveSlots.length === 0) {
    const fallback = shuffleCopy(candidates)
      .sort(
        (a, b) =>
          (balance.employeePickCounts.get(a.nip) || 0) -
          (balance.employeePickCounts.get(b.nip) || 0)
      )
      .slice(0, quota);
    for (const emp of fallback) {
      balance.employeePickCounts.set(
        emp.nip,
        (balance.employeePickCounts.get(emp.nip) || 0) + 1
      );
    }
    return fallback;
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
  const pickedCountBySlot = new Map<number, number>();
  for (let i = 0; i < effectiveSlots.length; i++) {
    pickedCountBySlot.set(i, 0);
  }

  const getAvailableForPos = (posId: string): Employee[] =>
    (buckets.get(posId) || []).filter((emp) => !pickedNips.has(emp.nip));

  const getUniqueAvailableCountForSlot = (slotPositions: string[]): number => {
    const seen = new Set<string>();
    for (const pid of slotPositions) {
      for (const emp of getAvailableForPos(pid)) {
        seen.add(emp.nip);
      }
    }
    return seen.size;
  };

  const pickOneFromSlot = (slotIdx: number): Employee | null => {
    const slotPositions = effectiveSlots[slotIdx];
    const availablePositions = shuffleCopy(slotPositions).filter(
      (pid) => getAvailableForPos(pid).length > 0
    );
    if (availablePositions.length === 0) return null;

    // Balance across positions inside alternative slots (e.g. SPV vs JS) so neither dominates
    availablePositions.sort(
      (a, b) =>
        (balance.positionPickCounts.get(a) || 0) -
        (balance.positionPickCounts.get(b) || 0)
    );

    const chosenPosId = availablePositions[0];
    const pool = [...getAvailableForPos(chosenPosId)].sort(
      (a, b) =>
        (balance.employeePickCounts.get(a.nip) || 0) -
        (balance.employeePickCounts.get(b.nip) || 0)
    );
    const chosen = pool[0];
    if (!chosen) return null;

    picked.push(chosen);
    pickedNips.add(chosen.nip);
    pickedCountBySlot.set(slotIdx, (pickedCountBySlot.get(slotIdx) || 0) + 1);
    balance.positionPickCounts.set(
      chosenPosId,
      (balance.positionPickCounts.get(chosenPosId) || 0) + 1
    );
    balance.employeePickCounts.set(
      chosen.nip,
      (balance.employeePickCounts.get(chosen.nip) || 0) + 1
    );
    return chosen;
  };

  // Stage 1: Initial proportional quota distribution across effective slots
  const baseCount = Math.floor(quota / effectiveSlots.length);
  const remainder = quota % effectiveSlots.length;
  const initialAlloc = new Map<number, number>();

  for (let i = 0; i < effectiveSlots.length; i++) {
    initialAlloc.set(i, baseCount);
  }

  if (remainder > 0) {
    const slotIndices = effectiveSlots.map((_, idx) => idx);
    const rankedForRemainder = shuffleCopy(slotIndices).sort(
      (a, b) =>
        getUniqueAvailableCountForSlot(effectiveSlots[b]) -
        getUniqueAvailableCountForSlot(effectiveSlots[a])
    );
    for (let i = 0; i < remainder; i++) {
      const sIdx = rankedForRemainder[i];
      initialAlloc.set(sIdx, (initialAlloc.get(sIdx) || 0) + 1);
    }
  }

  // Stage 2: Draw up to initial allocation for each slot
  for (let sIdx = 0; sIdx < effectiveSlots.length; sIdx++) {
    const targetSlots = initialAlloc.get(sIdx) || 0;
    for (let k = 0; k < targetSlots; k++) {
      const chosen = pickOneFromSlot(sIdx);
      if (!chosen) break;
    }
  }

  // Stage 3: Round-robin deficit reallocation across slots that still have eligible candidates
  // Picks the slot with the fewest selected assessors so far (spreading remaining quota evenly),
  // breaking ties by largest available pool then random order.
  while (picked.length < quota) {
    const slotIndices = shuffleCopy(effectiveSlots.map((_, idx) => idx));
    const rankedRemaining = slotIndices
      .map((sIdx) => ({
        sIdx,
        availCount: getUniqueAvailableCountForSlot(effectiveSlots[sIdx]),
        pickedSoFar: pickedCountBySlot.get(sIdx) || 0,
      }))
      .filter((entry) => entry.availCount > 0)
      .sort((a, b) => {
        if (a.pickedSoFar !== b.pickedSoFar) return a.pickedSoFar - b.pickedSoFar;
        return b.availCount - a.availCount;
      });

    if (rankedRemaining.length === 0) break;

    const chosen = pickOneFromSlot(rankedRemaining[0].sIdx);
    if (!chosen) break;
  }

  return picked;
}

const shuffleQuestions = <T,>(items: T[]): T[] => {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

/**
 * Resolve question IDs for an assignment based on block configuration (matrix sub-category x level, leveled, sub-category, full random, or manual).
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

    const targetCount = Math.max(1, Number(block.question_count || 1));

    if (!block.is_random && block.selected_question_ids.length > 0) {
      resultIds.push(...block.selected_question_ids.slice(0, targetCount));
      continue;
    }

    const pool = allQuestions.filter(
      (q) =>
        q.question_group_id === block.question_group_id &&
        (q.position_ids.length === 0 || q.position_ids.includes(targetPositionId))
    );

    const matrixCounts = block.sub_category_level_counts || {};
    const matrixEntries = Object.entries(matrixCounts).filter(
      ([, counts]) =>
        counts &&
        Math.max(0, Number(counts.easy || 0)) +
          Math.max(0, Number(counts.medium || 0)) +
          Math.max(0, Number(counts.hard || 0)) >
          0
    );
    const hasMatrixCounts = matrixEntries.length > 0;
    const hasLeveled = block.easy_count + block.medium_count + block.hard_count > 0;
    const subCatCounts = block.sub_category_counts || {};
    const hasSubCatCounts = Object.values(subCatCounts).some((c) => Number(c) > 0);

    const pickedSet = new Set<string>();
    const pickedForBlock: string[] = [];
    const takeFromCandidates = (candidates: Question[], count: number): number => {
      if (count <= 0) return 0;
      const available = shuffleQuestions(
        candidates.filter((q) => !pickedSet.has(q.id))
      ).slice(0, count);
      for (const q of available) {
        pickedSet.add(q.id);
        pickedForBlock.push(q.id);
      }
      return available.length;
    };

    if (hasMatrixCounts) {
      const subCatDeficits: Array<{ subCatId: string; missing: number }> = [];
      for (const [subCatId, counts] of matrixEntries) {
        let subCatMissing = 0;
        const levelTargets: Array<{ level: QuestionLevel; req: number }> = [
          { level: 'Menengah', req: Math.max(0, Number(counts.easy || 0)) },
          { level: 'Menengah-Sulit', req: Math.max(0, Number(counts.medium || 0)) },
          { level: 'Sulit', req: Math.max(0, Number(counts.hard || 0)) },
        ];
        for (const item of levelTargets) {
          if (item.req <= 0) continue;
          const candidates = pool.filter(
            (q) =>
              q.sub_category_id === subCatId &&
              normalizeQuestionLevel(q.level) === item.level
          );
          const taken = takeFromCandidates(candidates, item.req);
          if (taken < item.req) {
            subCatMissing += item.req - taken;
          }
        }
        if (subCatMissing > 0) {
          subCatDeficits.push({ subCatId, missing: subCatMissing });
        }
      }

      // Safe fallback pass 1: fill remaining deficit from same sub-category (any remaining level)
      let remainingDeficit = 0;
      for (const deficit of subCatDeficits) {
        const sameSubCandidates = pool.filter(
          (q) => q.sub_category_id === deficit.subCatId
        );
        const taken = takeFromCandidates(sameSubCandidates, deficit.missing);
        if (taken < deficit.missing) {
          remainingDeficit += deficit.missing - taken;
        }
      }

      // Safe fallback pass 2: fill any remaining deficit from remaining block pool up to targetCount
      const poolFillTarget = Math.max(
        0,
        Math.min(remainingDeficit, targetCount - pickedForBlock.length)
      );
      if (poolFillTarget > 0) {
        takeFromCandidates(pool, poolFillTarget);
      }

      resultIds.push(...pickedForBlock.slice(0, targetCount));
    } else if (hasLeveled) {
      takeFromCandidates(
        pool.filter((q) => normalizeQuestionLevel(q.level) === 'Menengah'),
        Math.max(0, block.easy_count)
      );
      takeFromCandidates(
        pool.filter((q) => normalizeQuestionLevel(q.level) === 'Menengah-Sulit'),
        Math.max(0, block.medium_count)
      );
      takeFromCandidates(
        pool.filter((q) => normalizeQuestionLevel(q.level) === 'Sulit'),
        Math.max(0, block.hard_count)
      );
      if (pickedForBlock.length < targetCount) {
        takeFromCandidates(pool, targetCount - pickedForBlock.length);
      }
      resultIds.push(...pickedForBlock.slice(0, targetCount));
    } else if (hasSubCatCounts) {
      for (const [subCatId, count] of Object.entries(subCatCounts)) {
        const n = Math.max(0, Number(count || 0));
        if (n <= 0) continue;
        takeFromCandidates(
          pool.filter((q) => q.sub_category_id === subCatId),
          n
        );
      }
      if (pickedForBlock.length < targetCount) {
        takeFromCandidates(pool, targetCount - pickedForBlock.length);
      }
      resultIds.push(...pickedForBlock.slice(0, targetCount));
    } else {
      resultIds.push(
        ...shuffleQuestions(pool)
          .slice(0, targetCount)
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
      resultIds.push(
        ...shuffleQuestions(fallbackPool)
          .slice(0, block.question_count)
          .map((q) => q.id)
      );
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

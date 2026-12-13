import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  ActivityLogEntry,
  AnswerOption,
  AppDatabaseState,
  Area,
  Assessment,
  AssessmentAssignment,
  AssessmentGroup,
  AssessmentQuestionAnswer,
  AssessmentQuestionBlock,
  AssessmentShareLog,
  AssessmentStandard,
  AssessorCompositionRule,
  AssessorVisibilityConfig,
  CustomOptionScoringMode,
  Employee,
  EmployeeHandlingStore,
  EmployeeRefreshProgram,
  EmploymentStatus,
  EmploymentStatusConfig,
  GroupAssessment,
  GroupAssessmentComponent,
  InternshipType,
  MonthlyMonitoringResult,
  Position,
  PresenceRubric,
  PresenceScoreScale,
  Question,
  QuestionAnswerSource,
  QuestionCustomOption,
  QuestionGroup,
  QuestionLevel,
  QuestionType,
  RefreshMonthlyLog,
  RefreshRoadmapMonth,
  SanctionType,
  ScheduledAssessment,
  Store,
  StorePresenceEntry,
  UserRole,
} from '../types';
import { asUuidOrNull, isUuid, newUuid } from '../utils/uuid';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

let preferSupabaseProxy = false;

function toSupabaseProxyUrl(rawUrl: string): string | null {
  if (!supabaseUrl || typeof window === 'undefined') return null;
  const base = supabaseUrl.replace(/\/+$/, '');
  if (!rawUrl.startsWith(base)) return null;
  const suffix = rawUrl.slice(base.length);
  return `${window.location.origin}/api/supabase${suffix.startsWith('/') ? suffix : `/${suffix}`}`;
}

async function resilientSupabaseFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const rawUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;

  const proxyUrl = toSupabaseProxyUrl(rawUrl);

  const runViaProxy = async (clonedReq?: Request): Promise<Response> => {
    if (!proxyUrl) throw new TypeError('Failed to fetch');
    if (clonedReq) {
      const hasBody =
        clonedReq.method !== 'GET' && clonedReq.method !== 'HEAD';
      const bodyBuffer = hasBody ? await clonedReq.arrayBuffer() : undefined;
      return window.fetch(proxyUrl, {
        method: clonedReq.method,
        headers: clonedReq.headers,
        body: bodyBuffer && bodyBuffer.byteLength > 0 ? bodyBuffer : undefined,
        signal: clonedReq.signal,
      });
    }
    return window.fetch(proxyUrl, init);
  };

  if (preferSupabaseProxy && proxyUrl) {
    return runViaProxy(input instanceof Request ? input : undefined);
  }

  const backupReq = input instanceof Request ? input.clone() : undefined;

  try {
    return await window.fetch(input, init);
  } catch (err) {
    if (proxyUrl && err instanceof TypeError && err.name !== 'AbortError') {
      try {
        const res = await runViaProxy(backupReq);
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (
          res.status !== 404 &&
          res.status !== 502 &&
          res.status !== 503 &&
          !ct.includes('text/html')
        ) {
          preferSupabaseProxy = true;
        }
        return res;
      } catch {
        throw err;
      }
    }
    throw err;
  }
}

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
      global: {
        fetch: resilientSupabaseFetch,
      },
    })
  : null;

const LEGACY_DEMO_STORAGE_KEY = 'penilaian_hod_demo_db_v1';

export const EMPTY_VISIBILITY_CONFIG: AssessorVisibilityConfig = {
  id: '1',
  superuser_can_view_manual_assessors: false,
  admin_allowed_assessment_group_ids: [],
  superuser_allowed_assessor_group_ids: [],
  admin_allowed_assessor_group_ids: [],
};

export const EMPTY_DATABASE_STATE: AppDatabaseState = {
  areas: [],
  stores: [],
  positions: [],
  employment_statuses: [],
  employees: [],
  employee_handling_stores: [],
  presence_rubrics: [],
  assessor_visibility_configs: EMPTY_VISIBILITY_CONFIG,
  answer_options: [],
  question_groups: [],
  questions: [],
  assessment_groups: [],
  assessment_standards: [],
  assessments: [],
  group_assessments: [],
  scheduled_assessments: [],
  assessment_assignments: [],
  store_presence_entries: [],
  assessment_share_logs: [],
  employee_refresh_programs: [],
  activity_logs: [],
};

export function clearLocalDummyStorage(): void {
  try {
    window.localStorage.removeItem(LEGACY_DEMO_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function normalizeRole(rawRole: unknown): UserRole {
  const s = String(rawRole || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  if (s === 'superadmin') return 'SuperAdmin';
  if (s === 'admin' || s === 'areaadmin' || s === 'hradmin') return 'Admin';
  if (s === 'superuser' || s === 'storemanager' || s === 'sm') return 'SuperUser';
  return 'User';
}

function normalizeEmploymentStatus(rawStatus: unknown): EmploymentStatus {
  const trimmed = String(rawStatus || '').trim();
  const s = trimmed.toLowerCase();
  if (!trimmed) return '';
  if (s === 'magang') return 'Magang';
  if (s === 'training') return 'Training';
  if (s === 'plt') return 'PLT';
  if (s === 'refresh') return 'Refresh';
  if (s === 'casual') return 'Casual';
  if (s === 'karyawan') return 'Karyawan';
  return trimmed;
}

function normalizeInternship(rawVal: unknown): InternshipType {
  const s = String(rawVal || '').trim().toLowerCase();
  if (s === 'training') return 'Training';
  if (s === 'magang') return 'Magang';
  return '';
}

const MONTH_NAMES_ID = [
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
];

function buildPeriodLabel(year: number, quarter?: number | null, month?: number | null): string {
  if (quarter && quarter >= 1 && quarter <= 4) return `TW${quarter} ${year}`;
  if (month && month >= 1 && month <= 12) return `${MONTH_NAMES_ID[month - 1]} ${year}`;
  return String(year || new Date().getFullYear());
}

export function mapAreaRow(row: Record<string, unknown>): Area {
  return {
    id: String(row.id ?? ''),
    code: String(row.code ?? row.kode ?? ''),
    name: String(row.name ?? row.nama ?? 'Area'),
    description: String(row.description ?? row.keterangan ?? ''),
  };
}

export function mapStoreRow(row: Record<string, unknown>): Store {
  return {
    id: String(row.id ?? ''),
    code: String(row.code ?? row.kode ?? ''),
    name: String(row.name ?? row.nama ?? 'Toko'),
    area_id: String(row.area_id ?? ''),
    description: String(row.description ?? row.keterangan ?? ''),
  };
}

export function mapPositionRow(row: Record<string, unknown>): Position {
  return {
    id: String(row.id ?? ''),
    code: String(row.code ?? row.kode ?? ''),
    name: String(row.name ?? row.nama ?? 'Posisi'),
    description: String(row.description ?? row.keterangan ?? ''),
  };
}

export function mapEmploymentStatusRow(
  row: Record<string, unknown>
): EmploymentStatusConfig {
  return {
    id: String(row.id ?? ''),
    name: String(row.name ?? row.nama ?? 'Karyawan'),
    description: String(row.description ?? row.keterangan ?? ''),
  };
}

export function mapEmployeeRow(row: Record<string, unknown>): Employee {
  return {
    nip: String(row.nip ?? row.id ?? ''),
    name: String(row.full_name ?? row.name ?? row.nama ?? row.email ?? 'Karyawan'),
    nickname: String(row.nickname ?? row.nama_panggilan ?? ''),
    position_id: String(row.position_id ?? ''),
    employment_status: normalizeEmploymentStatus(row.employment_status),
    internship_type: normalizeInternship(row.internship_type),
    join_date: String(row.join_date ?? '2026-01-01').slice(0, 10),
    birth_date: String(row.birth_date ?? '1995-01-01').slice(0, 10),
    store_id: String(row.store_id ?? ''),
    area_id: String(row.area_id ?? ''),
    phone: String(row.phone ?? ''),
    email: String(row.email ?? ''),
    role: normalizeRole(row.user_role ?? row.role),
    is_active: row.is_active !== false,
  };
}

export interface SupabaseFetchResult {
  data: AppDatabaseState;
  missingTables: string[];
  tableErrors: string[];
}

const SUPABASE_TABLES = [
  'areas',
  'stores',
  'positions',
  'employment_statuses',
  'employees',
  'employee_handling_stores',
  'attendance_score_rules',
  'assessor_visibility_configs',
  'answer_options',
  'question_groups',
  'questions',
  'assessment_groups',
  'assessment_standards',
  'assessments',
  'assessment_question_blocks',
  'assessment_assessor_rules',
  'grup_asesments',
  'grup_asesment_components',
  'grup_asesment_refresh_roadmaps',
  'scheduled_assessments',
  'scheduled_assessment_targets',
  'scheduled_assessment_assignments',
  'assessment_answers',
  'shared_assessment_results',
  'employee_refresh_programs',
  'employee_refresh_monthly_logs',
  'activity_logs',
] as const;

/**
 * Fetch all 25 normalized Supabase tables and assemble AppDatabaseState.
 * Zero local dummy fallback.
 */
export async function fetchDatabaseFromSupabase(): Promise<SupabaseFetchResult> {
  if (!supabase) {
    return {
      data: structuredClone(EMPTY_DATABASE_STATE),
      missingTables: [],
      tableErrors: ['Konfigurasi Supabase belum tersedia.'],
    };
  }

  const results = await Promise.all(
    SUPABASE_TABLES.map((tbl) =>
      tbl === 'assessor_visibility_configs'
        ? supabase!.from(tbl).select('*').limit(1)
        : supabase!.from(tbl).select('*')
    )
  );

  const missingTables: string[] = [];
  const tableErrors: string[] = [];

  const getRows = (tableName: (typeof SUPABASE_TABLES)[number]): Record<string, unknown>[] => {
    const idx = SUPABASE_TABLES.indexOf(tableName);
    const res = results[idx];
    if (res.error) {
      const msg = res.error.message || '';
      if (
        res.error.code === '42P01' ||
        res.error.code === 'PGRST205' ||
        msg.toLowerCase().includes('could not find the table') ||
        msg.toLowerCase().includes('does not exist')
      ) {
        missingTables.push(tableName);
      } else {
        tableErrors.push(`${tableName}: ${msg}`);
      }
      return [];
    }
    return ((res.data || []) as Record<string, unknown>[]);
  };

  const areas = getRows('areas').map(mapAreaRow);
  const stores = getRows('stores').map(mapStoreRow);
  const positions = getRows('positions').map(mapPositionRow);
  const employment_statuses = getRows('employment_statuses').map(mapEmploymentStatusRow);
  const employees = getRows('employees').map(mapEmployeeRow);

  const employee_handling_stores: EmployeeHandlingStore[] = getRows(
    'employee_handling_stores'
  ).map((r) => ({
    id: String(r.id ?? ''),
    employee_nip: String(r.employee_nip ?? ''),
    store_id: String(r.store_id ?? ''),
  }));

  const presence_rubrics: PresenceRubric[] = getRows('attendance_score_rules').map((r) => {
    const score = Number(r.score_value ?? 0);
    const scale: PresenceScoreScale =
      r.score_scale === '1-4' || r.score_scale === '0-100'
        ? r.score_scale
        : score > 0 && score <= 4
          ? '1-4'
          : '0-100';
    return {
      id: String(r.id ?? ''),
      name: String(r.label ?? ''),
      max_late_count: Number(r.max_late_count ?? 0),
      max_unexcused_absence: Number(r.max_unexcused_absent ?? 0),
      month_range_label: r.evaluation_months ? `${r.evaluation_months} Bulan` : '',
      score,
      score_scale: scale,
      notes: String(r.description ?? ''),
    };
  });

  const visRow = getRows('assessor_visibility_configs')[0];
  const assessor_visibility_configs: AssessorVisibilityConfig = visRow
    ? {
        id: String(visRow.id ?? '1'),
        superuser_can_view_manual_assessors: Boolean(
          visRow.superuser_can_view_manual_assessors
        ),
        admin_allowed_assessment_group_ids: Array.isArray(
          visRow.admin_allowed_assessment_group_ids
        )
          ? (visRow.admin_allowed_assessment_group_ids as string[])
          : [],
        superuser_allowed_assessor_group_ids: Array.isArray(
          visRow.superuser_allowed_assessor_group_ids
        )
          ? (visRow.superuser_allowed_assessor_group_ids as string[])
          : [],
        admin_allowed_assessor_group_ids: Array.isArray(
          visRow.admin_allowed_assessor_group_ids
        )
          ? (visRow.admin_allowed_assessor_group_ids as string[])
          : [],
      }
    : { ...EMPTY_VISIBILITY_CONFIG };

  const answer_options: AnswerOption[] = getRows('answer_options').map((r) => ({
    id: String(r.id ?? ''),
    description: String(r.description ?? ''),
    notes: String(r.notes ?? ''),
    score: Number(r.score_value ?? 0),
  }));

  const question_groups: QuestionGroup[] = getRows('question_groups').map((r) => ({
    id: String(r.id ?? ''),
    name: String(r.name ?? ''),
    notes: String(r.notes ?? ''),
    is_leveled: Boolean(r.is_leveled),
  }));

  const questions: Question[] = getRows('questions').map((r) => {
    const rawSource = String(r.answer_source ?? 'master');
    const answer_source: QuestionAnswerSource =
      rawSource === 'custom' ? 'custom' : 'master';
    const rawScoringMode = String(r.custom_scoring_mode ?? 'score');
    const custom_scoring_mode: CustomOptionScoringMode =
      rawScoringMode === 'key' ? 'key' : 'score';
    const custom_options: QuestionCustomOption[] = Array.isArray(r.custom_options)
      ? (r.custom_options as Record<string, unknown>[]).map((co, idx) => ({
          id: String(co.id ?? `opt_${idx}`),
          label: String(co.label ?? ''),
          is_correct: Boolean(co.is_correct),
          score: Number(co.score ?? 0),
        }))
      : [];

    return {
      id: String(r.id ?? ''),
      question_group_id: String(r.question_group_id ?? ''),
      title: String(r.title ?? ''),
      description: String(r.description_html ?? ''),
      type: String(r.question_type ?? 'Pilihan Ganda') as QuestionType,
      is_leveled: Boolean(r.use_leveling),
      level: r.difficulty_level ? (String(r.difficulty_level) as QuestionLevel) : undefined,
      notes: String(r.notes ?? ''),
      answer_option_ids: Array.isArray(r.answer_option_ids)
        ? (r.answer_option_ids as string[])
        : [],
      position_ids: Array.isArray(r.target_position_ids)
        ? (r.target_position_ids as string[])
        : [],
      answer_source,
      custom_scoring_mode,
      custom_correct_score: Number(r.custom_correct_score ?? 100),
      custom_options,
    };
  });

  const assessment_groups: AssessmentGroup[] = getRows('assessment_groups').map((r) => ({
    id: String(r.id ?? ''),
    name: String(r.name ?? ''),
    notes: String(r.notes ?? ''),
  }));

  const assessment_standards: AssessmentStandard[] = getRows('assessment_standards').map(
    (r) => ({
      id: String(r.id ?? ''),
      assessment_group_id: String(r.assessment_group_id ?? ''),
      position_id: String(r.position_id ?? ''),
      year: Number(r.period_year ?? new Date().getFullYear()),
      mode: (r.standard_mode === 'Matriks Interval'
        ? 'Matriks Interval'
        : 'Batas Aman') as AssessmentStandard['mode'],
      passing_score: r.passing_score != null ? Number(r.passing_score) : undefined,
      intervals: Array.isArray(r.matrix_intervals)
        ? (r.matrix_intervals as AssessmentStandard['intervals'])
        : [],
    })
  );

  // Assemble assessments + question blocks + assessor rules
  const blockRows = getRows('assessment_question_blocks');
  const ruleRows = getRows('assessment_assessor_rules');

  const assessments: Assessment[] = getRows('assessments').map((r) => {
    const aId = String(r.id ?? '');
    const question_blocks: AssessmentQuestionBlock[] = blockRows
      .filter((b) => String(b.assessment_id) === aId)
      .map((b) => ({
        id: String(b.id ?? ''),
        question_group_id: String(b.question_group_id ?? ''),
        position_id: Array.isArray(b.target_position_ids)
          ? String(b.target_position_ids[0] ?? '')
          : '',
        question_count: Number(b.display_count ?? 1),
        is_random: Boolean(b.is_random),
        selected_question_ids: Array.isArray(b.selected_question_ids)
          ? (b.selected_question_ids as string[])
          : [],
        easy_count: Number(b.easy_count ?? 0),
        medium_count: Number(b.medium_count ?? 0),
        hard_count: Number(b.hard_count ?? 0),
      }));

    const assessor_rules: AssessorCompositionRule[] = ruleRows
      .filter((ar) => String(ar.assessment_id) === aId)
      .map((ar) => ({
        id: String(ar.id ?? ''),
        assessor_employment_status: normalizeEmploymentStatus(
          Array.isArray(ar.assessor_emp_types) ? ar.assessor_emp_types[0] : ''
        ),
        assessor_store_id:
          Array.isArray(ar.assessor_store_ids) && ar.assessor_store_ids.length > 0
            ? String(ar.assessor_store_ids[0])
            : 'ALL',
        assessor_position_id: ar.assessor_position_id
          ? String(ar.assessor_position_id)
          : 'ALL',
        target_position_ids: Array.isArray(ar.target_position_ids)
          ? (ar.target_position_ids as string[])
          : [],
      }));

    return {
      id: aId,
      assessment_group_id: String(r.assessment_group_id ?? ''),
      initial: String(r.initial_code ?? ''),
      name: String(r.name ?? ''),
      description: String(r.description_html ?? ''),
      scheduling_mode: String(
        r.assessment_type ?? 'Penilai Spesifik'
      ) as Assessment['scheduling_mode'],
      assessor_quota: Number(r.assessor_quota ?? 1),
      is_active: r.is_active !== false,
      allow_manual_add: Boolean(r.allow_manual_add),
      allow_cross_placement_assessor: Boolean(r.allow_cross_placement),
      question_blocks,
      assessor_rules,
      stage_options: Array.isArray(r.stage_options)
        ? (r.stage_options as string[]).filter(Boolean)
        : [],
      randomize_question_order: Boolean(r.randomize_question_order),
    };
  });

  // Assemble grup_asesments + components + roadmaps
  const compRows = getRows('grup_asesment_components');
  const roadmapRows = getRows('grup_asesment_refresh_roadmaps');

  const group_assessments: GroupAssessment[] = getRows('grup_asesments').map((r) => {
    const gaId = String(r.id ?? '');
    const components: GroupAssessmentComponent[] = compRows
      .filter((c) => String(c.grup_asesment_id) === gaId)
      .map((c) => ({
        id: String(c.id ?? ''),
        assessment_group_id: String(c.assessment_group_id ?? ''),
        base_weight: Number(c.base_weight ?? 0),
        is_trigger: Boolean(c.is_trigger),
        enable_adhoc: Boolean(c.allow_adhoc),
        adhoc_detail: String(c.adhoc_detail ?? ''),
      }));

    const roadmap: RefreshRoadmapMonth[] = roadmapRows
      .filter((rm) => String(rm.grup_asesment_id) === gaId)
      .sort((a, b) => Number(a.month_number ?? 0) - Number(b.month_number ?? 0))
      .map((rm) => {
        const customObj =
          rm.custom_questions && typeof rm.custom_questions === 'object'
            ? (rm.custom_questions as Record<string, unknown>)
            : null;
        return {
          month_number: Number(rm.month_number ?? 1),
          activity_focus: String(rm.focus_activity ?? ''),
          monthly_target: String(rm.monthly_target ?? ''),
          question_group_id: rm.question_group_id ? String(rm.question_group_id) : undefined,
          simple_prompt: customObj?.simple_prompt
            ? String(customObj.simple_prompt)
            : undefined,
        };
      });

    const rawTriggers = r.trigger_rules;
    const triggerObj =
      rawTriggers && !Array.isArray(rawTriggers) && typeof rawTriggers === 'object'
        ? (rawTriggers as Record<string, unknown>)
        : null;

    return {
      id: gaId,
      name: String(r.name ?? ''),
      position_ids: Array.isArray(r.target_position_ids)
        ? (r.target_position_ids as string[])
        : [],
      reading_frequency: String(
        r.aggregation_unit ?? 'Triwulan'
      ) as GroupAssessment['reading_frequency'],
      description: String(r.description ?? ''),
      is_active: r.is_active !== false,
      components,
      max_reset_years: Number(r.max_reset_years ?? 2),
      start_year: Number(r.start_period_year ?? new Date().getFullYear()),
      year_outputs: Array.isArray(r.annual_outputs)
        ? (r.annual_outputs as GroupAssessment['year_outputs'])
        : [],
      eligibility_matrix: Array.isArray(r.score_matrix)
        ? (r.score_matrix as GroupAssessment['eligibility_matrix'])
        : [],
      sanction_rules: Array.isArray(rawTriggers)
        ? (rawTriggers as GroupAssessment['sanction_rules'])
        : Array.isArray(triggerObj?.rules)
          ? (triggerObj.rules as GroupAssessment['sanction_rules'])
          : [],
      program_duration_months: Number(r.refresh_duration_months ?? 6),
      roadmap,
      recovery_consecutive_periods: Number(triggerObj?.recovery_consecutive_periods ?? 2),
      recovery_min_score: Number(triggerObj?.recovery_min_score ?? 80),
    };
  });

  // Assemble scheduled_assessments + targets + assignments + answers
  const schedRows = getRows('scheduled_assessments');
  const targetRows = getRows('scheduled_assessment_targets');
  const assignRows = getRows('scheduled_assessment_assignments');
  const answerRows = getRows('assessment_answers');

  const targetById = new Map<string, Record<string, unknown>>();
  for (const t of targetRows) targetById.set(String(t.id ?? ''), t);

  const schedById = new Map<string, Record<string, unknown>>();
  for (const s of schedRows) schedById.set(String(s.id ?? ''), s);

  const answersByAssignId = new Map<string, AssessmentQuestionAnswer[]>();
  for (const ans of answerRows) {
    const aId = String(ans.assignment_id ?? '');
    if (!answersByAssignId.has(aId)) answersByAssignId.set(aId, []);
    answersByAssignId.get(aId)!.push({
      question_id: String(ans.question_id ?? ''),
      selected_option_id: ans.answer_option_id ? String(ans.answer_option_id) : undefined,
      custom_option_id: ans.custom_option_id ? String(ans.custom_option_id) : undefined,
      selected_option_label: ans.selected_option_label
        ? String(ans.selected_option_label)
        : undefined,
      essay_text: ans.essay_text != null ? String(ans.essay_text) : undefined,
      numeric_score: ans.score != null ? Number(ans.score) : undefined,
      is_essay_graded: ans.essay_text != null ? ans.score != null : undefined,
    });
  }

  const assessment_assignments: AssessmentAssignment[] = assignRows.map((a) => {
    const target = targetById.get(String(a.scheduled_target_id ?? ''));
    const schedId = target ? String(target.scheduled_assessment_id ?? '') : '';
    const sched = schedById.get(schedId);
    const assignId = String(a.id ?? '');
    return {
      id: assignId,
      scheduled_assessment_id: schedId,
      assessment_id: sched ? String(sched.assessment_id ?? '') : '',
      target_employee_nip: target ? String(target.target_nip ?? '') : '',
      assessor_nip: String(a.assessor_nip ?? ''),
      assigned_question_ids: Array.isArray(a.assigned_question_ids)
        ? (a.assigned_question_ids as string[])
        : [],
      status: a.status === 'completed' ? 'completed' : 'pending',
      submitted_at: a.submitted_at ? String(a.submitted_at) : undefined,
      answers: answersByAssignId.get(assignId) || [],
      target_position_id_snapshot: a.target_position_id_snapshot
        ? String(a.target_position_id_snapshot)
        : target?.target_position_id_snapshot
          ? String(target.target_position_id_snapshot)
          : undefined,
      target_store_id_snapshot: a.target_store_id_snapshot
        ? String(a.target_store_id_snapshot)
        : target?.target_store_id_snapshot
          ? String(target.target_store_id_snapshot)
          : undefined,
    };
  });

  const store_presence_entries: StorePresenceEntry[] = targetRows
    .filter((t) => t.attendance_score != null)
    .map((t) => {
      const targetNip = String(t.target_nip ?? '');
      const emp = employees.find((e) => e.nip === targetNip);
      return {
        id: String(t.id ?? ''),
        scheduled_assessment_id: String(t.scheduled_assessment_id ?? ''),
        store_id: emp?.store_id || '',
        target_employee_nip: targetNip,
        late_count: 0,
        unexcused_absence: 0,
        presence_score: Number(t.attendance_score ?? 0),
        filled_by_nip: String(t.attendance_filled_by_nip ?? 'MASTER'),
        filled_at: String(t.attendance_filled_at ?? new Date().toISOString()),
      };
    });

  const scheduled_assessments: ScheduledAssessment[] = schedRows.map((s) => {
    const sId = String(s.id ?? '');
    const linkedTargets = targetRows.filter(
      (t) => String(t.scheduled_assessment_id) === sId
    );
    const linkedTargetIds = new Set(linkedTargets.map((t) => String(t.id ?? '')));
    const assessorNips = Array.from(
      new Set(
        assignRows
          .filter((a) => linkedTargetIds.has(String(a.scheduled_target_id ?? '')))
          .map((a) => String(a.assessor_nip ?? ''))
          .filter(Boolean)
      )
    );
    const year = Number(s.period_year ?? new Date().getFullYear());
    const quarter =
      s.period_quarter != null
        ? (Number(s.period_quarter) as 1 | 2 | 3 | 4)
        : undefined;
    const month = s.period_month != null ? Number(s.period_month) : undefined;

    return {
      id: sId,
      assessment_id: String(s.assessment_id ?? ''),
      period_label: buildPeriodLabel(year, quarter, month),
      year,
      quarter,
      month,
      scheduling_mode: String(
        s.scheduling_mode ?? 'Penilai Spesifik'
      ) as ScheduledAssessment['scheduling_mode'],
      target_employee_nip:
        (s.scheduling_mode === 'Penilai Spesifik' || linkedTargets.length === 1) &&
        linkedTargets[0]
          ? String(linkedTargets[0].target_nip ?? '')
          : undefined,
      assessor_nips: assessorNips,
      target_employment_status: s.target_emp_type
        ? normalizeEmploymentStatus(s.target_emp_type)
        : undefined,
      target_store_id:
        Array.isArray(s.target_store_ids) && s.target_store_ids[0]
          ? String(s.target_store_ids[0])
          : undefined,
      target_position_id:
        Array.isArray(s.target_position_ids) && s.target_position_ids[0]
          ? String(s.target_position_ids[0])
          : undefined,
      include_presence: Boolean(s.include_attendance_score),
      start_date: String(s.start_date ?? '').slice(0, 10),
      end_date: String(s.end_date ?? '').slice(0, 10),
      detail: String(s.detail_notes ?? ''),
      stage_label: s.stage_label ? String(s.stage_label) : undefined,
      created_by_nip: String(s.created_by_nip ?? 'MASTER'),
      created_at: String(s.created_at ?? new Date().toISOString()),
    };
  });

  // Share logs
  const shareRows = getRows('shared_assessment_results');
  const shareMap = new Map<string, AssessmentShareLog>();
  for (const sr of shareRows) {
    const sharedAt = String(sr.shared_at ?? new Date().toISOString());
    const periodLabel = String(sr.reference_type ?? 'Semua Periode');
    const sharedBy = String(sr.shared_by_nip ?? 'MASTER');
    const targetNip = String(sr.target_nip ?? '');
    const emp = employees.find((e) => e.nip === targetNip);
    const storeId = emp?.store_id || '';
    const key = `${storeId}__${periodLabel}__${sharedAt.slice(0, 16)}`;
    const existing = shareMap.get(key);
    if (existing) {
      if (targetNip && !existing.target_employee_nips.includes(targetNip)) {
        existing.target_employee_nips.push(targetNip);
      }
    } else {
      shareMap.set(key, {
        id: String(sr.id ?? ''),
        store_id: storeId,
        period_label: periodLabel,
        shared_by_nip: sharedBy,
        shared_at: sharedAt,
        target_employee_nips: targetNip ? [targetNip] : [],
      });
    }
  }
  const assessment_share_logs = Array.from(shareMap.values());

  // Refresh programs + monthly logs
  const progRows = getRows('employee_refresh_programs');
  const logRows = getRows('employee_refresh_monthly_logs');
  const employee_refresh_programs: EmployeeRefreshProgram[] = progRows.map((p) => {
    const pId = String(p.id ?? '');
    const targetNip = String(p.target_nip ?? '');
    const emp = employees.find((e) => e.nip === targetNip);
    const logs: RefreshMonthlyLog[] = logRows
      .filter((l) => String(l.program_id) === pId)
      .sort((a, b) => Number(a.month_number ?? 0) - Number(b.month_number ?? 0))
      .map((l) => {
        const ansObj =
          l.answers && typeof l.answers === 'object'
            ? (l.answers as Record<string, unknown>)
            : null;
        return {
          id: String(l.id ?? ''),
          refresh_program_id: pId,
          month_number: Number(l.month_number ?? 1),
          actual_achievement: String(l.actual_achievement ?? ''),
          monitoring_notes: ansObj?.monitoring_notes
            ? String(ansObj.monitoring_notes)
            : '',
          monthly_result: String(
            l.monthly_result ?? 'Tercapai / On Track'
          ) as MonthlyMonitoringResult,
          filled_by_nip: String(l.filled_by_nip ?? 'MASTER'),
          filled_at: String(l.filled_at ?? new Date().toISOString()),
        };
      });

    const reasonText = String(p.trigger_reason ?? 'Refresh');
    const sanction_level: SanctionType = reasonText.includes('Terminate')
      ? 'Terminate'
      : reasonText.includes('Demosi')
        ? 'Demosi'
        : 'Refresh';

    return {
      id: pId,
      employee_nip: targetNip,
      store_id: emp?.store_id || '',
      group_assessment_id: String(p.grup_asesment_id ?? ''),
      trigger_count: 2,
      sanction_level,
      status: String(p.status ?? 'Aktif') as EmployeeRefreshProgram['status'],
      start_period: String(p.start_date ?? '').slice(0, 10),
      duration_months: Number(p.duration_months ?? 6),
      consecutive_pass_count: logs.filter(
        (l) => l.monthly_result === 'Tercapai / On Track'
      ).length,
      logs,
    };
  });

  const activity_logs: ActivityLogEntry[] = getRows('activity_logs')
    .map((l) => ({
      id: String(l.id ?? ''),
      occurred_at: String(l.occurred_at ?? new Date().toISOString()),
      actor_nip: String(l.actor_nip ?? ''),
      actor_name: String(l.actor_name ?? ''),
      actor_role: String(l.actor_role ?? ''),
      module_name: String(l.module_name ?? ''),
      action_type: String(l.action_type ?? ''),
      summary: String(l.summary ?? ''),
      before_data:
        l.before_data && typeof l.before_data === 'object'
          ? (l.before_data as Record<string, unknown>)
          : null,
      after_data:
        l.after_data && typeof l.after_data === 'object'
          ? (l.after_data as Record<string, unknown>)
          : null,
      target_ref: l.target_ref ? String(l.target_ref) : '',
      store_id: l.store_id ? String(l.store_id) : '',
      store_label: l.store_label ? String(l.store_label) : '',
      area_id: l.area_id ? String(l.area_id) : '',
      area_label: l.area_label ? String(l.area_label) : '',
    }))
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));

  return {
    data: {
      areas,
      stores,
      positions,
      employment_statuses,
      employees,
      employee_handling_stores,
      presence_rubrics,
      assessor_visibility_configs,
      answer_options,
      question_groups,
      questions,
      assessment_groups,
      assessment_standards,
      assessments,
      group_assessments,
      scheduled_assessments,
      assessment_assignments,
      store_presence_entries,
      assessment_share_logs,
      employee_refresh_programs,
      activity_logs,
    },
    missingTables,
    tableErrors,
  };
}

function diffByKey<T>(
  prevArr: T[],
  nextArr: T[],
  getKey: (item: T) => string
): { upserts: T[]; deletedIds: string[] } {
  const prevMap = new Map<string, T>();
  for (const item of prevArr) {
    const k = getKey(item);
    if (k) prevMap.set(k, item);
  }
  const nextMap = new Map<string, T>();
  for (const item of nextArr) {
    const k = getKey(item);
    if (k) nextMap.set(k, item);
  }
  const upserts: T[] = [];
  for (const [k, item] of nextMap.entries()) {
    const oldItem = prevMap.get(k);
    if (!oldItem || JSON.stringify(oldItem) !== JSON.stringify(item)) {
      upserts.push(item);
    }
  }
  const deletedIds: string[] = [];
  for (const k of prevMap.keys()) {
    if (!nextMap.has(k)) deletedIds.push(k);
  }
  return { upserts, deletedIds };
}

/**
 * Sync diffs from AppDatabaseState into the exact 25-table normalized Supabase schema.
 */
export async function syncDatabaseDiffToSupabase(
  prev: AppDatabaseState,
  next: AppDatabaseState
): Promise<{ errors: string[] }> {
  if (!supabase) return { errors: ['Supabase belum dikonfigurasi.'] };
  const errors: string[] = [];

  const runUpsert = async (
    table: string,
    rows: Record<string, unknown>[],
    onConflict = 'id',
    optionalColumns: string[] = []
  ) => {
    if (rows.length === 0) return;
    const { error } = await supabase!.from(table).upsert(rows, { onConflict });
    if (error) {
      const msg = error.message || '';
      const lower = msg.toLowerCase();
      if (
        optionalColumns.length > 0 &&
        (lower.includes('column') || lower.includes('schema cache'))
      ) {
        const stripped = rows.map((row) => {
          const copy = { ...row };
          for (const col of optionalColumns) delete copy[col];
          return copy;
        });
        const retry = await supabase!.from(table).upsert(stripped, { onConflict });
        if (!retry.error) return;
        errors.push(`${table}: ${retry.error.message}`);
        return;
      }
      if (
        table === 'activity_logs' &&
        (error.code === '42P01' ||
          error.code === 'PGRST205' ||
          lower.includes('could not find the table') ||
          lower.includes('does not exist'))
      ) {
        return;
      }
      errors.push(`${table}: ${msg}`);
    }
  };

  const runDelete = async (table: string, col: string, ids: string[]) => {
    if (ids.length === 0) return;
    const { error } = await supabase!.from(table).delete().in(col, ids);
    if (error) errors.push(`${table} (hapus): ${error.message}`);
  };

  // 1. areas
  {
    const { upserts, deletedIds } = diffByKey(prev.areas, next.areas, (x) => x.id);
    await runUpsert(
      'areas',
      upserts.map((a) => ({
        id: a.id,
        code: (a.code || '').trim(),
        name: a.name,
        description: a.description || '',
      }))
    );
    await runDelete('areas', 'id', deletedIds.filter(isUuid));
  }

  // 2. stores
  {
    const { upserts, deletedIds } = diffByKey(prev.stores, next.stores, (x) => x.id);
    await runUpsert(
      'stores',
      upserts.map((s) => ({
        id: s.id,
        code: (s.code || '').trim(),
        name: s.name,
        area_id: asUuidOrNull(s.area_id),
        description: s.description || '',
      }))
    );
    await runDelete('stores', 'id', deletedIds.filter(isUuid));
  }

  // 3. positions
  {
    const { upserts, deletedIds } = diffByKey(prev.positions, next.positions, (x) => x.id);
    await runUpsert(
      'positions',
      upserts.map((p) => ({
        id: p.id,
        code: (p.code || '').trim(),
        name: p.name,
        description: p.description || '',
      }))
    );
    await runDelete('positions', 'id', deletedIds.filter(isUuid));
  }

  // 3b. employment_statuses
  {
    const { upserts, deletedIds } = diffByKey(
      prev.employment_statuses,
      next.employment_statuses,
      (x) => x.id
    );
    await runUpsert(
      'employment_statuses',
      upserts.map((es) => ({
        id: es.id,
        name: es.name,
        description: es.description || '',
      }))
    );
    await runDelete('employment_statuses', 'id', deletedIds.filter(isUuid));
  }

  // 4. employees
  {
    const { upserts, deletedIds } = diffByKey(prev.employees, next.employees, (x) => x.nip);
    await runUpsert(
      'employees',
      upserts.map((e) => ({
        nip: e.nip.trim(),
        full_name: e.name.trim(),
        nickname: (e.nickname || '').trim() || null,
        position_id: asUuidOrNull(e.position_id),
        employment_status: e.employment_status.trim(),
        internship_type:
          e.internship_type === 'Training' || e.internship_type === 'Magang'
            ? e.internship_type
            : null,
        join_date: e.join_date || new Date().toISOString().slice(0, 10),
        birth_date: e.birth_date || '1995-01-01',
        store_id: asUuidOrNull(e.store_id),
        area_id: asUuidOrNull(e.area_id),
        phone: (e.phone || '').trim() || null,
        email: e.email.trim(),
        user_role: e.role,
        is_active: e.is_active,
      })),
      'nip'
    );
    await runDelete('employees', 'nip', deletedIds);
  }

  // 5. employee_handling_stores
  {
    const { upserts, deletedIds } = diffByKey(
      prev.employee_handling_stores,
      next.employee_handling_stores,
      (x) => x.id
    );
    await runUpsert(
      'employee_handling_stores',
      upserts.map((h) => ({
        id: h.id,
        employee_nip: h.employee_nip,
        store_id: asUuidOrNull(h.store_id),
      }))
    );
    await runDelete('employee_handling_stores', 'id', deletedIds.filter(isUuid));
  }

  // 6. attendance_score_rules (presence_rubrics)
  {
    const { upserts, deletedIds } = diffByKey(
      prev.presence_rubrics,
      next.presence_rubrics,
      (x) => x.id
    );
    await runUpsert(
      'attendance_score_rules',
      upserts.map((r) => ({
        id: r.id,
        label: r.name,
        max_late_count: r.max_late_count,
        max_unexcused_absent: r.max_unexcused_absence,
        evaluation_months: parseInt(r.month_range_label, 10) || 3,
        score_value: r.score,
        score_scale: r.score_scale || '0-100',
        description: r.notes || '',
      })),
      'id',
      ['score_scale']
    );
    await runDelete('attendance_score_rules', 'id', deletedIds.filter(isUuid));
  }

  // 7. assessor_visibility_configs
  if (
    JSON.stringify(prev.assessor_visibility_configs) !==
    JSON.stringify(next.assessor_visibility_configs)
  ) {
    await runUpsert('assessor_visibility_configs', [
      {
        id: Number(next.assessor_visibility_configs.id) || 1,
        superuser_can_view_manual_assessors:
          next.assessor_visibility_configs.superuser_can_view_manual_assessors,
        admin_allowed_assessment_group_ids:
          next.assessor_visibility_configs.admin_allowed_assessment_group_ids.filter(isUuid),
        superuser_allowed_assessor_group_ids:
          next.assessor_visibility_configs.superuser_allowed_assessor_group_ids.filter(isUuid),
        admin_allowed_assessor_group_ids:
          next.assessor_visibility_configs.admin_allowed_assessor_group_ids.filter(isUuid),
        updated_at: new Date().toISOString(),
      },
    ]);
  }

  // 8. answer_options
  {
    const { upserts, deletedIds } = diffByKey(
      prev.answer_options,
      next.answer_options,
      (x) => x.id
    );
    await runUpsert(
      'answer_options',
      upserts.map((o) => ({
        id: o.id,
        description: o.description,
        notes: o.notes || '',
        score_value: o.score,
      }))
    );
    await runDelete('answer_options', 'id', deletedIds.filter(isUuid));
  }

  // 9. question_groups
  {
    const { upserts, deletedIds } = diffByKey(
      prev.question_groups,
      next.question_groups,
      (x) => x.id
    );
    await runUpsert(
      'question_groups',
      upserts.map((qg) => ({
        id: qg.id,
        name: qg.name,
        notes: qg.notes || '',
        is_leveled: qg.is_leveled,
      }))
    );
    await runDelete('question_groups', 'id', deletedIds.filter(isUuid));
  }

  // 10. questions
  {
    const { upserts, deletedIds } = diffByKey(prev.questions, next.questions, (x) => x.id);
    await runUpsert(
      'questions',
      upserts.map((q) => ({
        id: q.id,
        question_group_id: asUuidOrNull(q.question_group_id),
        title: q.title,
        description_html: q.description || '',
        question_type: q.type,
        use_leveling: q.is_leveled,
        difficulty_level: q.is_leveled ? q.level || 'Sedang' : null,
        notes: (q.notes || '').trim() || null,
        answer_option_ids: q.answer_option_ids.filter(isUuid),
        target_position_ids: q.position_ids.filter(isUuid),
        answer_source: q.answer_source || 'master',
        custom_scoring_mode: q.custom_scoring_mode || 'score',
        custom_correct_score: q.custom_correct_score ?? 100,
        custom_options: Array.isArray(q.custom_options) ? q.custom_options : [],
      })),
      'id',
      ['answer_source', 'custom_scoring_mode', 'custom_correct_score', 'custom_options']
    );
    await runDelete('questions', 'id', deletedIds.filter(isUuid));
  }

  // 11. assessment_groups
  {
    const { upserts, deletedIds } = diffByKey(
      prev.assessment_groups,
      next.assessment_groups,
      (x) => x.id
    );
    await runUpsert(
      'assessment_groups',
      upserts.map((ag) => ({ id: ag.id, name: ag.name, notes: ag.notes || '' }))
    );
    await runDelete('assessment_groups', 'id', deletedIds.filter(isUuid));
  }

  // 12. assessment_standards
  {
    const { upserts, deletedIds } = diffByKey(
      prev.assessment_standards,
      next.assessment_standards,
      (x) => x.id
    );
    await runUpsert(
      'assessment_standards',
      upserts.map((st) => ({
        id: st.id,
        assessment_group_id: asUuidOrNull(st.assessment_group_id),
        position_id: asUuidOrNull(st.position_id),
        period_year: st.year,
        standard_mode: st.mode,
        passing_score: st.passing_score ?? null,
        matrix_intervals: st.intervals || [],
      }))
    );
    await runDelete('assessment_standards', 'id', deletedIds.filter(isUuid));
  }

  // 13. assessments + question blocks + assessor rules
  {
    const { upserts, deletedIds } = diffByKey(
      prev.assessments,
      next.assessments,
      (x) => x.id
    );
    if (upserts.length > 0) {
      await runUpsert(
        'assessments',
        upserts.map((a) => ({
          id: a.id,
          assessment_group_id: asUuidOrNull(a.assessment_group_id),
          initial_code: a.initial,
          name: a.name,
          description_html: a.description || '',
          assessment_type: a.scheduling_mode,
          assessor_quota: a.assessor_quota,
          is_active: a.is_active,
          allow_manual_add: a.allow_manual_add,
          allow_cross_placement: a.allow_cross_placement_assessor,
          stage_options: a.stage_options || [],
          randomize_question_order: Boolean(a.randomize_question_order),
        })),
        'id',
        ['stage_options', 'randomize_question_order']
      );
      for (const a of upserts) {
        await supabase.from('assessment_question_blocks').delete().eq('assessment_id', a.id);
        await runUpsert(
          'assessment_question_blocks',
          a.question_blocks.map((b) => ({
            id: isUuid(b.id) ? b.id : newUuid(),
            assessment_id: a.id,
            question_group_id: asUuidOrNull(b.question_group_id),
            target_position_ids: b.position_id && isUuid(b.position_id) ? [b.position_id] : [],
            display_count: b.question_count,
            is_random: b.is_random,
            easy_count: b.easy_count || 0,
            medium_count: b.medium_count || 0,
            hard_count: b.hard_count || 0,
            selected_question_ids: b.selected_question_ids.filter(isUuid),
          }))
        );

        await supabase.from('assessment_assessor_rules').delete().eq('assessment_id', a.id);
        await runUpsert(
          'assessment_assessor_rules',
          a.assessor_rules.map((r) => ({
            id: isUuid(r.id) ? r.id : newUuid(),
            assessment_id: a.id,
            assessor_emp_types: [r.assessor_employment_status],
            assessor_store_ids:
              r.assessor_store_id && r.assessor_store_id !== 'ALL' && isUuid(r.assessor_store_id)
                ? [r.assessor_store_id]
                : [],
            assessor_position_id:
              r.assessor_position_id && r.assessor_position_id !== 'ALL'
                ? asUuidOrNull(r.assessor_position_id)
                : null,
            target_position_ids: r.target_position_ids.filter(isUuid),
          }))
        );
      }
    }
    await runDelete('assessments', 'id', deletedIds.filter(isUuid));
  }

  // 14. grup_asesments + components + refresh roadmaps
  {
    const { upserts, deletedIds } = diffByKey(
      prev.group_assessments,
      next.group_assessments,
      (x) => x.id
    );
    if (upserts.length > 0) {
      await runUpsert(
        'grup_asesments',
        upserts.map((ga) => ({
          id: ga.id,
          name: ga.name,
          target_position_ids: ga.position_ids.filter(isUuid),
          aggregation_unit: ga.reading_frequency,
          description: ga.description || '',
          is_active: ga.is_active,
          max_reset_years: ga.max_reset_years,
          start_period_year: ga.start_year,
          annual_outputs: ga.year_outputs,
          score_matrix: ga.eligibility_matrix,
          trigger_rules: {
            rules: ga.sanction_rules,
            recovery_consecutive_periods: ga.recovery_consecutive_periods,
            recovery_min_score: ga.recovery_min_score,
          },
          refresh_duration_months: ga.program_duration_months,
        }))
      );
      for (const ga of upserts) {
        await supabase.from('grup_asesment_components').delete().eq('grup_asesment_id', ga.id);
        await runUpsert(
          'grup_asesment_components',
          ga.components.map((c) => ({
            id: isUuid(c.id) ? c.id : newUuid(),
            grup_asesment_id: ga.id,
            assessment_group_id: asUuidOrNull(c.assessment_group_id),
            base_weight: c.base_weight,
            is_trigger: c.is_trigger,
            allow_adhoc: c.enable_adhoc,
            adhoc_detail: c.adhoc_detail || '',
          }))
        );

        await supabase
          .from('grup_asesment_refresh_roadmaps')
          .delete()
          .eq('grup_asesment_id', ga.id);
        await runUpsert(
          'grup_asesment_refresh_roadmaps',
          ga.roadmap.map((rm) => ({
            id: newUuid(),
            grup_asesment_id: ga.id,
            month_number: rm.month_number,
            focus_activity: rm.activity_focus,
            monthly_target: rm.monthly_target,
            question_group_id: asUuidOrNull(rm.question_group_id),
            custom_questions: rm.simple_prompt ? { simple_prompt: rm.simple_prompt } : null,
          }))
        );
      }
    }
    await runDelete('grup_asesments', 'id', deletedIds.filter(isUuid));
  }

  // 15. scheduled_assessments + targets + assignments + answers + presence
  {
    const { upserts: schedUpserts, deletedIds: schedDeleted } = diffByKey(
      prev.scheduled_assessments,
      next.scheduled_assessments,
      (x) => x.id
    );
    await runUpsert(
      'scheduled_assessments',
      schedUpserts.map((s) => ({
        id: s.id,
        scheduling_mode: s.scheduling_mode,
        assessment_id: asUuidOrNull(s.assessment_id),
        period_year: s.year,
        period_quarter: s.quarter ?? null,
        period_month: s.month ?? null,
        target_emp_type: s.target_employment_status?.trim()
          ? s.target_employment_status.trim()
          : null,
        target_store_ids:
          s.target_store_id && isUuid(s.target_store_id) ? [s.target_store_id] : [],
        target_position_ids:
          s.target_position_id && isUuid(s.target_position_id) ? [s.target_position_id] : [],
        include_attendance_score: s.include_presence,
        start_date: s.start_date,
        end_date: s.end_date,
        detail_notes: s.detail || '',
        stage_label: s.stage_label?.trim() ? s.stage_label.trim() : null,
        created_by_nip: s.created_by_nip === 'MASTER' ? null : s.created_by_nip,
      })),
      'id',
      ['stage_label']
    );
    await runDelete('scheduled_assessments', 'id', schedDeleted.filter(isUuid));
  }

  // Sync scheduled_assessment_targets & scheduled_assessment_assignments & assessment_answers
  const presenceChanged =
    JSON.stringify(prev.store_presence_entries) !==
    JSON.stringify(next.store_presence_entries);
  const assignDiff = diffByKey(
    prev.assessment_assignments,
    next.assessment_assignments,
    (x) => x.id
  );

  if (presenceChanged || assignDiff.upserts.length > 0 || assignDiff.deletedIds.length > 0) {
    // Ensure targets exist for affected (scheduled_assessment_id, target_employee_nip) pairs
    const affectedPairs = new Map<
      string,
      { schedId: string; targetNip: string; presence?: StorePresenceEntry }
    >();
    for (const a of assignDiff.upserts) {
      affectedPairs.set(`${a.scheduled_assessment_id}__${a.target_employee_nip}`, {
        schedId: a.scheduled_assessment_id,
        targetNip: a.target_employee_nip,
      });
    }
    for (const p of next.store_presence_entries) {
      const key = `${p.scheduled_assessment_id}__${p.target_employee_nip}`;
      const existing = affectedPairs.get(key) || {
        schedId: p.scheduled_assessment_id,
        targetNip: p.target_employee_nip,
      };
      existing.presence = p;
      affectedPairs.set(key, existing);
    }

    const targetIdByPair = new Map<string, string>();
    for (const [pairKey, pair] of affectedPairs.entries()) {
      if (!isUuid(pair.schedId)) continue;
      const { data: existingTargets } = await supabase
        .from('scheduled_assessment_targets')
        .select('id')
        .eq('scheduled_assessment_id', pair.schedId)
        .eq('target_nip', pair.targetNip)
        .limit(1);

      let targetId = existingTargets?.[0]?.id
        ? String(existingTargets[0].id)
        : pair.presence && isUuid(pair.presence.id)
          ? pair.presence.id
          : newUuid();

      const targetPayload: Record<string, unknown> = {
        id: targetId,
        scheduled_assessment_id: pair.schedId,
        target_nip: pair.targetNip,
      };
      if (pair.presence) {
        targetPayload.attendance_score = pair.presence.presence_score;
        targetPayload.attendance_filled_by_nip =
          pair.presence.filled_by_nip === 'MASTER' ? null : pair.presence.filled_by_nip;
        targetPayload.attendance_filled_at = pair.presence.filled_at;
      }

      const { error } = await supabase
        .from('scheduled_assessment_targets')
        .upsert(targetPayload, { onConflict: 'id' });
      if (error) errors.push(`scheduled_assessment_targets: ${error.message}`);
      targetIdByPair.set(pairKey, targetId);
    }

    for (const a of assignDiff.upserts) {
      const targetId = targetIdByPair.get(
        `${a.scheduled_assessment_id}__${a.target_employee_nip}`
      );
      if (!targetId) continue;

      const numericScores = a.answers
        .map((ans) => ans.numeric_score)
        .filter((n): n is number => typeof n === 'number');
      const avgScore =
        numericScores.length > 0
          ? Number(
              (numericScores.reduce((s, v) => s + v, 0) / numericScores.length).toFixed(2)
            )
          : null;

      await runUpsert(
        'scheduled_assessment_assignments',
        [
          {
            id: a.id,
            scheduled_target_id: targetId,
            assessor_nip: a.assessor_nip,
            assigned_question_ids: a.assigned_question_ids.filter(isUuid),
            status: a.status,
            total_score: avgScore,
            submitted_at: a.submitted_at ?? null,
            target_position_id_snapshot: a.target_position_id_snapshot || null,
            target_store_id_snapshot: a.target_store_id_snapshot || null,
          },
        ],
        'id',
        ['target_position_id_snapshot', 'target_store_id_snapshot']
      );

      if (a.answers.length > 0) {
        await supabase.from('assessment_answers').delete().eq('assignment_id', a.id);
        await runUpsert(
          'assessment_answers',
          a.answers
            .filter((ans) => isUuid(ans.question_id))
            .map((ans) => ({
              id: newUuid(),
              assignment_id: a.id,
              question_id: ans.question_id,
              answer_option_id: ans.custom_option_id
                ? null
                : asUuidOrNull(ans.selected_option_id),
              custom_option_id: ans.custom_option_id || null,
              selected_option_label: ans.selected_option_label || null,
              essay_text: ans.essay_text ?? null,
              score: ans.numeric_score ?? null,
            })),
          'id',
          ['custom_option_id', 'selected_option_label']
        );
      }
    }

    await runDelete(
      'scheduled_assessment_assignments',
      'id',
      assignDiff.deletedIds.filter(isUuid)
    );
  }

  // 16. shared_assessment_results
  {
    const { upserts } = diffByKey(
      prev.assessment_share_logs,
      next.assessment_share_logs,
      (x) => x.id
    );
    if (upserts.length > 0) {
      const shareRows: Record<string, unknown>[] = [];
      for (const sh of upserts) {
        for (const nip of sh.target_employee_nips) {
          shareRows.push({
            id: newUuid(),
            target_nip: nip,
            reference_type: sh.period_label || 'Semua Periode',
            reference_id: null,
            shared_by_nip: sh.shared_by_nip === 'MASTER' ? null : sh.shared_by_nip,
            shared_at: sh.shared_at,
          });
        }
      }
      await runUpsert('shared_assessment_results', shareRows);
    }
  }

  // 17. employee_refresh_programs + employee_refresh_monthly_logs
  {
    const { upserts, deletedIds } = diffByKey(
      prev.employee_refresh_programs,
      next.employee_refresh_programs,
      (x) => x.id
    );
    if (upserts.length > 0) {
      await runUpsert(
        'employee_refresh_programs',
        upserts.map((p) => ({
          id: p.id,
          target_nip: p.employee_nip,
          grup_asesment_id: asUuidOrNull(p.group_assessment_id),
          trigger_reason: `${p.sanction_level} (${p.trigger_count}x)`,
          start_date: /^\d{4}-\d{2}-\d{2}$/.test(p.start_period)
            ? p.start_period
            : new Date().toISOString().slice(0, 10),
          duration_months: p.duration_months,
          status: p.status,
        }))
      );
      for (const p of upserts) {
        if (p.logs.length > 0) {
          await runUpsert(
            'employee_refresh_monthly_logs',
            p.logs.map((l) => ({
              id: isUuid(l.id) ? l.id : newUuid(),
              program_id: p.id,
              month_number: l.month_number,
              actual_achievement: l.actual_achievement,
              answers: { monitoring_notes: l.monitoring_notes },
              monthly_result: l.monthly_result,
              filled_by_nip: l.filled_by_nip === 'MASTER' ? null : l.filled_by_nip,
              filled_at: l.filled_at,
            }))
          );
        }
      }
    }
    await runDelete('employee_refresh_programs', 'id', deletedIds.filter(isUuid));
  }

  // 18. activity_logs
  {
    const { upserts } = diffByKey(prev.activity_logs, next.activity_logs, (x) => x.id);
    if (upserts.length > 0) {
      await runUpsert(
        'activity_logs',
        upserts.map((l) => ({
          id: l.id,
          occurred_at: l.occurred_at,
          actor_nip: l.actor_nip,
          actor_name: l.actor_name,
          actor_role: l.actor_role,
          module_name: l.module_name,
          action_type: l.action_type,
          summary: l.summary,
          before_data: l.before_data ?? null,
          after_data: l.after_data ?? null,
          target_ref: l.target_ref || null,
          store_id: l.store_id || null,
          store_label: l.store_label || null,
          area_id: l.area_id || null,
          area_label: l.area_label || null,
        }))
      );
    }
  }

  return { errors };
}

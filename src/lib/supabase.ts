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
  DeletedRecordEntry,
  Division,
  Employee,
  EmployeeHandlingStore,
  EmployeeRefreshProgram,
  EmployeeRoleTrack,
  EmployeeRoleTrackCategory,
  EmploymentStatus,
  EmploymentStatusConfig,
  GroupAssessment,
  GroupAssessmentComponent,
  InternshipType,
  LocationType,
  MonthlyMonitoringResult,
  ParallelRoleType,
  Position,
  PresenceRubric,
  PresenceScoreScale,
  PsychometricStandardConfig,
  Question,
  QuestionAnswerSource,
  QuestionCustomOption,
  QuestionGroup,
  QuestionGroupStandardRule,
  QuestionLevelCounts,
  QuestionSubCategory,
  QuestionType,
  RefreshMonthlyLog,
  RefreshRoadmapMonth,
  SanctionType,
  ScheduledAssessment,
  StandardScoreScale,
  Store,
  StorePresenceEntry,
  TrashEntityType,
  UserRole,
} from '../types';
import { asUuidOrNull, isUuid, newUuid } from '../utils/uuid';
import { sortOrderedGroups } from '../utils/groupOrdering';
import { normalizeQuestionLevel } from '../utils/formatters';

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
  location_types: [],
  divisions: [],
  stores: [],
  positions: [],
  employment_statuses: [],
  employees: [],
  employee_role_tracks: [],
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
  deleted_records: [],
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

function buildPeriodLabel(
  year: number,
  quarter?: number | null,
  month?: number | null,
  semester?: number | null,
  periodType?: string | null
): string {
  if (periodType === 'year') return String(year || new Date().getFullYear());
  if (periodType === 'semester' && (semester === 1 || semester === 2)) {
    return `Semester ${semester} ${year}`;
  }
  if (periodType === 'month' && month && month >= 1 && month <= 12) {
    return `${MONTH_NAMES_ID[month - 1]} ${year}`;
  }
  if (periodType === 'quarter' && quarter && quarter >= 1 && quarter <= 4) {
    return `TW${quarter} ${year}`;
  }
  if (quarter && quarter >= 1 && quarter <= 4) return `TW${quarter} ${year}`;
  if (semester === 1 || semester === 2) return `Semester ${semester} ${year}`;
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

export function mapLocationTypeRow(row: Record<string, unknown>): LocationType {
  return {
    id: String(row.id ?? ''),
    code: String(row.code ?? row.kode ?? ''),
    name: String(row.name ?? row.nama ?? 'Jenis Lokasi'),
    description: String(row.description ?? row.keterangan ?? ''),
  };
}

export function mapDivisionRow(row: Record<string, unknown>): Division {
  return {
    id: String(row.id ?? ''),
    code: String(row.code ?? row.kode ?? ''),
    name: String(row.name ?? row.nama ?? 'Divisi'),
    location_type_id: row.location_type_id ? String(row.location_type_id) : '',
    description: String(row.description ?? row.keterangan ?? ''),
  };
}

export function mapStoreRow(row: Record<string, unknown>): Store {
  return {
    id: String(row.id ?? ''),
    code: String(row.code ?? row.kode ?? ''),
    name: String(row.name ?? row.nama ?? 'Lokasi Penempatan'),
    area_id: String(row.area_id ?? ''),
    location_type_id: row.location_type_id ? String(row.location_type_id) : '',
    description: String(row.description ?? row.keterangan ?? ''),
  };
}

export function mapPositionRow(row: Record<string, unknown>): Position {
  return {
    id: String(row.id ?? ''),
    code: String(row.code ?? row.kode ?? ''),
    name: String(row.name ?? row.nama ?? 'Posisi'),
    division_id: row.division_id ? String(row.division_id) : '',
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
  const rawParallelType = String(row.parallel_role_type ?? '').trim();
  const parallel_role_type: ParallelRoleType =
    rawParallelType === 'Magang' ||
    rawParallelType === 'Refresh' ||
    rawParallelType === 'PLT'
      ? rawParallelType
      : '';
  return {
    nip: String(row.nip ?? row.id ?? ''),
    name: String(row.full_name ?? row.name ?? row.nama ?? row.email ?? 'Karyawan'),
    nickname: String(row.nickname ?? row.nama_panggilan ?? ''),
    position_id: String(row.position_id ?? ''),
    employment_status: normalizeEmploymentStatus(row.employment_status),
    internship_type: normalizeInternship(row.internship_type),
    parallel_role_type,
    parallel_position_id: row.parallel_position_id
      ? String(row.parallel_position_id)
      : '',
    parallel_start_date: row.parallel_start_date
      ? String(row.parallel_start_date).slice(0, 10)
      : '',
    parallel_end_date: row.parallel_end_date
      ? String(row.parallel_end_date).slice(0, 10)
      : '',
    join_date: String(row.join_date ?? '2026-01-01').slice(0, 10),
    birth_date: String(row.birth_date ?? '1995-01-01').slice(0, 10),
    auth_user_id: row.auth_user_id ? String(row.auth_user_id) : '',
    is_default_password: row.is_default_password !== false,
    password_updated_at: row.password_updated_at
      ? String(row.password_updated_at)
      : '',
    location_type_id: row.location_type_id ? String(row.location_type_id) : '',
    division_id: row.division_id ? String(row.division_id) : '',
    store_id: String(row.store_id ?? ''),
    area_id: String(row.area_id ?? ''),
    phone: String(row.phone ?? ''),
    email: String(row.email ?? ''),
    role: normalizeRole(row.user_role ?? row.role),
    is_active: row.is_active !== false,
    can_be_assessed: row.can_be_assessed !== false,
    can_assess: row.can_assess !== false,
    assessment_store_id: row.assessment_store_id
      ? String(row.assessment_store_id)
      : '',
    assessment_store_until: row.assessment_store_until
      ? String(row.assessment_store_until).slice(0, 10)
      : '',
  };
}

export interface DeletedRecordMeta {
  id: string;
  entity_type: TrashEntityType;
  record_scope: 'main' | 'sub_item';
  entity_key: string;
}

export interface SupabaseFetchResult {
  data: AppDatabaseState;
  deletedRecordMeta: DeletedRecordMeta[];
  missingTables: string[];
  tableErrors: string[];
}

const SUPABASE_TABLES = [
  'areas',
  'location_types',
  'divisions',
  'stores',
  'positions',
  'employment_statuses',
  'employees',
  'employee_role_tracks',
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
  'deleted_records',
  'activity_logs',
] as const;

function mapDeletedRecordRow(d: Record<string, unknown>): DeletedRecordEntry {
  return {
    id: String(d.id ?? ''),
    entity_type: String(d.entity_type ?? 'area') as TrashEntityType,
    record_scope: (d.record_scope === 'sub_item' ? 'sub_item' : 'main') as
      | 'main'
      | 'sub_item',
    entity_key: String(d.entity_key ?? ''),
    module_name: String(d.module_name ?? ''),
    item_label: String(d.item_label ?? ''),
    parent_ref: d.parent_ref ? String(d.parent_ref) : '',
    parent_label: d.parent_label ? String(d.parent_label) : '',
    related_summary: d.related_summary ? String(d.related_summary) : '',
    payload:
      d.payload && typeof d.payload === 'object'
        ? (d.payload as Record<string, unknown>)
        : {},
    deleted_at: String(d.deleted_at ?? new Date().toISOString()),
    deleted_by_nip: String(d.deleted_by_nip ?? ''),
    deleted_by_name: String(d.deleted_by_name ?? ''),
    deleted_by_role: String(d.deleted_by_role ?? ''),
    store_id: d.store_id ? String(d.store_id) : '',
    area_id: d.area_id ? String(d.area_id) : '',
  };
}

function mapActivityLogRow(l: Record<string, unknown>): ActivityLogEntry {
  return {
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
  };
}

/**
 * On-demand paginated fetch for Activity Logs (avoids loading unbounded history on boot).
 */
export async function fetchActivityLogsPageFromSupabase(options?: {
  limit?: number;
  offset?: number;
}): Promise<{ logs: ActivityLogEntry[]; totalCount: number | null; error?: string }> {
  if (!supabase) {
    return { logs: [], totalCount: 0, error: 'Konfigurasi Supabase belum tersedia.' };
  }
  const limit = Math.max(1, Math.min(options?.limit ?? 200, 500));
  const offset = Math.max(0, options?.offset ?? 0);

  const { data, count, error } = await supabase
    .from('activity_logs')
    .select('*', { count: 'exact' })
    .order('occurred_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    return { logs: [], totalCount: null, error: error.message };
  }
  return {
    logs: ((data || []) as Record<string, unknown>[]).map(mapActivityLogRow),
    totalCount: typeof count === 'number' ? count : null,
  };
}

/**
 * On-demand fetch for full Trash Vault (deleted_records including JSONB payload snapshots).
 */
export async function fetchDeletedRecordsFromSupabase(): Promise<{
  records: DeletedRecordEntry[];
  error?: string;
}> {
  if (!supabase) {
    return { records: [], error: 'Konfigurasi Supabase belum tersedia.' };
  }
  const { data, error } = await supabase
    .from('deleted_records')
    .select('*')
    .order('deleted_at', { ascending: false });

  if (error) {
    return { records: [], error: error.message };
  }
  return {
    records: ((data || []) as Record<string, unknown>[]).map(mapDeletedRecordRow),
  };
}

/**
 * Fetch normalized Supabase tables and assemble AppDatabaseState.
 * Lazy-loads `activity_logs` and full `deleted_records.payload` snapshots on demand
 * to significantly reduce initial Supabase Egress.
 * Zero local dummy fallback.
 */
export async function fetchDatabaseFromSupabase(): Promise<SupabaseFetchResult> {
  if (!supabase) {
    return {
      data: structuredClone(EMPTY_DATABASE_STATE),
      deletedRecordMeta: [],
      missingTables: [],
      tableErrors: ['Konfigurasi Supabase belum tersedia.'],
    };
  }

  const PAGE_SIZE = 1000;
  const MAX_PAGES = 50;

  const fetchAllTableRows = async (
    tbl: (typeof SUPABASE_TABLES)[number],
    selectCols = '*',
    orderCol?: string
  ): Promise<{ data: Record<string, unknown>[]; error: { message: string; code?: string } | null }> => {
    const collected: Record<string, unknown>[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const from = page * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      let query = supabase!.from(tbl).select(selectCols);
      if (orderCol) {
        query = query.order(orderCol, { ascending: true });
      }
      const { data, error } = await query.range(from, to);
      if (error) {
        // Fallback once without order() if an older table schema lacks the expected sort column
        if (orderCol && page === 0 && (error.message || '').toLowerCase().includes('column')) {
          return fetchAllTableRows(tbl, selectCols, undefined);
        }
        return { data: [], error };
      }
      const chunk = (data || []) as unknown as Record<string, unknown>[];
      collected.push(...chunk);
      if (chunk.length < PAGE_SIZE) break;
    }
    return { data: collected, error: null };
  };

  const results = await Promise.all(
    SUPABASE_TABLES.map((tbl) => {
      if (tbl === 'activity_logs') {
        // Lazy-loaded on ActivityLogsPage instead of on every login/refresh
        return Promise.resolve({ data: [], error: null });
      }
      if (tbl === 'deleted_records') {
        // Fetch only tiny index columns on boot (paginated); full JSONB payloads load on Trash tab
        return fetchAllTableRows(tbl, 'id, entity_type, record_scope, entity_key', 'id');
      }
      if (tbl === 'assessor_visibility_configs') {
        return supabase!.from(tbl).select('*').limit(1);
      }
      const orderCol = tbl === 'employees' ? 'nip' : 'id';
      return fetchAllTableRows(tbl, '*', orderCol);
    })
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

  const deletedRecordMeta: DeletedRecordMeta[] = getRows('deleted_records').map((d) => ({
    id: String(d.id ?? ''),
    entity_type: String(d.entity_type ?? 'area') as TrashEntityType,
    record_scope: (d.record_scope === 'sub_item' ? 'sub_item' : 'main') as
      | 'main'
      | 'sub_item',
    entity_key: String(d.entity_key ?? ''),
  }));

  const trashedMainKeys = new Map<string, Set<string>>();
  for (const dr of deletedRecordMeta) {
    if (dr.record_scope !== 'main' || !dr.entity_key) continue;
    if (!trashedMainKeys.has(dr.entity_type)) {
      trashedMainKeys.set(dr.entity_type, new Set());
    }
    trashedMainKeys.get(dr.entity_type)!.add(dr.entity_key);
  }
  const isActiveRow = (
    row: Record<string, unknown>,
    entityType: TrashEntityType,
    keyOverride?: string
  ): boolean => {
    if (row.deleted_at != null && String(row.deleted_at).trim() !== '') {
      return false;
    }
    const key = keyOverride ?? String(row.id ?? '');
    return !(trashedMainKeys.get(entityType)?.has(key) ?? false);
  };

  const areas = getRows('areas')
    .filter((r) => isActiveRow(r, 'area'))
    .map(mapAreaRow);
  const location_types = getRows('location_types')
    .filter((r) => isActiveRow(r, 'location_type'))
    .map(mapLocationTypeRow);
  const divisions = getRows('divisions')
    .filter((r) => isActiveRow(r, 'division'))
    .map(mapDivisionRow);
  const stores = getRows('stores')
    .filter((r) => isActiveRow(r, 'store'))
    .map(mapStoreRow);
  const positions = getRows('positions')
    .filter((r) => isActiveRow(r, 'position'))
    .map(mapPositionRow);
  const employment_statuses = getRows('employment_statuses')
    .filter((r) => isActiveRow(r, 'employment_status'))
    .map(mapEmploymentStatusRow);
  const employees = getRows('employees')
    .filter((r) => isActiveRow(r, 'employee', String(r.nip ?? r.id ?? '')))
    .map(mapEmployeeRow);

  const activeEmployeeNips = new Set(employees.map((e) => e.nip));
  const trashedTrackKeys = new Set(
    deletedRecordMeta
      .filter((dr) => dr.entity_type === 'employee_role_track' && dr.entity_key)
      .map((dr) => dr.entity_key)
  );
  const employee_role_tracks: EmployeeRoleTrack[] = getRows('employee_role_tracks')
    .filter((r) => {
      if (r.deleted_at != null && String(r.deleted_at).trim() !== '') return false;
      const id = String(r.id ?? '');
      return !trashedTrackKeys.has(id);
    })
    .map((r) => {
      const rawCat = String(r.track_category ?? 'Utama').trim();
      const track_category: EmployeeRoleTrackCategory =
        rawCat === 'Magang' || rawCat === 'Refresh' || rawCat === 'PLT'
          ? rawCat
          : 'Utama';
      return {
        id: String(r.id ?? ''),
        employee_nip: String(r.employee_nip ?? ''),
        track_category,
        employment_status: normalizeEmploymentStatus(r.employment_status),
        position_id: r.position_id ? String(r.position_id) : '',
        store_id: r.store_id ? String(r.store_id) : '',
        start_date: String(r.start_date ?? '2026-01-01').slice(0, 10),
        end_date: r.end_date ? String(r.end_date).slice(0, 10) : null,
        notes: String(r.notes ?? ''),
        source_type: (
          r.source_type === 'employee_create' ||
          r.source_type === 'employee_update' ||
          r.source_type === 'backfill' ||
          r.source_type === 'manual'
            ? r.source_type
            : 'manual'
        ) as EmployeeRoleTrack['source_type'],
      };
    })
    .filter((t) => activeEmployeeNips.has(t.employee_nip));

  const employee_handling_stores: EmployeeHandlingStore[] = getRows(
    'employee_handling_stores'
  )
    .map((r) => ({
      id: String(r.id ?? ''),
      employee_nip: String(r.employee_nip ?? ''),
      store_id: String(r.store_id ?? ''),
    }))
    .filter((h) => activeEmployeeNips.has(h.employee_nip));

  const presence_rubrics: PresenceRubric[] = getRows('attendance_score_rules')
    .filter((r) => isActiveRow(r, 'presence_rubric'))
    .map((r) => {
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

  const answer_options: AnswerOption[] = getRows('answer_options')
    .filter((r) => isActiveRow(r, 'answer_option'))
    .map((r) => ({
      id: String(r.id ?? ''),
      description: String(r.description ?? ''),
      notes: String(r.notes ?? ''),
      score: Number(r.score_value ?? 0),
    }));

  const question_groups: QuestionGroup[] = sortOrderedGroups(
    getRows('question_groups')
      .filter((r) => isActiveRow(r, 'question_group'))
      .map((r) => {
        const subCategories: QuestionSubCategory[] = Array.isArray(r.sub_categories)
          ? (r.sub_categories as Record<string, unknown>[]).map((sc, idx) => ({
              id: String(sc.id ?? `sub_${idx}`),
              code: String(sc.code ?? ''),
              name: String(sc.name ?? ''),
              description: sc.description ? String(sc.description) : '',
              sort_order:
                sc.sort_order !== null && sc.sort_order !== undefined
                  ? Number(sc.sort_order)
                  : idx + 1,
            }))
          : [];
        return {
          id: String(r.id ?? ''),
          name: String(r.name ?? ''),
          notes: String(r.notes ?? ''),
          is_leveled: Boolean(r.is_leveled),
          sort_order:
            r.sort_order !== null && r.sort_order !== undefined && r.sort_order !== ''
              ? Number(r.sort_order)
              : undefined,
          enable_sub_categories: Boolean(r.enable_sub_categories) || subCategories.length > 0,
          sub_categories: subCategories,
        };
      })
  );

  const questions: Question[] = getRows('questions')
    .filter((r) => isActiveRow(r, 'question'))
    .map((r) => {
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
        sub_category_id:
          r.sub_category_id !== null &&
          r.sub_category_id !== undefined &&
          String(r.sub_category_id).trim() !== ''
            ? String(r.sub_category_id)
            : null,
        title: String(r.title ?? ''),
        description: String(r.description_html ?? ''),
        type: String(r.question_type ?? 'Pilihan Ganda') as QuestionType,
        is_leveled: Boolean(r.use_leveling),
        level: normalizeQuestionLevel(r.difficulty_level),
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
        essay_mode:
          String(r.essay_mode ?? 'default') === 'case_study'
            ? 'case_study'
            : 'default',
        essay_sub_questions: Array.isArray(r.essay_sub_questions)
          ? (r.essay_sub_questions as Record<string, unknown>[]).map((sq, idx) => ({
              id: String(sq.id ?? `sub_${idx}`),
              prompt: String(sq.prompt ?? ''),
              placeholder: sq.placeholder ? String(sq.placeholder) : undefined,
            }))
          : [],
      };
    });

  const assessment_groups: AssessmentGroup[] = sortOrderedGroups(
    getRows('assessment_groups')
      .filter((r) => isActiveRow(r, 'assessment_group'))
      .map((r) => ({
        id: String(r.id ?? ''),
        name: String(r.name ?? ''),
        notes: String(r.notes ?? ''),
        sort_order:
          r.sort_order !== null && r.sort_order !== undefined && r.sort_order !== ''
            ? Number(r.sort_order)
            : undefined,
        default_question_group_ids: Array.isArray(r.default_question_group_ids)
          ? (r.default_question_group_ids as unknown[])
              .map((v) => String(v ?? '').trim())
              .filter(Boolean)
          : [],
      }))
  );

  const assessment_standards: AssessmentStandard[] = getRows('assessment_standards')
    .filter((r) => isActiveRow(r, 'assessment_standard'))
    .map((r) => {
      const rawYear = r.period_year;
      const parsedYear =
        rawYear !== null &&
        rawYear !== undefined &&
        String(rawYear).trim() !== '' &&
        Number.isFinite(Number(rawYear))
          ? Number(rawYear)
          : null;
      const isAllYears = r.is_all_years === true || parsedYear === null;
      const rawMode = String(r.standard_mode ?? 'Batas Aman');
      const mode: AssessmentStandard['mode'] =
        rawMode === 'Matriks Interval' || rawMode === 'Psikotest / Profiling Dimensi'
          ? rawMode
          : 'Batas Aman';
      const rawScale = String(r.score_scale ?? '').trim();
      const score_scale: StandardScoreScale | undefined =
        rawScale === '0-100' || rawScale === '1-4' || rawScale === '1-5'
          ? rawScale
          : undefined;
      return {
        id: String(r.id ?? ''),
        assessment_group_id: String(r.assessment_group_id ?? ''),
        position_id: String(r.position_id ?? ''),
        employment_status: String(r.employment_status ?? '').trim(),
        year: isAllYears ? null : parsedYear,
        is_all_years: isAllYears,
        mode,
        score_scale,
        passing_score: r.passing_score != null ? Number(r.passing_score) : undefined,
        intervals: Array.isArray(r.matrix_intervals)
          ? (r.matrix_intervals as AssessmentStandard['intervals'])
          : [],
        psychometric_config:
          r.psychometric_config && typeof r.psychometric_config === 'object'
            ? (r.psychometric_config as PsychometricStandardConfig)
            : null,
        use_group_standards: r.use_group_standards === true,
        question_group_standards: Array.isArray(r.question_group_standards)
          ? (r.question_group_standards as QuestionGroupStandardRule[])
          : [],
      };
    });

  // Assemble assessments + question blocks + assessor rules
  const blockRows = getRows('assessment_question_blocks');
  const ruleRows = getRows('assessment_assessor_rules');

  const assessments: Assessment[] = getRows('assessments')
    .filter((r) => isActiveRow(r, 'assessment'))
    .map((r) => {
    const aId = String(r.id ?? '');
    const question_blocks: AssessmentQuestionBlock[] = blockRows
      .filter((b) => String(b.assessment_id) === aId)
      .map((b) => {
        const targetPosIds = Array.isArray(b.target_position_ids)
          ? (b.target_position_ids as string[]).map(String).filter(Boolean)
          : [];
        const rawSubCounts =
          b.sub_category_counts && typeof b.sub_category_counts === 'object'
            ? (b.sub_category_counts as Record<string, number>)
            : undefined;
        let parsedMatrixCounts: Record<string, QuestionLevelCounts> | undefined;
        if (
          b.sub_category_level_counts &&
          typeof b.sub_category_level_counts === 'object' &&
          !Array.isArray(b.sub_category_level_counts)
        ) {
          const cleanMatrix: Record<string, QuestionLevelCounts> = {};
          for (const [subCatId, entry] of Object.entries(
            b.sub_category_level_counts as Record<string, unknown>
          )) {
            if (!entry || typeof entry !== 'object') continue;
            const rec = entry as Record<string, unknown>;
            cleanMatrix[subCatId] = {
              easy: Math.max(0, Number(rec.easy ?? 0) || 0),
              medium: Math.max(0, Number(rec.medium ?? 0) || 0),
              hard: Math.max(0, Number(rec.hard ?? 0) || 0),
            };
          }
          if (Object.keys(cleanMatrix).length > 0) {
            parsedMatrixCounts = cleanMatrix;
          }
        }
        return {
          id: String(b.id ?? ''),
          question_group_id: String(b.question_group_id ?? ''),
          position_ids: targetPosIds,
          position_id: targetPosIds[0] || '',
          question_count: Number(b.display_count ?? 1),
          is_random: Boolean(b.is_random),
          selected_question_ids: Array.isArray(b.selected_question_ids)
            ? (b.selected_question_ids as string[])
            : [],
          easy_count: Number(b.easy_count ?? 0),
          medium_count: Number(b.medium_count ?? 0),
          hard_count: Number(b.hard_count ?? 0),
          ...(rawSubCounts && Object.keys(rawSubCounts).length > 0
            ? { sub_category_counts: rawSubCounts }
            : {}),
          ...(parsedMatrixCounts
            ? { sub_category_level_counts: parsedMatrixCounts }
            : {}),
        };
      });

    const assessmentRuleRows = ruleRows.filter((ar) => String(ar.assessment_id) === aId);
    const assessor_rules: AssessorCompositionRule[] = [];
    const legacyRuleMap = new Map<string, AssessorCompositionRule>();

    for (const ar of assessmentRuleRows) {
      const empStatus = normalizeEmploymentStatus(
        Array.isArray(ar.assessor_emp_types) ? ar.assessor_emp_types[0] : ''
      );
      const rawStoreIds = Array.isArray(ar.assessor_store_ids)
        ? (ar.assessor_store_ids as string[]).map(String).filter(Boolean)
        : [];
      const storeIds = rawStoreIds.length > 0 ? rawStoreIds : ['ALL'];
      const targetPosIds = Array.isArray(ar.target_position_ids)
        ? (ar.target_position_ids as string[]).map(String).filter(Boolean)
        : [];
      const multiPosIds = Array.isArray(ar.assessor_position_ids)
        ? (ar.assessor_position_ids as string[]).map(String).filter(Boolean)
        : [];
      const rawSlots = Array.isArray(ar.assessor_position_slots)
        ? (ar.assessor_position_slots as unknown[])
            .filter((g): g is unknown[] => Array.isArray(g))
            .map((g) => Array.from(new Set(g.map(String).filter(Boolean))))
            .filter((g) => g.length >= 2)
        : [];
      const singlePosId = ar.assessor_position_id ? String(ar.assessor_position_id) : '';

      if (multiPosIds.length > 0) {
        assessor_rules.push({
          id: String(ar.id ?? ''),
          assessor_employment_status: empStatus,
          assessor_store_ids: storeIds,
          assessor_position_ids: multiPosIds,
          ...(rawSlots.length > 0 ? { assessor_position_slots: rawSlots } : {}),
          target_position_ids: targetPosIds,
          assessor_store_id: storeIds[0] || 'ALL',
          assessor_position_id: multiPosIds.length === 1 ? multiPosIds[0] : 'ALL',
        });
      } else {
        const sigKey = `${empStatus}__${[...storeIds].sort().join(',')}__${[...targetPosIds].sort().join(',')}`;
        const existing = legacyRuleMap.get(sigKey);
        const nextPositions = singlePosId ? [singlePosId] : [];
        if (existing) {
          for (const pid of nextPositions) {
            if (!existing.assessor_position_ids.includes(pid)) {
              existing.assessor_position_ids.push(pid);
            }
          }
          existing.assessor_position_id =
            existing.assessor_position_ids.length === 1
              ? existing.assessor_position_ids[0]
              : 'ALL';
        } else {
          const rule: AssessorCompositionRule = {
            id: String(ar.id ?? ''),
            assessor_employment_status: empStatus,
            assessor_store_ids: storeIds,
            assessor_position_ids: nextPositions,
            target_position_ids: targetPosIds,
            assessor_store_id: storeIds[0] || 'ALL',
            assessor_position_id: nextPositions.length === 1 ? nextPositions[0] : 'ALL',
          };
          legacyRuleMap.set(sigKey, rule);
          assessor_rules.push(rule);
        }
      }
    }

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
      randomize_answer_order: Boolean(r.randomize_answer_order),
      use_quarterly_role_resolution: Boolean(r.use_quarterly_role_resolution),
      quarterly_resolution_quarter:
        r.quarterly_resolution_quarter != null &&
        Number(r.quarterly_resolution_quarter) >= 1 &&
        Number(r.quarterly_resolution_quarter) <= 4
          ? (Number(r.quarterly_resolution_quarter) as 1 | 2 | 3 | 4)
          : undefined,
      quarterly_resolution_year:
        r.quarterly_resolution_year != null &&
        Number.isFinite(Number(r.quarterly_resolution_year))
          ? Number(r.quarterly_resolution_year)
          : undefined,
      track_month_sequence: Boolean(r.track_month_sequence),
      max_tracking_months:
        r.max_tracking_months != null &&
        Number.isFinite(Number(r.max_tracking_months)) &&
        Number(r.max_tracking_months) >= 1
          ? Number(r.max_tracking_months)
          : undefined,
      require_mass_confirmation:
        r.require_mass_confirmation === undefined ||
        r.require_mass_confirmation === null
          ? true
          : Boolean(r.require_mass_confirmation),
      follow_up_assessment_id:
        r.follow_up_assessment_id && String(r.follow_up_assessment_id).trim()
          ? String(r.follow_up_assessment_id)
          : undefined,
      follow_up_label:
        r.follow_up_label && String(r.follow_up_label).trim()
          ? String(r.follow_up_label).trim()
          : undefined,
      follow_up_due_days:
        r.follow_up_due_days != null && Number.isFinite(Number(r.follow_up_due_days))
          ? Math.max(1, Number(r.follow_up_due_days))
          : 7,
      follow_up_assessor_position_ids: Array.isArray(r.follow_up_assessor_position_ids)
        ? (r.follow_up_assessor_position_ids as string[]).filter(Boolean)
        : [],
      follow_up_assessor_scope:
        r.follow_up_assessor_scope === 'handling_area' ||
        r.follow_up_assessor_scope === 'all_locations'
          ? r.follow_up_assessor_scope
          : 'same_store',
      follow_up_assessor_quota:
        r.follow_up_assessor_quota != null &&
        Number.isFinite(Number(r.follow_up_assessor_quota))
          ? Math.max(1, Number(r.follow_up_assessor_quota))
          : 1,
      follow_up_selection_strategy:
        r.follow_up_selection_strategy === 'random' ||
        r.follow_up_selection_strategy === 'manual'
          ? r.follow_up_selection_strategy
          : 'priority',
      follow_up_show_parent_answers:
        r.follow_up_show_parent_answers === undefined ||
        r.follow_up_show_parent_answers === null
          ? true
          : Boolean(r.follow_up_show_parent_answers),
    };
  });

  // Assemble grup_asesments + components + roadmaps
  const compRows = getRows('grup_asesment_components');
  const roadmapRows = getRows('grup_asesment_refresh_roadmaps');

  const group_assessments: GroupAssessment[] = getRows('grup_asesments')
    .filter((r) => isActiveRow(r, 'group_assessment'))
    .map((r) => {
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
      adhoc_rules: Array.isArray(triggerObj?.adhoc_rules)
        ? (triggerObj.adhoc_rules as GroupAssessment['adhoc_rules'])
        : [],
      dismissed_adhoc_keys: Array.isArray(triggerObj?.dismissed_adhoc_keys)
        ? (triggerObj.dismissed_adhoc_keys as GroupAssessment['dismissed_adhoc_keys'])
        : [],
      program_duration_months: Number(r.refresh_duration_months ?? 6),
      roadmap,
      recovery_consecutive_periods: Number(triggerObj?.recovery_consecutive_periods ?? 2),
      recovery_min_score: Number(triggerObj?.recovery_min_score ?? 80),
    };
  });

  // Assemble scheduled_assessments + targets + assignments + answers
  const schedRows = getRows('scheduled_assessments').filter((s) =>
    isActiveRow(s, 'scheduled_assessment')
  );
  const activeSchedIds = new Set(schedRows.map((s) => String(s.id ?? '')));
  const targetRows = getRows('scheduled_assessment_targets').filter((t) =>
    activeSchedIds.has(String(t.scheduled_assessment_id ?? ''))
  );
  const activeTargetIds = new Set(targetRows.map((t) => String(t.id ?? '')));
  const assignRows = getRows('scheduled_assessment_assignments').filter((a) =>
    activeTargetIds.has(String(a.scheduled_target_id ?? ''))
  );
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
      essay_sub_answers: Array.isArray(ans.essay_sub_answers)
        ? (ans.essay_sub_answers as Record<string, unknown>[]).map((sa, idx) => ({
            sub_question_id: String(sa.sub_question_id ?? `sub_${idx}`),
            text: String(sa.text ?? ''),
            numeric_score:
              sa.numeric_score != null && Number.isFinite(Number(sa.numeric_score))
                ? Number(sa.numeric_score)
                : undefined,
            is_graded: Boolean(sa.is_graded),
            grader_note: sa.grader_note ? String(sa.grader_note) : undefined,
          }))
        : undefined,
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
      target_employment_status_snapshot: a.target_employment_status_snapshot
        ? normalizeEmploymentStatus(a.target_employment_status_snapshot)
        : target?.target_employment_status_snapshot
          ? normalizeEmploymentStatus(target.target_employment_status_snapshot)
          : undefined,
      assessor_position_id_snapshot: a.assessor_position_id_snapshot
        ? String(a.assessor_position_id_snapshot)
        : undefined,
      assessor_employment_status_snapshot: a.assessor_employment_status_snapshot
        ? normalizeEmploymentStatus(a.assessor_employment_status_snapshot)
        : undefined,
      assessor_source_category:
        a.assessor_source_category === 'Magang' ||
        a.assessor_source_category === 'Refresh' ||
        a.assessor_source_category === 'PLT' ||
        a.assessor_source_category === 'Utama'
          ? (a.assessor_source_category as EmployeeRoleTrackCategory)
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
    const semester =
      s.period_semester === 1 || s.period_semester === 2
        ? (Number(s.period_semester) as 1 | 2)
        : undefined;
    const month = s.period_month != null ? Number(s.period_month) : undefined;
    const rawPeriodType = String(s.period_type ?? '').trim();
    const period_type: ScheduledAssessment['period_type'] =
      rawPeriodType === 'month' ||
      rawPeriodType === 'quarter' ||
      rawPeriodType === 'semester' ||
      rawPeriodType === 'year'
        ? rawPeriodType
        : month && month >= 1 && month <= 12
          ? 'month'
          : semester === 1 || semester === 2
            ? 'semester'
            : quarter && quarter >= 1 && quarter <= 4
              ? 'quarter'
              : 'year';

    return {
      id: sId,
      assessment_id: String(s.assessment_id ?? ''),
      period_label: buildPeriodLabel(year, quarter, month, semester, period_type),
      period_type,
      year,
      quarter,
      semester,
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
      mass_assessor_store_id:
        s.mass_assessor_store_id && String(s.mass_assessor_store_id).trim()
          ? String(s.mass_assessor_store_id)
          : Array.isArray(s.mass_assessor_store_ids) && s.mass_assessor_store_ids[0]
            ? String(s.mass_assessor_store_ids[0])
            : undefined,
      mass_assessor_location_type_ids: Array.isArray(s.mass_assessor_location_type_ids)
        ? (s.mass_assessor_location_type_ids as string[]).filter(Boolean)
        : undefined,
      mass_assessor_store_ids: Array.isArray(s.mass_assessor_store_ids)
        ? (s.mass_assessor_store_ids as string[]).filter(Boolean)
        : s.mass_assessor_store_id && String(s.mass_assessor_store_id).trim()
          ? [String(s.mass_assessor_store_id)]
          : undefined,
      start_date: String(s.start_date ?? '').slice(0, 10),
      end_date: String(s.end_date ?? '').slice(0, 10),
      detail: String(s.detail_notes ?? ''),
      stage_label: s.stage_label ? String(s.stage_label) : undefined,
      tracking_month_number:
        s.tracking_month_number != null &&
        Number.isFinite(Number(s.tracking_month_number)) &&
        Number(s.tracking_month_number) >= 1
          ? Number(s.tracking_month_number)
          : undefined,
      use_quarterly_role_resolution: Boolean(s.use_quarterly_role_resolution),
      track_record_quarter:
        s.track_record_quarter != null &&
        Number(s.track_record_quarter) >= 1 &&
        Number(s.track_record_quarter) <= 4
          ? (Number(s.track_record_quarter) as 1 | 2 | 3 | 4)
          : undefined,
      track_record_year:
        s.track_record_year != null && Number.isFinite(Number(s.track_record_year))
          ? Number(s.track_record_year)
          : undefined,
      parent_scheduled_assessment_id:
        s.parent_scheduled_assessment_id &&
        String(s.parent_scheduled_assessment_id).trim()
          ? String(s.parent_scheduled_assessment_id)
          : undefined,
      root_scheduled_assessment_id:
        s.root_scheduled_assessment_id &&
        String(s.root_scheduled_assessment_id).trim()
          ? String(s.root_scheduled_assessment_id)
          : undefined,
      parent_assignment_id:
        s.parent_assignment_id && String(s.parent_assignment_id).trim()
          ? String(s.parent_assignment_id)
          : undefined,
      follow_up_step:
        s.follow_up_step != null && Number.isFinite(Number(s.follow_up_step))
          ? Math.max(1, Number(s.follow_up_step))
          : 1,
      follow_up_label:
        s.follow_up_label && String(s.follow_up_label).trim()
          ? String(s.follow_up_label).trim()
          : undefined,
      follow_up_assignment_note:
        s.follow_up_assignment_note && String(s.follow_up_assignment_note).trim()
          ? String(s.follow_up_assignment_note).trim()
          : undefined,
      follow_up_assessment_id_override:
        s.follow_up_assessment_id_override &&
        String(s.follow_up_assessment_id_override).trim()
          ? String(s.follow_up_assessment_id_override)
          : undefined,
      follow_up_stage_label_override:
        s.follow_up_stage_label_override &&
        String(s.follow_up_stage_label_override).trim()
          ? String(s.follow_up_stage_label_override).trim()
          : undefined,
      follow_up_assessor_scope_override:
        s.follow_up_assessor_scope_override === 'same_store' ||
        s.follow_up_assessor_scope_override === 'handling_area' ||
        s.follow_up_assessor_scope_override === 'all_locations'
          ? s.follow_up_assessor_scope_override
          : undefined,
      follow_up_assessor_overrides:
        s.follow_up_assessor_overrides &&
        typeof s.follow_up_assessor_overrides === 'object' &&
        !Array.isArray(s.follow_up_assessor_overrides)
          ? (s.follow_up_assessor_overrides as Record<string, string[]>)
          : undefined,
      presence_scoring_mode:
        s.presence_scoring_mode === 'equal_question'
          ? 'equal_question'
          : 'weighted_80_20',
      presence_assessor_by_store:
        s.presence_assessor_by_store &&
        typeof s.presence_assessor_by_store === 'object' &&
        !Array.isArray(s.presence_assessor_by_store)
          ? (s.presence_assessor_by_store as Record<string, string>)
          : undefined,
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
  const progRows = getRows('employee_refresh_programs').filter((p) => !p.deleted_at);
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

  return {
    data: {
      areas,
      location_types,
      divisions,
      stores,
      positions,
      employment_statuses,
      employees,
      employee_role_tracks,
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
      deleted_records: [],
      activity_logs: [],
    },
    deletedRecordMeta,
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
        (table === 'activity_logs' ||
          table === 'deleted_records' ||
          table === 'employee_role_tracks' ||
          table === 'location_types' ||
          table === 'divisions') &&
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
    if (error) {
      const lower = (error.message || '').toLowerCase();
      if (
        (table === 'deleted_records' ||
          table === 'employee_role_tracks' ||
          table === 'location_types' ||
          table === 'divisions') &&
        (error.code === '42P01' ||
          error.code === 'PGRST205' ||
          lower.includes('could not find the table') ||
          lower.includes('does not exist'))
      ) {
        return;
      }
      errors.push(`${table} (hapus): ${error.message}`);
    }
  };

  const runSoftDelete = async (table: string, col: string, ids: string[]) => {
    if (ids.length === 0) return;
    const { error } = await supabase!
      .from(table)
      .update({ deleted_at: new Date().toISOString() })
      .in(col, ids);
    if (error) {
      const lower = (error.message || '').toLowerCase();
      if (
        lower.includes('deleted_at') ||
        lower.includes('column') ||
        lower.includes('schema cache') ||
        ((table === 'location_types' || table === 'divisions') &&
          (error.code === '42P01' ||
            error.code === 'PGRST205' ||
            lower.includes('could not find the table') ||
            lower.includes('does not exist')))
      ) {
        return;
      }
      errors.push(`${table} (soft-delete): ${error.message}`);
    }
  };

  const nextTrashedKeysByType = new Map<TrashEntityType, Set<string>>();
  for (const d of next.deleted_records || []) {
    if (d.record_scope !== 'main' || !d.entity_key) continue;
    if (!nextTrashedKeysByType.has(d.entity_type)) {
      nextTrashedKeysByType.set(d.entity_type, new Set());
    }
    nextTrashedKeysByType.get(d.entity_type)!.add(d.entity_key);
  }
  const nextTrashIds = new Set((next.deleted_records || []).map((d) => d.id));

  const resolveDeleteTargets = (
    entityType: TrashEntityType,
    removedFromActive: string[],
    activeNextKeys: Set<string>,
    uuidOnly = true
  ): { softIds: string[]; hardIds: string[] } => {
    const trashedNow = nextTrashedKeysByType.get(entityType) || new Set<string>();
    const softIds = removedFromActive.filter(
      (k) => trashedNow.has(k) && (!uuidOnly || isUuid(k))
    );
    const purgedFromTrash = (prev.deleted_records || [])
      .filter(
        (d) =>
          d.record_scope === 'main' &&
          d.entity_type === entityType &&
          !nextTrashIds.has(d.id) &&
          !activeNextKeys.has(d.entity_key)
      )
      .map((d) => d.entity_key);
    const directHard = removedFromActive.filter((k) => !trashedNow.has(k));
    const hardIds = Array.from(new Set([...purgedFromTrash, ...directHard])).filter(
      (k) => !uuidOnly || isUuid(k)
    );
    return { softIds, hardIds };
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
        deleted_at: null,
      })),
      'id',
      ['deleted_at']
    );
    const { softIds, hardIds } = resolveDeleteTargets(
      'area',
      deletedIds,
      new Set(next.areas.map((x) => x.id))
    );
    await runSoftDelete('areas', 'id', softIds);
    await runDelete('areas', 'id', hardIds);
  }

  // 1b. location_types
  {
    const { upserts, deletedIds } = diffByKey(
      prev.location_types || [],
      next.location_types || [],
      (x) => x.id
    );
    await runUpsert(
      'location_types',
      upserts.map((lt) => ({
        id: lt.id,
        code: (lt.code || '').trim(),
        name: lt.name,
        description: lt.description || '',
        deleted_at: null,
      })),
      'id',
      ['deleted_at']
    );
    const { softIds, hardIds } = resolveDeleteTargets(
      'location_type',
      deletedIds,
      new Set((next.location_types || []).map((x) => x.id)),
      false
    );
    await runSoftDelete('location_types', 'id', softIds);
    await runDelete('location_types', 'id', hardIds);
  }

  // 1c. divisions
  {
    const { upserts, deletedIds } = diffByKey(
      prev.divisions || [],
      next.divisions || [],
      (x) => x.id
    );
    await runUpsert(
      'divisions',
      upserts.map((d) => ({
        id: d.id,
        code: (d.code || '').trim(),
        name: d.name,
        location_type_id: d.location_type_id || null,
        description: d.description || '',
        deleted_at: null,
      })),
      'id',
      ['deleted_at']
    );
    const { softIds, hardIds } = resolveDeleteTargets(
      'division',
      deletedIds,
      new Set((next.divisions || []).map((x) => x.id)),
      false
    );
    await runSoftDelete('divisions', 'id', softIds);
    await runDelete('divisions', 'id', hardIds);
  }

  // 2. stores (Lokasi Penempatan)
  {
    const { upserts, deletedIds } = diffByKey(prev.stores, next.stores, (x) => x.id);
    await runUpsert(
      'stores',
      upserts.map((s) => ({
        id: s.id,
        code: (s.code || '').trim(),
        name: s.name,
        area_id: asUuidOrNull(s.area_id),
        location_type_id: (s.location_type_id || '').trim() || null,
        description: s.description || '',
        deleted_at: null,
      })),
      'id',
      ['location_type_id', 'deleted_at']
    );
    const { softIds, hardIds } = resolveDeleteTargets(
      'store',
      deletedIds,
      new Set(next.stores.map((x) => x.id))
    );
    await runSoftDelete('stores', 'id', softIds);
    await runDelete('stores', 'id', hardIds);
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
        division_id: (p.division_id || '').trim() || null,
        description: p.description || '',
        deleted_at: null,
      })),
      'id',
      ['division_id', 'deleted_at']
    );
    const { softIds, hardIds } = resolveDeleteTargets(
      'position',
      deletedIds,
      new Set(next.positions.map((x) => x.id))
    );
    await runSoftDelete('positions', 'id', softIds);
    await runDelete('positions', 'id', hardIds);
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
        deleted_at: null,
      })),
      'id',
      ['deleted_at']
    );
    const { softIds, hardIds } = resolveDeleteTargets(
      'employment_status',
      deletedIds,
      new Set(next.employment_statuses.map((x) => x.id))
    );
    await runSoftDelete('employment_statuses', 'id', softIds);
    await runDelete('employment_statuses', 'id', hardIds);
  }

  // 4. employees
  {
    const { upserts, deletedIds } = diffByKey(prev.employees, next.employees, (x) => x.nip);
    await runUpsert(
      'employees',
      upserts.map((e) => {
        const isParallelAllowed =
          e.employment_status.trim().toLowerCase() === 'karyawan' &&
          (e.parallel_role_type === 'Magang' ||
            e.parallel_role_type === 'Refresh' ||
            e.parallel_role_type === 'PLT');
        return {
          nip: e.nip.trim(),
          full_name: e.name.trim(),
          nickname: (e.nickname || '').trim() || null,
          position_id: asUuidOrNull(e.position_id),
          employment_status: e.employment_status.trim(),
          internship_type:
            e.internship_type === 'Training' || e.internship_type === 'Magang'
              ? e.internship_type
              : null,
          parallel_role_type: isParallelAllowed ? e.parallel_role_type : '',
          parallel_position_id: isParallelAllowed
            ? asUuidOrNull(e.parallel_position_id)
            : null,
          parallel_start_date:
            isParallelAllowed && e.parallel_start_date ? e.parallel_start_date : null,
          parallel_end_date:
            isParallelAllowed && e.parallel_end_date ? e.parallel_end_date : null,
          join_date: e.join_date || new Date().toISOString().slice(0, 10),
          birth_date: e.birth_date || '1995-01-01',
          auth_user_id: (e.auth_user_id || '').trim() || null,
          is_default_password: e.is_default_password !== false,
          password_updated_at: (e.password_updated_at || '').trim() || null,
          location_type_id: (e.location_type_id || '').trim() || null,
          division_id: (e.division_id || '').trim() || null,
          store_id: asUuidOrNull(e.store_id),
          area_id: asUuidOrNull(e.area_id),
          phone: (e.phone || '').trim() || null,
          email: e.email.trim(),
          user_role: e.role,
          is_active: e.is_active,
          can_be_assessed: e.can_be_assessed !== false,
          can_assess: e.can_assess !== false,
          assessment_store_id:
            e.assessment_store_id && e.assessment_store_id !== e.store_id
              ? asUuidOrNull(e.assessment_store_id)
              : null,
          assessment_store_until:
            e.assessment_store_id &&
            e.assessment_store_id !== e.store_id &&
            e.assessment_store_until
              ? e.assessment_store_until
              : null,
          deleted_at: null,
        };
      }),
      'nip',
      [
        'auth_user_id',
        'is_default_password',
        'password_updated_at',
        'location_type_id',
        'division_id',
        'parallel_role_type',
        'parallel_position_id',
        'parallel_start_date',
        'parallel_end_date',
        'can_be_assessed',
        'can_assess',
        'assessment_store_id',
        'assessment_store_until',
        'deleted_at',
      ]
    );
    const { softIds, hardIds } = resolveDeleteTargets(
      'employee',
      deletedIds,
      new Set(next.employees.map((x) => x.nip)),
      false
    );
    await runSoftDelete('employees', 'nip', softIds);
    await runDelete('employees', 'nip', hardIds);
  }

  // 4b. employee_role_tracks
  {
    const { upserts, deletedIds } = diffByKey(
      prev.employee_role_tracks || [],
      next.employee_role_tracks || [],
      (x) => x.id
    );
    await runUpsert(
      'employee_role_tracks',
      upserts.map((t) => ({
        id: t.id,
        employee_nip: t.employee_nip,
        track_category: t.track_category,
        employment_status: t.employment_status.trim(),
        position_id: asUuidOrNull(t.position_id),
        store_id: asUuidOrNull(t.store_id),
        start_date: t.start_date || new Date().toISOString().slice(0, 10),
        end_date: t.end_date || null,
        notes: (t.notes || '').trim(),
        source_type: t.source_type || 'manual',
        deleted_at: null,
      })),
      'id',
      ['source_type', 'deleted_at']
    );
    const trashedTrackIdsNow = new Set<string>();
    for (const dr of next.deleted_records || []) {
      if (dr.entity_type === 'employee_role_track' && dr.entity_key) {
        trashedTrackIdsNow.add(dr.entity_key);
      } else if (dr.entity_type === 'employee' && Array.isArray(dr.payload?.role_tracks)) {
        for (const rt of dr.payload.role_tracks as EmployeeRoleTrack[]) {
          if (rt?.id) trashedTrackIdsNow.add(rt.id);
        }
      }
    }
    const activeTrackIds = new Set((next.employee_role_tracks || []).map((t) => t.id));
    const purgedTrackIds: string[] = [];
    for (const dr of prev.deleted_records || []) {
      if (!nextTrashIds.has(dr.id)) {
        if (dr.entity_type === 'employee_role_track' && dr.entity_key && !activeTrackIds.has(dr.entity_key)) {
          purgedTrackIds.push(dr.entity_key);
        } else if (dr.entity_type === 'employee' && Array.isArray(dr.payload?.role_tracks)) {
          for (const rt of dr.payload.role_tracks as EmployeeRoleTrack[]) {
            if (rt?.id && !activeTrackIds.has(rt.id)) purgedTrackIds.push(rt.id);
          }
        }
      }
    }
    const softTrackIds = deletedIds.filter((id) => trashedTrackIdsNow.has(id));
    const hardTrackIds = Array.from(
      new Set([
        ...purgedTrackIds,
        ...deletedIds.filter((id) => !trashedTrackIdsNow.has(id)),
      ])
    );
    await runSoftDelete('employee_role_tracks', 'id', softTrackIds);
    await runDelete('employee_role_tracks', 'id', hardTrackIds);
  }

  // 5. employee_handling_stores
  {
    const { upserts, deletedIds } = diffByKey(
      prev.employee_handling_stores,
      next.employee_handling_stores,
      (x) => x.id
    );
    await runDelete('employee_handling_stores', 'id', deletedIds.filter(isUuid));
    const uniqueUpserts = new Map<string, Record<string, unknown>>();
    for (const h of upserts) {
      const storeUuid = asUuidOrNull(h.store_id);
      if (!h.employee_nip || !storeUuid) continue;
      uniqueUpserts.set(`${h.employee_nip}::${storeUuid}`, {
        id: h.id,
        employee_nip: h.employee_nip,
        store_id: storeUuid,
      });
    }
    await runUpsert(
      'employee_handling_stores',
      Array.from(uniqueUpserts.values()),
      'employee_nip,store_id'
    );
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
        deleted_at: null,
      })),
      'id',
      ['score_scale', 'deleted_at']
    );
    const { softIds, hardIds } = resolveDeleteTargets(
      'presence_rubric',
      deletedIds,
      new Set(next.presence_rubrics.map((x) => x.id))
    );
    await runSoftDelete('attendance_score_rules', 'id', softIds);
    await runDelete('attendance_score_rules', 'id', hardIds);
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
        deleted_at: null,
      })),
      'id',
      ['deleted_at']
    );
    const { softIds, hardIds } = resolveDeleteTargets(
      'answer_option',
      deletedIds,
      new Set(next.answer_options.map((x) => x.id))
    );
    await runSoftDelete('answer_options', 'id', softIds);
    await runDelete('answer_options', 'id', hardIds);
  }

  // 9. question_groups
  let questionGroupsUpsertedPrev: typeof prev.question_groups = [];
  let questionGroupsUpsertHadError = false;
  {
    const errorsBeforeGroups = errors.length;
    const { upserts, deletedIds } = diffByKey(
      prev.question_groups,
      next.question_groups,
      (x) => x.id
    );
    const prevGroupMap = new Map(prev.question_groups.map((g) => [g.id, g]));
    const rollbackCandidates = upserts
      .map((qg) => prevGroupMap.get(qg.id))
      .filter((g): g is NonNullable<typeof g> => Boolean(g));
    await runUpsert(
      'question_groups',
      upserts.map((qg) => ({
        id: qg.id,
        name: qg.name,
        notes: qg.notes || '',
        is_leveled: qg.is_leveled,
        enable_sub_categories: Boolean(qg.enable_sub_categories),
        sub_categories: Array.isArray(qg.sub_categories) ? qg.sub_categories : [],
        ...(typeof qg.sort_order === 'number' && Number.isFinite(qg.sort_order)
          ? { sort_order: qg.sort_order }
          : {}),
        deleted_at: null,
      })),
      'id',
      ['sort_order', 'enable_sub_categories', 'sub_categories', 'deleted_at']
    );
    questionGroupsUpsertHadError = errors.length > errorsBeforeGroups;
    if (!questionGroupsUpsertHadError && rollbackCandidates.length > 0) {
      questionGroupsUpsertedPrev = rollbackCandidates;
    }
    const { softIds, hardIds } = resolveDeleteTargets(
      'question_group',
      deletedIds,
      new Set(next.question_groups.map((x) => x.id))
    );
    await runSoftDelete('question_groups', 'id', softIds);
    await runDelete('question_groups', 'id', hardIds);
  }

  // 10. questions
  {
    const errorsBeforeQuestions = errors.length;
    const { upserts, deletedIds } = diffByKey(prev.questions, next.questions, (x) => x.id);
    const invalidGroupRefs = upserts.filter(
      (q) => q.question_group_id && !asUuidOrNull(q.question_group_id)
    );
    if (invalidGroupRefs.length > 0) {
      errors.push(
        `questions: ${invalidGroupRefs.length} soal memiliki ID Kelompok Pertanyaan yang tidak valid (bukan UUID), sehingga dibatalkan agar tidak hilang.`
      );
    } else {
      await runUpsert(
        'questions',
        upserts.map((q) => ({
          id: q.id,
          question_group_id: asUuidOrNull(q.question_group_id),
          sub_category_id: (q.sub_category_id || '').trim() || null,
          title: q.title,
          description_html: q.description || '',
          question_type: q.type,
          use_leveling: q.is_leveled,
        difficulty_level: q.is_leveled
          ? normalizeQuestionLevel(q.level) || 'Menengah'
          : null,
        notes: (q.notes || '').trim() || null,
        answer_option_ids: q.answer_option_ids.filter(isUuid),
        target_position_ids: q.position_ids.filter(isUuid),
        answer_source: q.answer_source || 'master',
        custom_scoring_mode: q.custom_scoring_mode || 'score',
        custom_correct_score: q.custom_correct_score ?? 100,
        custom_options: Array.isArray(q.custom_options) ? q.custom_options : [],
        essay_mode:
          q.type === 'Essay' && q.essay_mode === 'case_study'
            ? 'case_study'
            : 'default',
        essay_sub_questions:
          q.type === 'Essay' && Array.isArray(q.essay_sub_questions)
            ? q.essay_sub_questions
            : [],
        deleted_at: null,
      })),
      'id',
      [
        'sub_category_id',
        'answer_source',
        'custom_scoring_mode',
        'custom_correct_score',
        'custom_options',
        'essay_mode',
        'essay_sub_questions',
        'deleted_at',
      ]
    );
    const { softIds, hardIds } = resolveDeleteTargets(
      'question',
      deletedIds,
      new Set(next.questions.map((x) => x.id))
    );
    await runSoftDelete('questions', 'id', softIds);
    await runDelete('questions', 'id', hardIds);
    }

    // Compensating rollback: if questions failed after question_groups succeeded,
    // revert the updated question_groups rows in Supabase to avoid split-state
    const questionsFailed = errors.length > errorsBeforeQuestions;
    if (questionsFailed && questionGroupsUpsertedPrev.length > 0) {
      await runUpsert(
        'question_groups',
        questionGroupsUpsertedPrev.map((qg) => ({
          id: qg.id,
          name: qg.name,
          notes: qg.notes || '',
          is_leveled: qg.is_leveled,
          enable_sub_categories: Boolean(qg.enable_sub_categories),
          sub_categories: Array.isArray(qg.sub_categories) ? qg.sub_categories : [],
          ...(typeof qg.sort_order === 'number' && Number.isFinite(qg.sort_order)
            ? { sort_order: qg.sort_order }
            : {}),
          deleted_at: null,
        })),
        'id',
        ['sort_order', 'enable_sub_categories', 'sub_categories', 'deleted_at']
      );
    }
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
      upserts.map((ag) => ({
        id: ag.id,
        name: ag.name,
        notes: ag.notes || '',
        ...(typeof ag.sort_order === 'number' && Number.isFinite(ag.sort_order)
          ? { sort_order: ag.sort_order }
          : {}),
        default_question_group_ids: Array.isArray(ag.default_question_group_ids)
          ? ag.default_question_group_ids.filter(Boolean)
          : [],
        deleted_at: null,
      })),
      'id',
      ['sort_order', 'default_question_group_ids', 'deleted_at']
    );
    const { softIds, hardIds } = resolveDeleteTargets(
      'assessment_group',
      deletedIds,
      new Set(next.assessment_groups.map((x) => x.id))
    );
    await runSoftDelete('assessment_groups', 'id', softIds);
    await runDelete('assessment_groups', 'id', hardIds);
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
      upserts.map((st) => {
        const isAllYears = Boolean(
          st.is_all_years || st.year === null || st.year === undefined
        );
        return {
          id: st.id,
          assessment_group_id: asUuidOrNull(st.assessment_group_id),
          position_id: asUuidOrNull(st.position_id),
          employment_status: (st.employment_status || '').trim(),
          period_year: isAllYears ? null : st.year,
          is_all_years: isAllYears,
          standard_mode: st.mode,
          score_scale: st.score_scale ?? null,
          passing_score: st.passing_score ?? null,
          matrix_intervals: st.intervals || [],
          psychometric_config:
            st.mode === 'Psikotest / Profiling Dimensi'
              ? (st.psychometric_config ?? null)
              : null,
          use_group_standards:
            st.mode !== 'Psikotest / Profiling Dimensi'
              ? Boolean(st.use_group_standards)
              : false,
          question_group_standards:
            st.mode !== 'Psikotest / Profiling Dimensi' && st.use_group_standards
              ? st.question_group_standards || []
              : [],
          deleted_at: null,
        };
      }),
      'id',
      [
        'is_all_years',
        'employment_status',
        'psychometric_config',
        'score_scale',
        'use_group_standards',
        'question_group_standards',
        'deleted_at',
      ]
    );
    const { softIds, hardIds } = resolveDeleteTargets(
      'assessment_standard',
      deletedIds,
      new Set(next.assessment_standards.map((x) => x.id))
    );
    await runSoftDelete('assessment_standards', 'id', softIds);
    await runDelete('assessment_standards', 'id', hardIds);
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
          randomize_answer_order: Boolean(a.randomize_answer_order),
          use_quarterly_role_resolution: Boolean(a.use_quarterly_role_resolution),
          quarterly_resolution_quarter: a.use_quarterly_role_resolution
            ? (a.quarterly_resolution_quarter ?? null)
            : null,
          quarterly_resolution_year: a.use_quarterly_role_resolution
            ? (a.quarterly_resolution_year ?? null)
            : null,
          track_month_sequence: Boolean(a.track_month_sequence),
          max_tracking_months: a.track_month_sequence
            ? (a.max_tracking_months ?? 3)
            : null,
          require_mass_confirmation: a.require_mass_confirmation !== false,
          follow_up_assessment_id: asUuidOrNull(a.follow_up_assessment_id),
          follow_up_label: a.follow_up_label?.trim() || null,
          follow_up_due_days:
            a.follow_up_due_days != null && Number(a.follow_up_due_days) >= 1
              ? Number(a.follow_up_due_days)
              : 7,
          follow_up_assessor_position_ids: Array.isArray(
            a.follow_up_assessor_position_ids
          )
            ? a.follow_up_assessor_position_ids.filter(Boolean)
            : [],
          follow_up_assessor_scope: a.follow_up_assessor_scope || 'same_store',
          follow_up_assessor_quota:
            a.follow_up_assessor_quota != null &&
            Number(a.follow_up_assessor_quota) >= 1
              ? Number(a.follow_up_assessor_quota)
              : 1,
          follow_up_selection_strategy:
            a.follow_up_selection_strategy || 'priority',
          follow_up_show_parent_answers:
            a.follow_up_show_parent_answers !== false,
          deleted_at: null,
        })),
        'id',
        [
          'stage_options',
          'randomize_question_order',
          'randomize_answer_order',
          'use_quarterly_role_resolution',
          'quarterly_resolution_quarter',
          'quarterly_resolution_year',
          'track_month_sequence',
          'max_tracking_months',
          'require_mass_confirmation',
          'follow_up_assessment_id',
          'follow_up_label',
          'follow_up_due_days',
          'follow_up_assessor_position_ids',
          'follow_up_assessor_scope',
          'follow_up_assessor_quota',
          'follow_up_selection_strategy',
          'follow_up_show_parent_answers',
          'deleted_at',
        ]
      );
      for (const a of upserts) {
        await supabase.from('assessment_question_blocks').delete().eq('assessment_id', a.id);
        await runUpsert(
          'assessment_question_blocks',
          a.question_blocks.map((b) => {
            const posList =
              b.position_ids && b.position_ids.length > 0
                ? b.position_ids
                : b.position_id
                  ? [b.position_id]
                  : [];
            return {
              id: isUuid(b.id) ? b.id : newUuid(),
              assessment_id: a.id,
              question_group_id: asUuidOrNull(b.question_group_id),
              target_position_ids: posList.filter(isUuid),
              display_count: b.question_count,
              is_random: b.is_random,
              easy_count: b.easy_count || 0,
              medium_count: b.medium_count || 0,
              hard_count: b.hard_count || 0,
              sub_category_counts: b.sub_category_counts || {},
              sub_category_level_counts: b.sub_category_level_counts || {},
              selected_question_ids: b.selected_question_ids.filter(isUuid),
            };
          }),
          'id',
          ['sub_category_counts', 'sub_category_level_counts']
        );

        await supabase.from('assessment_assessor_rules').delete().eq('assessment_id', a.id);
        if (a.assessor_rules.length > 0) {
          const primaryRuleRows = a.assessor_rules.map((r) => {
            const rawStores =
              r.assessor_store_ids && r.assessor_store_ids.length > 0
                ? r.assessor_store_ids
                : r.assessor_store_id
                  ? [r.assessor_store_id]
                  : [];
            const storeUuids = rawStores.includes('ALL')
              ? []
              : rawStores.filter(isUuid);
            const rawPos =
              r.assessor_position_ids && r.assessor_position_ids.length > 0
                ? r.assessor_position_ids
                : r.assessor_position_id && r.assessor_position_id !== 'ALL'
                  ? [r.assessor_position_id]
                  : [];
            const posUuids = rawPos.filter(isUuid);
            const posSlots = (r.assessor_position_slots || [])
              .map((g) => Array.from(new Set(g.filter(isUuid))))
              .filter((g) => g.length >= 2);
            return {
              id: isUuid(r.id) ? r.id : newUuid(),
              assessment_id: a.id,
              assessor_emp_types: [r.assessor_employment_status],
              assessor_store_ids: storeUuids,
              assessor_position_id:
                posUuids.length === 1 ? asUuidOrNull(posUuids[0]) : null,
              assessor_position_ids: posUuids,
              assessor_position_slots: posSlots,
              target_position_ids: r.target_position_ids.filter(isUuid),
            };
          });

          const { error: ruleErr } = await supabase
            .from('assessment_assessor_rules')
            .upsert(primaryRuleRows, { onConflict: 'id' });

          if (ruleErr) {
            const msgLower = (ruleErr.message || '').toLowerCase();
            if (msgLower.includes('assessor_position_slots')) {
              const withoutSlots = primaryRuleRows.map((row) => {
                const copy: Record<string, unknown> = { ...row };
                delete copy.assessor_position_slots;
                return copy;
              });
              const { error: retryNoSlotsErr } = await supabase
                .from('assessment_assessor_rules')
                .upsert(withoutSlots, { onConflict: 'id' });
              if (!retryNoSlotsErr) continue;
            }
            if (
              msgLower.includes('assessor_position_ids') ||
              msgLower.includes('assessor_position_id') ||
              msgLower.includes('assessor_position_slots') ||
              msgLower.includes('not-null') ||
              msgLower.includes('column') ||
              msgLower.includes('schema cache')
            ) {
              const fallbackRows: Record<string, unknown>[] = [];
              for (const r of a.assessor_rules) {
                const rawStores =
                  r.assessor_store_ids && r.assessor_store_ids.length > 0
                    ? r.assessor_store_ids
                    : r.assessor_store_id
                      ? [r.assessor_store_id]
                      : [];
                const storeUuids = rawStores.includes('ALL')
                  ? []
                  : rawStores.filter(isUuid);
                const rawPos =
                  r.assessor_position_ids && r.assessor_position_ids.length > 0
                    ? r.assessor_position_ids
                    : r.assessor_position_id && r.assessor_position_id !== 'ALL'
                      ? [r.assessor_position_id]
                      : [];
                const posUuids = rawPos.filter(isUuid);
                if (posUuids.length === 0) {
                  fallbackRows.push({
                    id: isUuid(r.id) ? r.id : newUuid(),
                    assessment_id: a.id,
                    assessor_emp_types: [r.assessor_employment_status],
                    assessor_store_ids: storeUuids,
                    assessor_position_id: null,
                    target_position_ids: r.target_position_ids.filter(isUuid),
                  });
                } else {
                  posUuids.forEach((pid, pIdx) => {
                    fallbackRows.push({
                      id: pIdx === 0 && isUuid(r.id) ? r.id : newUuid(),
                      assessment_id: a.id,
                      assessor_emp_types: [r.assessor_employment_status],
                      assessor_store_ids: storeUuids,
                      assessor_position_id: asUuidOrNull(pid),
                      target_position_ids: r.target_position_ids.filter(isUuid),
                    });
                  });
                }
              }
              await runUpsert('assessment_assessor_rules', fallbackRows);
            } else {
              errors.push(`assessment_assessor_rules: ${ruleErr.message}`);
            }
          }
        }
      }
    }
    const { softIds, hardIds } = resolveDeleteTargets(
      'assessment',
      deletedIds,
      new Set(next.assessments.map((x) => x.id))
    );
    await runSoftDelete('assessments', 'id', softIds);
    await runDelete('assessments', 'id', hardIds);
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
            adhoc_rules: ga.adhoc_rules ?? [],
            dismissed_adhoc_keys: ga.dismissed_adhoc_keys ?? [],
          },
          refresh_duration_months: ga.program_duration_months,
          deleted_at: null,
        })),
        'id',
        ['deleted_at']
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
    const { softIds, hardIds } = resolveDeleteTargets(
      'group_assessment',
      deletedIds,
      new Set(next.group_assessments.map((x) => x.id))
    );
    await runSoftDelete('grup_asesments', 'id', softIds);
    await runDelete('grup_asesments', 'id', hardIds);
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
        period_type: s.period_type ?? null,
        period_quarter: s.quarter ?? null,
        period_semester: s.semester ?? null,
        period_month: s.month ?? null,
        target_emp_type: s.target_employment_status?.trim()
          ? s.target_employment_status.trim()
          : null,
        target_store_ids:
          s.target_store_id && isUuid(s.target_store_id) ? [s.target_store_id] : [],
        target_position_ids:
          s.target_position_id && isUuid(s.target_position_id) ? [s.target_position_id] : [],
        include_attendance_score: s.include_presence,
        mass_assessor_store_id:
          s.mass_assessor_store_id && isUuid(s.mass_assessor_store_id)
            ? s.mass_assessor_store_id
            : Array.isArray(s.mass_assessor_store_ids) &&
                s.mass_assessor_store_ids[0] &&
                isUuid(s.mass_assessor_store_ids[0])
              ? s.mass_assessor_store_ids[0]
              : null,
        mass_assessor_location_type_ids: Array.isArray(
          s.mass_assessor_location_type_ids
        )
          ? s.mass_assessor_location_type_ids.filter(Boolean)
          : [],
        mass_assessor_store_ids: Array.isArray(s.mass_assessor_store_ids)
          ? s.mass_assessor_store_ids.filter(Boolean)
          : s.mass_assessor_store_id
            ? [s.mass_assessor_store_id]
            : [],
        start_date: s.start_date,
        end_date: s.end_date,
        detail_notes: s.detail || '',
        stage_label: s.stage_label?.trim() ? s.stage_label.trim() : null,
        tracking_month_number:
          s.tracking_month_number != null && Number(s.tracking_month_number) >= 1
            ? Number(s.tracking_month_number)
            : null,
        use_quarterly_role_resolution: Boolean(s.use_quarterly_role_resolution),
        track_record_quarter: s.use_quarterly_role_resolution
          ? (s.track_record_quarter ?? s.quarter ?? null)
          : null,
        track_record_year: s.use_quarterly_role_resolution
          ? (s.track_record_year ?? s.year ?? null)
          : null,
        created_by_nip: s.created_by_nip === 'MASTER' ? null : s.created_by_nip,
        parent_scheduled_assessment_id: asUuidOrNull(
          s.parent_scheduled_assessment_id
        ),
        root_scheduled_assessment_id: asUuidOrNull(s.root_scheduled_assessment_id),
        parent_assignment_id: asUuidOrNull(s.parent_assignment_id),
        follow_up_step:
          s.follow_up_step != null && Number(s.follow_up_step) >= 1
            ? Number(s.follow_up_step)
            : 1,
        follow_up_label: s.follow_up_label?.trim() || null,
        follow_up_assignment_note: s.follow_up_assignment_note?.trim() || null,
        follow_up_assessment_id_override: asUuidOrNull(
          s.follow_up_assessment_id_override
        ),
        follow_up_stage_label_override:
          s.follow_up_stage_label_override?.trim() || null,
        follow_up_assessor_scope_override:
          s.follow_up_assessor_scope_override || null,
        follow_up_assessor_overrides:
          s.follow_up_assessor_overrides &&
          Object.keys(s.follow_up_assessor_overrides).length > 0
            ? s.follow_up_assessor_overrides
            : {},
        presence_scoring_mode:
          s.presence_scoring_mode === 'equal_question'
            ? 'equal_question'
            : 'weighted_80_20',
        presence_assessor_by_store:
          s.presence_assessor_by_store &&
          Object.keys(s.presence_assessor_by_store).length > 0
            ? s.presence_assessor_by_store
            : {},
        deleted_at: null,
      })),
      'id',
      [
        'period_type',
        'period_semester',
        'mass_assessor_store_id',
        'mass_assessor_location_type_ids',
        'mass_assessor_store_ids',
        'stage_label',
        'tracking_month_number',
        'use_quarterly_role_resolution',
        'track_record_quarter',
        'track_record_year',
        'parent_scheduled_assessment_id',
        'root_scheduled_assessment_id',
        'parent_assignment_id',
        'follow_up_step',
        'follow_up_label',
        'follow_up_assignment_note',
        'follow_up_assessment_id_override',
        'follow_up_stage_label_override',
        'follow_up_assessor_scope_override',
        'follow_up_assessor_overrides',
        'presence_scoring_mode',
        'presence_assessor_by_store',
        'deleted_at',
      ]
    );
    const { softIds, hardIds } = resolveDeleteTargets(
      'scheduled_assessment',
      schedDeleted,
      new Set(next.scheduled_assessments.map((x) => x.id))
    );
    await runSoftDelete('scheduled_assessments', 'id', softIds);
    await runDelete('scheduled_assessments', 'id', hardIds);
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
      {
        schedId: string;
        targetNip: string;
        presence?: StorePresenceEntry;
        posSnapshot?: string;
        storeSnapshot?: string;
        statusSnapshot?: string;
      }
    >();
    for (const a of assignDiff.upserts) {
      const key = `${a.scheduled_assessment_id}__${a.target_employee_nip}`;
      const existing = affectedPairs.get(key) || {
        schedId: a.scheduled_assessment_id,
        targetNip: a.target_employee_nip,
      };
      if (a.target_position_id_snapshot) existing.posSnapshot = a.target_position_id_snapshot;
      if (a.target_store_id_snapshot) existing.storeSnapshot = a.target_store_id_snapshot;
      if (a.target_employment_status_snapshot) {
        existing.statusSnapshot = a.target_employment_status_snapshot;
      }
      affectedPairs.set(key, existing);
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
      if (pair.posSnapshot) {
        targetPayload.target_position_id_snapshot = pair.posSnapshot;
      }
      if (pair.storeSnapshot) {
        targetPayload.target_store_id_snapshot = pair.storeSnapshot;
      }
      if (pair.statusSnapshot) {
        targetPayload.target_employment_status_snapshot = pair.statusSnapshot;
      }
      if (pair.presence) {
        targetPayload.attendance_score = pair.presence.presence_score;
        targetPayload.attendance_filled_by_nip =
          pair.presence.filled_by_nip === 'MASTER' ? null : pair.presence.filled_by_nip;
        targetPayload.attendance_filled_at = pair.presence.filled_at;
      }

      await runUpsert('scheduled_assessment_targets', [targetPayload], 'id', [
        'target_position_id_snapshot',
        'target_store_id_snapshot',
        'target_employment_status_snapshot',
      ]);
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
            target_employment_status_snapshot:
              a.target_employment_status_snapshot || null,
            assessor_position_id_snapshot: a.assessor_position_id_snapshot || null,
            assessor_employment_status_snapshot:
              a.assessor_employment_status_snapshot || null,
            assessor_source_category: a.assessor_source_category || null,
          },
        ],
        'id',
        [
          'target_position_id_snapshot',
          'target_store_id_snapshot',
          'target_employment_status_snapshot',
          'assessor_position_id_snapshot',
          'assessor_employment_status_snapshot',
          'assessor_source_category',
        ]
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
              essay_sub_answers: Array.isArray(ans.essay_sub_answers)
                ? ans.essay_sub_answers
                : [],
            })),
          'id',
          ['custom_option_id', 'selected_option_label', 'essay_sub_answers']
        );
      }
    }

    const softDeletedSchedIds =
      nextTrashedKeysByType.get('scheduled_assessment') || new Set<string>();
    const prevAssignById = new Map(prev.assessment_assignments.map((a) => [a.id, a]));
    const hardDeletedAssignIds = assignDiff.deletedIds.filter((id) => {
      const oldA = prevAssignById.get(id);
      return oldA && !softDeletedSchedIds.has(oldA.scheduled_assessment_id) && isUuid(id);
    });
    await runDelete(
      'scheduled_assessment_assignments',
      'id',
      hardDeletedAssignIds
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

  // 17b. deleted_records (Trash Vault)
  {
    const { upserts, deletedIds } = diffByKey(
      prev.deleted_records || [],
      next.deleted_records || [],
      (x) => x.id
    );
    if (upserts.length > 0) {
      await runUpsert(
        'deleted_records',
        upserts.map((d) => ({
          id: d.id,
          entity_type: d.entity_type,
          record_scope: d.record_scope,
          entity_key: d.entity_key,
          module_name: d.module_name,
          item_label: d.item_label,
          parent_ref: d.parent_ref || '',
          parent_label: d.parent_label || '',
          related_summary: d.related_summary || '',
          payload: d.payload,
          deleted_at: d.deleted_at,
          deleted_by_nip: d.deleted_by_nip,
          deleted_by_name: d.deleted_by_name,
          deleted_by_role: d.deleted_by_role,
          store_id: d.store_id || '',
          area_id: d.area_id || '',
        }))
      );
    }
    await runDelete('deleted_records', 'id', deletedIds);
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

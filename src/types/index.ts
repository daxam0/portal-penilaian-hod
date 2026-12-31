export type UserRole = 'SuperAdmin' | 'Admin' | 'SuperUser' | 'User';

export type EmploymentStatus = string;

export type InternshipType = 'Training' | 'Magang' | '';

export type ParallelRoleType = 'Magang' | 'Refresh' | 'PLT' | '';

export type EmployeeRoleTrackCategory = 'Utama' | 'Magang' | 'Refresh' | 'PLT';

export type QuestionType =
  | 'Pilihan Ganda'
  | 'Essay'
  | 'Kuesioner (4)'
  | 'Kuesioner (5)';

export type QuestionLevel = 'Menengah' | 'Menengah-Sulit' | 'Sulit';

export type AssessmentSchedulingMode =
  | 'Penilai Spesifik'
  | 'Penilai Random sesuai Komposisi'
  | 'Penilai Massal per Penempatan'
  | 'Self Asesment';

export type GroupFrequency = 'Bulan' | 'Triwulan' | 'Tahun';

export type SchedulePeriodType = 'month' | 'quarter' | 'semester' | 'year';

export type FollowUpAssessorScope = 'same_store' | 'handling_area' | 'all_locations';

export type FollowUpSelectionStrategy = 'priority' | 'random' | 'manual';

export type CycleYearOutput = 'Evaluasi' | 'Keputusan Rotasi' | 'Keputusan Akhir / Rotasi';

export type SanctionType = 'Refresh' | 'Demosi' | 'Terminate';

export type MonthlyMonitoringResult =
  | 'Tercapai / On Track'
  | 'Perlu Perhatian'
  | 'Tidak Tercapai';

export type MenuId =
  | 'dashboard'
  | 'employees'
  | 'my-assessments'
  | 'scheduled-assessments'
  | 'group-assessments'
  | 'assessments'
  | 'assessment-standards'
  | 'assessment-groups'
  | 'questions'
  | 'question-groups'
  | 'answer-options'
  | 'activity-logs'
  | 'configuration';

export interface Area {
  id: string;
  code?: string;
  name: string;
  description: string;
}

export interface LocationType {
  id: string;
  code?: string;
  name: string;
  description: string;
}

export interface Division {
  id: string;
  code?: string;
  name: string;
  location_type_id?: string;
  description: string;
}

export interface Store {
  id: string;
  code?: string;
  name: string;
  area_id: string;
  location_type_id?: string;
  description: string;
}

export interface Position {
  id: string;
  code?: string;
  name: string;
  division_id?: string;
  description: string;
}

export interface EmploymentStatusConfig {
  id: string;
  name: string;
  description: string;
}

export interface Employee {
  nip: string;
  name: string;
  nickname?: string;
  position_id: string;
  employment_status: EmploymentStatus;
  internship_type: InternshipType;
  parallel_role_type?: ParallelRoleType;
  parallel_position_id?: string;
  parallel_start_date?: string; // YYYY-MM-DD
  parallel_end_date?: string; // YYYY-MM-DD (empty = still ongoing)
  join_date: string; // YYYY-MM-DD
  birth_date: string; // YYYY-MM-DD (TTL immutable, used as initial default password yyyymmdd)
  auth_user_id?: string; // linked Supabase Auth user UUID
  is_default_password?: boolean; // true = still using initial TTL default password, false = custom password
  password_updated_at?: string; // ISO timestamp when password was changed/reset (never plaintext)
  location_type_id?: string;
  division_id?: string;
  store_id: string;
  area_id: string;
  phone: string;
  email: string;
  role: UserRole;
  is_active: boolean;
  can_be_assessed?: boolean; // default true
  can_assess?: boolean; // default true
  assessment_store_id?: string; // optional transition store override for new assessments
  assessment_store_until?: string; // optional YYYY-MM-DD expiry date (empty = manual reset)
  custom_password?: string; // for demo mode password update
}

export type EmployeeRoleTrackSource =
  | 'manual'
  | 'employee_create'
  | 'employee_update'
  | 'backfill';

export interface EmployeeRoleTrack {
  id: string;
  employee_nip: string;
  track_category: EmployeeRoleTrackCategory;
  employment_status: EmploymentStatus;
  position_id?: string;
  store_id?: string;
  start_date: string; // YYYY-MM-DD
  end_date?: string | null; // YYYY-MM-DD or null/'' when ongoing
  notes?: string;
  source_type?: EmployeeRoleTrackSource;
}

export interface EmployeeHandlingStore {
  id: string;
  employee_nip: string;
  store_id: string;
}

export type PresenceScoreScale = '0-100' | '1-4';
export type PresenceScoringMode = 'weighted_80_20' | 'equal_question';

export interface PresenceRubric {
  id: string;
  name: string;
  max_late_count: number;
  max_unexcused_absence: number;
  month_range_label: string;
  score: number; // 0-100 or 1-4 depending on score_scale
  score_scale?: PresenceScoreScale;
  notes: string;
}

export interface AssessorVisibilityConfig {
  id: string;
  superuser_can_view_manual_assessors: boolean;
  admin_allowed_assessment_group_ids: string[];
  superuser_allowed_assessor_group_ids: string[];
  admin_allowed_assessor_group_ids: string[];
}

export interface AnswerOption {
  id: string;
  description: string;
  notes?: string;
  score: number;
}

export interface QuestionSubCategory {
  id: string;
  code: string;
  name: string;
  description?: string;
  sort_order?: number;
}

export interface QuestionGroup {
  id: string;
  name: string;
  notes: string;
  is_leveled: boolean;
  sort_order?: number;
  enable_sub_categories?: boolean;
  sub_categories?: QuestionSubCategory[];
}

export type QuestionAnswerSource = 'master' | 'custom';

export type CustomOptionScoringMode = 'key' | 'score';

export interface QuestionCustomOption {
  id: string;
  label: string;
  is_correct: boolean;
  score: number;
}

export type EssayMode = 'default' | 'case_study';

export interface EssaySubQuestion {
  id: string;
  prompt: string;
  placeholder?: string;
}

export interface EssaySubAnswer {
  sub_question_id: string;
  text: string;
  numeric_score?: number;
  is_graded?: boolean;
  grader_note?: string;
}

export interface Question {
  id: string;
  question_group_id: string;
  sub_category_id?: string | null;
  title: string;
  description: string;
  type: QuestionType;
  is_leveled: boolean;
  level?: QuestionLevel;
  notes?: string;
  answer_option_ids: string[];
  position_ids: string[];
  answer_source?: QuestionAnswerSource;
  custom_scoring_mode?: CustomOptionScoringMode;
  custom_correct_score?: number;
  custom_options?: QuestionCustomOption[];
  essay_mode?: EssayMode;
  essay_sub_questions?: EssaySubQuestion[];
}

export interface AssessmentGroup {
  id: string;
  name: string;
  notes: string;
  sort_order?: number;
  default_question_group_ids?: string[];
}

export type StandardMode =
  | 'Batas Aman'
  | 'Matriks Interval'
  | 'Psikotest / Profiling Dimensi';

export interface StandardInterval {
  id: string;
  min_score: number;
  max_score: number;
  label: string;
  is_passing: boolean;
  description?: string;
}

export type PsychometricTotalScoreMode = 'raw_sum' | 'normalized_100';

export type PsychometricDominanceMatchType = 'single' | 'combination' | 'balanced';

export interface PsychometricDominanceRule {
  id: string;
  match_type: PsychometricDominanceMatchType;
  sub_category_ids: string[];
  title: string;
  interpretation: string;
  recommendation: string;
}

export interface PsychometricCriticalFactorConfig {
  enabled: boolean;
  critical_sub_category_ids: string[];
  min_passing_avg: number;
  serious_gap_avg: number;
  block_top_tier_on_single_fail: boolean;
  top_tier_action: 'flag_note' | 'downgrade_one';
  multi_fail_threshold: number;
  capped_readiness_label: string;
}

export interface PsychometricDimensionSummary {
  sub_category_id: string;
  code: string;
  name: string;
  answered_count: number;
  raw_sum: number;
  max_raw_sum: number;
  average_score: number;
  normalized_score: number;
  standard_label: string;
  is_passing_dimension: boolean;
  is_critical: boolean;
  critical_status?:
    | 'Kuat'
    | 'Memenuhi Batas Minimum'
    | 'Perlu Perhatian'
    | 'Kesenjangan Serius';
}

export interface PsychometricStandardConfig {
  question_group_id: string;
  total_score_mode: PsychometricTotalScoreMode;
  exclude_essay_from_total: boolean;
  closeness_threshold: number;
  show_profile_to_participant: boolean;
  expected_priority_order: string[];
  dimension_default_intervals: StandardInterval[];
  dimension_standard_overrides: Record<string, StandardInterval[]>;
  dominance_rules: PsychometricDominanceRule[];
  critical_factor_config: PsychometricCriticalFactorConfig;
}

export interface PsychometricProfileResult {
  total_score_mode: PsychometricTotalScoreMode;
  raw_total_score: number;
  raw_max_score: number;
  normalized_total_score: number;
  display_total_label: string;
  initial_readiness_label: string;
  final_readiness_label: string;
  is_passing: boolean;
  show_profile_to_participant: boolean;
  dimensions: PsychometricDimensionSummary[];
  dominant_dimension_ids: string[];
  dominant_pattern_type: PsychometricDominanceMatchType;
  dominant_title: string;
  interpretation: string;
  recommendation: string;
  priority_alignment_note?: string;
  critical_warnings: string[];
  was_downgraded_by_critical: boolean;
  excluded_essay_count: number;
}

export type StandardScoreScale = '0-100' | '1-4' | '1-5';

export type QuestionGroupStandardRuleType =
  | 'custom'
  | 'inherit_main'
  | 'excluded_qualitative';

export interface QuestionGroupStandardRule {
  id: string;
  question_group_id: string;
  rule_type: QuestionGroupStandardRuleType;
  /** Optional independent mode per question group; undefined inherits parent standard.mode */
  mode?: StandardMode;
  score_scale?: StandardScoreScale;
  passing_score?: number;
  intervals?: StandardInterval[];
  /** Used when effective mode is 'Psikotest / Profiling Dimensi' */
  psychometric_config?: PsychometricStandardConfig | null;
  note?: string;
}

export interface QuestionGroupScoreBreakdown {
  question_group_id: string;
  group_name: string;
  score: number | null; // 0-100 normalized
  score_scale: StandardScoreScale;
  score_in_scale: number | null;
  answered_count: number;
  excluded_essay_count: number;
  rule_type: QuestionGroupStandardRuleType;
  effective_mode?: StandardMode;
  standard_label: string;
  target_summary: string;
  is_passing: boolean | null; // null for qualitative / no numeric score
  psychometric_profile?: PsychometricProfileResult | null;
}

export interface AssessmentStandard {
  id: string;
  assessment_group_id: string;
  position_id: string;
  employment_status?: string; // '' or undefined = Semua Jenis Karyawan
  year: number | null;
  is_all_years?: boolean;
  mode: StandardMode;
  score_scale?: StandardScoreScale;
  passing_score?: number;
  intervals: StandardInterval[];
  psychometric_config?: PsychometricStandardConfig | null;
  use_group_standards?: boolean;
  question_group_standards?: QuestionGroupStandardRule[];
}

export interface QuestionLevelCounts {
  easy: number; // Menengah
  medium: number; // Menengah-Sulit
  hard: number; // Sulit
}

export interface AssessmentQuestionBlock {
  id: string;
  question_group_id: string;
  position_ids: string[];
  /** @deprecated legacy single position fallback */
  position_id?: string;
  question_count: number;
  is_random: boolean;
  selected_question_ids: string[];
  easy_count: number;
  medium_count: number;
  hard_count: number;
  sub_category_counts?: Record<string, number>;
  sub_category_level_counts?: Record<string, QuestionLevelCounts>;
}

export interface AssessorCompositionRule {
  id: string;
  assessor_employment_status: EmploymentStatus;
  assessor_store_ids: string[]; // empty or ['ALL'] = Semua Toko, otherwise specific store IDs
  assessor_position_ids: string[]; // multi-select assessor position IDs ("Jabatan Penilai")
  assessor_position_slots?: string[][]; // optional alternative groups (e.g. [['SPV','JS']] => pick 1 among SPV/JS)
  target_position_ids: string[]; // single evaluated/target position ID ("Menilai Jabatan", 1 item)
  /** @deprecated legacy single store fallback */
  assessor_store_id?: string;
  /** @deprecated legacy single position fallback */
  assessor_position_id?: string;
}

export interface Assessment {
  id: string;
  assessment_group_id: string;
  initial: string;
  name: string;
  description: string;
  scheduling_mode: AssessmentSchedulingMode;
  assessor_quota: number;
  is_active: boolean;
  allow_manual_add: boolean;
  allow_cross_placement_assessor: boolean;
  question_blocks: AssessmentQuestionBlock[];
  assessor_rules: AssessorCompositionRule[];
  stage_options?: string[];
  randomize_question_order?: boolean;
  randomize_answer_order?: boolean;
  use_quarterly_role_resolution?: boolean;
  quarterly_resolution_quarter?: 1 | 2 | 3 | 4;
  quarterly_resolution_year?: number;
  track_month_sequence?: boolean;
  max_tracking_months?: number;
  require_mass_confirmation?: boolean;
  // Dynamic linked follow-up assessment (A -> B -> C...)
  follow_up_assessment_id?: string;
  follow_up_label?: string;
  follow_up_due_days?: number;
  follow_up_assessor_position_ids?: string[]; // ordered array = priority (#1 wins over #2)
  follow_up_assessor_scope?: FollowUpAssessorScope;
  follow_up_assessor_quota?: number; // default 1 (anti-conflict single reviewer)
  follow_up_selection_strategy?: FollowUpSelectionStrategy;
  follow_up_show_parent_answers?: boolean;
}

export interface GroupAssessmentComponent {
  id: string;
  assessment_group_id: string;
  base_weight: number; // total must be 100
  is_trigger: boolean;
  enable_adhoc: boolean;
  adhoc_detail: string;
}

export interface GroupCycleYearConfig {
  year_index: number; // 1, 2, 3...
  output: CycleYearOutput;
}

export interface GroupEligibilityInterval {
  id: string;
  min_score: number;
  max_score: number;
  label: string;
  is_eligible: boolean;
  triggers_sanction: boolean;
}

export interface GroupSanctionRule {
  trigger_count: number; // 2, 3, 4
  sanction: SanctionType;
}

export type GroupAdhocActionMode =
  | 'note_only'
  | 'missing_components'
  | 'selected_components';

export interface GroupAdhocTriggerRule {
  id: string;
  trigger_count: number; // 1, 2, 3...
  label: string;
  action_mode: GroupAdhocActionMode;
  target_component_ids: string[];
  default_due_days: number;
}

export interface DismissedAdhocRecord {
  key: string; // `${gaId}|${nip}|${periodLabel}|${ruleId}`
  dismissed_at: string;
  dismissed_by_nip: string;
  reason?: string;
}

export interface RefreshRoadmapMonth {
  month_number: number;
  activity_focus: string;
  monthly_target: string;
  question_group_id?: string;
  simple_prompt?: string;
}

export interface GroupAssessment {
  id: string;
  name: string;
  position_ids: string[];
  reading_frequency: GroupFrequency;
  description: string;
  is_active: boolean;
  components: GroupAssessmentComponent[];
  max_reset_years: number;
  start_year: number;
  year_outputs: GroupCycleYearConfig[];
  eligibility_matrix: GroupEligibilityInterval[];
  sanction_rules: GroupSanctionRule[];
  adhoc_rules?: GroupAdhocTriggerRule[];
  dismissed_adhoc_keys?: DismissedAdhocRecord[];
  program_duration_months: number;
  roadmap: RefreshRoadmapMonth[];
  recovery_consecutive_periods: number;
  recovery_min_score: number;
}

export interface ScheduledAssessment {
  id: string;
  assessment_id: string;
  period_label: string; // e.g., "TW1 2026", "Jan 2026", "Semester 1 2026", "2026"
  period_type?: SchedulePeriodType;
  year: number;
  quarter?: 1 | 2 | 3 | 4;
  semester?: 1 | 2;
  month?: number; // 1-12
  scheduling_mode: AssessmentSchedulingMode;
  target_employee_nip?: string;
  assessor_nips?: string[]; // Penilai Spesifik
  target_employment_status?: EmploymentStatus;
  target_store_id?: string;
  target_position_id?: string;
  include_presence: boolean;
  presence_scoring_mode?: PresenceScoringMode; // default 'weighted_80_20'
  presence_assessor_by_store?: Record<string, string>; // store_id -> assigned PIC assessor_nip
  mass_assessor_store_id?: string;
  mass_assessor_location_type_ids?: string[];
  mass_assessor_store_ids?: string[];
  start_date: string;
  end_date: string;
  detail: string;
  stage_label?: string;
  tracking_month_number?: number;
  use_quarterly_role_resolution?: boolean;
  track_record_quarter?: 1 | 2 | 3 | 4;
  track_record_year?: number;
  // Dynamic linked follow-up chain metadata
  parent_scheduled_assessment_id?: string;
  root_scheduled_assessment_id?: string;
  parent_assignment_id?: string;
  follow_up_step?: number;
  follow_up_label?: string;
  follow_up_assignment_note?: string;
  // Schedule-level overrides for outgoing follow-up configuration
  follow_up_assessment_id_override?: string;
  follow_up_stage_label_override?: string;
  follow_up_assessor_scope_override?: FollowUpAssessorScope;
  follow_up_assessor_overrides?: Record<string, string[]>; // target_employee_nip -> assessor_nips[]
  created_by_nip: string;
  created_at: string;
}

export interface AssessmentQuestionAnswer {
  question_id: string;
  selected_option_id?: string;
  custom_option_id?: string;
  selected_option_label?: string;
  essay_text?: string;
  numeric_score?: number; // auto for objective, manual for essay
  is_essay_graded?: boolean;
  grader_note?: string;
  essay_sub_answers?: EssaySubAnswer[];
}

export interface AssessmentAssignment {
  id: string;
  scheduled_assessment_id: string;
  assessment_id: string;
  target_employee_nip: string;
  assessor_nip: string;
  assigned_question_ids: string[];
  status: 'pending' | 'completed';
  submitted_at?: string;
  answers: AssessmentQuestionAnswer[];
  target_position_id_snapshot?: string;
  target_store_id_snapshot?: string;
  target_employment_status_snapshot?: EmploymentStatus;
  assessor_position_id_snapshot?: string;
  assessor_employment_status_snapshot?: EmploymentStatus;
  assessor_source_category?: EmployeeRoleTrackCategory;
}

export interface StorePresenceEntry {
  id: string;
  scheduled_assessment_id: string;
  store_id: string;
  target_employee_nip: string;
  late_count: number;
  unexcused_absence: number;
  rubric_id?: string;
  presence_score: number; // 0-100
  filled_by_nip: string;
  filled_at: string;
}

export interface AssessmentShareLog {
  id: string;
  store_id: string;
  period_label: string;
  shared_by_nip: string;
  shared_at: string;
  target_employee_nips: string[];
}

export interface RefreshMonthlyLog {
  id: string;
  refresh_program_id: string;
  month_number: number;
  actual_achievement: string;
  monitoring_notes: string;
  monthly_result: MonthlyMonitoringResult;
  filled_by_nip: string;
  filled_at: string;
}

export interface EmployeeRefreshProgram {
  id: string;
  employee_nip: string;
  store_id: string;
  group_assessment_id: string;
  trigger_count: number;
  sanction_level: SanctionType;
  status: 'Aktif' | 'Pulih Permanen' | 'Eskalasi';
  start_period: string;
  duration_months: number;
  consecutive_pass_count: number;
  logs: RefreshMonthlyLog[];
}

export type ActivityActionType =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'RESTORE'
  | 'PERMANENT_DELETE'
  | 'SUBMIT'
  | 'GANTI_PENILAI'
  | 'MUTASI_TOKO'
  | 'BAGIKAN_HASIL'
  | 'PRESENSI'
  | 'MONITORING';

export type TrashEntityType =
  | 'area'
  | 'location_type'
  | 'division'
  | 'store'
  | 'position'
  | 'employment_status'
  | 'presence_rubric'
  | 'employee'
  | 'answer_option'
  | 'question_group'
  | 'question'
  | 'assessment_group'
  | 'assessment_standard'
  | 'assessment'
  | 'group_assessment'
  | 'scheduled_assessment'
  | 'assessment_stage_option'
  | 'assessment_question_block'
  | 'assessment_assessor_rule'
  | 'question_custom_option'
  | 'assessment_standard_interval'
  | 'group_assessment_component'
  | 'employee_role_track';

export interface DeletedRecordEntry {
  id: string;
  entity_type: TrashEntityType;
  record_scope: 'main' | 'sub_item';
  entity_key: string;
  module_name: string;
  item_label: string;
  parent_ref?: string;
  parent_label?: string;
  related_summary?: string;
  payload: Record<string, unknown>;
  deleted_at: string;
  deleted_by_nip: string;
  deleted_by_name: string;
  deleted_by_role: string;
  store_id?: string;
  area_id?: string;
}

export interface ActivityLogEntry {
  id: string;
  occurred_at: string;
  actor_nip: string;
  actor_name: string;
  actor_role: UserRole | string;
  module_name: string;
  action_type: ActivityActionType | string;
  summary: string;
  before_data?: Record<string, unknown> | null;
  after_data?: Record<string, unknown> | null;
  target_ref?: string;
  store_id?: string;
  store_label?: string;
  area_id?: string;
  area_label?: string;
}

export interface AuditMutationMeta {
  module_name?: string;
  action_type?: ActivityActionType | string;
  summary?: string;
  before_data?: Record<string, unknown> | null;
  after_data?: Record<string, unknown> | null;
  target_ref?: string;
  store_id?: string;
  area_id?: string;
}

export interface AppDatabaseState {
  areas: Area[];
  location_types: LocationType[];
  divisions: Division[];
  stores: Store[];
  positions: Position[];
  employment_statuses: EmploymentStatusConfig[];
  employees: Employee[];
  employee_role_tracks: EmployeeRoleTrack[];
  employee_handling_stores: EmployeeHandlingStore[];
  presence_rubrics: PresenceRubric[];
  assessor_visibility_configs: AssessorVisibilityConfig;
  answer_options: AnswerOption[];
  question_groups: QuestionGroup[];
  questions: Question[];
  assessment_groups: AssessmentGroup[];
  assessment_standards: AssessmentStandard[];
  assessments: Assessment[];
  group_assessments: GroupAssessment[];
  scheduled_assessments: ScheduledAssessment[];
  assessment_assignments: AssessmentAssignment[];
  store_presence_entries: StorePresenceEntry[];
  assessment_share_logs: AssessmentShareLog[];
  employee_refresh_programs: EmployeeRefreshProgram[];
  deleted_records: DeletedRecordEntry[];
  activity_logs: ActivityLogEntry[];
}

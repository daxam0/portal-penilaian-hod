export const SUPABASE_SQL_SCHEMA = `-- ============================================================
-- SKEMA DATABASE SUPABASE - APLIKASI PENILAIAN HOD (PWA)
-- Jalankan skrip ini pada Supabase SQL Editor (aman dijalankan ulang)
-- ============================================================

-- 1. Master Organisasi & Karyawan
CREATE TABLE IF NOT EXISTS public.areas (
  id TEXT PRIMARY KEY,
  code TEXT DEFAULT '',
  name TEXT NOT NULL,
  description TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.stores (
  id TEXT PRIMARY KEY,
  code TEXT DEFAULT '',
  name TEXT NOT NULL,
  area_id TEXT REFERENCES public.areas(id) ON DELETE RESTRICT,
  description TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.positions (
  id TEXT PRIMARY KEY,
  code TEXT DEFAULT '',
  name TEXT NOT NULL,
  description TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.employment_statuses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.employees (
  nip TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  nickname TEXT DEFAULT '',
  position_id TEXT REFERENCES public.positions(id) ON DELETE RESTRICT,
  employment_status TEXT NOT NULL,
  internship_type TEXT DEFAULT '',
  join_date DATE NOT NULL,
  birth_date DATE NOT NULL,
  store_id TEXT REFERENCES public.stores(id) ON DELETE RESTRICT,
  area_id TEXT REFERENCES public.areas(id) ON DELETE RESTRICT,
  phone TEXT DEFAULT '',
  email TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('SuperAdmin','Admin','SuperUser','User')),
  is_active BOOLEAN DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS public.employee_handling_stores (
  id TEXT PRIMARY KEY,
  employee_nip TEXT REFERENCES public.employees(nip) ON DELETE CASCADE,
  store_id TEXT REFERENCES public.stores(id) ON DELETE CASCADE,
  UNIQUE(employee_nip, store_id)
);

CREATE TABLE IF NOT EXISTS public.presence_rubrics (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  max_late_count INTEGER NOT NULL DEFAULT 0,
  max_unexcused_absence INTEGER NOT NULL DEFAULT 0,
  month_range_label TEXT DEFAULT '',
  score NUMERIC(5,2) NOT NULL,
  score_scale TEXT NOT NULL DEFAULT '0-100',
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.assessor_visibility_configs (
  id TEXT PRIMARY KEY,
  superuser_can_view_manual_assessors BOOLEAN DEFAULT FALSE,
  admin_allowed_assessment_group_ids JSONB DEFAULT '[]'::jsonb,
  superuser_allowed_assessor_group_ids JSONB DEFAULT '[]'::jsonb,
  admin_allowed_assessor_group_ids JSONB DEFAULT '[]'::jsonb
);

-- 2. Bank Soal & Pilihan Jawaban
CREATE TABLE IF NOT EXISTS public.answer_options (
  id TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  notes TEXT DEFAULT '',
  score NUMERIC(6,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.question_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  notes TEXT NOT NULL,
  is_leveled BOOLEAN DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS public.questions (
  id TEXT PRIMARY KEY,
  question_group_id TEXT REFERENCES public.question_groups(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  type TEXT NOT NULL CHECK (type IN ('Pilihan Ganda','Essay','Kuesioner (4)','Kuesioner (5)')),
  is_leveled BOOLEAN DEFAULT FALSE,
  level TEXT CHECK (level IN ('Mudah','Sedang','Susah')),
  notes TEXT DEFAULT '',
  answer_option_ids JSONB DEFAULT '[]'::jsonb,
  position_ids JSONB DEFAULT '[]'::jsonb
);

-- 3. Kelompok Penilaian, Standar & Instrumen
CREATE TABLE IF NOT EXISTS public.assessment_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  notes TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.assessment_standards (
  id TEXT PRIMARY KEY,
  assessment_group_id TEXT REFERENCES public.assessment_groups(id) ON DELETE CASCADE,
  position_id TEXT REFERENCES public.positions(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('Batas Aman','Matriks Interval')),
  passing_score NUMERIC(6,2),
  intervals JSONB DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS public.assessments (
  id TEXT PRIMARY KEY,
  assessment_group_id TEXT REFERENCES public.assessment_groups(id) ON DELETE RESTRICT,
  initial TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  scheduling_mode TEXT NOT NULL CHECK (scheduling_mode IN ('Penilai Spesifik','Penilai Random sesuai Komposisi','Penilai Massal per Penempatan')),
  assessor_quota INTEGER NOT NULL DEFAULT 1,
  is_active BOOLEAN DEFAULT TRUE,
  allow_manual_add BOOLEAN DEFAULT FALSE,
  allow_cross_placement_assessor BOOLEAN DEFAULT FALSE,
  question_blocks JSONB DEFAULT '[]'::jsonb,
  assessor_rules JSONB DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS public.group_assessments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  position_ids JSONB DEFAULT '[]'::jsonb,
  reading_frequency TEXT NOT NULL CHECK (reading_frequency IN ('Bulan','Triwulan','Tahun')),
  description TEXT DEFAULT '',
  is_active BOOLEAN DEFAULT TRUE,
  components JSONB DEFAULT '[]'::jsonb,
  max_reset_years INTEGER DEFAULT 2,
  start_year INTEGER DEFAULT 2026,
  year_outputs JSONB DEFAULT '[]'::jsonb,
  eligibility_matrix JSONB DEFAULT '[]'::jsonb,
  sanction_rules JSONB DEFAULT '[]'::jsonb,
  program_duration_months INTEGER DEFAULT 6,
  roadmap JSONB DEFAULT '[]'::jsonb,
  recovery_consecutive_periods INTEGER DEFAULT 2,
  recovery_min_score NUMERIC(5,2) DEFAULT 80
);

-- 4. Penjadwalan, Pengerjaan, Presensi & Program Refresh
CREATE TABLE IF NOT EXISTS public.scheduled_assessments (
  id TEXT PRIMARY KEY,
  assessment_id TEXT REFERENCES public.assessments(id) ON DELETE CASCADE,
  period_label TEXT NOT NULL,
  year INTEGER NOT NULL,
  quarter INTEGER,
  month INTEGER,
  scheduling_mode TEXT NOT NULL,
  target_employee_nip TEXT,
  assessor_nips JSONB DEFAULT '[]'::jsonb,
  target_employment_status TEXT,
  target_store_id TEXT,
  target_position_id TEXT,
  include_presence BOOLEAN DEFAULT FALSE,
  mass_assessor_store_id TEXT,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  detail TEXT DEFAULT '',
  created_by_nip TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.assessment_assignments (
  id TEXT PRIMARY KEY,
  scheduled_assessment_id TEXT REFERENCES public.scheduled_assessments(id) ON DELETE CASCADE,
  assessment_id TEXT REFERENCES public.assessments(id) ON DELETE CASCADE,
  target_employee_nip TEXT REFERENCES public.employees(nip) ON DELETE CASCADE,
  assessor_nip TEXT REFERENCES public.employees(nip) ON DELETE CASCADE,
  assigned_question_ids JSONB DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed')),
  submitted_at TIMESTAMPTZ,
  answers JSONB DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS public.store_presence_entries (
  id TEXT PRIMARY KEY,
  scheduled_assessment_id TEXT REFERENCES public.scheduled_assessments(id) ON DELETE CASCADE,
  store_id TEXT REFERENCES public.stores(id) ON DELETE CASCADE,
  target_employee_nip TEXT REFERENCES public.employees(nip) ON DELETE CASCADE,
  late_count INTEGER DEFAULT 0,
  unexcused_absence INTEGER DEFAULT 0,
  rubric_id TEXT,
  presence_score NUMERIC(6,2) NOT NULL,
  filled_by_nip TEXT,
  filled_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(scheduled_assessment_id, target_employee_nip)
);

CREATE TABLE IF NOT EXISTS public.assessment_share_logs (
  id TEXT PRIMARY KEY,
  store_id TEXT REFERENCES public.stores(id) ON DELETE CASCADE,
  period_label TEXT NOT NULL,
  shared_by_nip TEXT,
  shared_at TIMESTAMPTZ DEFAULT NOW(),
  target_employee_nips JSONB DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS public.employee_refresh_programs (
  id TEXT PRIMARY KEY,
  employee_nip TEXT REFERENCES public.employees(nip) ON DELETE CASCADE,
  store_id TEXT REFERENCES public.stores(id) ON DELETE CASCADE,
  group_assessment_id TEXT REFERENCES public.group_assessments(id) ON DELETE CASCADE,
  trigger_count INTEGER DEFAULT 2,
  sanction_level TEXT NOT NULL CHECK (sanction_level IN ('Refresh','Demosi','Terminate')),
  status TEXT NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif','Pulih Permanen','Eskalasi')),
  start_period TEXT NOT NULL,
  duration_months INTEGER DEFAULT 6,
  consecutive_pass_count INTEGER DEFAULT 0,
  logs JSONB DEFAULT '[]'::jsonb
);

-- 5. Global Activity / Audit Log (Riwayat Perubahan)
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id TEXT PRIMARY KEY,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor_nip TEXT NOT NULL DEFAULT '',
  actor_name TEXT NOT NULL DEFAULT '',
  actor_role TEXT NOT NULL DEFAULT '',
  module_name TEXT NOT NULL,
  action_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  before_data JSONB,
  after_data JSONB,
  target_ref TEXT DEFAULT '',
  store_id TEXT DEFAULT '',
  store_label TEXT DEFAULT '',
  area_id TEXT DEFAULT '',
  area_label TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_occurred_at
  ON public.activity_logs (occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_module_action
  ON public.activity_logs (module_name, action_type);

-- Tambah kolom Kode Area, Toko & Posisi, Tahap Penilaian, dan Snapshot Posisi jika belum ada
ALTER TABLE public.areas ADD COLUMN IF NOT EXISTS code TEXT DEFAULT '';
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS code TEXT DEFAULT '';
ALTER TABLE public.positions ADD COLUMN IF NOT EXISTS code TEXT DEFAULT '';
ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS nickname TEXT DEFAULT '';
ALTER TABLE public.employees DROP CONSTRAINT IF EXISTS employees_employment_status_check;
ALTER TABLE public.assessor_visibility_configs
  ADD COLUMN IF NOT EXISTS superuser_allowed_assessor_group_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.assessor_visibility_configs
  ADD COLUMN IF NOT EXISTS admin_allowed_assessor_group_ids JSONB DEFAULT '[]'::jsonb;

ALTER TABLE public.assessments
  ADD COLUMN IF NOT EXISTS stage_options JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.scheduled_assessments
  ADD COLUMN IF NOT EXISTS stage_label TEXT DEFAULT '';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'assessment_assignments'
  ) THEN
    ALTER TABLE public.assessment_assignments
      ADD COLUMN IF NOT EXISTS target_position_id_snapshot TEXT DEFAULT '';
    ALTER TABLE public.assessment_assignments
      ADD COLUMN IF NOT EXISTS target_store_id_snapshot TEXT DEFAULT '';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'scheduled_assessment_assignments'
  ) THEN
    ALTER TABLE public.scheduled_assessment_assignments
      ADD COLUMN IF NOT EXISTS target_position_id_snapshot TEXT DEFAULT '';
    ALTER TABLE public.scheduled_assessment_assignments
      ADD COLUMN IF NOT EXISTS target_store_id_snapshot TEXT DEFAULT '';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'scheduled_assessment_targets'
  ) THEN
    ALTER TABLE public.scheduled_assessment_targets
      ADD COLUMN IF NOT EXISTS target_position_id_snapshot TEXT DEFAULT '';
    ALTER TABLE public.scheduled_assessment_targets
      ADD COLUMN IF NOT EXISTS target_store_id_snapshot TEXT DEFAULT '';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'presence_rubrics'
  ) THEN
    ALTER TABLE public.presence_rubrics
      ADD COLUMN IF NOT EXISTS score_scale TEXT DEFAULT '0-100';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'attendance_score_rules'
  ) THEN
    ALTER TABLE public.attendance_score_rules
      ADD COLUMN IF NOT EXISTS score_scale TEXT DEFAULT '0-100';
  END IF;
END $$;

-- Izinkan Akun Master (Non-Karyawan) mencatat jadwal/presensi/log bagikan tanpa constraint FK karyawan
ALTER TABLE public.scheduled_assessments DROP CONSTRAINT IF EXISTS scheduled_assessments_created_by_nip_fkey;
ALTER TABLE public.store_presence_entries DROP CONSTRAINT IF EXISTS store_presence_entries_filled_by_nip_fkey;
ALTER TABLE public.assessment_share_logs DROP CONSTRAINT IF EXISTS assessment_share_logs_shared_by_nip_fkey;

-- 6. Row Level Security (RLS) penuh untuk seluruh tabel bagi pengguna terautentikasi
DO $$
DECLARE
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'areas', 'stores', 'positions', 'employment_statuses', 'employees', 'employee_handling_stores',
    'presence_rubrics', 'assessor_visibility_configs', 'answer_options',
    'question_groups', 'questions', 'assessment_groups', 'assessment_standards',
    'assessments', 'group_assessments', 'scheduled_assessments',
    'assessment_assignments', 'scheduled_assessment_targets', 'scheduled_assessment_assignments',
    'store_presence_entries', 'assessment_share_logs', 'employee_refresh_programs', 'activity_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = tbl
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated full access %s" ON public.%I;', tbl, tbl);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated read %s" ON public.%I;', tbl, tbl);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated manage %s" ON public.%I;', tbl, tbl);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated read employees" ON public.%I;', tbl);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated read schedules" ON public.%I;', tbl);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated manage assignments" ON public.%I;', tbl);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated manage presence" ON public.%I;', tbl);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated manage refresh programs" ON public.%I;', tbl);
      EXECUTE format(
        'CREATE POLICY "Authenticated full access %s" ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true);',
        tbl, tbl
      );
    END IF;
  END LOOP;
END $$;
`;

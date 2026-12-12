export const SUPABASE_SQL_SCHEMA = `-- ============================================================
-- SKEMA & MIGRASI SUPABASE - APLIKASI PENILAIAN HOD (PWA)
-- Aman dijalankan ulang (Idempotent) di Supabase SQL Editor
-- Mencakup: Constraint NULL-safe, Mode Self Asesment,
-- Jawaban Manual per Item Pertanyaan, & RLS Penuh Semua Tabel
-- ============================================================

-- 1. Pastikan tabel pendukung & activity_logs tersedia
CREATE TABLE IF NOT EXISTS public.employment_statuses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT DEFAULT ''
);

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

-- 2. Tambah kolom & perbaiki CHECK / FK constraint secara aman (IF EXISTS)
DO $$
DECLARE
  c_name TEXT;
BEGIN
  -- areas, stores, positions: kolom code
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'areas') THEN
    ALTER TABLE public.areas ADD COLUMN IF NOT EXISTS code TEXT DEFAULT '';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'stores') THEN
    ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS code TEXT DEFAULT '';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'positions') THEN
    ALTER TABLE public.positions ADD COLUMN IF NOT EXISTS code TEXT DEFAULT '';
  END IF;

  -- employees: kolom nickname + normalisasi internship_type (NULL aman) + hapus constraint status lama
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'employees') THEN
    ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS nickname TEXT DEFAULT '';
    ALTER TABLE public.employees DROP CONSTRAINT IF EXISTS employees_employment_status_check;
    ALTER TABLE public.employees DROP CONSTRAINT IF EXISTS employees_internship_type_check;
    ALTER TABLE public.employees ALTER COLUMN internship_type DROP NOT NULL;
    UPDATE public.employees SET internship_type = NULL WHERE BTRIM(COALESCE(internship_type, '')) = '';
    ALTER TABLE public.employees
      ADD CONSTRAINT employees_internship_type_check
      CHECK (internship_type IS NULL OR internship_type IN ('Training', 'Magang'));
  END IF;

  -- assessor_visibility_configs
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'assessor_visibility_configs') THEN
    ALTER TABLE public.assessor_visibility_configs
      ADD COLUMN IF NOT EXISTS superuser_allowed_assessor_group_ids JSONB DEFAULT '[]'::jsonb;
    ALTER TABLE public.assessor_visibility_configs
      ADD COLUMN IF NOT EXISTS admin_allowed_assessor_group_ids JSONB DEFAULT '[]'::jsonb;
  END IF;

  -- attendance_score_rules & presence_rubrics: skala nilai (0-100 / 1-4)
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'attendance_score_rules') THEN
    ALTER TABLE public.attendance_score_rules ADD COLUMN IF NOT EXISTS score_scale TEXT DEFAULT '0-100';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'presence_rubrics') THEN
    ALTER TABLE public.presence_rubrics ADD COLUMN IF NOT EXISTS score_scale TEXT DEFAULT '0-100';
  END IF;

  -- questions: dukungan Set Jawaban per Item (Manual)
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'questions') THEN
    ALTER TABLE public.questions ADD COLUMN IF NOT EXISTS answer_source TEXT DEFAULT 'master';
    ALTER TABLE public.questions ADD COLUMN IF NOT EXISTS custom_scoring_mode TEXT DEFAULT 'score';
    ALTER TABLE public.questions ADD COLUMN IF NOT EXISTS custom_correct_score NUMERIC(6,2) DEFAULT 100;
    ALTER TABLE public.questions ADD COLUMN IF NOT EXISTS custom_options JSONB DEFAULT '[]'::jsonb;
  END IF;

  -- assessments: kolom stage_options, randomize_question_order + perbarui CHECK constraint agar mendukung Self Asesment
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'assessments') THEN
    ALTER TABLE public.assessments ADD COLUMN IF NOT EXISTS stage_options JSONB DEFAULT '[]'::jsonb;
    ALTER TABLE public.assessments ADD COLUMN IF NOT EXISTS randomize_question_order BOOLEAN NOT NULL DEFAULT false;

    FOR c_name IN
      SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
      WHERE nsp.nspname = 'public'
        AND rel.relname = 'assessments'
        AND con.contype = 'c'
        AND (
          pg_get_constraintdef(con.oid) ILIKE '%assessment_type%'
          OR pg_get_constraintdef(con.oid) ILIKE '%scheduling_mode%'
        )
    LOOP
      EXECUTE format('ALTER TABLE public.assessments DROP CONSTRAINT IF EXISTS %I;', c_name);
    END LOOP;

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'assessments' AND column_name = 'assessment_type'
    ) THEN
      ALTER TABLE public.assessments
        ADD CONSTRAINT assessments_assessment_type_check
        CHECK (assessment_type IN ('Penilai Spesifik', 'Penilai Random sesuai Komposisi', 'Penilai Massal per Penempatan', 'Self Asesment'));
    END IF;

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'assessments' AND column_name = 'scheduling_mode'
    ) THEN
      ALTER TABLE public.assessments
        ADD CONSTRAINT assessments_scheduling_mode_check
        CHECK (scheduling_mode IN ('Penilai Spesifik', 'Penilai Random sesuai Komposisi', 'Penilai Massal per Penempatan', 'Self Asesment'));
    END IF;
  END IF;

  -- scheduled_assessments: kolom stage_label, constraint Self Asesment & drop FK Master
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'scheduled_assessments') THEN
    ALTER TABLE public.scheduled_assessments ADD COLUMN IF NOT EXISTS stage_label TEXT DEFAULT '';
    ALTER TABLE public.scheduled_assessments DROP CONSTRAINT IF EXISTS scheduled_assessments_created_by_nip_fkey;

    FOR c_name IN
      SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
      WHERE nsp.nspname = 'public'
        AND rel.relname = 'scheduled_assessments'
        AND con.contype = 'c'
        AND pg_get_constraintdef(con.oid) ILIKE '%scheduling_mode%'
    LOOP
      EXECUTE format('ALTER TABLE public.scheduled_assessments DROP CONSTRAINT IF EXISTS %I;', c_name);
    END LOOP;

    ALTER TABLE public.scheduled_assessments
      ADD CONSTRAINT scheduled_assessments_scheduling_mode_check
      CHECK (scheduling_mode IN ('Penilai Spesifik', 'Penilai Random sesuai Komposisi', 'Penilai Massal per Penempatan', 'Self Asesment'));
  END IF;

  -- scheduled_assessment_targets & scheduled_assessment_assignments: snapshot posisi/toko & drop FK Master
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'scheduled_assessment_targets') THEN
    ALTER TABLE public.scheduled_assessment_targets ADD COLUMN IF NOT EXISTS target_position_id_snapshot TEXT DEFAULT '';
    ALTER TABLE public.scheduled_assessment_targets ADD COLUMN IF NOT EXISTS target_store_id_snapshot TEXT DEFAULT '';
    ALTER TABLE public.scheduled_assessment_targets DROP CONSTRAINT IF EXISTS scheduled_assessment_targets_attendance_filled_by_nip_fkey;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'scheduled_assessment_assignments') THEN
    ALTER TABLE public.scheduled_assessment_assignments ADD COLUMN IF NOT EXISTS target_position_id_snapshot TEXT DEFAULT '';
    ALTER TABLE public.scheduled_assessment_assignments ADD COLUMN IF NOT EXISTS target_store_id_snapshot TEXT DEFAULT '';
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'assessment_assignments') THEN
    ALTER TABLE public.assessment_assignments ADD COLUMN IF NOT EXISTS target_position_id_snapshot TEXT DEFAULT '';
    ALTER TABLE public.assessment_assignments ADD COLUMN IF NOT EXISTS target_store_id_snapshot TEXT DEFAULT '';
  END IF;

  -- assessment_answers: izinkan answer_option_id NULL untuk jawaban custom/essay + tambah kolom custom
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'assessment_answers') THEN
    ALTER TABLE public.assessment_answers ALTER COLUMN answer_option_id DROP NOT NULL;
    ALTER TABLE public.assessment_answers ADD COLUMN IF NOT EXISTS custom_option_id TEXT;
    ALTER TABLE public.assessment_answers ADD COLUMN IF NOT EXISTS selected_option_label TEXT;
  END IF;

  -- Tabel log Master non-karyawan (hapus constraint FK NIP bila ada)
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'shared_assessment_results') THEN
    ALTER TABLE public.shared_assessment_results DROP CONSTRAINT IF EXISTS shared_assessment_results_shared_by_nip_fkey;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'employee_refresh_monthly_logs') THEN
    ALTER TABLE public.employee_refresh_monthly_logs DROP CONSTRAINT IF EXISTS employee_refresh_monthly_logs_filled_by_nip_fkey;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'store_presence_entries') THEN
    ALTER TABLE public.store_presence_entries DROP CONSTRAINT IF EXISTS store_presence_entries_filled_by_nip_fkey;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'assessment_share_logs') THEN
    ALTER TABLE public.assessment_share_logs DROP CONSTRAINT IF EXISTS assessment_share_logs_shared_by_nip_fkey;
  END IF;
END $$;

-- 3. Aktifkan Row Level Security (RLS) & Policy untuk SELURUH tabel secara otomatis
DO $$
DECLARE
  tbl TEXT;
  pol RECORD;
  all_tables TEXT[] := ARRAY[
    'areas',
    'stores',
    'positions',
    'employment_statuses',
    'employees',
    'employee_handling_stores',
    'attendance_score_rules',
    'presence_rubrics',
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
    'group_assessments',
    'scheduled_assessments',
    'scheduled_assessment_targets',
    'scheduled_assessment_assignments',
    'assessment_assignments',
    'assessment_answers',
    'shared_assessment_results',
    'store_presence_entries',
    'assessment_share_logs',
    'employee_refresh_programs',
    'employee_refresh_monthly_logs',
    'activity_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY all_tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = tbl
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);

      -- Bersihkan policy lama pada tabel agar tidak bentrok
      FOR pol IN
        SELECT policyname
        FROM pg_policies
        WHERE schemaname = 'public' AND tablename = tbl
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, tbl);
      END LOOP;

      -- Policy penuh (SELECT, INSERT, UPDATE, DELETE) untuk user terautentikasi
      EXECUTE format(
        'CREATE POLICY "Authenticated full access %s" ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true);',
        tbl, tbl
      );
    END IF;
  END LOOP;

  -- Policy khusus anon pada employees agar lookup NIP -> Email saat proses Login berjalan di browser (Vercel)
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'employees'
  ) THEN
    EXECUTE 'CREATE POLICY "Anon read employee email for NIP login" ON public.employees FOR SELECT TO anon USING (true);';
  END IF;
END $$;
`;

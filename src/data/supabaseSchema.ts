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

-- Penampung Data Terhapus (Soft-Delete / Trash Vault)
CREATE TABLE IF NOT EXISTS public.deleted_records (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  record_scope TEXT NOT NULL DEFAULT 'main',
  entity_key TEXT NOT NULL DEFAULT '',
  module_name TEXT NOT NULL,
  item_label TEXT NOT NULL,
  parent_ref TEXT DEFAULT '',
  parent_label TEXT DEFAULT '',
  related_summary TEXT DEFAULT '',
  payload JSONB NOT NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_by_nip TEXT NOT NULL DEFAULT '',
  deleted_by_name TEXT NOT NULL DEFAULT '',
  deleted_by_role TEXT NOT NULL DEFAULT '',
  store_id TEXT DEFAULT '',
  area_id TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_deleted_records_deleted_at
  ON public.deleted_records (deleted_at DESC);
CREATE INDEX IF NOT EXISTS idx_deleted_records_entity_type
  ON public.deleted_records (entity_type, entity_key);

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

  -- employees: kolom nickname, peran paralel (Magang / PLT), deleted_at, normalisasi internship_type (NULL aman) + hapus constraint status lama
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'employees') THEN
    ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS nickname TEXT DEFAULT '';
    ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS parallel_role_type TEXT NOT NULL DEFAULT '';
    ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS parallel_position_id UUID REFERENCES public.positions(id) ON DELETE SET NULL;
    ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS parallel_start_date DATE DEFAULT NULL;
    ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS parallel_end_date DATE DEFAULT NULL;
    ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
    ALTER TABLE public.employees DROP CONSTRAINT IF EXISTS employees_parallel_role_type_check;
    ALTER TABLE public.employees
      ADD CONSTRAINT employees_parallel_role_type_check
      CHECK (parallel_role_type IN ('', 'Magang', 'PLT'));
    ALTER TABLE public.employees DROP CONSTRAINT IF EXISTS employees_employment_status_check;
    ALTER TABLE public.employees DROP CONSTRAINT IF EXISTS employees_internship_type_check;
    ALTER TABLE public.employees ALTER COLUMN internship_type DROP NOT NULL;
    UPDATE public.employees SET internship_type = NULL WHERE BTRIM(COALESCE(internship_type, '')) = '';
    ALTER TABLE public.employees
      ADD CONSTRAINT employees_internship_type_check
      CHECK (internship_type IS NULL OR internship_type IN ('Training', 'Magang'));
  END IF;

  -- Tabel Track Record Riwayat Peran & Posisi Karyawan (Casual / Orientasi / Training / Karyawan / Magang / PLT)
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'employees') THEN
    CREATE TABLE IF NOT EXISTS public.employee_role_tracks (
      id TEXT PRIMARY KEY,
      employee_nip TEXT NOT NULL REFERENCES public.employees(nip) ON DELETE CASCADE ON UPDATE CASCADE,
      track_category TEXT NOT NULL DEFAULT 'Utama',
      employment_status TEXT NOT NULL DEFAULT '',
      position_id UUID REFERENCES public.positions(id) ON DELETE SET NULL,
      store_id UUID REFERENCES public.stores(id) ON DELETE SET NULL,
      start_date DATE NOT NULL,
      end_date DATE DEFAULT NULL,
      notes TEXT DEFAULT '',
      deleted_at TIMESTAMPTZ DEFAULT NULL
    );
    ALTER TABLE public.employee_role_tracks ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
    ALTER TABLE public.employee_role_tracks ADD COLUMN IF NOT EXISTS notes TEXT DEFAULT '';
    ALTER TABLE public.employee_role_tracks ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE SET NULL;
    CREATE INDEX IF NOT EXISTS idx_employee_role_tracks_nip_date
      ON public.employee_role_tracks (employee_nip, start_date DESC);

    -- Migrasi aman data lama: buatkan entri Track Record awal bagi karyawan lama yang belum memiliki riwayat
    INSERT INTO public.employee_role_tracks (
      id, employee_nip, track_category, employment_status, position_id, store_id, start_date, end_date, notes
    )
    SELECT
      'init-' || e.nip,
      e.nip,
      CASE
        WHEN LOWER(COALESCE(e.employment_status, '')) = 'magang' THEN 'Magang'
        WHEN LOWER(COALESCE(e.employment_status, '')) = 'plt' THEN 'PLT'
        ELSE 'Utama'
      END,
      COALESCE(e.employment_status, ''),
      e.position_id,
      e.store_id,
      COALESCE(e.join_date, CURRENT_DATE),
      NULL,
      'Riwayat awal otomatis dari data profil karyawan'
    FROM public.employees e
    WHERE e.deleted_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.employee_role_tracks t
        WHERE t.employee_nip = e.nip AND t.deleted_at IS NULL
      )
    ON CONFLICT (id) DO NOTHING;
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

  -- assessment_assessor_rules: dukungan multi-select assessor_position_ids & 1 target position (target_position_ids)
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'assessment_assessor_rules') THEN
    ALTER TABLE public.assessment_assessor_rules ADD COLUMN IF NOT EXISTS assessor_position_ids UUID[] DEFAULT '{}'::uuid[];
    ALTER TABLE public.assessment_assessor_rules ADD COLUMN IF NOT EXISTS assessor_store_ids UUID[] DEFAULT '{}'::uuid[];
    ALTER TABLE public.assessment_assessor_rules ADD COLUMN IF NOT EXISTS target_position_ids UUID[] DEFAULT '{}'::uuid[];

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'assessment_assessor_rules' AND column_name = 'assessor_position_id'
    ) THEN
      ALTER TABLE public.assessment_assessor_rules ALTER COLUMN assessor_position_id DROP NOT NULL;

      -- Migrasi data lama: salin assessor_position_id tunggal ke array assessor_position_ids bila array masih kosong
      UPDATE public.assessment_assessor_rules
      SET assessor_position_ids = ARRAY[assessor_position_id]
      WHERE assessor_position_id IS NOT NULL
        AND COALESCE(array_length(assessor_position_ids, 1), 0) = 0;
    END IF;
  END IF;

  -- assessment_standards: dukungan "Berlaku per Tahun Tertentu" vs "Berlaku untuk Semua Periode Tahun" + Jenis Karyawan + Soft-Delete
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'assessment_standards') THEN
    ALTER TABLE public.assessment_standards ADD COLUMN IF NOT EXISTS is_all_years BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE public.assessment_standards ADD COLUMN IF NOT EXISTS employment_status TEXT NOT NULL DEFAULT '';
    ALTER TABLE public.assessment_standards ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
    UPDATE public.assessment_standards SET employment_status = '' WHERE employment_status IS NULL;

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'assessment_standards' AND column_name = 'period_year'
    ) THEN
      ALTER TABLE public.assessment_standards ALTER COLUMN period_year DROP NOT NULL;

      UPDATE public.assessment_standards
      SET is_all_years = true
      WHERE period_year IS NULL AND is_all_years = false;
    END IF;

    -- Hapus constraint UNIQUE lama pada (assessment_group_id, position_id, period_year) jika ada
    FOR c_name IN
      SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
      WHERE nsp.nspname = 'public'
        AND rel.relname = 'assessment_standards'
        AND con.contype = 'u'
        AND pg_get_constraintdef(con.oid) ILIKE '%assessment_group_id%'
        AND pg_get_constraintdef(con.oid) ILIKE '%position_id%'
    LOOP
      EXECUTE format('ALTER TABLE public.assessment_standards DROP CONSTRAINT IF EXISTS %I;', c_name);
    END LOOP;

    -- Hapus unique index lama (termasuk versi lama sebelum ada employment_status) agar diperbarui bersih
    DROP INDEX IF EXISTS public.uq_assessment_standards_yearly;
    DROP INDEX IF EXISTS public.uq_assessment_standards_all_years;
    FOR c_name IN
      SELECT idx.relname
      FROM pg_index i
      JOIN pg_class tbl ON tbl.oid = i.indrelid
      JOIN pg_class idx ON idx.oid = i.indexrelid
      JOIN pg_namespace nsp ON nsp.oid = tbl.relnamespace
      WHERE nsp.nspname = 'public'
        AND tbl.relname = 'assessment_standards'
        AND i.indisunique = true
        AND i.indisprimary = false
        AND pg_get_indexdef(idx.oid) ILIKE '%assessment_group_id%'
        AND pg_get_indexdef(idx.oid) ILIKE '%position_id%'
    LOOP
      EXECUTE format('DROP INDEX IF EXISTS public.%I;', c_name);
    END LOOP;

    -- Partial Unique Index 1: unik per (Kelompok, Posisi, Jenis Karyawan, Tahun) untuk standar Per Tahun Tertentu (data aktif saja)
    CREATE UNIQUE INDEX IF NOT EXISTS uq_assessment_standards_yearly
      ON public.assessment_standards (assessment_group_id, position_id, employment_status, period_year)
      WHERE is_all_years = false AND period_year IS NOT NULL AND deleted_at IS NULL;

    -- Partial Unique Index 2: maksimal 1 standar "Semua Periode Tahun" per (Kelompok, Posisi, Jenis Karyawan) (data aktif saja)
    CREATE UNIQUE INDEX IF NOT EXISTS uq_assessment_standards_all_years
      ON public.assessment_standards (assessment_group_id, position_id, employment_status)
      WHERE is_all_years = true AND deleted_at IS NULL;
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

  -- scheduled_assessment_targets & scheduled_assessment_assignments: snapshot posisi/toko/status & drop FK Master
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'scheduled_assessment_targets') THEN
    ALTER TABLE public.scheduled_assessment_targets ADD COLUMN IF NOT EXISTS target_position_id_snapshot TEXT DEFAULT '';
    ALTER TABLE public.scheduled_assessment_targets ADD COLUMN IF NOT EXISTS target_store_id_snapshot TEXT DEFAULT '';
    ALTER TABLE public.scheduled_assessment_targets ADD COLUMN IF NOT EXISTS target_employment_status_snapshot TEXT DEFAULT '';
    ALTER TABLE public.scheduled_assessment_targets DROP CONSTRAINT IF EXISTS scheduled_assessment_targets_attendance_filled_by_nip_fkey;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'scheduled_assessment_assignments') THEN
    ALTER TABLE public.scheduled_assessment_assignments ADD COLUMN IF NOT EXISTS target_position_id_snapshot TEXT DEFAULT '';
    ALTER TABLE public.scheduled_assessment_assignments ADD COLUMN IF NOT EXISTS target_store_id_snapshot TEXT DEFAULT '';
    ALTER TABLE public.scheduled_assessment_assignments ADD COLUMN IF NOT EXISTS target_employment_status_snapshot TEXT DEFAULT '';
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'assessment_assignments') THEN
    ALTER TABLE public.assessment_assignments ADD COLUMN IF NOT EXISTS target_position_id_snapshot TEXT DEFAULT '';
    ALTER TABLE public.assessment_assignments ADD COLUMN IF NOT EXISTS target_store_id_snapshot TEXT DEFAULT '';
    ALTER TABLE public.assessment_assignments ADD COLUMN IF NOT EXISTS target_employment_status_snapshot TEXT DEFAULT '';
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

  -- Soft-Delete: tambah kolom deleted_at pada 15 tabel entitas utama
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'areas') THEN
    ALTER TABLE public.areas ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'stores') THEN
    ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'positions') THEN
    ALTER TABLE public.positions ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'employment_statuses') THEN
    ALTER TABLE public.employment_statuses ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
    FOR c_name IN
      SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
      WHERE nsp.nspname = 'public'
        AND rel.relname = 'employment_statuses'
        AND con.contype = 'u'
    LOOP
      EXECUTE format('ALTER TABLE public.employment_statuses DROP CONSTRAINT IF EXISTS %I;', c_name);
    END LOOP;
    CREATE UNIQUE INDEX IF NOT EXISTS uq_employment_statuses_active_name
      ON public.employment_statuses (LOWER(name))
      WHERE deleted_at IS NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'employees') THEN
    ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'attendance_score_rules') THEN
    ALTER TABLE public.attendance_score_rules ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'presence_rubrics') THEN
    ALTER TABLE public.presence_rubrics ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'answer_options') THEN
    ALTER TABLE public.answer_options ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'question_groups') THEN
    ALTER TABLE public.question_groups ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'questions') THEN
    ALTER TABLE public.questions ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'assessment_groups') THEN
    ALTER TABLE public.assessment_groups ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'assessments') THEN
    ALTER TABLE public.assessments ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'grup_asesments') THEN
    ALTER TABLE public.grup_asesments ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'group_assessments') THEN
    ALTER TABLE public.group_assessments ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'scheduled_assessments') THEN
    ALTER TABLE public.scheduled_assessments ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'employee_refresh_programs') THEN
    ALTER TABLE public.employee_refresh_programs ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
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
    'employee_role_tracks',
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
    'deleted_records',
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

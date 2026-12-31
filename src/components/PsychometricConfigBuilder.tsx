import React, { useMemo, useState } from 'react';
import { SearchableSelect } from './SearchableSelect';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Layers,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { newUuid } from '../utils/uuid';
import type {
  PsychometricDominanceMatchType,
  PsychometricDominanceRule,
  PsychometricStandardConfig,
  QuestionGroup,
  QuestionSubCategory,
  StandardInterval,
} from '../types';

export const createDefaultPsychometricIntervals = (
  mode: 'raw_25_100' | 'raw_20_80' | 'normalized_100' = 'normalized_100'
): StandardInterval[] => {
  if (mode === 'raw_25_100') {
    return [
      {
        id: newUuid(),
        min_score: 25,
        max_score: 49.99,
        label: 'Not Recommended',
        is_passing: false,
        description: 'Kesenjangan kompetensi terlalu lebar; belum siap untuk posisi target.',
      },
      {
        id: newUuid(),
        min_score: 50,
        max_score: 64.99,
        label: 'Recommended with Development',
        is_passing: true,
        description: 'Memenuhi syarat dasar, tetapi masih membutuhkan pendampingan dan coaching.',
      },
      {
        id: newUuid(),
        min_score: 65,
        max_score: 84.99,
        label: 'Meet Requirement',
        is_passing: true,
        description: 'Seluruh standar kompetensi terpenuhi dengan baik.',
      },
      {
        id: newUuid(),
        min_score: 85,
        max_score: 100,
        label: 'Exceed Requirement',
        is_passing: true,
        description: 'Berada di atas rata-rata standar jabatan; kandidat unggulan.',
      },
    ];
  }
  if (mode === 'raw_20_80') {
    return [
      {
        id: newUuid(),
        min_score: 20,
        max_score: 39.99,
        label: 'Not Recommended',
        is_passing: false,
        description: 'Kesiapan masih di bawah standar posisi.',
      },
      {
        id: newUuid(),
        min_score: 40,
        max_score: 51.99,
        label: 'Recommended with Development',
        is_passing: true,
        description: 'Memiliki modal dasar dengan beberapa area kritis yang perlu dikembangkan.',
      },
      {
        id: newUuid(),
        min_score: 52,
        max_score: 67.99,
        label: 'Meet Requirement',
        is_passing: true,
        description: 'Kesiapan sesuai tuntutan posisi.',
      },
      {
        id: newUuid(),
        min_score: 68,
        max_score: 80,
        label: 'Exceed Requirement',
        is_passing: true,
        description: 'Kesiapan sangat kuat dan konsisten di berbagai situasi.',
      },
    ];
  }
  return [
    {
      id: newUuid(),
      min_score: 0,
      max_score: 49.99,
      label: 'Not Recommended',
      is_passing: false,
      description: 'Kesenjangan kompetensi masih lebar; belum disarankan untuk posisi target.',
    },
    {
      id: newUuid(),
      min_score: 50,
      max_score: 64.99,
      label: 'Recommended with Development',
      is_passing: true,
      description: 'Memenuhi syarat dasar dengan rencana coaching terarah.',
    },
    {
      id: newUuid(),
      min_score: 65,
      max_score: 84.99,
      label: 'Meet Requirement',
      is_passing: true,
      description: 'Memenuhi persyaratan standar kompetensi jabatan.',
    },
    {
      id: newUuid(),
      min_score: 85,
      max_score: 100,
      label: 'Exceed Requirement',
      is_passing: true,
      description: 'Melampaui persyaratan standar; kandidat prioritas.',
    },
  ];
};

export const createDefaultDimensionIntervals = (): StandardInterval[] => [
  {
    id: newUuid(),
    min_score: 1,
    max_score: 1.74,
    label: 'Rendah',
    is_passing: false,
  },
  {
    id: newUuid(),
    min_score: 1.75,
    max_score: 2.49,
    label: 'Perlu Pengembangan',
    is_passing: false,
  },
  {
    id: newUuid(),
    min_score: 2.5,
    max_score: 3.24,
    label: 'Cukup Kuat',
    is_passing: true,
  },
  {
    id: newUuid(),
    min_score: 3.25,
    max_score: 4,
    label: 'Kuat / Menonjol',
    is_passing: true,
  },
];

export const createDefaultPsychometricConfig = (
  questionGroups: QuestionGroup[],
  preferredGroupId?: string
): PsychometricStandardConfig => {
  const defaultGroup =
    questionGroups.find((g) => g.id === preferredGroupId) ||
    questionGroups.find(
      (g) => g.enable_sub_categories && (g.sub_categories?.length || 0) > 0
    ) ||
    questionGroups[0];

  return {
    question_group_id: defaultGroup?.id || '',
    total_score_mode: 'normalized_100',
    exclude_essay_from_total: true,
    closeness_threshold: 0.2,
    show_profile_to_participant: false,
    expected_priority_order: [],
    dimension_default_intervals: createDefaultDimensionIntervals(),
    dimension_standard_overrides: {},
    dominance_rules: [],
    critical_factor_config: {
      enabled: false,
      critical_sub_category_ids: [],
      min_passing_avg: 2.5,
      serious_gap_avg: 1.75,
      block_top_tier_on_single_fail: true,
      top_tier_action: 'flag_note',
      multi_fail_threshold: 2,
      capped_readiness_label: 'Recommended with Development',
    },
  };
};

interface PsychometricConfigBuilderProps {
  questionGroups: QuestionGroup[];
  intervals: StandardInterval[];
  config: PsychometricStandardConfig;
  onChangeIntervals: (next: StandardInterval[]) => void;
  onChangeConfig: (next: PsychometricStandardConfig) => void;
  onRequestDeleteInterval?: (inv: StandardInterval) => void;
  /** When embedded inside a question group rule (A1..An), lock the dimension source to this group */
  lockedQuestionGroupId?: string;
}

export const PsychometricConfigBuilder: React.FC<PsychometricConfigBuilderProps> = ({
  questionGroups,
  intervals,
  config,
  onChangeIntervals,
  onChangeConfig,
  onRequestDeleteInterval,
  lockedQuestionGroupId,
}) => {
  const [expandedOverrideIds, setExpandedOverrideIds] = useState<string[]>([]);
  const effectiveGroupId = lockedQuestionGroupId || config.question_group_id;

  const selectedGroup = useMemo(
    () => questionGroups.find((g) => g.id === effectiveGroupId) || null,
    [questionGroups, effectiveGroupId]
  );

  const subCategories = useMemo<QuestionSubCategory[]>(
    () =>
      selectedGroup?.enable_sub_categories && selectedGroup.sub_categories
        ? [...selectedGroup.sub_categories].sort(
            (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)
          )
        : [],
    [selectedGroup]
  );

  const subCatGroups = useMemo(
    () =>
      questionGroups.filter(
        (g) => g.enable_sub_categories && (g.sub_categories?.length || 0) > 0
      ),
    [questionGroups]
  );

  const otherGroups = useMemo(
    () =>
      questionGroups.filter(
        (g) => !(g.enable_sub_categories && (g.sub_categories?.length || 0) > 0)
      ),
    [questionGroups]
  );

  const updateConfig = (patch: Partial<PsychometricStandardConfig>) => {
    onChangeConfig({ ...config, ...patch });
  };

  const handleGroupChange = (nextGroupId: string) => {
    const nextGroup = questionGroups.find((g) => g.id === nextGroupId);
    const validSubIds = new Set(
      (nextGroup?.sub_categories || []).map((s) => s.id)
    );

    const nextOverrides: Record<string, StandardInterval[]> = {};
    for (const [k, v] of Object.entries(config.dimension_standard_overrides || {})) {
      if (validSubIds.has(k)) nextOverrides[k] = v;
    }

    onChangeConfig({
      ...config,
      question_group_id: nextGroupId,
      expected_priority_order: (config.expected_priority_order || []).filter((id) =>
        validSubIds.has(id)
      ),
      dimension_standard_overrides: nextOverrides,
      dominance_rules: (config.dominance_rules || []).map((rule) => ({
        ...rule,
        sub_category_ids: rule.sub_category_ids.filter((id) => validSubIds.has(id)),
      })),
      critical_factor_config: {
        ...config.critical_factor_config,
        critical_sub_category_ids: (
          config.critical_factor_config.critical_sub_category_ids || []
        ).filter((id) => validSubIds.has(id)),
      },
    });
  };

  const generateStarterDominanceRules = () => {
    if (subCategories.length === 0) return;

    const existingSignatures = new Set(
      (config.dominance_rules || []).map(
        (r) => `${r.match_type}::${[...r.sub_category_ids].sort().join(',')}`
      )
    );

    const generated: PsychometricDominanceRule[] = [];

    // 1. Single dominance rules for all N sub-categories
    for (const sc of subCategories) {
      const sig = `single::${sc.id}`;
      if (!existingSignatures.has(sig)) {
        generated.push({
          id: newUuid(),
          match_type: 'single',
          sub_category_ids: [sc.id],
          title: `${sc.code} Dominan (${sc.name})`,
          interpretation: `Kecenderungan utama menonjol pada dimensi ${sc.name} (${sc.code})${
            sc.description ? ` — ${sc.description}` : '.'
          }`,
          recommendation: `Pertahankan kekuatan pada ${sc.name} dan imbangi dengan dimensi pendukung yang masih rendah.`,
        });
      }
    }

    // 2. Pairwise combinations if subCategories <= 5 (to keep starter list tidy)
    if (subCategories.length >= 2 && subCategories.length <= 5) {
      for (let i = 0; i < subCategories.length; i++) {
        for (let j = i + 1; j < subCategories.length; j++) {
          const a = subCategories[i];
          const b = subCategories[j];
          const sortedPair = [a.id, b.id].sort();
          const sig = `combination::${sortedPair.join(',')}`;
          if (!existingSignatures.has(sig)) {
            generated.push({
              id: newUuid(),
              match_type: 'combination',
              sub_category_ids: [a.id, b.id],
              title: `Kombinasi ${a.code} + ${b.code}`,
              interpretation: `Memiliki keseimbangan kuat antara ${a.name} (${a.code}) dan ${b.name} (${b.code}).`,
              recommendation: `Optimalkan kombinasi ${a.code} & ${b.code} sesuai kebutuhan jabatan, sambil memantau dimensi lainnya.`,
            });
          }
        }
      }
    }

    // 3. Balanced across all N dimensions
    const balancedSig = 'balanced::';
    if (!existingSignatures.has(balancedSig)) {
      generated.push({
        id: newUuid(),
        match_type: 'balanced',
        sub_category_ids: [],
        title: `Semua Dimensi (${subCategories.length}) Relatif Seimbang`,
        interpretation:
          'Skor rata-rata antar dimensi berada pada selisih yang berdekatan sehingga tidak ada satu pola tunggal yang terlalu mendominasi.',
        recommendation:
          'Evaluasi pola respons per butir soal, hasil Case Study/Essay, serta observasi kinerja aktual.',
      });
    }

    if (generated.length > 0) {
      updateConfig({
        dominance_rules: [...(config.dominance_rules || []), ...generated],
      });
    }
  };

  const toggleOverride = (subCatId: string) => {
    const exists = Boolean(config.dimension_standard_overrides?.[subCatId]);
    if (exists) {
      const next = { ...(config.dimension_standard_overrides || {}) };
      delete next[subCatId];
      updateConfig({ dimension_standard_overrides: next });
      setExpandedOverrideIds((prev) => prev.filter((id) => id !== subCatId));
    } else {
      const clonedDefaults = (config.dimension_default_intervals || []).map((inv) => ({
        ...inv,
        id: newUuid(),
      }));
      updateConfig({
        dimension_standard_overrides: {
          ...(config.dimension_standard_overrides || {}),
          [subCatId]:
            clonedDefaults.length > 0 ? clonedDefaults : createDefaultDimensionIntervals(),
        },
      });
      setExpandedOverrideIds((prev) =>
        prev.includes(subCatId) ? prev : [...prev, subCatId]
      );
    }
  };

  const toggleExpandedOverride = (subCatId: string) => {
    setExpandedOverrideIds((prev) =>
      prev.includes(subCatId)
        ? prev.filter((id) => id !== subCatId)
        : [...prev, subCatId]
    );
  };

  return (
    <div className="space-y-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 p-4">
      {/* Section 1: Sumber Dimensi & Metode Skor Total */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800/70 pb-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-orange-600 dark:text-orange-400 shrink-0" />
            <h5 className="text-xs font-bold text-slate-900 dark:text-slate-100">
              1. Sumber Dimensi &amp; Metode Skor Total
            </h5>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Dinamis mengikuti Sub-Kategori di Kelompok Pertanyaan
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="md:col-span-6">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Kelompok Pertanyaan Sumber Dimensi *
            </label>
            {lockedQuestionGroupId ? (
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs text-slate-800 dark:text-slate-200">
                <div className="font-semibold">
                  {selectedGroup?.name || 'Kelompok belum dipilih'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {selectedGroup?.enable_sub_categories
                    ? `${selectedGroup.sub_categories?.length || 0} Dimensi / Sub-Kategori aktif · Terkunci ke kelompok baris ini`
                    : 'Belum mengaktifkan Sub-Kategori / Dimensi · Terkunci ke kelompok baris ini'}
                </div>
              </div>
            ) : (
              <SearchableSelect
                ariaLabel="Kelompok Pertanyaan Sumber Dimensi"
                value={config.question_group_id}
                onChange={(val) => handleGroupChange(val)}
                options={[
                  { value: '', label: '-- Pilih Kelompok Pertanyaan --' },
                  ...subCatGroups.map((g) => ({
                    value: g.id,
                    label: `${g.name} (${g.sub_categories?.length || 0} Dimensi)`,
                    sublabel: 'Aktif Sub-Kategori / Dimensi',
                  })),
                  ...otherGroups.map((g) => ({
                    value: g.id,
                    label: g.name,
                    sublabel: 'Belum Aktif Sub-Kategori',
                  })),
                ]}
                searchPlaceholder="Cari kelompok pertanyaan..."
                searchable={true}
              />
            )}
          </div>

          <div className="md:col-span-6">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Metode Perhitungan Skor Total (Overall Readiness)
            </label>
            <SearchableSelect
              ariaLabel="Metode Perhitungan Skor Total"
              value={config.total_score_mode}
              onChange={(val) =>
                updateConfig({
                  total_score_mode: val as 'raw_sum' | 'normalized_100',
                })
              }
              options={[
                {
                  value: 'normalized_100',
                  label: 'Skala Persentase 0–100 (Rata-Rata Ternormalisasi)',
                },
                {
                  value: 'raw_sum',
                  label: 'Total Skor Mentah (Mis. 25–100 atau 20–80)',
                },
              ]}
              searchable={false}
            />
          </div>
        </div>

        {selectedGroup && subCategories.length === 0 && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                Kelompok &ldquo;{selectedGroup.name}&rdquo; belum mengaktifkan Sub-Kategori / Dimensi.
              </p>
              <p className="mt-0.5 text-[11px] text-amber-800 dark:text-amber-300">
                Aktifkan &ldquo;Gunakan Sub-Kategori / Dimensi Soal&rdquo; di menu Kelompok Pertanyaan atau Bank Soal terlebih dahulu agar dimensi dapat diukur otomatis.
              </p>
            </div>
          </div>
        )}

        {subCategories.length > 0 && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-3 py-2 text-[11px] text-slate-700 dark:text-slate-300">
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {subCategories.length} Dimensi Terdeteksi:
            </span>{' '}
            {subCategories.map((sc, i) => (
              <span key={sc.id}>
                {i > 0 && <span className="text-slate-400 dark:text-slate-500"> · </span>}
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{sc.code}</span>{' '}
                <span className="text-slate-600 dark:text-slate-400">({sc.name})</span>
              </span>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 pt-1">
          <label className="flex items-start gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={config.exclude_essay_from_total}
              onChange={(e) =>
                updateConfig({ exclude_essay_from_total: e.target.checked })
              }
              className="mt-0.5 h-3.5 w-3.5 accent-orange-600"
            />
            <span>
              <strong className="block font-semibold text-slate-800 dark:text-slate-200">
                Pisahkan Soal Essay / Case Study dari Skor Total
              </strong>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Direkomendasikan agar Case Study &amp; Essay dinilai terpisah dari skor SJT/Psikotest.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={config.show_profile_to_participant}
              onChange={(e) =>
                updateConfig({ show_profile_to_participant: e.target.checked })
              }
              className="mt-0.5 h-3.5 w-3.5 accent-orange-600"
            />
            <span>
              <strong className="block font-semibold text-slate-800 dark:text-slate-200">
                Tampilkan Profil Perilaku ke Peserta (User)
              </strong>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Jika nonaktif, hanya Admin &amp; SuperAdmin yang melihat rincian dimensi, profil dominan, dan saran pengembangan.
              </span>
            </span>
          </label>
        </div>
      </div>

      {/* Section 2: Lapisan 1 — Interval Kelayakan Total (Overall Readiness) */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h5 className="text-xs font-bold text-slate-900 dark:text-slate-100">
              2. Standar Kelayakan Total (Overall Readiness)
            </h5>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Menentukan kategori kelayakan berdasarkan{' '}
              {config.total_score_mode === 'raw_sum'
                ? 'Total Skor Mentah'
                : 'Skor Rata-Rata Skala 0–100'}
              .
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                updateConfig({ total_score_mode: 'raw_sum' });
                onChangeIntervals(createDefaultPsychometricIntervals('raw_25_100'));
              }}
              className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:border-orange-300 dark:hover:border-orange-700 hover:bg-orange-50 dark:hover:bg-orange-950/40 cursor-pointer whitespace-nowrap"
            >
              Preset 25–100
            </button>
            <button
              type="button"
              onClick={() => {
                updateConfig({ total_score_mode: 'raw_sum' });
                onChangeIntervals(createDefaultPsychometricIntervals('raw_20_80'));
              }}
              className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:border-orange-300 dark:hover:border-orange-700 hover:bg-orange-50 dark:hover:bg-orange-950/40 cursor-pointer whitespace-nowrap"
            >
              Preset 20–80
            </button>
            <button
              type="button"
              onClick={() => {
                updateConfig({ total_score_mode: 'normalized_100' });
                onChangeIntervals(createDefaultPsychometricIntervals('normalized_100'));
              }}
              className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:border-orange-300 dark:hover:border-orange-700 hover:bg-orange-50 dark:hover:bg-orange-950/40 cursor-pointer whitespace-nowrap"
            >
              Preset 0–100
            </button>
            <button
              type="button"
              onClick={() =>
                onChangeIntervals([
                  ...intervals,
                  {
                    id: newUuid(),
                    min_score: 0,
                    max_score: 100,
                    label: 'Kategori Baru',
                    is_passing: true,
                    description: '',
                  },
                ])
              }
              className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3 w-3" />
              Interval
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <div className="hidden sm:grid grid-cols-12 gap-2 px-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <span className="col-span-2">Min</span>
            <span className="col-span-2">Maks</span>
            <span className="col-span-3">Predikat Kelayakan</span>
            <span className="col-span-3">Keterangan Profil</span>
            <span className="col-span-1 text-center">Lulus</span>
            <span className="col-span-1 text-right">Hapus</span>
          </div>
          {intervals.map((inv, invIdx) => (
            <div
              key={inv.id}
              className="grid grid-cols-12 gap-2 items-center text-xs"
            >
              <input
                type="number"
                step="0.01"
                value={inv.min_score}
                onChange={(e) => {
                  const next = [...intervals];
                  next[invIdx] = { ...inv, min_score: Number(e.target.value) };
                  onChangeIntervals(next);
                }}
                className="col-span-3 sm:col-span-2 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1.5 font-mono tabular-nums"
              />
              <input
                type="number"
                step="0.01"
                value={inv.max_score}
                onChange={(e) => {
                  const next = [...intervals];
                  next[invIdx] = { ...inv, max_score: Number(e.target.value) };
                  onChangeIntervals(next);
                }}
                className="col-span-3 sm:col-span-2 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1.5 font-mono tabular-nums"
              />
              <input
                type="text"
                value={inv.label}
                onChange={(e) => {
                  const next = [...intervals];
                  next[invIdx] = { ...inv, label: e.target.value };
                  onChangeIntervals(next);
                }}
                placeholder="Mis. Meet Requirement"
                className="col-span-6 sm:col-span-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1.5"
              />
              <input
                type="text"
                value={inv.description || ''}
                onChange={(e) => {
                  const next = [...intervals];
                  next[invIdx] = { ...inv, description: e.target.value };
                  onChangeIntervals(next);
                }}
                placeholder="Catatan singkat profil kategori..."
                className="col-span-9 sm:col-span-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1.5"
              />
              <label className="col-span-2 sm:col-span-1 flex items-center justify-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={inv.is_passing}
                  onChange={(e) => {
                    const next = [...intervals];
                    next[invIdx] = { ...inv, is_passing: e.target.checked };
                    onChangeIntervals(next);
                  }}
                  className="accent-orange-600"
                />
                <span className="sm:hidden">Lulus</span>
              </label>
              <button
                type="button"
                disabled={intervals.length <= 1}
                onClick={() => {
                  if (onRequestDeleteInterval) {
                    onRequestDeleteInterval(inv);
                  } else {
                    onChangeIntervals(intervals.filter((x) => x.id !== inv.id));
                  }
                }}
                className="col-span-1 flex justify-end text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30 cursor-pointer"
                title="Hapus interval"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Section 3: Lapisan 2 — Standar Rata-Rata per Dimensi / Sub-Kategori */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h5 className="text-xs font-bold text-slate-900 dark:text-slate-100">
              3. Standar Skor Rata-Rata per Dimensi (Sub-Kategori)
            </h5>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Menggunakan rata-rata skor per dimensi agar adil meski jumlah soal antar sub-kategori berbeda.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              updateConfig({
                dimension_default_intervals: [
                  ...(config.dimension_default_intervals || []),
                  {
                    id: newUuid(),
                    min_score: 0,
                    max_score: 4,
                    label: 'Kategori Dimensi',
                    is_passing: true,
                  },
                ],
              })
            }
            className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3 w-3" />
            Interval Default Dimensi
          </button>
        </div>

        <div className="space-y-1.5">
          {config.dimension_default_intervals.map((inv, invIdx) => (
            <div key={inv.id} className="grid grid-cols-12 gap-2 items-center text-xs">
              <input
                type="number"
                step="0.01"
                value={inv.min_score}
                onChange={(e) => {
                  const next = [...config.dimension_default_intervals];
                  next[invIdx] = { ...inv, min_score: Number(e.target.value) };
                  updateConfig({ dimension_default_intervals: next });
                }}
                className="col-span-2 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1 font-mono tabular-nums"
              />
              <input
                type="number"
                step="0.01"
                value={inv.max_score}
                onChange={(e) => {
                  const next = [...config.dimension_default_intervals];
                  next[invIdx] = { ...inv, max_score: Number(e.target.value) };
                  updateConfig({ dimension_default_intervals: next });
                }}
                className="col-span-2 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1 font-mono tabular-nums"
              />
              <input
                type="text"
                value={inv.label}
                onChange={(e) => {
                  const next = [...config.dimension_default_intervals];
                  next[invIdx] = { ...inv, label: e.target.value };
                  updateConfig({ dimension_default_intervals: next });
                }}
                placeholder="Mis. Kuat / Menonjol"
                className="col-span-5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1"
              />
              <label className="col-span-2 flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={inv.is_passing}
                  onChange={(e) => {
                    const next = [...config.dimension_default_intervals];
                    next[invIdx] = { ...inv, is_passing: e.target.checked };
                    updateConfig({ dimension_default_intervals: next });
                  }}
                  className="accent-orange-600"
                />
                Memenuhi
              </label>
              <button
                type="button"
                disabled={config.dimension_default_intervals.length <= 1}
                onClick={() =>
                  updateConfig({
                    dimension_default_intervals: config.dimension_default_intervals.filter(
                      (x) => x.id !== inv.id
                    ),
                  })
                }
                className="col-span-1 flex justify-end text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>

        {/* Optional Per-Dimension Overrides */}
        {subCategories.length > 0 && (
          <div className="border-t border-slate-100 dark:border-slate-800/70 pt-2.5 space-y-2">
            <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
              Override Standar per Dimensi Tertentu (Opsional)
            </p>
            <div className="space-y-1.5">
              {subCategories.map((sc) => {
                const overrideList = config.dimension_standard_overrides?.[sc.id];
                const hasOverride = Boolean(overrideList);
                const isExpanded = expandedOverrideIds.includes(sc.id);

                return (
                  <div
                    key={sc.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 px-3 py-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          hasOverride
                            ? toggleExpandedOverride(sc.id)
                            : toggleOverride(sc.id)
                        }
                        className="flex items-center gap-1.5 text-left text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
                      >
                        {hasOverride ? (
                          isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                          )
                        ) : null}
                        <span className="font-mono font-semibold text-orange-700 dark:text-orange-400">
                          {sc.code}
                        </span>
                        <span>{sc.name}</span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          ({hasOverride ? `${overrideList.length} interval khusus` : 'Mengikuti default'})
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleOverride(sc.id)}
                        className={`rounded border px-2 py-0.5 text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                          hasOverride
                            ? 'border-red-200 dark:border-red-800/70 bg-white dark:bg-slate-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-orange-300 dark:hover:border-orange-700 hover:text-orange-700 dark:hover:text-orange-300'
                        }`}
                      >
                        {hasOverride ? 'Gunakan Default' : 'Kustomisasi Dimensi Ini'}
                      </button>
                    </div>

                    {hasOverride && isExpanded && overrideList && (
                      <div className="mt-2.5 space-y-1.5 border-t border-slate-200/80 dark:border-slate-800/80 pt-2">
                        {overrideList.map((inv, invIdx) => (
                          <div
                            key={inv.id}
                            className="grid grid-cols-12 gap-2 items-center text-xs"
                          >
                            <input
                              type="number"
                              step="0.01"
                              value={inv.min_score}
                              onChange={(e) => {
                                const nextList = [...overrideList];
                                nextList[invIdx] = {
                                  ...inv,
                                  min_score: Number(e.target.value),
                                };
                                updateConfig({
                                  dimension_standard_overrides: {
                                    ...config.dimension_standard_overrides,
                                    [sc.id]: nextList,
                                  },
                                });
                              }}
                              className="col-span-2 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1 font-mono tabular-nums"
                            />
                            <input
                              type="number"
                              step="0.01"
                              value={inv.max_score}
                              onChange={(e) => {
                                const nextList = [...overrideList];
                                nextList[invIdx] = {
                                  ...inv,
                                  max_score: Number(e.target.value),
                                };
                                updateConfig({
                                  dimension_standard_overrides: {
                                    ...config.dimension_standard_overrides,
                                    [sc.id]: nextList,
                                  },
                                });
                              }}
                              className="col-span-2 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1 font-mono tabular-nums"
                            />
                            <input
                              type="text"
                              value={inv.label}
                              onChange={(e) => {
                                const nextList = [...overrideList];
                                nextList[invIdx] = { ...inv, label: e.target.value };
                                updateConfig({
                                  dimension_standard_overrides: {
                                    ...config.dimension_standard_overrides,
                                    [sc.id]: nextList,
                                  },
                                });
                              }}
                              className="col-span-5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1"
                            />
                            <label className="col-span-2 flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={inv.is_passing}
                                onChange={(e) => {
                                  const nextList = [...overrideList];
                                  nextList[invIdx] = {
                                    ...inv,
                                    is_passing: e.target.checked,
                                  };
                                  updateConfig({
                                    dimension_standard_overrides: {
                                      ...config.dimension_standard_overrides,
                                      [sc.id]: nextList,
                                    },
                                  });
                                }}
                                className="accent-orange-600"
                              />
                              Memenuhi
                            </label>
                            <button
                              type="button"
                              disabled={overrideList.length <= 1}
                              onClick={() => {
                                const nextList = overrideList.filter((x) => x.id !== inv.id);
                                updateConfig({
                                  dimension_standard_overrides: {
                                    ...config.dimension_standard_overrides,
                                    [sc.id]: nextList,
                                  },
                                });
                              }}
                              className="col-span-1 flex justify-end text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            updateConfig({
                              dimension_standard_overrides: {
                                ...config.dimension_standard_overrides,
                                [sc.id]: [
                                  ...overrideList,
                                  {
                                    id: newUuid(),
                                    min_score: 0,
                                    max_score: 4,
                                    label: 'Interval Baru',
                                    is_passing: true,
                                  },
                                ],
                              },
                            })
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-700 dark:text-orange-400 hover:text-orange-800 dark:hover:text-orange-300 cursor-pointer"
                        >
                          <Plus className="h-3 w-3" />
                          Tambah Interval {sc.code}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Section 4: Matriks Dominasi & Kombinasi (If-Then Profiling) */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h5 className="text-xs font-bold text-slate-900 dark:text-slate-100">
              4. Aturan Dominasi &amp; Kombinasi (Profil Perilaku)
            </h5>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Konfigurasi interpretasi otomatis jika dimensi A dominan, kombinasi A + B kuat, atau seluruh dimensi seimbang.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {subCategories.length > 0 && (
              <button
                type="button"
                onClick={generateStarterDominanceRules}
                className="inline-flex items-center gap-1 rounded border border-orange-200 dark:border-orange-800/70 bg-orange-50 dark:bg-orange-950/40 px-2.5 py-1 text-[11px] font-semibold text-orange-700 dark:text-orange-400 hover:bg-orange-100 dark:hover:bg-orange-900/50 cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="h-3 w-3" />
                Generate Kombinasi Otomatis
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                updateConfig({
                  dominance_rules: [
                    ...(config.dominance_rules || []),
                    {
                      id: newUuid(),
                      match_type: subCategories.length > 1 ? 'single' : 'balanced',
                      sub_category_ids: subCategories[0] ? [subCategories[0].id] : [],
                      title: '',
                      interpretation: '',
                      recommendation: '',
                    },
                  ],
                })
              }
              className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3 w-3" />
              Tambah Aturan
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Ambang Selisih Berdekatan (Closeness Threshold)
            </label>
            <input
              type="number"
              step="0.05"
              min={0}
              max={2}
              value={config.closeness_threshold}
              onChange={(e) =>
                updateConfig({ closeness_threshold: Math.max(0, Number(e.target.value)) })
              }
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono tabular-nums"
            />
            <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
              Default 0.20: jika selisih rata-rata tertinggi dan berikutnya &le; 0.20, dianggap kombinasi.
            </p>
          </div>

          {subCategories.length > 0 && (
            <div className="sm:col-span-8">
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Urutan Prioritas Dimensi yang Diharapkan untuk Posisi Ini (Opsional)
              </label>
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/50 p-2 min-h-[38px]">
                {subCategories.map((sc) => {
                  const orderIdx = (config.expected_priority_order || []).indexOf(sc.id);
                  const isPicked = orderIdx >= 0;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => {
                        const cur = config.expected_priority_order || [];
                        const next = isPicked
                          ? cur.filter((id) => id !== sc.id)
                          : [...cur, sc.id];
                        updateConfig({ expected_priority_order: next });
                      }}
                      className={`rounded border px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                        isPicked
                          ? 'border-orange-300 dark:border-orange-700 bg-orange-50 dark:bg-orange-950/40 text-orange-800 dark:text-orange-300'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      {isPicked ? `${orderIdx + 1}. ` : ''}
                      <span className="font-mono font-semibold">{sc.code}</span>
                    </button>
                  );
                })}
                {(config.expected_priority_order || []).length > 0 && (
                  <button
                    type="button"
                    onClick={() => updateConfig({ expected_priority_order: [] })}
                    className="ml-auto text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    Reset Urutan
                  </button>
                )}
              </div>
              <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                Klik dimensi berurutan dari Prioritas 1 ke berikutnya (mis. Kasir: nAch → nPow → nAff; Admin: nAch → nAff → nPow).
              </p>
            </div>
          )}
        </div>

        {(config.dominance_rules || []).length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 px-3 py-4 text-center text-[11px] text-slate-500 dark:text-slate-400">
            Belum ada aturan dominasi khusus. Klik &ldquo;Generate Kombinasi Otomatis&rdquo; atau &ldquo;Tambah Aturan&rdquo; di atas, atau biarkan kosong untuk sintesis narasi otomatis dari deskripsi dimensi.
          </div>
        ) : (
          <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
            {config.dominance_rules.map((rule, rIdx) => (
              <div
                key={rule.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/50 p-3 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      #{rIdx + 1}
                    </span>
                    <div className="min-w-[210px]">
                      <SearchableSelect
                        ariaLabel="Tipe Aturan Dominansi"
                        value={rule.match_type}
                        onChange={(val) => {
                          const nextType = val as PsychometricDominanceMatchType;
                          const nextRules = [...config.dominance_rules];
                          nextRules[rIdx] = {
                            ...rule,
                            match_type: nextType,
                            sub_category_ids:
                              nextType === 'balanced'
                                ? []
                                : nextType === 'single'
                                  ? rule.sub_category_ids.slice(0, 1)
                                  : rule.sub_category_ids,
                          };
                          updateConfig({ dominance_rules: nextRules });
                        }}
                        options={[
                          { value: 'single', label: 'Jika 1 Dimensi Dominan' },
                          { value: 'combination', label: 'Jika Kombinasi 2+ Dimensi' },
                          { value: 'balanced', label: 'Jika Semua Relatif Seimbang' },
                        ]}
                        searchable={false}
                        compact={true}
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      updateConfig({
                        dominance_rules: config.dominance_rules.filter(
                          (item) => item.id !== rule.id
                        ),
                      })
                    }
                    className="text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    title="Hapus aturan"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {rule.match_type !== 'balanced' && subCategories.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-600 dark:text-slate-400 mr-1">
                      Target Dimensi:
                    </span>
                    {subCategories.map((sc) => {
                      const checked = rule.sub_category_ids.includes(sc.id);
                      return (
                        <label
                          key={sc.id}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] cursor-pointer ${
                            checked
                              ? 'border-orange-300 dark:border-orange-700 bg-orange-50 dark:bg-orange-950/40 text-orange-800 dark:text-orange-300 font-semibold'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          <input
                            type={rule.match_type === 'single' ? 'radio' : 'checkbox'}
                            name={`rule_${rule.id}_dim`}
                            checked={checked}
                            onChange={(e) => {
                              const nextRules = [...config.dominance_rules];
                              if (rule.match_type === 'single') {
                                nextRules[rIdx] = {
                                  ...rule,
                                  sub_category_ids: [sc.id],
                                };
                              } else {
                                nextRules[rIdx] = {
                                  ...rule,
                                  sub_category_ids: e.target.checked
                                    ? [...rule.sub_category_ids, sc.id]
                                    : rule.sub_category_ids.filter((id) => id !== sc.id),
                                };
                              }
                              updateConfig({ dominance_rules: nextRules });
                            }}
                            className="accent-orange-600"
                          />
                          <span className="font-mono">{sc.code}</span>
                        </label>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    value={rule.title}
                    onChange={(e) => {
                      const nextRules = [...config.dominance_rules];
                      nextRules[rIdx] = { ...rule, title: e.target.value };
                      updateConfig({ dominance_rules: nextRules });
                    }}
                    placeholder="Judul Pola (mis. nAch + nPow Tinggi)"
                    className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                  />
                  <input
                    type="text"
                    value={rule.interpretation}
                    onChange={(e) => {
                      const nextRules = [...config.dominance_rules];
                      nextRules[rIdx] = { ...rule, interpretation: e.target.value };
                      updateConfig({ dominance_rules: nextRules });
                    }}
                    placeholder="Interpretasi perilaku otomatis..."
                    className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                  />
                  <input
                    type="text"
                    value={rule.recommendation}
                    onChange={(e) => {
                      const nextRules = [...config.dominance_rules];
                      nextRules[rIdx] = { ...rule, recommendation: e.target.value };
                      updateConfig({ dominance_rules: nextRules });
                    }}
                    placeholder="Rekomendasi / implikasi pengembangan..."
                    className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section 5: Critical Factors / Guardrail Kelayakan (Opsional) */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-orange-600 dark:text-orange-400 shrink-0" />
            <div>
              <h5 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                5. Aturan Critical Factors / Guardrail (Opsional)
              </h5>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Pembatas atau penanda otomatis bila dimensi kritis berada di bawah ambang minimum meski skor total tinggi.
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={config.critical_factor_config.enabled}
              onChange={(e) =>
                updateConfig({
                  critical_factor_config: {
                    ...config.critical_factor_config,
                    enabled: e.target.checked,
                  },
                })
              }
              className="h-4 w-4 accent-orange-600"
            />
            Aktifkan Guardrail
          </label>
        </div>

        {config.critical_factor_config.enabled && (
          <div className="space-y-3 border-t border-slate-100 dark:border-slate-800/70 pt-3">
            {subCategories.length > 0 && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Pilih Dimensi Kritis (Critical Factors)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {subCategories.map((sc) => {
                    const isCritical =
                      config.critical_factor_config.critical_sub_category_ids.includes(
                        sc.id
                      );
                    return (
                      <label
                        key={sc.id}
                        className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs cursor-pointer ${
                          isCritical
                            ? 'border-orange-300 dark:border-orange-700 bg-orange-50 dark:bg-orange-950/40 text-orange-900 dark:text-orange-200 font-semibold'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isCritical}
                          onChange={(e) => {
                            const cur =
                              config.critical_factor_config.critical_sub_category_ids;
                            updateConfig({
                              critical_factor_config: {
                                ...config.critical_factor_config,
                                critical_sub_category_ids: e.target.checked
                                  ? [...cur, sc.id]
                                  : cur.filter((id) => id !== sc.id),
                              },
                            });
                          }}
                          className="accent-orange-600"
                        />
                        <span className="font-mono">{sc.code}</span>
                        <span className="text-slate-500 dark:text-slate-400 font-normal">({sc.name})</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Batas Minimum Aman
                </label>
                <input
                  type="number"
                  step="0.05"
                  value={config.critical_factor_config.min_passing_avg}
                  onChange={(e) =>
                    updateConfig({
                      critical_factor_config: {
                        ...config.critical_factor_config,
                        min_passing_avg: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Batas Kesenjangan Serius
                </label>
                <input
                  type="number"
                  step="0.05"
                  value={config.critical_factor_config.serious_gap_avg}
                  onChange={(e) =>
                    updateConfig({
                      critical_factor_config: {
                        ...config.critical_factor_config,
                        serious_gap_avg: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Tindakan 1+ Faktor Gagal di Tier Tertinggi
                </label>
                <SearchableSelect
                  ariaLabel="Tindakan 1+ Faktor Gagal di Tier Tertinggi"
                  value={
                    config.critical_factor_config.block_top_tier_on_single_fail
                      ? config.critical_factor_config.top_tier_action
                      : 'none'
                  }
                  onChange={(val) => {
                    updateConfig({
                      critical_factor_config: {
                        ...config.critical_factor_config,
                        block_top_tier_on_single_fail: val !== 'none',
                        top_tier_action:
                          val === 'downgrade_one' ? 'downgrade_one' : 'flag_note',
                      },
                    });
                  }}
                  options={[
                    {
                      value: 'flag_note',
                      label: 'Tambahkan Catatan (SUBJECT TO CRITICAL FACTORS)',
                    },
                    {
                      value: 'downgrade_one',
                      label: 'Turunkan 1 Tingkat dari Kategori Tertinggi',
                    },
                    { value: 'none', label: 'Tidak Memblokir Tier Tertinggi' },
                  ]}
                  searchable={false}
                  compact={true}
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Cap Maksimal Jika &ge; N Faktor Gagal
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={config.critical_factor_config.multi_fail_threshold}
                    onChange={(e) =>
                      updateConfig({
                        critical_factor_config: {
                          ...config.critical_factor_config,
                          multi_fail_threshold: Math.max(0, Number(e.target.value)),
                        },
                      })
                    }
                    className="w-14 h-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1.5 font-mono tabular-nums"
                    title="Jumlah kegagalan critical factor (0 = nonaktif)"
                  />
                  <div className="flex-1 min-w-0">
                    <SearchableSelect
                      ariaLabel="Cap Maksimal Readiness"
                      value={config.critical_factor_config.capped_readiness_label}
                      onChange={(val) =>
                        updateConfig({
                          critical_factor_config: {
                            ...config.critical_factor_config,
                            capped_readiness_label: val,
                          },
                        })
                      }
                      options={[
                        { value: '', label: '-- Tidak di-cap --' },
                        ...intervals.map((inv) => ({
                          value: inv.label,
                          label: inv.label,
                        })),
                      ]}
                      compact={true}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

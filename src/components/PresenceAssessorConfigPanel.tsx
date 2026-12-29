import React, { useMemo } from 'react';
import { CalendarClock, CheckCircle2, Lock, RotateCcw, ShieldCheck, UserCheck } from 'lucide-react';
import type { AppDatabaseState, PresenceScoringMode } from '../types';
import { SearchableSelect } from './SearchableSelect';
import { formatStoreLabel } from '../utils/formatters';
import {
  resolveStorePresenceCandidates,
  type PresenceTaskCardData,
} from '../utils/presenceAssessorEngine';

interface PresenceScoringModeSelectorProps {
  value: PresenceScoringMode;
  onChange: (next: PresenceScoringMode) => void;
  compact?: boolean;
}

export const PresenceScoringModeSelector: React.FC<PresenceScoringModeSelectorProps> = ({
  value,
  onChange,
  compact = false,
}) => {
  const options: {
    id: PresenceScoringMode;
    title: string;
    desc: string;
  }[] = [
    {
      id: 'weighted_80_20',
      title: 'Bobot 80% / 20%',
      desc: 'Kuesioner 80% + Presensi 20%',
    },
    {
      id: 'equal_question',
      title: 'Setara 1 Soal (n + 1)',
      desc: 'Mis. 11 soal + 1 presensi dibagi 12',
    },
  ];

  return (
    <div className={compact ? 'space-y-1.5' : 'space-y-2'}>
      <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
        Cara Hitung Nilai Presensi
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {options.map((opt) => {
          const active = value === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              className={`flex flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                active
                  ? 'border-orange-500 bg-orange-50 dark:border-orange-500 dark:bg-orange-950/40'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-orange-300 dark:hover:border-orange-700'
              }`}
            >
              <span
                className={`text-xs font-bold ${
                  active
                    ? 'text-orange-700 dark:text-orange-300'
                    : 'text-slate-800 dark:text-slate-200'
                }`}
              >
                {opt.title}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {opt.desc}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

interface PresenceAssessorConfigPanelProps {
  db: AppDatabaseState;
  storeIds: string[];
  valueByStore: Record<string, string>; // manual overrides or chosen NIPs
  onChange: (next: Record<string, string>) => void;
  compact?: boolean;
}

export const PresenceAssessorConfigPanel: React.FC<PresenceAssessorConfigPanelProps> = ({
  db,
  storeIds,
  valueByStore,
  onChange,
  compact = false,
}) => {
  const uniqueStoreIds = useMemo(() => {
    return Array.from(new Set(storeIds.filter(Boolean)));
  }, [storeIds]);

  const resolutions = useMemo(() => {
    return uniqueStoreIds.map((stId) => ({
      storeId: stId,
      store: db.stores.find((s) => s.id === stId),
      resolution: resolveStorePresenceCandidates(db, stId),
    }));
  }, [db, uniqueStoreIds]);

  if (uniqueStoreIds.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-orange-200 dark:border-orange-900/60 bg-orange-50/40 dark:bg-orange-950/20 px-3 py-2.5 text-[11px] text-slate-600 dark:text-slate-400">
        Pilih toko atau karyawan target terlebih dahulu agar sistem dapat menyarankan 1 pengisi presensi per lokasi.
      </div>
    );
  }

  return (
    <div
      className={`rounded-xl border border-orange-200 dark:border-orange-800/70 bg-orange-50/40 dark:bg-orange-950/20 ${
        compact ? 'p-3 space-y-2.5' : 'p-3.5 space-y-3'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <ShieldCheck className="h-4 w-4 text-orange-600 dark:text-orange-400 mt-0.5 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Pengisi Nilai Presensi per Lokasi (Anti-Bentrok)
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              Hanya 1 orang yang ditunjuk per lokasi yang dapat mengisi &amp; mengubah presensi selama periode aktif. Status Refresh dilewati otomatis · Magang/PLT aktif dipakai setelah definitif.
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-2.5">
        {resolutions.map(({ storeId, store, resolution }) => {
          const explicitNip = valueByStore[storeId];
          const effectiveNip = explicitNip || resolution.recommendedNip || '';
          const isOverridden =
            Boolean(explicitNip) && explicitNip !== resolution.recommendedNip;
          const selectedCand = resolution.candidates.find(
            (c) => c.employee.nip === effectiveNip
          );
          const options = resolution.candidates.map((c) => {
            const tags: string[] = [];
            if (c.isSameStore) tags.push('Lokasi Sama');
            else if (c.isHandlesStore) tags.push('Handling');
            if (c.parallelLabel) tags.push(`Paralel: ${c.parallelLabel}`);
            if (c.isRefresh) tags.push('Status Refresh');
            const st = db.stores.find((s) => s.id === c.employee.store_id);
            return {
              value: c.employee.nip,
              label: c.employee.name,
              secondaryLabel: c.isRefresh ? '(Refresh)' : undefined,
              sublabel: `${c.employee.nip} · ${c.matchedPositionName}${
                st ? ` · ${formatStoreLabel(st)}` : ''
              }${tags.length > 0 ? ` · ${tags.join(' · ')}` : ''}`,
            };
          });

          return (
            <div
              key={storeId}
              className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-2.5 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <UserCheck className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400 shrink-0" />
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {store ? formatStoreLabel(store) : storeId}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                      isOverridden
                        ? 'bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {isOverridden
                      ? 'Override Manual'
                      : effectiveNip
                        ? 'Rekomendasi Otomatis'
                        : 'Perlu Pilih Manual'}
                  </span>
                  {isOverridden && resolution.recommendedNip && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = { ...valueByStore };
                        delete next[storeId];
                        onChange(next);
                      }}
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 hover:text-orange-600 dark:text-slate-400 dark:hover:text-orange-400 cursor-pointer"
                      title="Kembalikan ke rekomendasi otomatis"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Auto
                    </button>
                  )}
                </div>
              </div>

              <SearchableSelect
                value={effectiveNip}
                onChange={(nip) => {
                  const next = { ...valueByStore };
                  if (nip) next[storeId] = nip;
                  else delete next[storeId];
                  onChange(next);
                }}
                searchable
                placeholder="-- Pilih Pengisi Presensi --"
                searchPlaceholder="Cari nama, NIP, jabatan, Magang/PLT..."
                ariaLabel={`Pengisi presensi ${store ? formatStoreLabel(store) : storeId}`}
                options={options}
              />

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                {selectedCand?.isRefresh && (
                  <span className="font-medium text-amber-700 dark:text-amber-400">
                    Dipilih manual · Berstatus Refresh
                  </span>
                )}
                {selectedCand?.parallelLabel && (
                  <span className="font-medium text-orange-700 dark:text-orange-400">
                    Peran aktif: {selectedCand.parallelLabel}
                  </span>
                )}
                {resolution.skippedRefreshNames.length > 0 && (
                  <span>
                    Melewati Refresh: {resolution.skippedRefreshNames.slice(0, 2).join(', ')}
                    {resolution.skippedRefreshNames.length > 2
                      ? ` +${resolution.skippedRefreshNames.length - 2}`
                      : ''}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

interface PresenceTasksSectionProps {
  db: AppDatabaseState;
  tasks: PresenceTaskCardData[];
  onOpenPresence: (task: PresenceTaskCardData) => void;
}

export const PresenceTasksSection: React.FC<PresenceTasksSectionProps> = ({
  db,
  tasks,
  onOpenPresence,
}) => {
  if (tasks.length === 0) return null;

  return (
    <div className="space-y-3 rounded-2xl border border-orange-200 dark:border-orange-900/70 bg-orange-50/35 dark:bg-orange-950/15 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400">
            <CalendarClock className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Nilai Presensi (PIC Lokasi)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Jadwal di mana Anda ditunjuk secara khusus sebagai pengisi nilai presensi. Nilai dapat diubah selama periode jadwal masih aktif.
            </p>
          </div>
        </div>
        <span className="text-[11px] font-semibold text-orange-700 dark:text-orange-300 bg-white dark:bg-slate-900 border border-orange-200 dark:border-orange-800/70 rounded-full px-2.5 py-1">
          {tasks.length} Jadwal
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {tasks.map((task) => {
          const asm = db.assessments.find((a) => a.id === task.schedule.assessment_id);
          const storeLabels = task.storeIds
            .map((id) => {
              const st = db.stores.find((s) => s.id === id);
              return st ? formatStoreLabel(st) : id;
            })
            .join(', ');
          const allFilled = task.totalCount > 0 && task.filledCount >= task.totalCount;
          const pct =
            task.totalCount > 0
              ? Math.min(100, Math.round((task.filledCount / task.totalCount) * 100))
              : 0;

          return (
            <div
              key={task.schedule.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-orange-600 dark:text-orange-400">
                      Presensi · {task.schedule.period_label}
                      {task.schedule.stage_label ? ` · ${task.schedule.stage_label}` : ''}
                    </p>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {asm?.name || 'Jadwal Penilaian'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {storeLabels} · Batas {task.schedule.end_date}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      !task.isPeriodActive
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        : allFilled
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                          : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {!task.isPeriodActive ? (
                      <>
                        <Lock className="h-3 w-3" />
                        Terkunci
                      </>
                    ) : allFilled ? (
                      <>
                        <CheckCircle2 className="h-3 w-3" />
                        Lengkap
                      </>
                    ) : (
                      'Aktif'
                    )}
                  </span>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                    <span>Progres pengisian</span>
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                      {task.filledCount} / {task.totalCount} karyawan
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        allFilled ? 'bg-emerald-500' : 'bg-orange-500'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onOpenPresence(task)}
                className={`inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  !task.isPeriodActive
                    ? 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    : 'bg-orange-600 text-white hover:bg-orange-700'
                }`}
              >
                <UserCheck className="h-3.5 w-3.5" />
                {!task.isPeriodActive
                  ? 'Lihat Nilai Presensi'
                  : allFilled
                    ? 'Tinjau / Ubah Presensi'
                    : 'Isi Nilai Presensi'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

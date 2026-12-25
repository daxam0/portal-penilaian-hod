import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowLeft, Copy, Filter, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { AppDatabaseState, Store } from '../types';
import type { StandaloneScoreRow } from '../utils/scoringEngine';
import {
  EMPTY_RELATIONAL_FILTER,
  RelationalFilterFields,
  applyRelationalFilterChange,
  computeRelationalFilterOptions,
  countActiveRelationalFilter,
  formatSlotAssessmentPeriodSubtitle,
  formatSlotAutoLabel,
  formatSlotEmployeeLabel,
  hasActiveRelationalFilter,
  matchesRelationalFilter,
  type RelationalAssessmentFilter,
} from './DashboardFilterControls';

export interface CompareSlot {
  id: string;
  filter: RelationalAssessmentFilter;
}

export function createDefaultCompareSlots(): CompareSlot[] {
  return [
    { id: 'slot-1', filter: { ...EMPTY_RELATIONAL_FILTER } },
    { id: 'slot-2', filter: { ...EMPTY_RELATIONAL_FILTER } },
  ];
}

const SLOT_LETTERS = ['A', 'B', 'C', 'D', 'E'];

interface SlotFilterPopoverProps {
  slotIndex: number;
  letter: string;
  color: string;
  filter: RelationalAssessmentFilter;
  primaryLabel: string;
  subtitleLabel: string;
  activeCount: number;
  db: AppDatabaseState;
  scopedStores: Store[];
  rows: StandaloneScoreRow[];
  canDuplicate: boolean;
  canRemove: boolean;
  onApply: (nextFilter: RelationalAssessmentFilter) => void;
  onReset: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
}

const SlimCompareSlotCard: React.FC<SlotFilterPopoverProps> = ({
  slotIndex,
  letter,
  color,
  filter,
  primaryLabel,
  subtitleLabel,
  activeCount,
  db,
  scopedStores,
  rows,
  canDuplicate,
  canRemove,
  onApply,
  onReset,
  onDuplicate,
  onRemove,
}) => {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [draftFilter, setDraftFilter] = useState<RelationalAssessmentFilter>(filter);
  const [popoverCoords, setPopoverCoords] = useState<{
    isMobile: boolean;
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  }>({ isMobile: false, top: 0, left: 12, width: 320, maxHeight: 420 });

  const filterBtnRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const draftOptions = useMemo(
    () => computeRelationalFilterOptions(draftFilter, db, scopedStores, rows),
    [draftFilter, db, scopedStores, rows]
  );

  const updatePopoverPosition = () => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;

    if (vw < 640) {
      const width = Math.min(340, vw - margin * 2);
      const maxHeight = Math.max(260, Math.min(400, Math.round(vh * 0.56)));
      setPopoverCoords({
        isMobile: true,
        top: 0,
        left: Math.round((vw - width) / 2),
        width,
        maxHeight,
      });
      return;
    }

    if (!filterBtnRef.current) return;
    const rect = filterBtnRef.current.getBoundingClientRect();
    const width = Math.min(360, vw - margin * 2);
    const left = Math.max(margin, Math.min(rect.right - width, vw - width - margin));
    const spaceBelow = vh - rect.bottom - 16;
    const spaceAbove = rect.top - 16;

    if (spaceBelow >= 260 || spaceBelow >= spaceAbove) {
      setPopoverCoords({
        isMobile: false,
        top: rect.bottom + 8,
        left,
        width,
        maxHeight: Math.max(220, Math.min(440, spaceBelow)),
      });
    } else {
      const height = Math.max(220, Math.min(440, spaceAbove));
      setPopoverCoords({
        isMobile: false,
        top: Math.max(margin, rect.top - height - 8),
        left,
        width,
        maxHeight: height,
      });
    }
  };

  useEffect(() => {
    if (!popoverOpen) return;
    setDraftFilter({ ...filter });
    updatePopoverPosition();

    const handleReposition = () => updatePopoverPosition();
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (
        filterBtnRef.current?.contains(target) ||
        popoverRef.current?.contains(target) ||
        target.closest('[data-custom-select-portal]')
      ) {
        return;
      }
      setPopoverOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (document.querySelector('[data-custom-select-portal]')) return;
        setPopoverOpen(false);
      }
    };

    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [popoverOpen, filter]);

  const handleReset = () => {
    const empty = { ...EMPTY_RELATIONAL_FILTER };
    setDraftFilter(empty);
    onReset();
  };

  const handleApply = () => {
    onApply(draftFilter);
    setPopoverOpen(false);
  };

  const isPlaceholder = activeCount === 0;

  return (
    <div
      className={`flex items-center justify-between gap-2 rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 transition-colors ${
        popoverOpen
          ? 'border-[#f09e0f] ring-1 ring-[#f09e0f]/20'
          : activeCount > 0
            ? 'border-slate-200 dark:border-slate-700'
            : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/30'
      }`}
    >
      <button
        type="button"
        onClick={() => setPopoverOpen((o) => !o)}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
        title={primaryLabel}
      >
        <span
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold text-white"
          style={{ backgroundColor: color }}
        >
          {letter}
        </span>
        <div className="min-w-0 flex-1">
          <p
            className={`truncate text-xs font-semibold ${
              isPlaceholder
                ? 'text-slate-400 dark:text-slate-500'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {primaryLabel}
          </p>
          {subtitleLabel && (
            <p className="truncate text-[10.5px] text-slate-500 dark:text-slate-400">
              {subtitleLabel}
            </p>
          )}
        </div>
      </button>

      <div className="flex shrink-0 items-center gap-1">
        <button
          ref={filterBtnRef}
          type="button"
          onClick={() => setPopoverOpen((o) => !o)}
          aria-label={`Filter Slot ${slotIndex + 1}`}
          aria-expanded={popoverOpen}
          title="Filter"
          className={`relative inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
            popoverOpen || activeCount > 0
              ? 'border-[#fde5a0] dark:border-orange-800 bg-[#fffbeb] dark:bg-orange-950/50 text-[#ad540d] dark:text-orange-400'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <Filter className="h-3.5 w-3.5 fill-current" />
          {activeCount > 0 && (
            <span className="absolute -right-1 -top-1 inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-full border border-[#fde5a0] bg-[#fffbeb] px-1 text-[9.5px] font-semibold tabular-nums text-[#ad540d] dark:border-orange-800 dark:bg-orange-950 dark:text-orange-300">
              {activeCount}
            </span>
          )}
        </button>

        {canDuplicate && (
          <button
            type="button"
            onClick={onDuplicate}
            title="Duplikasi slot"
            aria-label={`Duplikasi Slot ${letter}`}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
        )}

        {canRemove && (
          <button
            type="button"
            onClick={onRemove}
            title="Hapus slot"
            aria-label={`Hapus Slot ${letter}`}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {popoverOpen &&
        createPortal(
          <>
            {popoverCoords.isMobile && (
              <div
                aria-hidden="true"
                onClick={() => setPopoverOpen(false)}
                className="fixed inset-0 z-[64] bg-slate-900/35 dark:bg-black/55 backdrop-blur-[1px]"
              />
            )}
            <div
              ref={popoverRef}
              style={
                popoverCoords.isMobile
                  ? {
                      position: 'fixed',
                      top: '50%',
                      left: '50%',
                      transform: 'translate(-50%, -50%)',
                      width: `${popoverCoords.width}px`,
                      maxHeight: `${popoverCoords.maxHeight}px`,
                    }
                  : {
                      position: 'fixed',
                      top: `${popoverCoords.top}px`,
                      left: `${popoverCoords.left}px`,
                      width: `${popoverCoords.width}px`,
                      maxHeight: `${popoverCoords.maxHeight}px`,
                    }
              }
              className="z-[65] flex max-w-[calc(100vw-24px)] flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-2xl"
              role="dialog"
              aria-label={`Filter Slot ${letter}`}
            >
              <div className="flex shrink-0 items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[10px] font-bold text-white"
                    style={{ backgroundColor: color }}
                  >
                    {letter}
                  </span>
                  <span className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                    Filter
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleReset}
                  className="shrink-0 text-xs font-semibold text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 cursor-pointer"
                >
                  Atur ulang filter
                </button>
              </div>

              <div className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1">
                <RelationalFilterFields
                  filter={draftFilter}
                  options={draftOptions}
                  onPatch={(patch) =>
                    setDraftFilter((prev) =>
                      applyRelationalFilterChange(
                        prev,
                        patch,
                        db,
                        scopedStores,
                        rows
                      )
                    )
                  }
                  layout="slot"
                />
              </div>

              <div className="mt-3 flex shrink-0 items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setPopoverOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={handleApply}
                  className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer transition-colors"
                >
                  Terapkan filter
                </button>
              </div>
            </div>
          </>,
          document.body
        )}
    </div>
  );
};

interface ModeComparePanelProps {
  onBack: () => void;
  slots: CompareSlot[];
  setSlots: React.Dispatch<React.SetStateAction<CompareSlot[]>>;
  db: AppDatabaseState;
  scopedStores: Store[];
  rows: StandaloneScoreRow[];
  isDark: boolean;
  chartGridStroke: string;
  chartTickFill: string;
  chartTooltipStyle: React.CSSProperties;
  chartSecondarySlate: string;
}

export const ModeComparePanel: React.FC<ModeComparePanelProps> = ({
  onBack,
  slots,
  setSlots,
  db,
  scopedStores,
  rows,
  isDark,
  chartGridStroke,
  chartTickFill,
  chartTooltipStyle,
  chartSecondarySlate,
}) => {
  const slotColors = useMemo(
    () => ['#F09E0F', chartSecondarySlate, '#16A34A', '#2563EB', '#D97706'],
    [chartSecondarySlate]
  );

  const hasAnyActiveFilter = useMemo(
    () => slots.some((slot) => hasActiveRelationalFilter(slot.filter)),
    [slots]
  );

  const setSlotFilter = (slotId: string, nextFilter: RelationalAssessmentFilter) => {
    setSlots((prev) =>
      prev.map((slot) => (slot.id === slotId ? { ...slot, filter: nextFilter } : slot))
    );
  };

  const resetSlot = (slotId: string) => {
    setSlots((prev) =>
      prev.map((slot) =>
        slot.id === slotId ? { ...slot, filter: { ...EMPTY_RELATIONAL_FILTER } } : slot
      )
    );
  };

  const resetAllSlots = () => {
    setSlots(createDefaultCompareSlots());
  };

  const addSlot = (copyFrom?: RelationalAssessmentFilter) => {
    setSlots((prev) => {
      if (prev.length >= 5) return prev;
      return [
        ...prev,
        {
          id: `slot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          filter: copyFrom ? { ...copyFrom } : { ...EMPTY_RELATIONAL_FILTER },
        },
      ];
    });
  };

  const removeSlot = (slotId: string) => {
    setSlots((prev) => (prev.length > 2 ? prev.filter((s) => s.id !== slotId) : prev));
  };

  const evaluatedSlots = useMemo(() => {
    return slots.map((slot, idx) => {
      const letter = SLOT_LETTERS[idx] || String(idx + 1);
      const color = slotColors[idx % slotColors.length];
      const activeCount = countActiveRelationalFilter(slot.filter);
      const isActive = hasActiveRelationalFilter(slot.filter);
      const matchedRows = rows.filter((r) =>
        matchesRelationalFilter(r, slot.filter, db)
      );
      const count = matchedRows.length;
      const avgScore =
        count > 0
          ? Number(
              (
                matchedRows.reduce((sum, r) => sum + r.finalScore, 0) / count
              ).toFixed(1)
            )
          : 0;
      const passRate =
        count > 0
          ? Math.round(
              (matchedRows.filter((r) => r.isPassing).length / count) * 100
            )
          : 0;

      const hasEmployee = slot.filter.employeeNip !== 'ALL';
      const primaryLabel = hasEmployee
        ? formatSlotEmployeeLabel(slot.filter.employeeNip, db)
        : isActive
          ? formatSlotAutoLabel(slot.filter, db)
          : `Nama ${idx + 1}`;
      const subtitleLabel = hasEmployee
        ? formatSlotAssessmentPeriodSubtitle(slot.filter, db)
        : '';

      const shortLabel = isActive
        ? formatSlotAutoLabel(slot.filter, db)
        : `Nama ${idx + 1}`;
      const displayKey = `${letter}: ${shortLabel}`;

      return {
        slot,
        index: idx,
        letter,
        color,
        activeCount,
        matchedRows,
        count,
        avgScore,
        passRate,
        primaryLabel,
        subtitleLabel,
        displayKey,
      };
    });
  }, [slots, slotColors, db, rows]);

  // Automatic Chart Mode:
  // Radar when ALL slots target individual employees AND have >= 3 category/item axes.
  // Otherwise Grouped Bar Chart (Rata-rata Skor & % Kelulusan per slot).
  const chartConfig = useMemo(() => {
    const allIndividual =
      evaluatedSlots.length >= 2 &&
      evaluatedSlots.every((s) => s.slot.filter.employeeNip !== 'ALL');

    if (allIndividual) {
      const uniqueGroupIds = Array.from(
        new Set(evaluatedSlots.map((s) => s.slot.filter.assessmentGroupId))
      );
      const allNoSpecificAssessment = evaluatedSlots.every(
        (s) => s.slot.filter.assessmentId === 'ALL'
      );

      if (
        allNoSpecificAssessment &&
        uniqueGroupIds.length === 1 &&
        uniqueGroupIds[0] !== 'ALL'
      ) {
        const groupId = uniqueGroupIds[0];
        const items = db.assessments.filter(
          (a) => a.assessment_group_id === groupId
        );
        if (items.length >= 3) {
          const data = items.map((asm) => {
            const point: Record<string, string | number> = { kategori: asm.name };
            for (const ev of evaluatedSlots) {
              const subset = ev.matchedRows.filter(
                (r) => r.assessmentId === asm.id
              );
              point[ev.displayKey] =
                subset.length > 0
                  ? Number(
                      (
                        subset.reduce((sum, r) => sum + r.finalScore, 0) /
                        subset.length
                      ).toFixed(1)
                    )
                  : 0;
            }
            return point;
          });
          return {
            type: 'radar' as const,
            subtitle: 'Grafik Radar otomatis per item Penilaian dalam kelompok terpilih.',
            data,
          };
        }
      }

      if (allNoSpecificAssessment && db.assessment_groups.length >= 3) {
        const data = db.assessment_groups.map((ag) => {
          const point: Record<string, string | number> = { kategori: ag.name };
          for (const ev of evaluatedSlots) {
            const subset = ev.matchedRows.filter(
              (r) => r.assessmentGroupId === ag.id
            );
            point[ev.displayKey] =
              subset.length > 0
                ? Number(
                    (
                      subset.reduce((sum, r) => sum + r.finalScore, 0) /
                      subset.length
                    ).toFixed(1)
                  )
                : 0;
          }
          return point;
        });
        return {
          type: 'radar' as const,
          subtitle: 'Grafik Radar otomatis per Kelompok Penilaian antar individu.',
          data,
        };
      }
    }

    const barData = evaluatedSlots.map((ev) => ({
      slotLabel: ev.displayKey,
      rataSkor: ev.avgScore,
      kelulusanPct: ev.passRate,
    }));

    return {
      type: 'bar' as const,
      subtitle: 'Grafik Batang otomatis membandingkan Rata-rata Skor & % Kelulusan tiap slot.',
      data: barData,
    };
  }, [evaluatedSlots, db.assessment_groups, db.assessments]);

  const hasAnyData = evaluatedSlots.some((ev) => ev.count > 0);

  return (
    <div className="no-print space-y-5 sm:space-y-6">
      {/* Full-Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2.5">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
            <span>Kembali ke Dashboard</span>
          </button>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl text-balance">
              Mode Compare Head-to-Head
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-3xl">
              Klik ikon Filter pada tiap slot untuk memilih karyawan, lokasi, divisi, penilaian, atau periode.
            </p>
          </div>
        </div>

        {hasAnyActiveFilter && (
          <div className="flex shrink-0 items-center sm:pt-11">
            <button
              type="button"
              onClick={resetAllSlots}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <span>Reset Semua Slot</span>
            </button>
          </div>
        )}
      </div>

      {/* Full-Width Responsive Slot Cards */}
      <div className="space-y-3">
        <div
          className={`grid grid-cols-1 gap-3 md:grid-cols-2 ${
            slots.length >= 4 ? 'xl:grid-cols-3' : ''
          }`}
        >
          {evaluatedSlots.map((ev) => (
            <SlimCompareSlotCard
              key={ev.slot.id}
              slotIndex={ev.index}
              letter={ev.letter}
              color={ev.color}
              filter={ev.slot.filter}
              primaryLabel={ev.primaryLabel}
              subtitleLabel={ev.subtitleLabel}
              activeCount={ev.activeCount}
              db={db}
              scopedStores={scopedStores}
              rows={rows}
              canDuplicate={slots.length < 5}
              canRemove={slots.length > 2}
              onApply={(next) => setSlotFilter(ev.slot.id, next)}
              onReset={() => resetSlot(ev.slot.id)}
              onDuplicate={() => addSlot(ev.slot.filter)}
              onRemove={() => removeSlot(ev.slot.id)}
            />
          ))}
        </div>

        {slots.length < 5 && (
          <div className="flex justify-start">
            <button
              type="button"
              onClick={() => addSlot()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-dashed border-orange-300 dark:border-orange-800 bg-orange-50/60 dark:bg-orange-950/30 px-3.5 text-xs font-semibold text-[#ad540d] dark:text-orange-300 hover:bg-orange-100/70 dark:hover:bg-orange-950/50 cursor-pointer transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Slot ({slots.length}/5)
            </button>
          </div>
        )}
      </div>

      {/* Spacious Auto-Selected Chart */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {chartConfig.type === 'radar'
              ? 'Visualisasi Radar Perbandingan'
              : 'Visualisasi Batang Perbandingan'}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {chartConfig.subtitle}
          </p>
        </div>

        {!hasAnyData ? (
          <div className="flex h-64 sm:h-80 items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada data penilaian yang cocok dengan kombinasi filter pada slot pembanding.
          </div>
        ) : chartConfig.type === 'radar' ? (
          <div className="h-72 sm:h-96 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={chartConfig.data}>
                <PolarGrid stroke={chartGridStroke} />
                <PolarAngleAxis
                  dataKey="kategori"
                  tick={{ fontSize: 11, fill: chartTickFill }}
                />
                <PolarRadiusAxis
                  angle={30}
                  domain={[0, 100]}
                  tick={{ fontSize: 10, fill: chartTickFill }}
                />
                {evaluatedSlots.map((ev) => (
                  <Radar
                    key={ev.slot.id}
                    name={ev.displayKey}
                    dataKey={ev.displayKey}
                    stroke={ev.color}
                    fill={ev.color}
                    fillOpacity={0.18}
                  />
                ))}
                <Legend wrapperStyle={{ fontSize: '12px', color: chartTickFill }} />
                <Tooltip
                  contentStyle={chartTooltipStyle}
                  itemStyle={isDark ? { color: '#E2E8F0' } : undefined}
                />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <div
              className="h-72 sm:h-[360px]"
              style={{ minWidth: Math.max(460, evaluatedSlots.length * 140) }}
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartConfig.data}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartGridStroke} />
                  <XAxis
                    dataKey="slotLabel"
                    tick={{ fontSize: 11, fill: chartTickFill }}
                    stroke={chartGridStroke}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fontSize: 11, fill: chartTickFill }}
                    stroke={chartGridStroke}
                  />
                  <Tooltip
                    contentStyle={chartTooltipStyle}
                    itemStyle={isDark ? { color: '#E2E8F0' } : undefined}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', color: chartTickFill }} />
                  <Bar
                    dataKey="rataSkor"
                    name="Rata-rata Skor"
                    fill="#F09E0F"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="kelulusanPct"
                    name="% Kelulusan"
                    fill={chartSecondarySlate}
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>

      {/* Summary Metric Cards per Slot */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {evaluatedSlots.map((ev) => (
          <div
            key={`summary-${ev.slot.id}`}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3.5 space-y-2.5"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10.5px] font-bold text-white"
                style={{ backgroundColor: ev.color }}
              >
                {ev.letter}
              </span>
              <p
                className={`truncate text-xs font-semibold ${
                  ev.activeCount === 0
                    ? 'text-slate-400 dark:text-slate-500'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
                title={ev.primaryLabel}
              >
                {ev.primaryLabel}
              </p>
            </div>
            {ev.count === 0 ? (
              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                Belum ada data penilaian pada filter ini.
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-2 pt-0.5 tabular-nums">
                <div>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                    Rata-rata
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {ev.avgScore}
                  </p>
                </div>
                <div>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                    Lulus
                  </p>
                  <p className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                    {ev.passRate}%
                  </p>
                </div>
                <div>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                    Penilaian
                  </p>
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                    {ev.count}
                  </p>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

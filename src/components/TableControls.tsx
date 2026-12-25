import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Filter, Search, X } from 'lucide-react';
import { SearchableMultiSelect, SearchableSelect } from './SearchableSelect';

export const MULTI_FILTER_DELIM = '||';

export function parseMultiFilter(raw?: string): string[] {
  if (!raw || raw === 'ALL') return [];
  return raw
    .split(MULTI_FILTER_DELIM)
    .map((v) => v.trim())
    .filter((v) => Boolean(v) && v !== 'ALL');
}

export function encodeMultiFilter(values: string[]): string {
  const unique = Array.from(
    new Set(values.map((v) => v.trim()).filter((v) => Boolean(v) && v !== 'ALL'))
  );
  return unique.join(MULTI_FILTER_DELIM);
}

export function matchesMultiFilter(
  rawFilter: string | undefined,
  candidateValue: string | undefined | null
): boolean {
  const selected = parseMultiFilter(rawFilter);
  if (selected.length === 0) return true;
  return selected.includes(candidateValue || '');
}

export interface TableFilterOption {
  value: string;
  label: string;
}

export interface TableFilterField {
  key: string;
  label: string;
  options: TableFilterOption[];
  allLabel?: string;
  searchable?: boolean;
  /** Enable multi-select checkboxes inside the popover dropdown. Defaults to true when options > 2 (unless explicitly set). */
  multi?: boolean;
  /** Optional dynamic relational options computed from current draft filter selections. */
  getOptions?: (draftFilters: Record<string, string>) => TableFilterOption[];
  /** Optional parent field keys; changing any parent prunes invalid child selections. */
  dependsOn?: string[];
}

export interface UseTableStateOptions<T> {
  initialPageSize?: number;
  filterFn: (item: T, searchLower: string, appliedFilters: Record<string, string>) => boolean;
}

export function useTableState<T>(items: T[], options: UseTableStateOptions<T>) {
  const { initialPageSize = 10, filterFn } = options;
  const [search, setSearch] = useState('');
  const [appliedFilters, setAppliedFilters] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);

  const searchLower = search.trim().toLowerCase();

  const filteredItems = useMemo(() => {
    return items.filter((item) => filterFn(item, searchLower, appliedFilters));
  }, [items, filterFn, searchLower, appliedFilters]);

  const totalItems = filteredItems.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
  }, [searchLower, appliedFilters, pageSize]);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const paginatedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, safePage, pageSize]);

  const activeFilterCount = useMemo(
    () =>
      Object.values(appliedFilters).filter((val) => val && val !== 'ALL').length,
    [appliedFilters]
  );

  const resetAll = () => {
    setSearch('');
    setAppliedFilters({});
    setPage(1);
  };

  return {
    search,
    setSearch,
    appliedFilters,
    setAppliedFilters,
    page: safePage,
    setPage,
    pageSize,
    setPageSize,
    filteredItems,
    paginatedItems,
    totalItems,
    totalPages,
    activeFilterCount,
    resetFilters: () => setAppliedFilters({}),
    resetAll,
  };
}

export interface TableToolbarProps {
  search: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  filterFields?: TableFilterField[];
  appliedFilters?: Record<string, string>;
  onApplyFilters?: (next: Record<string, string>) => void;
  onResetFilters?: () => void;
  leftContent?: React.ReactNode;
  mobileLeftAction?: React.ReactNode;
}

export const TableToolbar: React.FC<TableToolbarProps> = ({
  search,
  onSearchChange,
  searchPlaceholder = 'Cari',
  filterFields = [],
  appliedFilters = {},
  onApplyFilters,
  onResetFilters,
  leftContent,
  mobileLeftAction,
}) => {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState<Record<string, string>>(appliedFilters);
  const [popoverCoords, setPopoverCoords] = useState<{
    isMobile: boolean;
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  }>({
    isMobile: false,
    top: 0,
    left: 12,
    width: 320,
    maxHeight: 380,
  });

  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const hasFilters = filterFields.length > 0;
  const activeFilterEntries = useMemo(
    () =>
      filterFields.reduce<{ key: string; label: string; valueLabel: string }[]>(
        (acc, field) => {
          const vals = parseMultiFilter(appliedFilters[field.key]);
          if (vals.length > 0) {
            const resolvedOptions = field.getOptions
              ? field.getOptions(appliedFilters)
              : field.options;
            const optionLabelMap = new Map(
              [...field.options, ...resolvedOptions].map((o) => [o.value, o.label])
            );
            const labels = vals.map((v) => optionLabelMap.get(v) || v);
            const valueLabel =
              labels.length <= 2
                ? labels.join(', ')
                : `${labels.slice(0, 2).join(', ')} +${labels.length - 2}`;
            acc.push({
              key: field.key,
              label: field.label,
              valueLabel,
            });
          }
          return acc;
        },
        []
      ),
    [filterFields, appliedFilters]
  );
  const activeFilterCount = activeFilterEntries.length;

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

    if (!buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    const width = Math.min(320, vw - margin * 2);
    const left = Math.max(margin, Math.min(rect.right - width, vw - width - margin));
    const maxCap = Math.max(260, Math.min(Math.round(vh * 0.56), 420));
    const estHeight = Math.min(maxCap, 128 + filterFields.length * 64);
    const preferredTop = rect.bottom + 8;
    const spaceBelow = vh - preferredTop - margin;
    const top =
      spaceBelow >= Math.min(estHeight, 260)
        ? preferredTop
        : Math.max(margin, Math.min(rect.top - estHeight - 8, vh - estHeight - margin));
    const maxHeight = Math.max(220, Math.min(maxCap, vh - top - margin));
    setPopoverCoords({
      isMobile: false,
      top,
      left,
      width,
      maxHeight,
    });
  };

  useEffect(() => {
    if (!popoverOpen) return;
    setDraftFilters(appliedFilters);
    updatePopoverPosition();

    const handleReposition = () => updatePopoverPosition();
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (
        buttonRef.current?.contains(target) ||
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
  }, [popoverOpen, appliedFilters]);

  const handleReset = () => {
    setDraftFilters({});
    onResetFilters?.();
    onApplyFilters?.({});
  };

  const handleRemoveSingleFilter = (key: string) => {
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(appliedFilters)) {
      if (k !== key && v && v !== 'ALL') {
        next[k] = v;
      }
    }
    onApplyFilters?.(next);
  };

  const updateDraftField = (key: string, nextRawValue: string) => {
    setDraftFilters((prev) => {
      const next: Record<string, string> = { ...prev };
      if (!nextRawValue || nextRawValue === 'ALL') {
        delete next[key];
      } else {
        next[key] = nextRawValue;
      }

      // Iteratively prune any dependent child selections no longer allowed by relational options
      let changed = true;
      let guard = 0;
      while (changed && guard < filterFields.length + 2) {
        changed = false;
        guard += 1;
        for (const f of filterFields) {
          if (!f.getOptions) continue;
          const currentVals = parseMultiFilter(next[f.key]);
          if (currentVals.length === 0) continue;
          const allowed = new Set(f.getOptions(next).map((o) => o.value));
          const kept = currentVals.filter((v) => allowed.has(v));
          if (kept.length !== currentVals.length) {
            if (kept.length === 0) {
              delete next[f.key];
            } else {
              next[f.key] = encodeMultiFilter(kept);
            }
            changed = true;
          }
        }
      }
      return next;
    });
  };

  const handleApply = () => {
    const cleaned: Record<string, string> = {};
    for (const [k, v] of Object.entries(draftFilters)) {
      const parsed = parseMultiFilter(v);
      if (parsed.length > 0) {
        cleaned[k] = encodeMultiFilter(parsed);
      }
    }
    onApplyFilters?.(cleaned);
    setPopoverOpen(false);
  };

  return (
    <div className="@container border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
      <div
        className={`flex items-center justify-between gap-2.5 px-4 sm:px-5 py-3 ${
          mobileLeftAction ? 'flex-nowrap' : 'flex-wrap'
        }`}
      >
        {leftContent && (
          <div
            className={`${
              mobileLeftAction
                ? 'hidden @[800px]:flex shrink-0'
                : 'flex flex-wrap'
            } min-w-0 items-center gap-2.5`}
          >
            {leftContent}
          </div>
        )}

        {mobileLeftAction && (
          <div className="flex @[800px]:hidden shrink-0 items-center">
            {mobileLeftAction}
          </div>
        )}

        <div
          className={`flex items-center justify-end gap-2 sm:gap-2.5 ${
            mobileLeftAction
              ? 'min-w-0 flex-1 @[800px]:flex-initial @[800px]:ml-auto'
              : 'w-full sm:w-auto sm:ml-auto shrink-0'
          }`}
        >
          <div
            className={`relative min-w-0 ${
              mobileLeftAction
                ? 'flex-1 sm:flex-initial sm:w-64'
                : 'flex-1 sm:flex-initial sm:w-60 lg:w-64'
            }`}
          >
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-9 pr-8 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Hapus pencarian"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {hasFilters && (
            <button
              ref={buttonRef}
              type="button"
              onClick={() => setPopoverOpen((o) => !o)}
              aria-label="Filter data tabel"
              aria-expanded={popoverOpen}
              className={`relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                popoverOpen || activeFilterCount > 0
                  ? 'border-orange-200/80 dark:border-orange-800 bg-orange-50/70 dark:bg-orange-950/50 text-orange-700 dark:text-orange-400'
                  : 'border-transparent sm:border-slate-200 dark:sm:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Filter className="h-4 w-4 fill-current" />
              <span
                className={`absolute -right-1 -top-1 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full border px-1 text-[10px] font-semibold tabular-nums ${
                  activeFilterCount > 0
                    ? 'border-[#fde5a0] bg-[#fffbeb] text-[#ad540d] dark:border-orange-800 dark:bg-orange-950 dark:text-orange-300'
                    : 'border-[#fde5a0]/70 bg-[#fffbeb] text-[#ad540d]/80 dark:border-orange-900/60 dark:bg-orange-950/70 dark:text-orange-300/80'
                }`}
              >
                {activeFilterCount}
              </span>
            </button>
          )}
        </div>
      </div>

      {activeFilterCount > 0 && (
        <div className="flex flex-col gap-2 border-t border-slate-100 dark:border-slate-800 px-4 sm:px-5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                Filter aktif
              </span>
              <button
                type="button"
                onClick={handleReset}
                aria-label="Hapus semua filter aktif"
                title="Hapus semua filter aktif"
                className="sm:hidden inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {activeFilterEntries.map((entry) => (
                <span
                  key={entry.key}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-[#fde5a0] bg-[#fffbeb] px-2.5 py-1 text-[11.5px] font-medium text-[#ad540d] dark:border-orange-900/60 dark:bg-orange-950/50 dark:text-orange-300"
                >
                  <span className="truncate">
                    {entry.label}: {entry.valueLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemoveSingleFilter(entry.key)}
                    aria-label={`Hapus filter ${entry.label}`}
                    className="shrink-0 rounded text-[#ad540d]/70 hover:text-[#ad540d] dark:text-orange-300/70 dark:hover:text-orange-200 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="hidden sm:inline-flex shrink-0 items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer whitespace-nowrap"
          >
            <X className="h-3.5 w-3.5" />
            Atur ulang
          </button>
        </div>
      )}

      {hasFilters &&
        popoverOpen &&
        createPortal(
          <>
            {popoverCoords.isMobile && (
              <div
                aria-hidden="true"
                onClick={() => setPopoverOpen(false)}
                className="fixed inset-0 z-[59] bg-slate-900/35 dark:bg-black/55 backdrop-blur-[1px]"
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
              className="z-[60] flex max-w-[calc(100vw-24px)] flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-2xl"
              role="dialog"
              aria-label="Filter Tabel"
            >
            <div className="flex shrink-0 items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100">Filter</span>
              <button
                type="button"
                onClick={handleReset}
                className="text-xs font-semibold text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 cursor-pointer"
              >
                Atur ulang filter
              </button>
            </div>

            <div className="mt-3 min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1.5">
              {filterFields.map((field) => {
                const resolvedOptions = field.getOptions
                  ? field.getOptions(draftFilters)
                  : field.options;
                const isDynamicField =
                  /lokasi|toko|penempatan|area|divisi|posisi|jabatan|karyawan|penilaian|kelompok|periode|pertanyaan|standar|instrumen|asesmen|modul|pelaku|aksi/i.test(
                    field.label
                  );
                const useMulti =
                  field.multi ?? (resolvedOptions.length > 2 || isDynamicField);
                const searchable =
                  field.searchable ?? (resolvedOptions.length > 10 || isDynamicField);
                const selectedVals = parseMultiFilter(draftFilters[field.key]);

                return (
                  <div key={field.key} className="space-y-1">
                    <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {field.label}
                    </label>
                    {useMulti ? (
                      <SearchableMultiSelect
                        ariaLabel={field.label}
                        values={selectedVals}
                        onChange={(nextVals) =>
                          updateDraftField(field.key, encodeMultiFilter(nextVals))
                        }
                        options={resolvedOptions}
                        allLabel={field.allLabel || 'Semua'}
                        placeholder={field.allLabel || 'Semua'}
                        searchPlaceholder={`Cari ${field.label.toLowerCase()}...`}
                        searchable={searchable}
                      />
                    ) : (
                      <SearchableSelect
                        ariaLabel={field.label}
                        value={selectedVals[0] || 'ALL'}
                        onChange={(nextVal) => updateDraftField(field.key, nextVal)}
                        options={[
                          { value: 'ALL', label: field.allLabel || 'Semua' },
                          ...resolvedOptions,
                        ]}
                        placeholder={field.allLabel || 'Semua'}
                        searchPlaceholder={`Cari ${field.label.toLowerCase()}...`}
                        searchable={searchable}
                      />
                    )}
                  </div>
                );
              })}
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

export interface TablePaginationFooterProps {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  pageSizeOptions?: number[];
}

export const TablePaginationFooter: React.FC<TablePaginationFooterProps> = ({
  page,
  pageSize,
  totalItems,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 25, 50, 100],
}) => {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);
  const startItem = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItem = Math.min(safePage * pageSize, totalItems);

  const pageNumbers = useMemo(() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    if (safePage <= 3) {
      return [1, 2, 3, 4, 'ellipsis' as const, totalPages - 1, totalPages];
    }
    if (safePage >= totalPages - 2) {
      return [1, 2, 'ellipsis' as const, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
    }
    return [1, 'ellipsis' as const, safePage - 1, safePage, safePage + 1, 'ellipsis' as const, totalPages];
  }, [safePage, totalPages]);

  return (
    <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 sm:px-5 py-3 text-xs text-slate-600 dark:text-slate-400">
      {/* Mobile Pagination Footer (Foto 3) */}
      <div className="grid grid-cols-3 items-center gap-2 sm:hidden">
        <div className="flex justify-start">
          {totalPages > 1 && safePage > 1 && (
            <button
              type="button"
              onClick={() => onPageChange(Math.max(1, safePage - 1))}
              className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
            >
              Sebelumnya
            </button>
          )}
        </div>

        <div className="flex justify-center">
          <SearchableSelect
            ariaLabel="Jumlah hasil per halaman"
            value={String(pageSize)}
            onChange={(val) => onPageSizeChange(Number(val))}
            options={pageSizeOptions.map((opt) => ({
              value: String(opt),
              label: String(opt),
            }))}
            searchable={false}
            minPopoverWidth={96}
            buttonClassName="!w-auto min-w-[68px] tabular-nums font-medium"
          />
        </div>

        <div className="flex justify-end">
          {totalPages > 1 && safePage < totalPages && (
            <button
              type="button"
              onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
              className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
            >
              Selanjutnya
            </button>
          )}
        </div>
      </div>

      {/* Desktop Pagination Footer (Foto 4) */}
      <div className="hidden sm:flex sm:flex-wrap sm:items-center sm:justify-between lg:grid lg:grid-cols-[1fr_auto_1fr] items-center gap-3 lg:gap-4">
        <p className="tabular-nums text-slate-700 dark:text-slate-300 justify-self-start">
          {totalItems === 0 ? (
            'Menampilkan 0 hasil'
          ) : (
            <>
              Menampilkan <span className="font-medium text-slate-900 dark:text-slate-100">{startItem}</span> sampai{' '}
              <span className="font-medium text-slate-900 dark:text-slate-100">{endItem}</span> dari{' '}
              <span className="font-medium text-slate-900 dark:text-slate-100">{totalItems}</span> hasil
            </>
          )}
        </p>

        <div className="inline-flex h-9 items-stretch rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 justify-self-center">
          <span className="flex items-center border-r border-slate-200 dark:border-slate-700 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap select-none">
            per halaman
          </span>
          <SearchableSelect
            ariaLabel="Jumlah hasil per halaman"
            value={String(pageSize)}
            onChange={(val) => onPageSizeChange(Number(val))}
            options={pageSizeOptions.map((opt) => ({
              value: String(opt),
              label: String(opt),
            }))}
            searchable={false}
            minPopoverWidth={96}
            align="right"
            buttonClassName="!h-full !w-auto min-w-[68px] !rounded-l-none !rounded-r-lg !border-0 !ring-0 !bg-transparent tabular-nums font-medium"
          />
        </div>

        <div className="flex justify-end justify-self-end">
          {totalPages > 1 && (
            <nav
              aria-label="Navigasi halaman tabel"
              className="inline-flex h-9 items-stretch overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 divide-x divide-slate-200 dark:divide-slate-700"
            >
              {safePage > 1 && (
                <button
                  type="button"
                  onClick={() => onPageChange(Math.max(1, safePage - 1))}
                  aria-label="Halaman sebelumnya"
                  className="inline-flex w-9 items-center justify-center text-slate-500 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer transition-colors"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
              )}

              {pageNumbers.map((item, idx) =>
                item === 'ellipsis' ? (
                  <span
                    key={`el-${idx}`}
                    className="inline-flex min-w-[36px] items-center justify-center px-2 text-slate-500 dark:text-slate-400 select-none"
                  >
                    ...
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    onClick={() => onPageChange(item)}
                    aria-current={item === safePage ? 'page' : undefined}
                    className={`inline-flex min-w-[36px] items-center justify-center px-2.5 text-xs tabular-nums cursor-pointer transition-colors ${
                      item === safePage
                        ? 'bg-slate-50 dark:bg-slate-700/70 font-semibold text-[#ad540d] dark:text-orange-400'
                        : 'font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    {item}
                  </button>
                )
              )}

              {safePage < totalPages && (
                <button
                  type="button"
                  onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
                  aria-label="Halaman berikutnya"
                  className="inline-flex w-9 items-center justify-center text-slate-500 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer transition-colors"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              )}
            </nav>
          )}
        </div>
      </div>
    </div>
  );
};

export const EmptyTableRow: React.FC<{
  colSpan: number;
  message?: string;
  onReset?: () => void;
}> = ({
  colSpan,
  message = 'Tidak ada data yang cocok dengan pencarian atau filter.',
  onReset,
}) => (
  <tr>
    <td colSpan={colSpan} className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
      <p>{message}</p>
      {onReset && (
        <button
          type="button"
          onClick={onReset}
          className="mt-2.5 inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-orange-600 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/40 cursor-pointer"
        >
          Atur ulang pencarian &amp; filter
        </button>
      )}
    </td>
  </tr>
);

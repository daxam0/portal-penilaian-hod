import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Filter, Search, X } from 'lucide-react';

export interface TableFilterOption {
  value: string;
  label: string;
}

export interface TableFilterField {
  key: string;
  label: string;
  options: TableFilterOption[];
  allLabel?: string;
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
}) => {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState<Record<string, string>>(appliedFilters);
  const [popoverCoords, setPopoverCoords] = useState<{
    top: number;
    right: number;
    maxHeight: number;
  }>({
    top: 0,
    right: 16,
    maxHeight: 480,
  });

  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const hasFilters = filterFields.length > 0;
  const activeFilterCount = useMemo(
    () =>
      filterFields.reduce((count, field) => {
        const val = appliedFilters[field.key];
        return val && val !== 'ALL' ? count + 1 : count;
      }, 0),
    [filterFields, appliedFilters]
  );

  const updatePopoverPosition = () => {
    if (!buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    const rightOffset = Math.max(12, window.innerWidth - rect.right);
    const estHeight = Math.min(window.innerHeight - 24, 128 + filterFields.length * 64);
    const preferredTop = rect.bottom + 8;
    const top =
      preferredTop + estHeight <= window.innerHeight - 12
        ? preferredTop
        : Math.max(12, window.innerHeight - estHeight - 12);
    const maxHeight = Math.max(220, window.innerHeight - top - 12);
    setPopoverCoords({
      top,
      right: rightOffset,
      maxHeight,
    });
  };

  useEffect(() => {
    if (!popoverOpen) return;
    setDraftFilters(appliedFilters);
    updatePopoverPosition();

    const handleReposition = () => updatePopoverPosition();
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        buttonRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setPopoverOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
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

  const handleApply = () => {
    const cleaned: Record<string, string> = {};
    for (const [k, v] of Object.entries(draftFilters)) {
      if (v && v !== 'ALL') {
        cleaned[k] = v;
      }
    }
    onApplyFilters?.(cleaned);
    setPopoverOpen(false);
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
      <div className="min-w-0 flex-1 flex flex-wrap items-center gap-2.5">
        {leftContent}
        {activeFilterCount > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            {leftContent && (
              <span className="text-slate-300" aria-hidden="true">
                |
              </span>
            )}
            <span>
              Filter aktif:{' '}
              <strong className="font-semibold text-slate-900 tabular-nums">
                {activeFilterCount}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={handleReset}
              className="font-semibold text-red-600 hover:text-red-700 cursor-pointer"
            >
              Atur ulang
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
        <div className="relative flex-1 sm:flex-initial sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Hapus pencarian"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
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
                ? 'border-orange-300 bg-orange-50 text-orange-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Filter className="h-4 w-4 fill-current" />
            <span
              className={`absolute -right-1.5 -top-1.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums shadow-xs ${
                activeFilterCount > 0
                  ? 'bg-orange-600 text-white'
                  : 'bg-orange-100 text-orange-700 border border-orange-200'
              }`}
            >
              {activeFilterCount}
            </span>
          </button>
        )}
      </div>

      {hasFilters &&
        popoverOpen &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: 'fixed',
              top: `${popoverCoords.top}px`,
              right: `${popoverCoords.right}px`,
              maxHeight: `${popoverCoords.maxHeight}px`,
            }}
            className="z-50 flex w-72 sm:w-80 max-w-[calc(100vw-24px)] flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-xl"
            role="dialog"
            aria-label="Filter Tabel"
          >
            <div className="flex shrink-0 items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <span className="text-sm font-bold text-slate-900">Filter</span>
              <button
                type="button"
                onClick={handleReset}
                className="text-xs font-semibold text-red-600 hover:text-red-700 cursor-pointer"
              >
                Atur ulang filter
              </button>
            </div>

            <div className="mt-3 min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-0.5">
              {filterFields.map((field) => (
                <div key={field.key} className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-800">
                    {field.label}
                  </label>
                  <select
                    value={draftFilters[field.key] || 'ALL'}
                    onChange={(e) =>
                      setDraftFilters((prev) => ({
                        ...prev,
                        [field.key]: e.target.value,
                      }))
                    }
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-800 focus:border-orange-500 focus:outline-none"
                  >
                    <option value="ALL">{field.allLabel || 'Semua'}</option>
                    {field.options.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>

            <div className="mt-3 flex shrink-0 items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPopoverOpen(false)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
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
          </div>,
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
    if (totalPages <= 5) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages: (number | 'ellipsis')[] = [1];
    if (safePage > 3) pages.push('ellipsis');
    const start = Math.max(2, safePage - 1);
    const end = Math.min(totalPages - 1, safePage + 1);
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    if (safePage < totalPages - 2) pages.push('ellipsis');
    pages.push(totalPages);
    return pages;
  }, [safePage, totalPages]);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-5 py-3 text-xs text-slate-600">
      <p className="tabular-nums text-slate-700">
        {totalItems === 0 ? (
          'Menampilkan 0 hasil'
        ) : (
          <>
            Menampilkan <span className="font-semibold text-slate-900">{startItem}</span> sampai{' '}
            <span className="font-semibold text-slate-900">{endItem}</span> dari{' '}
            <span className="font-semibold text-slate-900">{totalItems}</span> hasil
          </>
        )}
      </p>

      <div className="flex flex-wrap items-center gap-3 ml-auto">
        {totalPages > 1 && (
          <nav
            aria-label="Navigasi halaman tabel"
            className="inline-flex items-center gap-1"
          >
            <button
              type="button"
              onClick={() => onPageChange(Math.max(1, safePage - 1))}
              disabled={safePage <= 1}
              aria-label="Halaman sebelumnya"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>

            {pageNumbers.map((item, idx) =>
              item === 'ellipsis' ? (
                <span key={`el-${idx}`} className="px-1.5 text-slate-400 select-none">
                  ...
                </span>
              ) : (
                <button
                  key={item}
                  type="button"
                  onClick={() => onPageChange(item)}
                  aria-current={item === safePage ? 'page' : undefined}
                  className={`inline-flex h-8 min-w-[32px] items-center justify-center rounded-lg border px-2 text-xs font-semibold tabular-nums cursor-pointer transition-colors ${
                    item === safePage
                      ? 'border-orange-600 bg-orange-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {item}
                </button>
              )
            )}

            <button
              type="button"
              onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
              disabled={safePage >= totalPages}
              aria-label="Halaman berikutnya"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </nav>
        )}

        <div className="inline-flex items-stretch overflow-hidden rounded-lg border border-slate-200 bg-white">
          <span className="flex items-center border-r border-slate-200 px-3 py-1.5 text-slate-500 whitespace-nowrap select-none">
            per halaman
          </span>
          <select
            aria-label="Jumlah hasil per halaman"
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="bg-white px-2.5 py-1.5 font-semibold text-slate-800 focus:outline-none cursor-pointer tabular-nums"
          >
            {pageSizeOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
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
    <td colSpan={colSpan} className="px-4 py-10 text-center text-xs text-slate-500">
      <p>{message}</p>
      {onReset && (
        <button
          type="button"
          onClick={onReset}
          className="mt-2.5 inline-flex items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-orange-600 hover:bg-orange-50 cursor-pointer"
        >
          Atur ulang pencarian &amp; filter
        </button>
      )}
    </td>
  </tr>
);

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, ChevronDown, MoreVertical } from 'lucide-react';

export type SortDir = 'asc' | 'desc';

export interface SortState<K extends string = string> {
  key: K;
  dir: SortDir;
}

export type SortableValue = string | number | boolean | null | undefined;

export function toggleSortState<K extends string>(
  prev: SortState<K> | null,
  key: K
): SortState<K> | null {
  if (!prev || prev.key !== key) return { key, dir: 'asc' };
  if (prev.dir === 'asc') return { key, dir: 'desc' };
  return null; // 3rd click returns to default / manual order
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?)?/;

function isEmptySortValue(v: SortableValue): boolean {
  if (v === null || v === undefined) return true;
  if (typeof v === 'string') {
    const trimmed = v.trim();
    return trimmed === '' || trimmed === '-' || trimmed === '—';
  }
  if (typeof v === 'number') return Number.isNaN(v);
  return false;
}

export function compareSortableValues(
  a: SortableValue,
  b: SortableValue,
  dir: SortDir
): number {
  const aEmpty = isEmptySortValue(a);
  const bEmpty = isEmptySortValue(b);
  // Always keep empty values at the bottom regardless of asc/desc direction
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  const factor = dir === 'asc' ? 1 : -1;

  if (typeof a === 'number' && typeof b === 'number') {
    return (a - b) * factor;
  }

  if (typeof a === 'boolean' && typeof b === 'boolean') {
    return (Number(a) - Number(b)) * factor;
  }

  const sa = String(a).trim();
  const sb = String(b).trim();

  if (ISO_DATE_RE.test(sa) && ISO_DATE_RE.test(sb)) {
    const ta = Date.parse(sa);
    const tb = Date.parse(sb);
    if (!Number.isNaN(ta) && !Number.isNaN(tb)) {
      return (ta - tb) * factor;
    }
  }

  return sa.localeCompare(sb, 'id', { numeric: true, sensitivity: 'base' }) * factor;
}

export function sortRowsByState<T, K extends string>(
  rows: readonly T[],
  sort: SortState<K> | null,
  getters: Partial<Record<K, (row: T) => SortableValue>>
): T[] {
  if (!sort) return rows.slice();
  const getter = getters[sort.key];
  if (!getter) return rows.slice();
  return rows.slice().sort((a, b) => compareSortableValues(getter(a), getter(b), sort.dir));
}

export function useColumnSort<K extends string = string>(
  initial: SortState<K> | null = null
) {
  const [sort, setSort] = useState<SortState<K> | null>(initial);

  const toggleSort = useCallback((key: K) => {
    setSort((prev) => toggleSortState(prev, key));
  }, []);

  const resetSort = useCallback(() => {
    setSort(null);
  }, []);

  return { sort, setSort, toggleSort, resetSort };
}

interface SortableThProps<K extends string = string> {
  label: string;
  sortKey: K;
  sort: SortState<K> | null;
  onToggle: (key: K) => void;
  className?: string;
  align?: 'left' | 'center' | 'right';
}

export function SortableTh<K extends string = string>({
  label,
  sortKey,
  sort,
  onToggle,
  className = '',
  align = 'left',
}: SortableThProps<K>) {
  const isSorted = sort?.key === sortKey;
  const isAsc = isSorted && sort.dir === 'asc';
  const isDesc = isSorted && sort.dir === 'desc';

  const alignClass =
    align === 'right'
      ? 'text-right'
      : align === 'center'
        ? 'text-center'
        : 'text-left';

  const title = isAsc
    ? `${label}: naik (klik untuk urut turun)`
    : isDesc
      ? `${label}: turun (klik untuk urutan default)`
      : `Urutkan ${label} (A–Z / kecil ke besar)`;

  return (
    <th className={`font-semibold whitespace-nowrap ${alignClass} ${className}`}>
      <button
        type="button"
        onClick={() => onToggle(sortKey)}
        title={title}
        aria-label={title}
        className={`group inline-flex max-w-full items-center gap-1 rounded-md -mx-1.5 px-1.5 py-0.5 transition-colors cursor-pointer whitespace-nowrap ${
          align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : 'justify-start'
        } ${
          isSorted
            ? 'text-[#ad540d] dark:text-orange-300 bg-[#fffbeb]/80 dark:bg-orange-950/40'
            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-700/50 hover:text-slate-900 dark:hover:text-slate-100'
        }`}
      >
        <span className="whitespace-nowrap">{label}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
            isAsc
              ? 'rotate-180 text-[#ad540d] dark:text-orange-300'
              : isDesc
                ? 'rotate-0 text-[#ad540d] dark:text-orange-300'
                : 'rotate-0 text-slate-400 dark:text-slate-500 group-hover:text-slate-600 dark:group-hover:text-slate-300'
          }`}
        />
      </button>
    </th>
  );
}

export interface RowActionItem {
  key: string;
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  hidden?: boolean;
  dividerBefore?: boolean;
  title?: string;
}

interface RowActionMenuProps {
  items: RowActionItem[];
  ariaLabel?: string;
  title?: string;
  menuWidth?: number;
}

export const RowActionMenu: React.FC<RowActionMenuProps> = ({
  items,
  ariaLabel = 'Aksi baris',
  title = 'Aksi lainnya',
  menuWidth = 176,
}) => {
  const visibleItems = items.filter((it) => !it.hidden);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; openAbove: boolean }>({
    top: 0,
    left: 0,
    openAbove: false,
  });

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estimatedHeight = Math.min(320, visibleItems.length * 36 + 16);
    const openAbove =
      rect.bottom + estimatedHeight + 8 > window.innerHeight &&
      rect.top - estimatedHeight - 8 > 8;
    const clampedWidth = Math.min(menuWidth, window.innerWidth - 24);
    const left = Math.max(
      12,
      Math.min(rect.right - clampedWidth, window.innerWidth - clampedWidth - 12)
    );
    const top = openAbove
      ? Math.max(8, rect.top - estimatedHeight - 6)
      : Math.min(window.innerHeight - estimatedHeight - 8, rect.bottom + 6);
    setCoords({ top, left, openAbove });
  }, [menuWidth, visibleItems.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const handleScrollOrResize = () => setOpen(false);

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open]);

  if (visibleItems.length === 0) return null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={title}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer shrink-0 ${
          open
            ? 'border-[#f09e0f] bg-[#fffbeb] text-[#ad540d] dark:border-orange-700 dark:bg-orange-950/60 dark:text-orange-300'
            : 'border-transparent text-slate-500 dark:text-slate-400 hover:border-slate-200 dark:hover:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200'
        }`}
      >
        <MoreVertical className="h-4 w-4" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{
              top: coords.top,
              left: coords.left,
              width: Math.min(menuWidth, window.innerWidth - 24),
            }}
            className="fixed z-[120] overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1 shadow-lg"
          >
            {visibleItems.map((item) => (
              <React.Fragment key={item.key}>
                {item.dividerBefore && (
                  <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                )}
                <button
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  title={item.title}
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpen(false);
                    item.onClick();
                  }}
                  className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    item.danger
                      ? 'text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.icon && (
                    <span className="shrink-0 flex items-center justify-center">
                      {item.icon}
                    </span>
                  )}
                  <span className="truncate">{item.label}</span>
                </button>
              </React.Fragment>
            ))}
          </div>,
          document.body
        )}
    </>
  );
};

interface ReorderButtonsProps {
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  sortActive?: boolean;
  disabledReason?: string;
}

export const ReorderButtons: React.FC<ReorderButtonsProps> = ({
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  sortActive = false,
  disabledReason,
}) => {
  const upDisabled = sortActive || !canMoveUp;
  const downDisabled = sortActive || !canMoveDown;
  const sortHint = sortActive
    ? 'Kembalikan urutan default (klik header kolom hingga nonaktif) untuk menggeser posisi'
    : disabledReason;

  return (
    <div className="inline-flex items-center overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
      <button
        type="button"
        disabled={upDisabled}
        onClick={(e) => {
          e.stopPropagation();
          onMoveUp();
        }}
        title={sortActive ? sortHint : canMoveUp ? 'Geser ke atas' : 'Sudah paling atas'}
        aria-label="Geser ke atas"
        className="flex h-8 w-8 items-center justify-center border-r border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:text-slate-300 dark:disabled:text-slate-600 disabled:cursor-not-allowed cursor-pointer transition-colors"
      >
        <ArrowUp className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={downDisabled}
        onClick={(e) => {
          e.stopPropagation();
          onMoveDown();
        }}
        title={sortActive ? sortHint : canMoveDown ? 'Geser ke bawah' : 'Sudah paling bawah'}
        aria-label="Geser ke bawah"
        className="flex h-8 w-8 items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:text-slate-300 dark:disabled:text-slate-600 disabled:cursor-not-allowed cursor-pointer transition-colors"
      >
        <ArrowDown className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};

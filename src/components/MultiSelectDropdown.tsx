import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface MultiSelectOption {
  value: string;
  label: string;
  meta?: string;
}

interface MultiSelectDropdownProps {
  options: MultiSelectOption[];
  selectedValues: string[];
  onChange: (nextValues: string[]) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  selectAllLabel?: string;
  clearAllLabel?: string;
  ariaLabel?: string;
  maxSelections?: number;
  showSelectedSummary?: boolean;
  compact?: boolean;
}

export const MultiSelectDropdown: React.FC<MultiSelectDropdownProps> = ({
  options,
  selectedValues,
  onChange,
  placeholder = 'Pilih satu atau lebih...',
  searchPlaceholder = 'Cari pilihan...',
  emptyText = 'Tidak ada pilihan yang tersedia.',
  selectAllLabel = 'Pilih Semua',
  clearAllLabel = 'Bersihkan',
  ariaLabel,
  maxSelections,
  showSelectedSummary = true,
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [menuCoords, setMenuCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  }>({
    top: 0,
    left: 0,
    width: 320,
    maxHeight: 280,
  });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const selectedSet = useMemo(() => new Set(selectedValues), [selectedValues]);
  const hasMaxLimit = typeof maxSelections === 'number' && maxSelections > 0;
  const isMaxReached = hasMaxLimit && selectedValues.length >= maxSelections;

  const selectedOptions = useMemo(
    () => options.filter((opt) => selectedSet.has(opt.value)),
    [options, selectedSet]
  );

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.meta || '').toLowerCase().includes(q)
    );
  }, [options, search]);

  const updatePosition = () => {
    const anchorEl = containerRef.current || triggerRef.current;
    if (!anchorEl) return;
    const rect = anchorEl.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const desiredHeight = Math.min(320, 92 + Math.max(1, filteredOptions.length) * 38);

    const openUpward = spaceBelow < 210 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(
      180,
      Math.min(340, openUpward ? spaceAbove : spaceBelow)
    );
    const panelHeight = Math.min(desiredHeight, maxHeight);
    const top = openUpward
      ? Math.max(12, rect.top - panelHeight - 6)
      : Math.min(window.innerHeight - panelHeight - 12, rect.bottom + 6);

    const safeWidth = Math.min(rect.width, window.innerWidth - 24);
    setMenuCoords({
      top,
      left: Math.max(12, Math.min(rect.left, window.innerWidth - safeWidth - 12)),
      width: safeWidth,
      maxHeight,
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const focusTimer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);

    const handleReposition = () => updatePosition();
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, filteredOptions.length]);

  const toggleValue = (val: string) => {
    if (selectedSet.has(val)) {
      onChange(selectedValues.filter((id) => id !== val));
    } else {
      if (isMaxReached) return;
      onChange([...selectedValues, val]);
    }
  };

  const handleSelectAllFiltered = () => {
    const next = [...selectedValues];
    const nextSet = new Set(selectedValues);
    for (const opt of filteredOptions) {
      if (hasMaxLimit && next.length >= maxSelections) break;
      if (!nextSet.has(opt.value)) {
        next.push(opt.value);
        nextSet.add(opt.value);
      }
    }
    onChange(next);
  };

  const handleClear = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (search.trim()) {
      const filteredSet = new Set(filteredOptions.map((o) => o.value));
      onChange(selectedValues.filter((id) => !filteredSet.has(id)));
    } else {
      onChange([]);
    }
  };

  const summaryText = useMemo(() => {
    if (selectedOptions.length === 0) return placeholder;
    if (selectedOptions.length === 1) return selectedOptions[0].label;
    return `${selectedOptions.length} dipilih — ${selectedOptions
      .map((o) => o.label)
      .join(', ')}`;
  }, [selectedOptions, placeholder]);

  return (
    <div className="min-w-0 w-full space-y-1.5">
      <div
        ref={containerRef}
        className={`flex min-w-0 w-full items-stretch overflow-hidden rounded-lg border bg-white dark:bg-slate-900 transition-colors ${
          open
            ? 'border-orange-500 ring-2 ring-orange-500/20'
            : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
        }`}
      >
        <button
          ref={triggerRef}
          type="button"
          onClick={() => {
            setOpen((prev) => {
              if (prev) setSearch('');
              return !prev;
            });
          }}
          aria-expanded={open}
          aria-label={ariaLabel}
          className={`flex min-w-0 flex-1 items-center justify-between gap-2 text-left text-xs cursor-pointer focus:outline-none ${
            compact ? 'h-9 px-2.5' : 'min-h-[40px] px-3 py-2'
          }`}
        >
          <span
            className={`min-w-0 flex-1 truncate ${
              selectedOptions.length === 0
                ? 'text-slate-400 dark:text-slate-500'
                : 'font-medium text-slate-800 dark:text-slate-200'
            }`}
          >
            {summaryText}
          </span>

          <span className="inline-flex shrink-0 items-center gap-1.5">
            {selectedOptions.length > 0 && (
              <span className="font-mono text-[11px] font-semibold text-orange-700 dark:text-orange-400 tabular-nums">
                ({selectedOptions.length})
              </span>
            )}
            <ChevronDown
              className={`h-4 w-4 text-slate-400 dark:text-slate-500 transition-transform duration-150 ${
                open ? 'rotate-180 text-orange-600 dark:text-orange-400' : ''
              }`}
            />
          </span>
        </button>

        {selectedOptions.length > 0 && (
          <button
            type="button"
            onClick={() => onChange([])}
            title="Kosongkan semua pilihan"
            aria-label="Kosongkan semua pilihan"
            className={`flex shrink-0 items-center justify-center border-l border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer ${
              compact ? 'px-2' : 'px-2.5'
            }`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {showSelectedSummary && selectedOptions.length > 1 && (
        <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
          Terpilih:{' '}
          <span className="text-slate-700 dark:text-slate-300">
            {selectedOptions
              .map((o) => (o.meta ? `${o.label} (${o.meta})` : o.label))
              .join(' · ')}
          </span>
        </p>
      )}

      {open &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              top: `${menuCoords.top}px`,
              left: `${menuCoords.left}px`,
              width: `${menuCoords.width}px`,
              maxHeight: `${menuCoords.maxHeight}px`,
            }}
            className="z-[80] flex flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl"
            role="listbox"
            aria-multiselectable="true"
          >
            <div className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/70 p-2 space-y-1.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="h-8 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-7 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
                    aria-label="Hapus pencarian"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {options.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-1 text-[11px]">
                  <span className="whitespace-nowrap text-slate-500 dark:text-slate-400 tabular-nums">
                    {selectedOptions.length}/{options.length} dipilih
                    {hasMaxLimit ? ` · Maks. ${maxSelections}` : ''}
                  </span>
                  <div className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap">
                    <button
                      type="button"
                      disabled={isMaxReached}
                      onClick={handleSelectAllFiltered}
                      className={`font-semibold whitespace-nowrap ${
                        isMaxReached
                          ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                          : 'text-orange-600 dark:text-orange-400 hover:text-orange-700 dark:hover:text-orange-300 cursor-pointer'
                      }`}
                    >
                      {hasMaxLimit && options.length > maxSelections
                        ? `Pilih Maks (${maxSelections})`
                        : selectAllLabel}
                    </button>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                      |
                    </span>
                    <button
                      type="button"
                      onClick={() => handleClear()}
                      className="font-semibold whitespace-nowrap text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    >
                      {clearAllLabel}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {filteredOptions.length === 0 ? (
                <p className="px-3 py-5 text-center text-xs text-slate-400 dark:text-slate-500">
                  {options.length === 0 ? emptyText : 'Tidak ada pilihan yang cocok.'}
                </p>
              ) : (
                filteredOptions.map((opt) => {
                  const checked = selectedSet.has(opt.value);
                  const optionDisabled = !checked && isMaxReached;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      disabled={optionDisabled}
                      aria-selected={checked}
                      onClick={() => toggleValue(opt.value)}
                      className={`flex w-full items-center justify-between gap-2.5 px-3 py-2 text-left text-xs transition-colors ${
                        optionDisabled
                          ? 'bg-slate-50 dark:bg-slate-800/50 text-slate-400 dark:text-slate-500 cursor-not-allowed opacity-60'
                          : checked
                            ? 'bg-orange-50/70 dark:bg-orange-950/40 text-orange-950 dark:text-orange-200 font-medium cursor-pointer'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer'
                      }`}
                    >
                      <span className="flex min-w-0 flex-1 items-center gap-2.5">
                        <span
                          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                            checked
                              ? 'border-orange-600 bg-orange-600 text-white'
                              : optionDisabled
                                ? 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-transparent'
                                : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-transparent'
                          }`}
                        >
                          <Check className="h-3 w-3 stroke-[3]" />
                        </span>
                        <span className="truncate">{opt.label}</span>
                      </span>

                      {opt.meta && (
                        <span className="shrink-0 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {opt.meta}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

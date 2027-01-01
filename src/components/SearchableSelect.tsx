import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  secondaryLabel?: string;
  sublabel?: string;
  searchText?: string;
  disabled?: boolean;
}

export interface SearchableSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  /** When omitted, search input is shown automatically when options.length > 10. */
  searchable?: boolean;
  /** Slightly shorter trigger height (h-8 vs h-9). */
  compact?: boolean;
  /** Soft orange highlight style (e.g. dynamic period dropdowns). */
  accent?: boolean;
  /** Optional class for the trigger button width/layout overrides. */
  buttonClassName?: string;
  ariaLabel?: string;
  disabled?: boolean;
  /** Minimum popover width in px. */
  minPopoverWidth?: number;
  align?: 'left' | 'right';
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Pilih...',
  searchPlaceholder = 'Cari...',
  emptyText = 'Tidak ada opsi yang cocok.',
  searchable,
  compact = false,
  accent = false,
  buttonClassName = '',
  ariaLabel,
  disabled = false,
  minPopoverWidth = 200,
  align = 'left',
}) => {
  const showSearch = searchable ?? options.length > 10;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [hoverTip, setHoverTip] = useState<{
    text: string;
    top: number;
    left: number;
    above: boolean;
  } | null>(null);
  const [coords, setCoords] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
  }>({ top: 0, left: 12, width: 240, maxHeight: 280 });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    if (!showSearch) return options;
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const hay = [
        opt.label,
        opt.secondaryLabel || '',
        opt.sublabel || '',
        opt.searchText || '',
        opt.value,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [options, query, showSearch]);

  useEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const width = Math.min(
        window.innerWidth - 24,
        Math.max(rect.width, minPopoverWidth)
      );
      const rawLeft = align === 'right' ? rect.right - width : rect.left;
      const left = Math.max(12, Math.min(rawLeft, window.innerWidth - width - 12));

      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const spaceAbove = rect.top - 12;
      const isMobile = window.innerWidth < 640;
      const preferredMax = showSearch ? (isMobile ? 220 : 300) : isMobile ? 200 : 256;

      if (spaceBelow >= 170 || spaceBelow >= spaceAbove) {
        setCoords({
          top: rect.bottom + 6,
          bottom: undefined,
          left,
          width,
          maxHeight: Math.max(120, Math.min(preferredMax, spaceBelow)),
        });
      } else {
        setCoords({
          top: undefined,
          bottom: window.innerHeight - rect.top + 6,
          left,
          width,
          maxHeight: Math.max(120, Math.min(preferredMax, spaceAbove)),
        });
      }
    };

    updatePosition();
    if (showSearch) {
      setTimeout(() => inputRef.current?.focus(), 10);
    }

    const handleScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && popoverRef.current?.contains(target)) {
        return;
      }
      updatePosition();
    };
    const handleResize = () => updatePosition();
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleScroll, true);
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll, true);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, showSearch, minPopoverWidth, align]);

  const handleSelect = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
    setQuery('');
  };

  const triggerDisplay = selectedOption
    ? selectedOption.secondaryLabel
      ? `${selectedOption.label} ${selectedOption.secondaryLabel}`
      : selectedOption.label
    : placeholder;

  const handleShowTip = (
    e: React.MouseEvent<HTMLElement>,
    text: string,
    onlyIfTruncated = false
  ) => {
    if (!text) return;
    if (onlyIfTruncated) {
      const labelEl = e.currentTarget.querySelector('[data-tip-text="true"]') as HTMLElement | null;
      const target = labelEl || e.currentTarget;
      if (target.scrollWidth <= target.clientWidth + 1) return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const maxW = Math.min(420, window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - maxW - 12));
    const above = rect.top > 56;
    const top = above ? rect.top - 6 : rect.bottom + 6;
    setHoverTip({ text, top, left, above });
  };

  useEffect(() => {
    if (!open) setHoverTip(null);
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        title={selectedOption ? triggerDisplay : undefined}
        onMouseEnter={(e) => {
          if (selectedOption && !open) handleShowTip(e, triggerDisplay, true);
        }}
        onMouseLeave={() => setHoverTip(null)}
        onClick={() => {
          if (disabled) return;
          setHoverTip(null);
          setQuery('');
          setOpen((o) => !o);
        }}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 text-left text-xs transition-colors ${
          compact ? 'h-8' : 'h-9'
        } ${
          disabled
            ? 'cursor-not-allowed opacity-60 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-400'
            : accent
              ? open
                ? 'cursor-pointer border-[#f09e0f] ring-1 ring-[#f09e0f]/25 bg-orange-50/60 dark:bg-orange-950/40 font-semibold text-slate-900 dark:text-slate-100'
                : 'cursor-pointer border-orange-300 dark:border-orange-700 bg-orange-50/40 dark:bg-orange-950/30 font-medium text-slate-900 dark:text-slate-100 hover:border-[#f09e0f]'
              : open
                ? 'cursor-pointer border-[#f09e0f] ring-1 ring-[#f09e0f]/25 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                : 'cursor-pointer border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
        } ${buttonClassName}`}
      >
        <span
          data-tip-text="true"
          className={`truncate ${
            !selectedOption ? 'text-slate-400 dark:text-slate-500' : ''
          }`}
        >
          {triggerDisplay}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform ${
            open ? 'rotate-180 text-[#ad540d] dark:text-orange-400' : 'text-slate-400'
          }`}
        />
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            data-custom-select-portal="true"
            style={{
              position: 'fixed',
              ...(coords.top !== undefined ? { top: `${coords.top}px` } : {}),
              ...(coords.bottom !== undefined ? { bottom: `${coords.bottom}px` } : {}),
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              maxHeight: `${coords.maxHeight}px`,
            }}
            className="z-[80] flex flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl"
            role="listbox"
            aria-label={ariaLabel || placeholder}
          >
            {showSearch && (
              <div className="shrink-0 border-b border-slate-100 dark:border-slate-800 p-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    ref={inputRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="h-8 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-8 pr-7 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#f09e0f] focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-1 focus:ring-[#f09e0f]/20"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label="Hapus pencarian"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto p-1">
              {filteredOptions.length === 0 ? (
                <p className="px-3 py-4 text-center text-[11px] text-slate-400">
                  {emptyText}
                </p>
              ) : (
                filteredOptions.map((opt) => {
                  const isSelected = opt.value === value;
                  const fullOptText = [
                    opt.label,
                    opt.secondaryLabel || '',
                  ]
                    .filter(Boolean)
                    .join(' ');
                  const fullOptTitle = opt.sublabel
                    ? `${fullOptText} (${opt.sublabel})`
                    : fullOptText;
                  return (
                    <button
                      key={`${opt.value}-${opt.label}`}
                      type="button"
                      role="option"
                      disabled={opt.disabled}
                      aria-selected={isSelected}
                      title={fullOptTitle}
                      onMouseEnter={(e) => handleShowTip(e, fullOptTitle, true)}
                      onMouseLeave={() => setHoverTip(null)}
                      onClick={() => {
                        if (opt.disabled) return;
                        setHoverTip(null);
                        handleSelect(opt.value);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                        opt.disabled
                          ? 'cursor-not-allowed opacity-50 text-slate-400'
                          : isSelected
                            ? 'cursor-pointer bg-[#fffbeb] font-semibold text-[#ad540d] dark:bg-orange-950/50 dark:text-orange-300'
                            : 'cursor-pointer text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p data-tip-text="true" className="truncate">
                          {opt.label}
                          {opt.secondaryLabel ? (
                            <span className="ml-1 font-normal opacity-75">
                              {opt.secondaryLabel}
                            </span>
                          ) : null}
                        </p>
                        {opt.sublabel && (
                          <p className="truncate font-mono text-[10.5px] opacity-70 tabular-nums">
                            {opt.sublabel}
                          </p>
                        )}
                      </div>
                      {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}

      {hoverTip &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: 'fixed',
              top: `${hoverTip.top}px`,
              left: `${hoverTip.left}px`,
              transform: hoverTip.above ? 'translateY(-100%)' : 'none',
            }}
            className="pointer-events-none z-[120] max-w-[420px] rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium leading-snug text-white shadow-lg dark:border-slate-600 dark:bg-slate-800"
          >
            {hoverTip.text}
          </div>,
          document.body
        )}
    </>
  );
};

export interface SearchableMultiSelectProps {
  values: string[];
  onChange: (values: string[]) => void;
  options: SelectOption[];
  placeholder?: string;
  allLabel?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  /** When omitted, search input is shown automatically when options.length > 10. */
  searchable?: boolean;
  compact?: boolean;
  buttonClassName?: string;
  ariaLabel?: string;
  disabled?: boolean;
  minPopoverWidth?: number;
  align?: 'left' | 'right';
}

export const SearchableMultiSelect: React.FC<SearchableMultiSelectProps> = ({
  values,
  onChange,
  options,
  placeholder = 'Semua',
  allLabel = 'Semua',
  searchPlaceholder = 'Cari...',
  emptyText = 'Tidak ada opsi yang cocok.',
  searchable,
  compact = false,
  buttonClassName = '',
  ariaLabel,
  disabled = false,
  minPopoverWidth = 220,
  align = 'left',
}) => {
  const showSearch = searchable ?? options.length > 10;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [coords, setCoords] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
  }>({ top: 0, left: 12, width: 240, maxHeight: 300 });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selectedSet = useMemo(() => new Set(values), [values]);
  const selectedOptions = useMemo(
    () => options.filter((opt) => selectedSet.has(opt.value)),
    [options, selectedSet]
  );

  const filteredOptions = useMemo(() => {
    if (!showSearch) return options;
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const hay = [
        opt.label,
        opt.secondaryLabel || '',
        opt.sublabel || '',
        opt.searchText || '',
        opt.value,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [options, query, showSearch]);

  useEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const width = Math.min(
        window.innerWidth - 24,
        Math.max(rect.width, minPopoverWidth)
      );
      const rawLeft = align === 'right' ? rect.right - width : rect.left;
      const left = Math.max(12, Math.min(rawLeft, window.innerWidth - width - 12));

      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const spaceAbove = rect.top - 12;
      const isMobile = window.innerWidth < 640;
      const preferredMax = showSearch ? (isMobile ? 236 : 320) : isMobile ? 210 : 268;

      if (spaceBelow >= 170 || spaceBelow >= spaceAbove) {
        setCoords({
          top: rect.bottom + 6,
          bottom: undefined,
          left,
          width,
          maxHeight: Math.max(120, Math.min(preferredMax, spaceBelow)),
        });
      } else {
        setCoords({
          top: undefined,
          bottom: window.innerHeight - rect.top + 6,
          left,
          width,
          maxHeight: Math.max(120, Math.min(preferredMax, spaceAbove)),
        });
      }
    };

    updatePosition();
    if (showSearch) {
      setTimeout(() => inputRef.current?.focus(), 10);
    }

    const handleScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && popoverRef.current?.contains(target)) {
        return;
      }
      updatePosition();
    };
    const handleResize = () => updatePosition();
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleScroll, true);
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll, true);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, showSearch, minPopoverWidth, align]);

  const handleToggle = (optValue: string) => {
    if (selectedSet.has(optValue)) {
      onChange(values.filter((v) => v !== optValue));
    } else {
      onChange([...values, optValue]);
    }
  };

  const triggerDisplay = useMemo(() => {
    if (selectedOptions.length === 0) return placeholder;
    if (selectedOptions.length === 1) return selectedOptions[0].label;
    if (selectedOptions.length === 2) {
      return `${selectedOptions[0].label}, ${selectedOptions[1].label}`;
    }
    return `${selectedOptions[0].label}, +${selectedOptions.length - 1} lainnya`;
  }, [selectedOptions, placeholder]);

  const triggerTitle =
    selectedOptions.length > 0
      ? selectedOptions.map((o) => o.label).join(', ')
      : undefined;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setQuery('');
          setOpen((o) => !o);
        }}
        title={triggerTitle}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 text-left text-xs transition-colors ${
          compact ? 'h-8' : 'h-9'
        } ${
          disabled
            ? 'cursor-not-allowed opacity-60 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-400'
            : open
              ? 'cursor-pointer border-[#f09e0f] ring-1 ring-[#f09e0f]/25 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
              : selectedOptions.length > 0
                ? 'cursor-pointer border-orange-300 dark:border-orange-700 bg-[#fffbeb]/60 dark:bg-orange-950/30 font-medium text-[#ad540d] dark:text-orange-300 hover:border-[#f09e0f]'
                : 'cursor-pointer border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
        } ${buttonClassName}`}
      >
        <span className="truncate flex-1 min-w-0">{triggerDisplay}</span>
        <span className="flex items-center gap-1.5 shrink-0">
          {selectedOptions.length > 1 && (
            <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#ad540d] px-1 text-[10px] font-semibold text-white tabular-nums dark:bg-orange-500 dark:text-slate-950">
              {selectedOptions.length}
            </span>
          )}
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 transition-transform ${
              open ? 'rotate-180 text-[#ad540d] dark:text-orange-400' : 'text-slate-400'
            }`}
          />
        </span>
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            data-custom-select-portal="true"
            style={{
              position: 'fixed',
              ...(coords.top !== undefined ? { top: `${coords.top}px` } : {}),
              ...(coords.bottom !== undefined ? { bottom: `${coords.bottom}px` } : {}),
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              maxHeight: `${coords.maxHeight}px`,
            }}
            className="z-[80] flex flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl"
            role="listbox"
            aria-multiselectable="true"
            aria-label={ariaLabel || placeholder}
          >
            {showSearch && (
              <div className="shrink-0 border-b border-slate-100 dark:border-slate-800 p-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    ref={inputRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="h-8 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-8 pr-7 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#f09e0f] focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-1 focus:ring-[#f09e0f]/20"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label="Hapus pencarian"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto p-1">
              {!query.trim() && (
                <button
                  type="button"
                  role="option"
                  aria-selected={values.length === 0}
                  onClick={() => onChange([])}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                    values.length === 0
                      ? 'bg-[#fffbeb] font-semibold text-[#ad540d] dark:bg-orange-950/50 dark:text-orange-300'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="truncate">{allLabel}</span>
                  {values.length === 0 ? (
                    <Check className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <span className="text-[10.5px] font-medium text-slate-400 dark:text-slate-500">
                      Reset
                    </span>
                  )}
                </button>
              )}

              {filteredOptions.length === 0 ? (
                <p className="px-3 py-4 text-center text-[11px] text-slate-400">
                  {emptyText}
                </p>
              ) : (
                filteredOptions.map((opt) => {
                  const isSelected = selectedSet.has(opt.value);
                  const fullOptText = [
                    opt.label,
                    opt.secondaryLabel || '',
                  ]
                    .filter(Boolean)
                    .join(' ');
                  const fullOptTitle = opt.sublabel
                    ? `${fullOptText} (${opt.sublabel})`
                    : fullOptText;
                  return (
                    <button
                      key={`${opt.value}-${opt.label}`}
                      type="button"
                      role="option"
                      disabled={opt.disabled}
                      aria-selected={isSelected}
                      title={fullOptTitle}
                      onClick={() => {
                        if (opt.disabled) return;
                        handleToggle(opt.value);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                        opt.disabled
                          ? 'cursor-not-allowed opacity-50 text-slate-400'
                          : isSelected
                            ? 'cursor-pointer bg-[#fffbeb] font-semibold text-[#ad540d] dark:bg-orange-950/50 dark:text-orange-300'
                            : 'cursor-pointer text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="min-w-0 flex-1 flex items-center gap-2">
                        <span
                          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                            isSelected
                              ? 'border-[#ad540d] bg-[#ad540d] text-white dark:border-orange-400 dark:bg-orange-500 dark:text-slate-950'
                              : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                          }`}
                        >
                          {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate">
                            {opt.label}
                            {opt.secondaryLabel ? (
                              <span className="ml-1 font-normal opacity-75">
                                {opt.secondaryLabel}
                              </span>
                            ) : null}
                          </p>
                          {opt.sublabel && (
                            <p className="truncate font-mono text-[10.5px] opacity-70 tabular-nums">
                              {opt.sublabel}
                            </p>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};


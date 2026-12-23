import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  Check,
  Italic,
  Link2,
  List,
  ListOrdered,
  RemoveFormatting,
  Underline,
  Unlink,
  X,
} from 'lucide-react';
import {
  normalizeLinkUrl,
  sanitizeRichTextHtml,
  stripHtmlToPlainText,
} from '../utils/richText';

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeightClass?: string;
  ariaLabel?: string;
}

interface FormatState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  unorderedList: boolean;
  orderedList: boolean;
  inLink: boolean;
}

const EMPTY_FORMAT_STATE: FormatState = {
  bold: false,
  italic: false,
  underline: false,
  unorderedList: false,
  orderedList: false,
  inLink: false,
};

function findClosestAnchor(node: Node | null, root: HTMLElement | null): HTMLAnchorElement | null {
  let curr: Node | null = node;
  while (curr && curr !== root) {
    if (curr.nodeType === Node.ELEMENT_NODE && (curr as HTMLElement).tagName === 'A') {
      return curr as HTMLAnchorElement;
    }
    curr = curr.parentNode;
  }
  return null;
}

export const RichTextEditor: React.FC<RichTextEditorProps> = ({
  value,
  onChange,
  placeholder = 'Tulis di sini...',
  minHeightClass = 'min-h-[84px]',
  ariaLabel,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastEmittedRef = useRef<string>(value || '');
  const savedRangeRef = useRef<Range | null>(null);

  const [formatState, setFormatState] = useState<FormatState>(EMPTY_FORMAT_STATE);
  const [linkBarOpen, setLinkBarOpen] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [linkError, setLinkError] = useState('');
  const [isFocused, setIsFocused] = useState(false);

  // Sync external prop changes (e.g. switching question to edit) without resetting cursor while typing
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const normalizedProp = value || '';
    if (normalizedProp !== lastEmittedRef.current) {
      el.innerHTML = sanitizeRichTextHtml(normalizedProp);
      lastEmittedRef.current = normalizedProp;
    } else if (!el.innerHTML && normalizedProp) {
      el.innerHTML = sanitizeRichTextHtml(normalizedProp);
    }
  }, [value]);

  const emitChange = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const raw = el.innerHTML;
    const plain = stripHtmlToPlainText(raw);
    const nextValue = plain.length === 0 ? '' : sanitizeRichTextHtml(raw);
    lastEmittedRef.current = nextValue;
    onChange(nextValue);
  }, [onChange]);

  const updateToolbarState = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    const anchorNode = selection.anchorNode;
    if (!anchorNode || !el.contains(anchorNode)) return;

    try {
      setFormatState({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        unorderedList: document.queryCommandState('insertUnorderedList'),
        orderedList: document.queryCommandState('insertOrderedList'),
        inLink: Boolean(findClosestAnchor(anchorNode, el)),
      });
    } catch {
      // Ignore queryCommandState errors on detached ranges
    }
  }, []);

  useEffect(() => {
    const handleSelectionChange = () => updateToolbarState();
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => document.removeEventListener('selectionchange', handleSelectionChange);
  }, [updateToolbarState]);

  const execFormat = (command: string, commandValue?: string) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand(command, false, commandValue);
    updateToolbarState();
    emitChange();
  };

  const handleUnformat = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand('removeFormat', false);
    document.execCommand('unlink', false);
    if (document.queryCommandState('insertUnorderedList')) {
      document.execCommand('insertUnorderedList', false);
    }
    if (document.queryCommandState('insertOrderedList')) {
      document.execCommand('insertOrderedList', false);
    }
    updateToolbarState();
    emitChange();
  };

  const handleOpenLinkBar = () => {
    const el = editorRef.current;
    if (!el) return;
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0 && el.contains(selection.anchorNode)) {
      savedRangeRef.current = selection.getRangeAt(0).cloneRange();
      const existingAnchor = findClosestAnchor(selection.anchorNode, el);
      setLinkUrlInput(existingAnchor ? existingAnchor.getAttribute('href') || '' : '');
    } else {
      savedRangeRef.current = null;
      setLinkUrlInput('');
    }
    setLinkError('');
    setLinkBarOpen((prev) => !prev);
  };

  const handleApplyLink = () => {
    const safeUrl = normalizeLinkUrl(linkUrlInput);
    if (!safeUrl) {
      setLinkError('Masukkan URL valid (contoh: https://contoh.com).');
      return;
    }

    const el = editorRef.current;
    if (!el) return;
    el.focus();

    const selection = window.getSelection();
    if (selection && savedRangeRef.current) {
      selection.removeAllRanges();
      selection.addRange(savedRangeRef.current);
    }

    const activeRange = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    const existingAnchor = activeRange ? findClosestAnchor(activeRange.commonAncestorContainer, el) : null;

    if (existingAnchor) {
      existingAnchor.setAttribute('href', safeUrl);
      existingAnchor.setAttribute('target', '_blank');
      existingAnchor.setAttribute('rel', 'noopener noreferrer');
    } else if (activeRange && !activeRange.collapsed) {
      document.execCommand('createLink', false, safeUrl);
      el.querySelectorAll('a').forEach((a) => {
        const verified = normalizeLinkUrl(a.getAttribute('href') || '');
        if (verified) {
          a.setAttribute('href', verified);
          a.setAttribute('target', '_blank');
          a.setAttribute('rel', 'noopener noreferrer');
        }
      });
    } else {
      const a = document.createElement('a');
      a.setAttribute('href', safeUrl);
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
      a.textContent = safeUrl;
      if (activeRange && el.contains(activeRange.startContainer)) {
        activeRange.insertNode(a);
        activeRange.setStartAfter(a);
        activeRange.collapse(true);
        selection?.removeAllRanges();
        selection?.addRange(activeRange);
      } else {
        el.appendChild(a);
      }
    }

    setLinkBarOpen(false);
    setLinkUrlInput('');
    setLinkError('');
    savedRangeRef.current = null;
    updateToolbarState();
    emitChange();
  };

  const handleRemoveLink = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const selection = window.getSelection();
    if (selection && savedRangeRef.current) {
      selection.removeAllRanges();
      selection.addRange(savedRangeRef.current);
    }
    document.execCommand('unlink', false);
    setLinkBarOpen(false);
    setLinkUrlInput('');
    setLinkError('');
    savedRangeRef.current = null;
    updateToolbarState();
    emitChange();
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const htmlData = e.clipboardData.getData('text/html');
    const plainData = e.clipboardData.getData('text/plain');

    if (htmlData) {
      const cleaned = sanitizeRichTextHtml(htmlData);
      if (cleaned) {
        document.execCommand('insertHTML', false, cleaned);
        emitChange();
        return;
      }
    }

    if (plainData) {
      document.execCommand('insertText', false, plainData);
      emitChange();
    }
  };

  const isEmpty = stripHtmlToPlainText(value).length === 0;

  const toolbarBtnClass = (active: boolean) =>
    `inline-flex h-7 w-7 items-center justify-center rounded border text-xs transition-colors cursor-pointer ${
      active
        ? 'border-orange-300 dark:border-orange-700 bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300'
        : 'border-transparent bg-transparent text-slate-600 dark:text-slate-400 hover:border-slate-200 dark:hover:border-slate-700 hover:bg-white dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
    }`;

  return (
    <div
      className={`rounded-lg border bg-white dark:bg-slate-900 transition-shadow ${
        isFocused
          ? 'border-orange-500 ring-2 ring-orange-500/20'
          : 'border-slate-200 dark:border-slate-700'
      }`}
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-1 rounded-t-lg border-b border-slate-200 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-800/80 px-2 py-1.5">
        <div className="inline-flex items-center gap-0.5">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execFormat('bold')}
            className={toolbarBtnClass(formatState.bold)}
            title="Tebal (Bold)"
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execFormat('italic')}
            className={toolbarBtnClass(formatState.italic)}
            title="Miring (Italic)"
          >
            <Italic className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execFormat('underline')}
            className={toolbarBtnClass(formatState.underline)}
            title="Garis Bawah (Underline)"
          >
            <Underline className="h-3.5 w-3.5" />
          </button>
        </div>

        <span className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

        <div className="inline-flex items-center gap-0.5">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execFormat('insertUnorderedList')}
            className={toolbarBtnClass(formatState.unorderedList)}
            title="Bullet List"
          >
            <List className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execFormat('insertOrderedList')}
            className={toolbarBtnClass(formatState.orderedList)}
            title="Numbered List"
          >
            <ListOrdered className="h-3.5 w-3.5" />
          </button>
        </div>

        <span className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

        <div className="inline-flex items-center gap-0.5">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleOpenLinkBar}
            className={toolbarBtnClass(linkBarOpen || formatState.inLink)}
            title="Sisipkan / Ubah Link"
          >
            <Link2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleUnformat}
            className={toolbarBtnClass(false)}
            title="Hapus Format (Unformat)"
          >
            <RemoveFormatting className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Inline URL Popover Bar */}
      {linkBarOpen && (
        <div className="border-b border-orange-100 dark:border-orange-900/60 bg-orange-50/70 dark:bg-orange-950/30 px-2.5 py-2 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="url"
              value={linkUrlInput}
              onChange={(e) => {
                setLinkUrlInput(e.target.value);
                if (linkError) setLinkError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleApplyLink();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setLinkBarOpen(false);
                }
              }}
              placeholder="https://contoh.com/panduan"
              className="flex-1 min-w-[180px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
              autoFocus
            />
            <button
              type="button"
              onClick={handleApplyLink}
              className="inline-flex items-center gap-1 rounded bg-orange-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-orange-700 cursor-pointer"
            >
              <Check className="h-3 w-3" />
              Terapkan
            </button>
            {formatState.inLink && (
              <button
                type="button"
                onClick={handleRemoveLink}
                className="inline-flex items-center gap-1 rounded border border-red-200 dark:border-red-800/70 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                title="Hapus tautan"
              >
                <Unlink className="h-3 w-3" />
                Lepas
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setLinkBarOpen(false);
                setLinkError('');
              }}
              className="inline-flex items-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="Tutup"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {linkError && <p className="text-[11px] text-red-600 dark:text-red-400">{linkError}</p>}
        </div>
      )}

      {/* Editable Content Area */}
      <div className="relative">
        {isEmpty && (
          <div className="pointer-events-none absolute inset-x-3 top-2 text-sm text-slate-400 dark:text-slate-500 select-none">
            {placeholder}
          </div>
        )}
        <div
          ref={editorRef}
          contentEditable
          role="textbox"
          aria-multiline="true"
          aria-label={ariaLabel}
          onInput={emitChange}
          onPaste={handlePaste}
          onFocus={() => {
            setIsFocused(true);
            updateToolbarState();
          }}
          onBlur={() => {
            setIsFocused(false);
            emitChange();
          }}
          onKeyUp={updateToolbarState}
          onMouseUp={updateToolbarState}
          className={`${minHeightClass} w-full px-3 py-2 text-sm text-slate-800 dark:text-slate-200 focus:outline-none [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-1 [&_li]:my-0.5 [&_a]:text-orange-600 dark:[&_a]:text-orange-400 [&_a]:underline [&_a]:underline-offset-2`}
        />
      </div>
    </div>
  );
};

interface RichTextContentProps {
  html?: string | null;
  className?: string;
  as?: 'div' | 'span';
}

export const RichTextContent: React.FC<RichTextContentProps> = ({
  html,
  className = '',
  as = 'div',
}) => {
  const sanitized = useMemo(() => sanitizeRichTextHtml(html), [html]);
  if (!sanitized) return null;

  const baseStyles =
    'break-words [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-1 [&_li]:my-0.5 [&_p]:mb-1 last:[&_p]:mb-0 [&_a]:text-orange-600 dark:[&_a]:text-orange-400 [&_a]:underline [&_a]:underline-offset-2 hover:[&_a]:text-orange-700 dark:hover:[&_a]:text-orange-300';

  if (as === 'span') {
    return (
      <span
        className={`${baseStyles} ${className}`.trim()}
        dangerouslySetInnerHTML={{ __html: sanitized }}
      />
    );
  }

  return (
    <div
      className={`${baseStyles} ${className}`.trim()}
      dangerouslySetInnerHTML={{ __html: sanitized }}
    />
  );
};

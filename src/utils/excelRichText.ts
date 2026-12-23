import type * as XLSX from 'xlsx';
import {
  normalizeLinkUrl,
  sanitizeRichTextHtml,
  stripHtmlToPlainText,
} from './richText';

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlAttr(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Convert SheetJS `cell.h` inline HTML spans (e.g. `<span style="font-weight:bold">`)
 * into semantic `<b>`, `<i>`, `<u>`, `<br>` tags while decoding HTML entities cleanly.
 */
function normalizeExcelInlineHtml(rawCellHtml: string): string {
  if (!rawCellHtml || typeof DOMParser === 'undefined') {
    return rawCellHtml || '';
  }

  // SheetJS encodes Excel line breaks as `&#10;` or `<br/>`
  const prepared = rawCellHtml
    .replace(/&#x0*a;/gi, '\n')
    .replace(/&#0*10;/gi, '\n')
    .replace(/&#x0*d;/gi, '')
    .replace(/&#0*13;/gi, '');

  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${prepared}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return '';

  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return escapeHtmlText(node.textContent || '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return '';
    }

    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();

    if (tag === 'BR') {
      return '\n';
    }

    const inner = Array.from(el.childNodes).map(walk).join('');

    if (tag === 'B' || tag === 'STRONG') {
      return inner ? `<b>${inner}</b>` : '';
    }
    if (tag === 'I' || tag === 'EM') {
      return inner ? `<i>${inner}</i>` : '';
    }
    if (tag === 'U') {
      return inner ? `<u>${inner}</u>` : '';
    }
    if (tag === 'A') {
      const safe = normalizeLinkUrl(el.getAttribute('href') || '');
      if (!safe) return inner;
      return `<a href="${escapeHtmlAttr(safe)}" target="_blank" rel="noopener noreferrer">${inner || escapeHtmlText(safe)}</a>`;
    }
    if (tag === 'UL' || tag === 'OL' || tag === 'LI' || tag === 'P') {
      return `<${tag.toLowerCase()}>${inner}</${tag.toLowerCase()}>`;
    }
    if (tag === 'SPAN' || tag === 'FONT') {
      const style = (el.getAttribute('style') || '').toLowerCase();
      let wrapped = inner;
      if (
        /font-weight\s*:\s*(bold|[6-9]00)/.test(style)
      ) {
        wrapped = `<b>${wrapped}</b>`;
      }
      if (/font-style\s*:\s*italic/.test(style)) {
        wrapped = `<i>${wrapped}</i>`;
      }
      if (/text-decoration[^;]*underline/.test(style)) {
        wrapped = `<u>${wrapped}</u>`;
      }
      return wrapped;
    }

    if (tag === 'DIV') {
      return `${inner}\n`;
    }

    return inner;
  };

  return Array.from(root.childNodes).map(walk).join('').trim();
}

/**
 * Extract rich content from a SheetJS worksheet cell.
 * Preserves native Excel inline formatting (B/I/U runs via `cell.h`) and cell hyperlinks (`cell.l.Target`),
 * while also letting user-typed HTML tags or shorthand markup survive intact.
 */
export function extractRawRichContentFromCell(cell: XLSX.CellObject | undefined): string {
  if (!cell) return '';

  const plainText =
    typeof cell.w === 'string' && cell.w.length > 0
      ? cell.w
      : cell.v != null
        ? String(cell.v)
        : '';

  // Detect whether SheetJS produced genuine inline rich-text HTML (e.g. `<b>`, `<i>`, `<u>`, `<span style=...>`)
  // Note: SheetJS always sets `cell.h` even on plain cells (escaped plain text).
  // We only parse `cell.h` as Excel rich-text when `cell.r` contains rich-text runs (`<rPr>`),
  // OR `cell.h` contains formatting tags like `<b>`, `<i>`, `<u>`, `<span`, `<a`.
  const hasExcelInlineRuns =
    typeof cell.r === 'string' && /<rPr\b/i.test(cell.r);
  const hasInlineFormatTagsInH =
    typeof cell.h === 'string' &&
    /<(b|strong|i|em|u|span)\b/i.test(cell.h);

  let content = plainText;

  if ((hasExcelInlineRuns || hasInlineFormatTagsInH) && typeof cell.h === 'string') {
    const normalizedExcelHtml = normalizeExcelInlineHtml(cell.h);
    if (normalizedExcelHtml) {
      // If the user ALSO typed literal HTML tags like `<b>...</b>` inside an Excel cell with inline runs,
      // `cell.h` escaped them as `&lt;b&gt;`. Unescape only our whitelisted simple HTML tags.
      content = normalizedExcelHtml.replace(
        /&lt;(\/?(?:b|strong|i|em|u|ul|ol|li|p|br|a(?:\s+href=(?:&quot;|&#39;|")[^"&<>]+(?:&quot;|&#39;|"))?)\s*\/?)&gt;/gi,
        (match) =>
          match
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'")
      );
    }
  }

  // Handle native Excel cell hyperlink (`cell.l.Target`) when content doesn't already have an `<a>` or markdown link
  const cellLinkTarget =
    cell.l && typeof cell.l.Target === 'string' ? cell.l.Target.trim() : '';
  if (
    cellLinkTarget &&
    !/<a\b/i.test(content) &&
    !/\[[^\]]+\]\([^)]+\)/.test(content)
  ) {
    const safeUrl = normalizeLinkUrl(cellLinkTarget);
    if (safeUrl) {
      const label = content.trim() || safeUrl;
      content = `<a href="${escapeHtmlAttr(safeUrl)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    }
  }

  return content.trim();
}

/**
 * Apply inline markdown-style formatting (`**bold**`, `__underline__`, `*italic*`,
 * `[Label](https://...)`, bare `https://...`) strictly to text segments OUTSIDE existing HTML tags
 * and OUTSIDE `<a>...</a>` bodies.
 */
function applyInlineShorthandToHtmlFragment(fragment: string): string {
  // Split into HTML tags vs plain text chunks
  const tokens = fragment.split(/(<[^>]+>)/g);
  let insideAnchorDepth = 0;

  return tokens
    .map((token) => {
      if (!token) return '';
      if (token.startsWith('<') && token.endsWith('>')) {
        if (/^<a\b/i.test(token)) insideAnchorDepth += 1;
        else if (/^<\/a\s*>/i.test(token)) {
          insideAnchorDepth = Math.max(0, insideAnchorDepth - 1);
        }
        return token;
      }

      let out = token;

      // 1. Markdown links: [Label](https://...) (only outside existing <a>)
      const anchorPlaceholders: string[] = [];
      if (insideAnchorDepth === 0) {
        out = out.replace(
          /\[([^\]]+)\]\(([^)\s]+)\)/g,
          (full, label: string, rawUrl: string) => {
            const safeUrl = normalizeLinkUrl(rawUrl);
            if (!safeUrl) return full;
            const formattedLabel = applyBasicEmphasis(label);
            const idx = anchorPlaceholders.length;
            anchorPlaceholders.push(
              `<a href="${escapeHtmlAttr(safeUrl)}" target="_blank" rel="noopener noreferrer">${formattedLabel}</a>`
            );
            return `\uE000LINK${idx}\uE001`;
          }
        );

        // 2. Bare URLs: https://... or http://...
        out = out.replace(
          /(^|[\s(])(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/gi,
          (full, prefix: string, rawUrl: string) => {
            const safeUrl = normalizeLinkUrl(rawUrl);
            if (!safeUrl) return full;
            const idx = anchorPlaceholders.length;
            anchorPlaceholders.push(
              `<a href="${escapeHtmlAttr(safeUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtmlText(rawUrl)}</a>`
            );
            return `${prefix}\uE000LINK${idx}\uE001`;
          }
        );
      }

      // 3. Inline emphasis (**bold**, __underline__, *italic*)
      out = applyBasicEmphasis(out);

      // Restore generated <a> tags
      if (anchorPlaceholders.length > 0) {
        out = out.replace(
          /\uE000LINK(\d+)\uE001/g,
          (_, idxStr: string) => anchorPlaceholders[Number(idxStr)] || ''
        );
      }

      return out;
    })
    .join('');
}

function applyBasicEmphasis(text: string): string {
  let out = text;
  // Bold: **text**
  out = out.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>');
  // Underline: __text__ (double underscore only, so single_underscore_codes remain untouched)
  out = out.replace(/__(?=\S)([\s\S]*?\S)__/g, '<u>$1</u>');
  // Italic: *text* (single asterisk not adjacent to another asterisk)
  out = out.replace(/(?<!\*)\*(?!\*)(?=\S)([^*\n]*?\S)\*(?!\*)/g, '<em>$1</em>');
  return out;
}

/**
 * Convert raw Excel cell text/HTML (supporting shorthand symbols, HTML tags,
 * and extracted native Excel inline formatting) into clean, XSS-safe Portal Penilaian HTML.
 */
export function convertExcelRichTextToSafeHtml(rawInput: string): string {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return '';

  // Normalize CRLF -> LF
  const normalized = trimmed.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  // If the author explicitly wrote block-level HTML lists (`<ul>` or `<ol>`),
  // apply inline shorthand on text nodes and preserve the HTML structure directly.
  if (/<(ul|ol)\b/i.test(normalized)) {
    const withInline = applyInlineShorthandToHtmlFragment(normalized);
    return sanitizeRichTextHtml(withInline);
  }

  // Otherwise process line-by-line so Alt+Enter bullet lists (`- ` / `* ` / `• `)
  // and numbered lists (`1. `, `2. `) become proper `<ul>` / `<ol>` elements!
  const lines = normalized.split('\n');
  const htmlBlocks: string[] = [];
  let activeList: 'ul' | 'ol' | null = null;
  let listItems: string[] = [];
  let paragraphLines: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    htmlBlocks.push(`<p>${paragraphLines.join('<br>')}</p>`);
    paragraphLines = [];
  };

  const flushList = () => {
    if (!activeList || listItems.length === 0) {
      activeList = null;
      listItems = [];
      return;
    }
    const itemsHtml = listItems.map((item) => `<li>${item}</li>`).join('');
    htmlBlocks.push(`<${activeList}>${itemsHtml}</${activeList}>`);
    activeList = null;
    listItems = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      flushParagraph();
      continue;
    }

    // Detect bullet item: `- item`, `* item` (but not `**bold**`), or `• item`
    const bulletMatch = line.match(/^(?:[-•]|\*(?!\*))\s+(.+)$/);
    if (bulletMatch) {
      flushParagraph();
      if (activeList && activeList !== 'ul') {
        flushList();
      }
      activeList = 'ul';
      listItems.push(applyInlineShorthandToHtmlFragment(bulletMatch[1].trim()));
      continue;
    }

    // Detect numbered list item: `1. item` or `1) item`
    const orderedMatch = line.match(/^\d+[.)]\s+(.+)$/);
    if (orderedMatch) {
      flushParagraph();
      if (activeList && activeList !== 'ol') {
        flushList();
      }
      activeList = 'ol';
      listItems.push(applyInlineShorthandToHtmlFragment(orderedMatch[1].trim()));
      continue;
    }

    // Regular text line
    flushList();
    paragraphLines.push(applyInlineShorthandToHtmlFragment(line));
  }

  flushList();
  flushParagraph();

  // If there is only a single simple paragraph without lists or line breaks, unwrap `<p>` so
  // single-line titles stay clean inline HTML (matching RichTextEditor single-line output)
  let combined = htmlBlocks.join('');
  if (
    htmlBlocks.length === 1 &&
    htmlBlocks[0].startsWith('<p>') &&
    htmlBlocks[0].endsWith('</p>') &&
    !htmlBlocks[0].includes('<br>')
  ) {
    combined = htmlBlocks[0].slice(3, -4);
  }

  const sanitized = sanitizeRichTextHtml(combined);
  return stripHtmlToPlainText(sanitized) ? sanitized : '';
}

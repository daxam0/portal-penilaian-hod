const ALLOWED_TAGS = new Set([
  'B',
  'STRONG',
  'I',
  'EM',
  'U',
  'UL',
  'OL',
  'LI',
  'P',
  'DIV',
  'BR',
  'A',
]);

const DROP_COMPLETELY_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'SVG',
  'MATH',
  'TEMPLATE',
  'NOSCRIPT',
  'LINK',
  'META',
  'FORM',
  'INPUT',
  'BUTTON',
  'TEXTAREA',
  'SELECT',
]);

export function normalizeLinkUrl(rawUrl: string): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;

  // Reject explicit dangerous schemes immediately
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
    return null;
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export function stripHtmlToPlainText(input: string | undefined | null): string {
  const raw = input || '';
  if (!raw.trim()) return '';

  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    // Insert spaces before closing block/break tags so adjacent lines don't glue together
    const spaced = raw
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/(p|div|li|ul|ol|h[1-6]|tr)>/gi, ' ');
    const doc = parser.parseFromString(spaced, 'text/html');
    const text = doc.body.textContent || '';
    return text.replace(/\s+/g, ' ').trim();
  }

  return raw
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|li|ul|ol|h[1-6]|tr)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanDomNode(node: Node, doc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return doc.createTextNode(node.textContent || '');
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as HTMLElement;
  const tagName = el.tagName.toUpperCase();

  if (DROP_COMPLETELY_TAGS.has(tagName)) {
    return null;
  }

  // Recursively clean children first
  const cleanedChildren: Node[] = [];
  for (const child of Array.from(el.childNodes)) {
    const cleanChild = cleanDomNode(child, doc);
    if (cleanChild) {
      cleanedChildren.push(cleanChild);
    }
  }

  // Unwrap unknown tags (like SPAN, FONT, H1-H6) into a fragment preserving text & safe inline children
  if (!ALLOWED_TAGS.has(tagName)) {
    const frag = doc.createDocumentFragment();
    for (const c of cleanedChildren) frag.appendChild(c);
    return frag;
  }

  // Handle anchor tags strictly
  if (tagName === 'A') {
    const safeHref = normalizeLinkUrl(el.getAttribute('href') || '');
    if (!safeHref) {
      const frag = doc.createDocumentFragment();
      for (const c of cleanedChildren) frag.appendChild(c);
      return frag;
    }
    const anchor = doc.createElement('a');
    anchor.setAttribute('href', safeHref);
    anchor.setAttribute('target', '_blank');
    anchor.setAttribute('rel', 'noopener noreferrer');
    for (const c of cleanedChildren) anchor.appendChild(c);
    return anchor;
  }

  if (tagName === 'BR') {
    return doc.createElement('br');
  }

  const cleanEl = doc.createElement(tagName.toLowerCase());
  for (const c of cleanedChildren) {
    cleanEl.appendChild(c);
  }
  return cleanEl;
}

export function sanitizeRichTextHtml(input: string | undefined | null): string {
  const raw = input || '';
  if (!raw.trim()) return '';

  // Fast path if no HTML tags or entities at all
  if (!/[<>]/.test(raw)) {
    return raw;
  }

  if (typeof DOMParser === 'undefined') {
    return stripHtmlToPlainText(raw);
  }

  const parser = new DOMParser();
  const parsed = parser.parseFromString(raw, 'text/html');
  const outDoc = document.implementation.createHTMLDocument('');
  const container = outDoc.createElement('div');

  for (const child of Array.from(parsed.body.childNodes)) {
    const cleaned = cleanDomNode(child, outDoc);
    if (cleaned) {
      container.appendChild(cleaned);
    }
  }

  const html = container.innerHTML.trim();
  if (!stripHtmlToPlainText(html)) {
    return '';
  }

  return html;
}

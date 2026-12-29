export interface EditorialHeadingItem {
  id: string;
  text: string;
  level: 2 | 3;
}

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function normalizeEditorialSlug(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/['’"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 140);
}

export function isValidEditorialSlug(slug: string): boolean {
  const clean = String(slug || '').trim();
  return clean.length >= 2 && clean.length <= 140 && SLUG_REGEX.test(clean);
}

export function stripHtmlToPlainText(html: string): string {
  return String(html || '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function estimateReadingTimeMinutes(htmlOrText: string): number {
  const plain = stripHtmlToPlainText(htmlOrText);
  if (!plain) return 1;
  const wordCount = plain.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(wordCount / 210));
}

const ALLOWED_TAGS = new Set([
  'p',
  'h2',
  'h3',
  'h4',
  'ul',
  'ol',
  'li',
  'blockquote',
  'strong',
  'b',
  'em',
  'i',
  'a',
  'img',
  'figure',
  'figcaption',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'code',
  'pre',
  'br',
  'hr',
  'div',
  'span',
]);

function isSafeEditorialUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('#')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function escapeHtmlAttr(val: string): string {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Strict XSS sanitizer for UrPlug editorial rich HTML.
 * Removes script/iframe/object/embed/style/form tags, strips inline event handlers,
 * blocks javascript:/data: URLs, and injects deterministic heading IDs for table of contents.
 */
export function sanitizeEditorialHtml(rawHtml: string): string {
  let cleaned = String(rawHtml || '');

  // Strip dangerous block tags entirely along with their inner payloads
  cleaned = cleaned.replace(
    /<(script|iframe|object|embed|svg|math|form|input|button|textarea|select|style|meta|link|base)\b[^>]*>[\s\S]*?<\/\1>/gi,
    ''
  );
  cleaned = cleaned.replace(
    /<(script|iframe|object|embed|svg|math|form|input|button|textarea|select|style|meta|link|base)\b[^>]*\/?>/gi,
    ''
  );

  // Strip HTML comments
  cleaned = cleaned.replace(/<!--[\s\S]*?-->/g, '');

  const usedHeadingIds = new Map<string, number>();

  cleaned = cleaned.replace(
    /<(\/?)([a-zA-Z0-9-]+)([^>]*)>/g,
    (fullMatch, slash, rawTagName, rawAttrs) => {
      const tag = String(rawTagName).toLowerCase();
      if (!ALLOWED_TAGS.has(tag)) {
        return '';
      }
      if (slash === '/') {
        if (tag === 'br' || tag === 'hr' || tag === 'img') return '';
        return `</${tag}>`;
      }

      const attrsOut: string[] = [];
      const attrRegex = /([a-zA-Z0-9:-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let match: RegExpExecArray | null;
      let hasAlt = false;

      while ((match = attrRegex.exec(rawAttrs || '')) !== null) {
        const attrName = String(match[1]).toLowerCase();
        const attrVal = String(match[2] ?? match[3] ?? match[4] ?? '');

        if (attrName.startsWith('on') || attrName === 'style' || attrName === 'srcdoc') {
          continue;
        }

        if (tag === 'a') {
          if (attrName === 'href' && isSafeEditorialUrl(attrVal)) {
            attrsOut.push(`href="${escapeHtmlAttr(attrVal)}"`);
            if (attrVal.startsWith('http://') || attrVal.startsWith('https://')) {
              if (!attrVal.includes('urplug.app')) {
                attrsOut.push('target="_blank"', 'rel="noopener noreferrer"');
              }
            }
          } else if (attrName === 'title' && attrVal.trim()) {
            attrsOut.push(`title="${escapeHtmlAttr(attrVal.trim())}"`);
          }
        } else if (tag === 'img') {
          if (attrName === 'src' && isSafeEditorialUrl(attrVal)) {
            attrsOut.push(`src="${escapeHtmlAttr(attrVal)}"`);
          } else if (attrName === 'alt') {
            hasAlt = true;
            attrsOut.push(`alt="${escapeHtmlAttr(attrVal)}"`);
          } else if (attrName === 'loading' && (attrVal === 'lazy' || attrVal === 'eager')) {
            attrsOut.push(`loading="${attrVal}"`);
          }
        } else if (attrName === 'id' && /^[a-zA-Z0-9_-]{1,80}$/.test(attrVal)) {
          attrsOut.push(`id="${escapeHtmlAttr(attrVal)}"`);
        } else if ((tag === 'th' || tag === 'td') && attrName === 'scope' && (attrVal === 'col' || attrVal === 'row')) {
          attrsOut.push(`scope="${attrVal}"`);
        }
      }

      if (tag === 'img') {
        if (!hasAlt) attrsOut.push('alt="UrPlug editorial illustration"');
        attrsOut.push('loading="lazy"');
      }

      const dedupedAttrs = Array.from(new Set(attrsOut));
      const attrStr = dedupedAttrs.length > 0 ? ` ${dedupedAttrs.join(' ')}` : '';
      return tag === 'br' || tag === 'hr' || tag === 'img'
        ? `<${tag}${attrStr} />`
        : `<${tag}${attrStr}>`;
    }
  );

  // Ensure every <h2> and <h3> without an id receives a deterministic anchor id
  cleaned = cleaned.replace(
    /<(h[23])([^>]*)>([\s\S]*?)<\/\1>/gi,
    (_m, tag: string, attrs: string, innerHtml: string) => {
      if (/\bid=/.test(attrs)) {
        return `<${tag}${attrs}>${innerHtml}</${tag}>`;
      }
      const text = stripHtmlToPlainText(innerHtml);
      let base = normalizeEditorialSlug(text) || 'section';
      const seenCount = usedHeadingIds.get(base) ?? 0;
      usedHeadingIds.set(base, seenCount + 1);
      const id = seenCount > 0 ? `${base}-${seenCount + 1}` : base;
      return `<${tag}${attrs} id="${id}">${innerHtml}</${tag}>`;
    }
  );

  return cleaned.trim();
}

export function extractHeadingsFromEditorialHtml(safeHtml: string): EditorialHeadingItem[] {
  const results: EditorialHeadingItem[] = [];
  const rx = /<h([23])[^>]*\bid=["']([^"']+)["'][^>]*>([\s\S]*?)<\/h\1>/gi;
  let match: RegExpExecArray | null;
  while ((match = rx.exec(safeHtml || '')) !== null) {
    const level = Number(match[1]) as 2 | 3;
    const id = String(match[2]);
    const text = stripHtmlToPlainText(match[3]);
    if (text) {
      results.push({ id, text, level });
    }
  }
  return results;
}

export function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

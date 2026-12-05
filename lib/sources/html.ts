// Co-authored-by: Claude Code <noreply@anthropic.com>
// Commune HTML → plain text a quote can be checked against, its title and
// its links. Regex-based on purpose (no dependency); good enough for the
// server-rendered pages Vaud communes publish.

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  shy: "",
  eacute: "é",
  egrave: "è",
  ecirc: "ê",
  euml: "ë",
  agrave: "à",
  acirc: "â",
  auml: "ä",
  ccedil: "ç",
  icirc: "î",
  iuml: "ï",
  ocirc: "ô",
  ouml: "ö",
  ucirc: "û",
  ugrave: "ù",
  uuml: "ü",
  Eacute: "É",
  Egrave: "È",
  Agrave: "À",
  Ccedil: "Ç",
  laquo: "«",
  raquo: "»",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  euro: "€",
  deg: "°",
  middot: "·",
  times: "×",
  oelig: "œ",
  OElig: "Œ",
  szlig: "ß",
  copy: "©",
  reg: "®",
  trade: "™",
  bull: "•",
  thinsp: " ",
  ensp: " ",
  emsp: " ",
};

export function decodeEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi,
    (all, code: string) => {
      if (code[0] === "#") {
        const n =
          code[1] === "x" || code[1] === "X"
            ? parseInt(code.slice(2), 16)
            : parseInt(code.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000
          ? String.fromCodePoint(n)
          : all;
      }
      return NAMED[code] ?? all;
    },
  );
}

/**
 * Applies `re` only up to the last ">": no tag can end after it. Patterns
 * like <x[^>]*> stay linear that way; otherwise every "<" with no ">" after
 * it would scan to the end of the page (quadratic on a hostile page).
 */
function replaceInTags(
  html: string,
  re: RegExp,
  by: string | ((match: string, ...groups: string[]) => string),
): string {
  const end = html.lastIndexOf(">") + 1;
  return (
    html.slice(0, end).replace(re, by as (m: string) => string) +
    html.slice(end)
  );
}

/** HTML comments removed; an unclosed one is left as it is. */
function removeComments(html: string): string {
  let out = "";
  let from = 0;
  for (;;) {
    const open = html.indexOf("<!--", from);
    if (open < 0) break;
    const close = html.indexOf("-->", open + 4);
    if (close < 0) break;
    out += html.slice(from, open);
    from = close + 3;
  }
  return out + html.slice(from);
}

/**
 * Every `<name …>…</name>` element of `names` replaced by `by` (no nesting:
 * an element ends at the first closing tag). Linear: once a name has no
 * closing tag left, its later openings are not searched again.
 */
function removeElements(
  html: string,
  names: readonly string[],
  by: string,
): string {
  const opening = new RegExp(`<(${names.join("|")})\\b`, "gi");
  const unclosed = new Set<string>();
  let out = "";
  let from = 0;
  for (let m = opening.exec(html); m; m = opening.exec(html)) {
    const name = (m[1] ?? "").toLowerCase();
    if (unclosed.has(name)) continue;
    const closing = new RegExp(`</${name}\\s*>`, "gi");
    closing.lastIndex = m.index + m[0].length;
    const close = closing.exec(html);
    if (!close) {
      unclosed.add(name);
      continue;
    }
    out += html.slice(from, m.index) + by;
    from = close.index + close[0].length;
    opening.lastIndex = from;
  }
  return out + html.slice(from);
}

/**
 * The content of the first element opened by `opening` and closed by
 * `closing` (which must have the g flag), or undefined.
 */
function firstElement(
  html: string,
  opening: RegExp,
  closing: RegExp,
): string | undefined {
  const end = html.lastIndexOf(">") + 1;
  const open = opening.exec(html.slice(0, end));
  if (!open) return undefined;
  const start = open.index + open[0].length;
  closing.lastIndex = start;
  const close = closing.exec(html);
  return close ? html.slice(start, close.index) : undefined;
}

/** Scripts, styles, SVG, templates and comments removed: never page text. */
export function stripNoise(html: string): string {
  return removeElements(
    removeComments(html),
    ["script", "style", "noscript", "svg", "template", "iframe"],
    "",
  );
}

function inlineText(html: string): string {
  return decodeEntities(replaceInTags(html, /<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

export function pageTitle(html: string): string {
  const title = firstElement(html, /<title[^>]*>/i, /<\/title>/gi);
  return title ? inlineText(title).slice(0, 200) : "";
}

/**
 * The readable text of a page: the <main> element when there is one,
 * without navigation, header and footer, one block per line.
 */
export function htmlToText(html: string): string {
  let body = stripNoise(html);
  const main = firstElement(body, /<main\b[^>]*>/i, /<\/main\s*>/gi);
  if (main && main.length > 500) body = main;
  body = removeElements(
    body,
    ["nav", "header", "footer", "aside", "form"],
    " ",
  );
  let markup = replaceInTags(body, /<br\s*\/?>/gi, "\n");
  markup = replaceInTags(markup, /<li\b[^>]*>/gi, "\n- ");
  markup = replaceInTags(
    markup,
    /<\/?(p|div|section|article|h[1-6]|ul|ol|li|table|tr|td|th|dl|dt|dd|blockquote)\b[^>]*>/gi,
    "\n",
  );
  const text = decodeEntities(replaceInTags(markup, /<[^>]+>/g, " "));
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t ]+/g, " ").trim())
    .filter((line) => line !== "" && line !== "-")
    .join("\n");
}

export type PageLink = { url: URL; text: string };

/** The href of an opening <a> tag, if quoted. */
function hrefOf(tag: string): string | undefined {
  const m = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
  return m ? (m[1] ?? m[2]) : undefined;
}

/**
 * Links of a page, resolved against `base`, http(s) only, no fragments.
 * A link ends at its closing tag or where the next one opens (as browsers
 * read unclosed anchors); a link still open at the end of the page is
 * dropped. One pass over the anchor tags, so linear in the page size.
 */
export function extractLinks(html: string, base: URL): PageLink[] {
  const links = new Map<string, PageLink>();
  const add = (rawHref: string, inner: string) => {
    const href = decodeEntities(rawHref).trim();
    if (!href || /^(mailto|tel|javascript):/i.test(href)) return;
    let url: URL;
    try {
      url = new URL(href, base);
    } catch {
      return;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") return;
    url.hash = "";
    const text = inlineText(inner).slice(0, 200);
    const existing = links.get(url.href);
    if (!existing || existing.text.length < text.length) {
      links.set(url.href, { url, text });
    }
  };

  const page = stripNoise(html);
  const tags = /<(\/?)a\b[^>]*>/gi;
  let open: { href: string; start: number } | undefined;
  for (const m of page.slice(0, page.lastIndexOf(">") + 1).matchAll(tags)) {
    if (open) add(open.href, page.slice(open.start, m.index));
    open = undefined;
    const href = m[1] === "" ? hrefOf(m[0]) : undefined;
    if (href !== undefined) {
      open = { href, start: m.index + m[0].length };
    }
  }
  return [...links.values()];
}

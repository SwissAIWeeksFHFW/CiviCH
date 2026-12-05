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

/** Scripts, styles, SVG, templates and comments removed: never page text. */
export function stripNoise(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(
      /<(script|style|noscript|svg|template|iframe)\b[\s\S]*?<\/\1\s*>/gi,
      "",
    );
}

function inlineText(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

export function pageTitle(html: string): string {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m?.[1] ? inlineText(m[1]).slice(0, 200) : "";
}

/**
 * The readable text of a page: the <main> element when there is one,
 * without navigation, header and footer, one block per line.
 */
export function htmlToText(html: string): string {
  let body = stripNoise(html);
  const main = /<main\b[^>]*>([\s\S]*?)<\/main\s*>/i.exec(body);
  if (main?.[1] && main[1].length > 500) body = main[1];
  body = body.replace(
    /<(nav|header|footer|aside|form)\b[\s\S]*?<\/\1\s*>/gi,
    " ",
  );
  const text = decodeEntities(
    body
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<li\b[^>]*>/gi, "\n- ")
      .replace(
        /<\/?(p|div|section|article|h[1-6]|ul|ol|li|table|tr|td|th|dl|dt|dd|blockquote)\b[^>]*>/gi,
        "\n",
      )
      .replace(/<[^>]+>/g, " "),
  );
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t ]+/g, " ").trim())
    .filter((line) => line !== "" && line !== "-")
    .join("\n");
}

export type PageLink = { url: URL; text: string };

/** Links of a page, resolved against `base`, http(s) only, no fragments. */
export function extractLinks(html: string, base: URL): PageLink[] {
  const links = new Map<string, PageLink>();
  const re =
    /<a\b[^>]*?\bhref\s*=\s*("([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a\s*>/gi;
  for (const m of stripNoise(html).matchAll(re)) {
    const href = decodeEntities(m[2] ?? m[3] ?? "").trim();
    if (!href || /^(mailto|tel|javascript):/i.test(href)) continue;
    let url: URL;
    try {
      url = new URL(href, base);
    } catch {
      continue;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") continue;
    url.hash = "";
    const text = inlineText(m[4] ?? "").slice(0, 200);
    const existing = links.get(url.href);
    if (!existing || existing.text.length < text.length) {
      links.set(url.href, { url, text });
    }
  }
  return [...links.values()];
}

// Co-authored-by: Claude Code <noreply@anthropic.com>
// Official pages for what our own snapshots don't cover (AI-drafted tier).
// No search engine and no API key: only a fixed allowlist of official sites,
// found the way a person would browse them.
//
// - ch.ch and sem.admin.ch publish a sitemap whose French URLs have
//   descriptive slugs ("…/grossesse-et-naissance/annonce-de-naissance/"):
//   the slugs are ranked with BM25 against the queries.
// - vd.ch's sub-sitemaps are disallowed by its robots.txt (cHash), so its
//   pages are reached by links: the home page, its theme hubs, then a
//   best-first walk along the links whose slug and text match the queries.
//
// robots.txt is read and obeyed on every host. Queries are generic
// procedure words written by Apertus, never the user's facts, and nothing
// here sends them anywhere: they only rank URLs we already fetched.
// Pure apart from `fetchPage`; never throws for a site that can't be read.
import { createHash } from "node:crypto";
import { createBm25, searchAll } from "@/lib/retrieval/bm25";
import type { CorpusPage } from "@/lib/retrieval/passages";
import type { FetchPage } from "./commune-sources";
import { decodeEntities, extractLinks, htmlToText, pageTitle } from "./html";
import { ALLOW_ALL, parseRobots, type Robots } from "./robots";
import { isAllowedUrl } from "./safe-fetch";

/** Pages returned for one search. */
export const MAX_WEB_PAGES = 4;
/** Pages read while looking, sitemaps, hubs and robots.txt aside. */
export const MAX_PAGE_FETCHES = 8;
/** Pages kept per site, so one site can't fill the plan. */
const PER_HOST = 2;
/** A page with fewer words has nothing to quote (e.g. built by JavaScript). */
const MIN_WORDS = 60;
/** Theme hubs of vd.ch read to find its sub-hubs. */
const MAX_HUBS = 14;

type SitemapSite = {
  host: string;
  sitemap: string;
  /** Which sitemap URLs are candidates (the French pages). */
  keep: (url: URL) => boolean;
};

export const SITEMAP_SITES: readonly SitemapSite[] = [
  {
    host: "www.ch.ch",
    sitemap: "https://www.ch.ch/sitemap.xml",
    keep: (u) => u.pathname.startsWith("/fr/"),
  },
  {
    host: "www.sem.admin.ch",
    sitemap: "https://www.sem.admin.ch/sitemap/fr.xml",
    keep: (u) => u.pathname.startsWith("/fr/"),
  },
];

export const CRAWL_HOME = "https://www.vd.ch/";

/** A URL worth reading, with the words that describe it. */
type Candidate = { url: URL; words: string };

export type OfficialSearchDeps = {
  fetchPage: FetchPage;
  now: () => Date;
};

export type OfficialSearch = {
  /** Up to MAX_WEB_PAGES official pages for the queries, best first. */
  search(
    queries: readonly string[],
    options?: { exclude?: readonly string[]; signal?: AbortSignal },
  ): Promise<CorpusPage[]>;
};

const sha256 = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");

/** "/fr/etrangers-en-suisse/naturalisation/" → "etrangers en suisse naturalisation". */
export function slugWords(url: URL): string {
  return decodeURIComponent(url.pathname)
    .replace(/\.[a-z]+$/i, "")
    .split(/[/_-]+/)
    .filter((part) => part && part !== "fr")
    .join(" ");
}

/** The <loc> URLs of a sitemap (urlset). */
export function sitemapUrls(xml: string): URL[] {
  const out: URL[] = [];
  for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    try {
      out.push(new URL(decodeEntities(m[1] ?? "")));
    } catch {
      // Not a URL: skip it.
    }
  }
  return out;
}

/** Files that are not web pages: their bytes are not text to quote. */
const NOT_A_PAGE =
  /\.(pdf|docx?|xlsx?|pptx?|odt|ods|zip|jpe?g|png|gif|svg|mp4|mp3)$/i;

/** A URL that can be a readable page (not a PDF, image or office file). */
export const isPageUrl = (url: URL) => !NOT_A_PAGE.test(url.pathname);

const canonical = (url: URL) => {
  const u = new URL(url.href);
  u.hash = "";
  u.search = "";
  return u.href.replace(/\/$/, "");
};

export function createOfficialSearch(deps: OfficialSearchDeps): OfficialSearch {
  const robotsByHost = new Map<string, Promise<Robots>>();
  const sitemapCandidates = new Map<string, Promise<Candidate[]>>();
  let hubCandidates: Promise<Candidate[]> | undefined;

  const sameHost = (host: string) => (h: string) => h === host;

  const robots = (host: string): Promise<Robots> => {
    let r = robotsByHost.get(host);
    if (!r) {
      r = deps
        .fetchPage(new URL(`https://${host}/robots.txt`), sameHost(host))
        .then((page) =>
          /^\s*</.test(page.body) ? ALLOW_ALL : parseRobots(page.body),
        )
        .catch(() => ALLOW_ALL);
      robotsByHost.set(host, r);
    }
    return r;
  };

  const allowed = async (url: URL) =>
    isAllowedUrl(url) &&
    (await robots(url.hostname)).allows(url.pathname + url.search);

  const fromSitemap = (site: SitemapSite): Promise<Candidate[]> => {
    let c = sitemapCandidates.get(site.host);
    if (!c) {
      c = (async () => {
        const url = new URL(site.sitemap);
        if (!(await allowed(url))) return [];
        const page = await deps.fetchPage(url, sameHost(site.host));
        const r = await robots(site.host);
        return sitemapUrls(page.body)
          .filter(
            (u) =>
              u.hostname === site.host &&
              site.keep(u) &&
              isAllowedUrl(u) &&
              r.allows(u.pathname),
          )
          .map((u) => ({ url: u, words: slugWords(u) }));
      })().catch(() => {
        sitemapCandidates.delete(site.host);
        return [];
      });
      sitemapCandidates.set(site.host, c);
    }
    return c;
  };

  /** vd.ch's links two levels down: the home page's theme hubs and theirs. */
  const fromHubs = (): Promise<Candidate[]> => {
    if (!hubCandidates) {
      hubCandidates = (async () => {
        const home = new URL(CRAWL_HOME);
        const onSite = sameHost(home.hostname);
        if (!(await allowed(home))) return [];
        const homePage = await deps.fetchPage(home, onSite);
        const links = await siteLinks(homePage.body, home);
        const hubs = links
          .filter((l) => /^\/[a-z0-9-]+\/?$/i.test(l.url.pathname))
          .slice(0, MAX_HUBS);
        const pages = await Promise.all(
          hubs.map((h) =>
            deps.fetchPage(h.url, onSite).then(
              (p) => siteLinks(p.body, h.url),
              () => [] as Candidate[],
            ),
          ),
        );
        return dedupe([...links, ...pages.flat()]);
      })().catch(() => {
        hubCandidates = undefined;
        return [];
      });
    }
    return hubCandidates;
  };

  /** Same-site links of a page that robots.txt lets us read. */
  async function siteLinks(html: string, base: URL): Promise<Candidate[]> {
    const r = await robots(base.hostname);
    return extractLinks(html, base)
      .filter(
        (l) =>
          l.url.hostname === base.hostname &&
          isAllowedUrl(l.url) &&
          l.url.search === "" &&
          r.allows(l.url.pathname),
      )
      .map((l) => ({
        url: l.url,
        words: `${l.text} ${slugWords(l.url)}`,
      }));
  }

  return {
    async search(queries, options = {}) {
      const terms = queries.filter((q) => q.trim() !== "");
      if (terms.length === 0) return [];
      const lists = await Promise.all([
        ...SITEMAP_SITES.map(fromSitemap),
        fromHubs(),
      ]);
      // Pages we already hold (known sources) are not read again.
      const seen = new Set<string>(
        (options.exclude ?? []).flatMap((u) => {
          try {
            return [canonical(new URL(u))];
          } catch {
            return [];
          }
        }),
      );
      const rank = (candidates: Candidate[], limit: number) =>
        searchAll(
          createBm25(candidates, (c) => c.words),
          terms,
          limit,
          (c) => c.url.href,
        ).map((h) => h.item);

      // Best first; a vd.ch page read on the way adds its best link next.
      const queue = rank(dedupe(lists.flat()), 16);
      const pages: CorpusPage[] = [];
      const perHost = new Map<string, number>();
      let fetches = 0;

      while (
        queue.length > 0 &&
        pages.length < MAX_WEB_PAGES &&
        fetches < MAX_PAGE_FETCHES
      ) {
        if (options.signal?.aborted) throw options.signal.reason;
        const next = queue.shift()!;
        const key = canonical(next.url);
        if (seen.has(key)) continue;
        seen.add(key);
        const host = next.url.hostname;
        if ((perHost.get(host) ?? 0) >= PER_HOST) continue;
        if (!isPageUrl(next.url) || !(await allowed(next.url))) continue;

        fetches++;
        let html: string;
        let finalUrl: URL;
        try {
          const page = await deps.fetchPage(next.url, sameHost(host));
          // Only HTML is read: a PDF's bytes would reach the model as noise.
          if (page.contentType && !/html/i.test(page.contentType)) continue;
          html = page.body;
          finalUrl = new URL(page.finalUrl);
          if (!isPageUrl(finalUrl)) continue;
        } catch {
          continue;
        }
        seen.add(canonical(finalUrl));

        if (host === new URL(CRAWL_HOME).hostname) {
          const children = rank(
            (await siteLinks(html, finalUrl)).filter(
              (c) => !seen.has(canonical(c.url)),
            ),
            2,
          );
          queue.unshift(...children);
        }

        const text = htmlToText(html);
        if (text.split(/\s+/).length < MIN_WORDS) continue;
        if (pages.some((p) => p.text === text)) continue;
        perHost.set(host, (perHost.get(host) ?? 0) + 1);
        pages.push({
          id: `web-${pages.length + 1}`,
          title: pageTitle(html) || slugWords(finalUrl) || host,
          url: finalUrl.href,
          origin: "web",
          fetched: deps.now().toISOString(),
          sha256: sha256(text),
          text,
        });
      }
      return pages;
    },
  };
}

function dedupe(candidates: Candidate[]): Candidate[] {
  const byUrl = new Map<string, Candidate>();
  for (const c of candidates) {
    const key = canonical(c.url);
    const seen = byUrl.get(key);
    if (!seen || seen.words.length < c.words.length) byUrl.set(key, c);
  }
  return [...byUrl.values()];
}

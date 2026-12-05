// Co-authored-by: Claude Code <noreply@anthropic.com>
// A commune's official pages for a move, fetched live (ARCHITECTURE.md
// section 5, stage 7c): find the site, read robots.txt, rank the home
// page's links, read the best pages and one level below, and return them as
// text snapshots the generated steps can quote. Pure apart from `fetchPage`.
import { createHash } from "node:crypto";
import {
  onSite,
  siteCandidates,
  communeSlug,
  siteDomain,
} from "./commune-site";
import { extractLinks, htmlToText, pageTitle, type PageLink } from "./html";
import { rankLinks, type RankFocus } from "./rank-links";
import { ALLOW_ALL, parseRobots, type Robots } from "./robots";
import { isAllowedUrl, type FetchedPage } from "./safe-fetch";

/** Content pages per commune. */
export const MAX_PAGES = 5;
/** Page fetches per commune, home pages included, robots.txt aside. */
export const MAX_FETCHES = 6;
/** Pages read from the home page's links before going one level deeper. */
const FIRST_LEVEL = 3;
/** A page with fewer words has nothing to quote (e.g. built by JavaScript). */
const MIN_WORDS = 40;

export type PageSnapshot = {
  /** Source id the generated steps cite, e.g. "morges-web-1". */
  id: string;
  url: string;
  title: string;
  /** ISO date-time of the fetch. */
  fetched: string;
  /** sha256 of `text`, the exact text quotes are checked against. */
  sha256: string;
  text: string;
};

export type CommuneSources =
  | { ok: true; commune: string; site: string; pages: PageSnapshot[] }
  | {
      ok: false;
      commune: string;
      reason: "no_site" | "blocked_by_robots" | "unreadable";
    };

export type FetchPage = (
  url: URL,
  allowHost: (host: string) => boolean,
) => Promise<FetchedPage>;

export type CommuneSourcesDeps = { fetchPage: FetchPage; now: () => Date };

const sha256 = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");

const isHtml = (page: FetchedPage) =>
  /html|xml/i.test(page.contentType) || page.contentType === "";

async function readRobots(
  home: URL,
  fetchPage: FetchPage,
  allowHost: (h: string) => boolean,
): Promise<Robots> {
  try {
    const page = await fetchPage(new URL("/robots.txt", home), allowHost);
    // Some servers send robots.txt as text/html; an HTML page (a "not found"
    // page served with 200) is not a robots file.
    return /^\s*</.test(page.body) ? ALLOW_ALL : parseRobots(page.body);
  } catch {
    // No robots.txt (or unreadable): nothing is disallowed.
    return ALLOW_ALL;
  }
}

export async function fetchCommuneSources(
  commune: string,
  deps: CommuneSourcesDeps,
  /** Rank the pages for this role and user (#186). */
  focus: RankFocus = {},
): Promise<CommuneSources> {
  const candidates = siteCandidates(commune);
  let blockedByRobots = false;
  let fetches = 0;
  const left = () => MAX_FETCHES - fetches;
  const fetchPage: FetchPage = (url, allowHost) => {
    fetches++;
    return deps.fetchPage(url, allowHost);
  };

  for (const home of candidates) {
    if (left() <= 0) break;
    const domain = siteDomain(home.hostname);
    const allowHost = (host: string) => onSite(host, domain);
    const robots = await readRobots(home, deps.fetchPage, allowHost);
    if (!robots.allows("/")) {
      blockedByRobots = true;
      continue;
    }
    let homePage: FetchedPage;
    try {
      homePage = await fetchPage(home, allowHost);
    } catch {
      continue;
    }
    if (!isHtml(homePage)) continue;

    const seen = new Set<string>([home.href, homePage.finalUrl]);
    /** Final URLs already read, so two links to one page count once. */
    const readUrls = new Set<string>([homePage.finalUrl]);
    const usable = (links: PageLink[]) =>
      rankLinks(
        links.filter(
          (l) =>
            isAllowedUrl(l.url) &&
            allowHost(l.url.hostname) &&
            robots.allows(l.url.pathname) &&
            !seen.has(l.url.href),
        ),
        focus,
      );

    const pages: { page: FetchedPage; text: string }[] = [];
    const read = async (links: PageLink[]) => {
      const results = await Promise.all(
        links.map(async (link) => {
          seen.add(link.url.href);
          try {
            const page = await fetchPage(link.url, allowHost);
            if (!isHtml(page) || readUrls.has(page.finalUrl)) return null;
            readUrls.add(page.finalUrl);
            const text = htmlToText(page.body);
            return text.split(/\s+/).length >= MIN_WORDS
              ? { page, text }
              : null;
          } catch {
            return null;
          }
        }),
      );
      for (const r of results) if (r && pages.length < MAX_PAGES) pages.push(r);
    };

    const home$ = new URL(homePage.finalUrl);
    await read(
      usable(extractLinks(homePage.body, home$)).slice(
        0,
        Math.min(FIRST_LEVEL, left()),
      ),
    );
    if (pages.length < MAX_PAGES) {
      const deeper = usable(
        pages.flatMap(({ page }) =>
          extractLinks(page.body, new URL(page.finalUrl)),
        ),
      );
      await read(deeper.slice(0, Math.min(MAX_PAGES - pages.length, left())));
    }

    if (pages.length === 0) return { ok: false, commune, reason: "unreadable" };
    const fetched = deps.now().toISOString();
    const slug = communeSlug(commune);
    return {
      ok: true,
      commune,
      site: home$.origin,
      pages: pages.map(({ page, text }, i) => ({
        id: `${slug}-web-${i + 1}`,
        url: page.finalUrl,
        title: pageTitle(page.body) || page.finalUrl,
        fetched,
        sha256: sha256(text),
        text,
      })),
    };
  }

  return {
    ok: false,
    commune,
    reason: blockedByRobots ? "blocked_by_robots" : "no_site",
  };
}

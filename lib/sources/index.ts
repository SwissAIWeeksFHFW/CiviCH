// Co-authored-by: Claude Code <noreply@anthropic.com>
// Live commune pages for a plan (ARCHITECTURE.md section 5, stage 7c),
// wired to the environment: mock mode replays fixtures/web/, record mode
// fetches live and records, otherwise live with an in-memory page cache.
// Logs carry counts and durations only: never URLs or commune names.
import "server-only";
import { getServerEnv } from "@/lib/env";
import {
  fetchCommuneSources,
  type CommuneSources,
  type FetchPage,
} from "./commune-sources";
import { createOfficialSearch, type OfficialSearch } from "./official-search";
import { createPageCache } from "./page-cache";
import type { RankFocus } from "./rank-links";
import { recordingFetchPage, replayFetchPage } from "./recording";
import { httpsTransport, safeFetch } from "./safe-fetch";

export type { CommuneSources, PageSnapshot } from "./commune-sources";
export type { OfficialSearch } from "./official-search";
export type { RankFocus } from "./rank-links";

/** Pages are public and change rarely; keep them for an hour per URL. */
const cache = createPageCache({
  ttlMs: 60 * 60 * 1000,
  maxEntries: 100,
  maxChars: 20_000_000,
});

function liveFetchPage(): FetchPage {
  const transport = httpsTransport();
  return (url, allowHost) =>
    cache.get(url.href, () => safeFetch(url, { transport, allowHost }));
}

function fetchPageForEnv(): FetchPage {
  const env = getServerEnv();
  if (env.mock) return replayFetchPage();
  return env.record ? recordingFetchPage(liveFetchPage()) : liveFetchPage();
}

/** A commune's official pages for a move, or why they couldn't be read. */
export async function getCommuneSources(
  commune: string,
  focus: RankFocus = {},
  now: () => Date = () => new Date(),
): Promise<CommuneSources> {
  const started = Date.now();
  const result = await fetchCommuneSources(
    commune,
    { fetchPage: fetchPageForEnv(), now },
    focus,
  );
  console.info(
    JSON.stringify({
      event: "sources.commune",
      outcome: result.ok ? "ok" : result.reason,
      pages: result.ok ? result.pages.length : 0,
      ms: Date.now() - started,
    }),
  );
  return result;
}

/** Sitemaps and hub links are kept this long before they are read again. */
const SEARCH_TTL_MS = 24 * 60 * 60 * 1000;
let search: { at: number; instance: OfficialSearch } | undefined;

/**
 * Official pages (ch.ch, sem.admin.ch, vd.ch) for the queries, for the
 * AI-drafted tier. Mock mode replays fixtures/web/: a page without a
 * recording is skipped, so the search may come back empty.
 */
export async function searchOfficialPages(
  queries: readonly string[],
  options: { exclude?: readonly string[]; signal?: AbortSignal } = {},
) {
  const now = Date.now();
  if (!search || now - search.at > SEARCH_TTL_MS) {
    search = {
      at: now,
      instance: createOfficialSearch({
        fetchPage: fetchPageForEnv(),
        now: () => new Date(),
      }),
    };
  }
  const started = Date.now();
  const pages = await search.instance.search(queries, options);
  console.info(
    JSON.stringify({
      event: "sources.official_search",
      queries: queries.length,
      pages: pages.length,
      ms: Date.now() - started,
    }),
  );
  return pages;
}

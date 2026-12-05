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
import { recordingFetchPage, replayFetchPage } from "./recording";
import { httpsTransport, safeFetch, type FetchedPage } from "./safe-fetch";

export type { CommuneSources, PageSnapshot } from "./commune-sources";

/** Pages are public and change rarely; keep them for an hour per URL. */
const CACHE_TTL_MS = 60 * 60 * 1000;
const cache = new Map<string, { at: number; page: Promise<FetchedPage> }>();

function liveFetchPage(): FetchPage {
  const transport = httpsTransport();
  return (url, allowHost) => {
    const hit = cache.get(url.href);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.page;
    const page = safeFetch(url, { transport, allowHost });
    cache.set(url.href, { at: Date.now(), page });
    page.catch(() => cache.delete(url.href));
    return page;
  };
}

function fetchPageForEnv(): FetchPage {
  const env = getServerEnv();
  if (env.mock) return replayFetchPage();
  return env.record ? recordingFetchPage(liveFetchPage()) : liveFetchPage();
}

/** A commune's official pages for a move, or why they couldn't be read. */
export async function getCommuneSources(
  commune: string,
  now: () => Date = () => new Date(),
): Promise<CommuneSources> {
  const started = Date.now();
  const result = await fetchCommuneSources(commune, {
    fetchPage: fetchPageForEnv(),
    now,
  });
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

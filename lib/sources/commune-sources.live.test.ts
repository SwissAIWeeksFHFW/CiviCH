// Co-authored-by: Claude Code <noreply@anthropic.com>
// Live check against real commune sites, skipped unless SOURCES_LIVE=1.
// With SOURCES_RECORD=1 it also writes the pages to fixtures/web/ for mock
// mode (public pages only, no user data). Pages already recorded are
// reused; delete their files in fixtures/web/ to fetch them again.
//
//   SOURCES_LIVE=1 [SOURCES_RECORD=1] SOURCES_COMMUNES="Morges,Lausanne" \
//     pnpm vitest run lib/sources/commune-sources.live.test.ts
import { describe, expect, it } from "vitest";
import { fetchCommuneSources } from "./commune-sources";
import { recordingFetchPage } from "./recording";
import { httpsTransport, safeFetch } from "./safe-fetch";

const live = process.env.SOURCES_LIVE === "1";
const communes = (process.env.SOURCES_COMMUNES ?? "Morges,Lausanne")
  .split(",")
  .map((c) => c.trim())
  .filter(Boolean);

describe.skipIf(!live)("commune sources, live", () => {
  const transport = httpsTransport();
  const fetchLive = (url: URL, allowHost: (h: string) => boolean) =>
    safeFetch(url, { transport, allowHost });
  const fetchPage =
    process.env.SOURCES_RECORD === "1"
      ? recordingFetchPage(fetchLive)
      : fetchLive;

  for (const commune of communes) {
    it(`reads ${commune}'s official pages`, { timeout: 120_000 }, async () => {
      const result = await fetchCommuneSources(commune, {
        fetchPage,
        now: () => new Date(),
      });
      process.stderr.write(
        `${JSON.stringify([
          commune,
          result.ok
            ? result.pages.map(
                (p) => `${p.url} (${p.text.split(/\s+/).length} words)`,
              )
            : result.reason,
        ])}\n`,
      );
      expect(result.ok).toBe(true);
    });
  }
});

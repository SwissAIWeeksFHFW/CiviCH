// Co-authored-by: Claude Code <noreply@anthropic.com>
// Live check of the official-site search against ch.ch, sem.admin.ch and
// vd.ch, skipped unless SOURCES_LIVE=1. Queries are generic procedure words.
//
//   SOURCES_LIVE=1 SOURCES_QUERIES="annonce de naissance;allocations familiales" \
//     pnpm vitest run lib/sources/official-search.live.test.ts
import { describe, expect, it } from "vitest";
import { createOfficialSearch } from "./official-search";
import { httpsTransport, safeFetch } from "./safe-fetch";

const live = process.env.SOURCES_LIVE === "1";
const queries = (
  process.env.SOURCES_QUERIES ??
  "annonce de naissance;allocations familiales naissance;état civil naissance Vaud"
)
  .split(";")
  .map((q) => q.trim())
  .filter(Boolean);

describe.skipIf(!live)("official search, live", () => {
  it("finds official pages for the queries", { timeout: 180_000 }, async () => {
    const transport = httpsTransport();
    const search = createOfficialSearch({
      fetchPage: (url, allowHost) => safeFetch(url, { transport, allowHost }),
      now: () => new Date(),
    });
    const pages = await search.search(queries);
    process.stderr.write(
      `${JSON.stringify(
        pages.map(
          (p) => `${p.url} · ${p.title} (${p.text.split(/\s+/).length} words)`,
        ),
        null,
        2,
      )}\n`,
    );
    expect(pages.length).toBeGreaterThan(0);
  });
});

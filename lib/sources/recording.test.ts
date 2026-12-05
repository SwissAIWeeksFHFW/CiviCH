// Co-authored-by: Claude Code <noreply@anthropic.com>
// The recorded pages in fixtures/web/ replay Giulia's two communes offline.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fetchCommuneSources } from "./commune-sources";
import {
  pageFileName,
  RecordedPageSchema,
  replayFetchPage,
  WEB_FIXTURES_DIR,
} from "./recording";

describe("fixtures/web", () => {
  it("every file parses and is filed under its URL's hash", () => {
    for (const file of readdirSync(WEB_FIXTURES_DIR)) {
      if (!file.endsWith(".json")) continue;
      const page = RecordedPageSchema.parse(
        JSON.parse(readFileSync(path.join(WEB_FIXTURES_DIR, file), "utf8")),
      );
      expect(pageFileName(page.url)).toBe(file);
      expect(page.body).not.toMatch(/<script\b/i);
    }
  });

  it.each(["Morges", "Lausanne"])(
    "replays %s's population office pages offline",
    async (commune) => {
      const result = await fetchCommuneSources(commune, {
        fetchPage: replayFetchPage(),
        now: () => new Date("2026-12-05T10:00:00Z"),
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.pages.length).toBeGreaterThanOrEqual(3);
      expect(
        result.pages.some((p) => /habitants|population/i.test(p.url + p.title)),
      ).toBe(true);
    },
  );

  it("treats a commune without recordings as unreachable", async () => {
    const result = await fetchCommuneSources("Renens", {
      fetchPage: replayFetchPage(),
      now: () => new Date(),
    });
    expect(result).toMatchObject({ ok: false, reason: "no_site" });
  });
});

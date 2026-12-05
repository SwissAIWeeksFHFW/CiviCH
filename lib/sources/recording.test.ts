// Co-authored-by: Claude Code <noreply@anthropic.com>
// The recorded pages in fixtures/web/ replay Giulia's two communes offline.
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fetchCommuneSources } from "./commune-sources";
import {
  pageFileName,
  RecordedPageSchema,
  recordingFetchPage,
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

  it.each([
    ["Morges", "from"],
    ["Lausanne", "to"],
  ] as const)(
    "replays %s's population office pages offline (%s)",
    async (commune, role) => {
      const result = await fetchCommuneSources(
        commune,
        {
          fetchPage: replayFetchPage(),
          now: () => new Date("2026-12-05T10:00:00Z"),
        },
        { role, foreign: true },
      );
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

describe("recordingFetchPage", () => {
  const allow = () => true;
  const livePage = (url: URL) => ({
    url: url.href,
    finalUrl: url.href,
    status: 200,
    contentType: "text/html",
    body: "<p>live</p><script>x()</script>",
  });

  it("records a page it hasn't seen, without scripts", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "civich-web-"));
    let calls = 0;
    const fetchPage = recordingFetchPage(
      async (url) => {
        calls++;
        return livePage(url);
      },
      dir,
      () => "2026-12-05",
    );
    const url = new URL("https://www.example.ch/a");
    const page = await fetchPage(url, allow);
    expect(page.body).toBe("<p>live</p>");
    expect(calls).toBe(1);
    expect(existsSync(path.join(dir, pageFileName(url.href)))).toBe(true);
  });

  it("reuses a recorded page, so record mode sees what mock mode sees", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "civich-web-"));
    const url = new URL("https://www.example.ch/b");
    writeFileSync(
      path.join(dir, pageFileName(url.href)),
      JSON.stringify({
        ...livePage(url),
        body: "<p>recorded</p>",
        recorded: "2026-12-01",
      }),
    );
    let calls = 0;
    const fetchPage = recordingFetchPage(async (u) => {
      calls++;
      return livePage(u);
    }, dir);
    expect((await fetchPage(url, allow)).body).toBe("<p>recorded</p>");
    expect(calls).toBe(0);
  });
});

// Co-authored-by: Claude Code <noreply@anthropic.com>
// Recorded commune pages for mock mode (fixtures/web/), like the Apertus
// recordings: one file per requested URL, named by its sha256. Bodies are
// stored without scripts and styles (never page text), so files stay small.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { stripNoise } from "./html";
import { SourceFetchError, type FetchedPage } from "./safe-fetch";
import type { FetchPage } from "./commune-sources";

export const WEB_FIXTURES_DIR = path.join(process.cwd(), "fixtures", "web");

export const RecordedPageSchema = z.object({
  url: z.string().url(),
  recorded: z.string(),
  finalUrl: z.string().url(),
  status: z.number().int(),
  contentType: z.string(),
  body: z.string(),
});

export const pageFileName = (url: string) =>
  `${createHash("sha256").update(url, "utf8").digest("hex")}.json`;

/** Mock mode: answer from fixtures/web/, or fail like an unreachable site. */
export function replayFetchPage(dir = WEB_FIXTURES_DIR): FetchPage {
  return async (url) => {
    let raw: string;
    try {
      raw = readFileSync(path.join(dir, pageFileName(url.href)), "utf8");
    } catch {
      throw new SourceFetchError("network");
    }
    const page = RecordedPageSchema.parse(JSON.parse(raw));
    return {
      url: page.url,
      finalUrl: page.finalUrl,
      status: page.status,
      contentType: page.contentType,
      body: page.body,
    };
  };
}

/**
 * Record mode: answer from an existing recording when there is one (so the
 * pages, and the Apertus requests built from them, match mock mode),
 * otherwise fetch live and keep the page for mock mode.
 */
export function recordingFetchPage(
  live: FetchPage,
  dir = WEB_FIXTURES_DIR,
  today = () => new Date().toISOString().slice(0, 10),
): FetchPage {
  const replay = replayFetchPage(dir);
  return async (url, allowHost) => {
    if (existsSync(path.join(dir, pageFileName(url.href)))) {
      return replay(url, allowHost);
    }
    const page: FetchedPage = await live(url, allowHost);
    mkdirSync(dir, { recursive: true });
    const stored = { ...page, body: stripNoise(page.body), recorded: today() };
    writeFileSync(
      path.join(dir, pageFileName(url.href)),
      `${JSON.stringify(RecordedPageSchema.parse(stored), null, 2)}\n`,
    );
    return { ...page, body: stored.body };
  };
}

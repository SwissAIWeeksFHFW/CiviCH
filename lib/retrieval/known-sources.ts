// Co-authored-by: Claude Code <noreply@anthropic.com>
// The official pages we already hold: every packs/<id>/sources.json snapshot
// (rule-checked packs and source-only sets alike), as one searchable corpus
// for the AI-drafted tier. Loaded once per server process; snapshots are
// verified against their sha256 by loadSourceSet, so a drifted file fails.
import "server-only";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { loadSourceSet } from "@/lib/engine/load-source-set";
import { type CorpusPage, createPassageIndex } from "./passages";

export type KnownSources = {
  pages: CorpusPage[];
  index: ReturnType<typeof createPassageIndex>;
};

/** Every source set in `packsDir`, deduplicated by source id (first wins). */
export async function loadKnownSources(
  packsDir = path.join(process.cwd(), "packs"),
): Promise<KnownSources> {
  const entries = await readdir(packsDir, { withFileTypes: true });
  const ids: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const files = await readdir(path.join(packsDir, entry.name));
    if (files.includes("sources.json")) ids.push(entry.name);
  }
  ids.sort();

  const pages = new Map<string, CorpusPage>();
  for (const id of ids) {
    const set = await loadSourceSet(id, { packsDir });
    for (const source of set.sources) {
      const text = set.snapshots[source.id];
      if (text === undefined || pages.has(source.id)) continue;
      pages.set(source.id, {
        id: source.id,
        title: source.title,
        url: source.url,
        origin: "known",
        fetched: source.fetched,
        sha256: source.sha256,
        text,
      });
    }
  }
  const list = [...pages.values()];
  return { pages: list, index: createPassageIndex(list) };
}

let cached: Promise<KnownSources> | undefined;

/** loadKnownSources, once per process; a failed load is retried next time. */
export function knownSources(): Promise<KnownSources> {
  if (!cached) {
    cached = loadKnownSources();
    cached.catch(() => {
      cached = undefined;
    });
  }
  return cached;
}

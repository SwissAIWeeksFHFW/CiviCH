// Co-authored-by: Claude Code <noreply@anthropic.com>
// Official pages cut into passages for search, and the passages found put
// back together per page for the model. Pure.
import { createBm25, searchAll } from "./bm25";

/** An official page whose text quotes are checked against. */
export type CorpusPage = {
  id: string;
  title: string;
  url: string;
  origin: "known" | "web";
  /** ISO date or date-time of the fetch. */
  fetched: string;
  /** sha256 of `text`. */
  sha256: string;
  text: string;
};

export type Passage = {
  pageId: string;
  /** Position of the passage in its page, for page order. */
  index: number;
  text: string;
};

/** Target passage length in characters; a longer line stays whole. */
export const PASSAGE_CHARS = 700;

/** A page's lines grouped into passages of about PASSAGE_CHARS characters. */
export function toPassages(page: Pick<CorpusPage, "id" | "text">): Passage[] {
  const out: Passage[] = [];
  let lines: string[] = [];
  let size = 0;
  const flush = () => {
    if (lines.length === 0) return;
    out.push({ pageId: page.id, index: out.length, text: lines.join("\n") });
    lines = [];
    size = 0;
  };
  for (const raw of page.text.split(/\n+/)) {
    const line = raw.trim();
    if (!line) continue;
    if (size > 0 && size + line.length > PASSAGE_CHARS) flush();
    lines.push(line);
    size += line.length + 1;
  }
  flush();
  return out;
}

export function createPassageIndex(pages: readonly CorpusPage[]) {
  const titles = new Map(pages.map((p) => [p.id, p.title]));
  // The page title goes with every passage: it often names the procedure.
  const index = createBm25(
    pages.flatMap((p) => toPassages(p)),
    (passage) => `${titles.get(passage.pageId) ?? ""}\n${passage.text}`,
  );
  return {
    size: index.size,
    search(queries: readonly string[], limit: number): Passage[] {
      return searchAll(
        index,
        queries,
        limit,
        (p) => `${p.pageId}#${p.index}`,
      ).map((hit) => hit.item);
    },
  };
}

/** The pages the passages come from, each with its passages in page order. */
export function groupByPage(
  passages: readonly Passage[],
  pages: readonly CorpusPage[],
): { page: CorpusPage; passages: Passage[] }[] {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const groups = new Map<string, Passage[]>();
  for (const passage of passages) {
    const list = groups.get(passage.pageId) ?? [];
    list.push(passage);
    groups.set(passage.pageId, list);
  }
  return [...groups].flatMap(([id, list]) => {
    const page = byId.get(id);
    return page
      ? [{ page, passages: [...list].sort((a, b) => a.index - b.index) }]
      : [];
  });
}

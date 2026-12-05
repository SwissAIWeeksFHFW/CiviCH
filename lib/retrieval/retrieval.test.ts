// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { createBm25, searchAll, tokenize } from "./bm25";
import { loadKnownSources } from "./known-sources";
import {
  type CorpusPage,
  createPassageIndex,
  groupByPage,
  PASSAGE_CHARS,
  toPassages,
} from "./passages";

const page = (id: string, text: string, title = id): CorpusPage => ({
  id,
  title,
  url: `https://www.example.ch/${id}`,
  origin: "known",
  fetched: "2026-12-04",
  sha256: "0".repeat(64),
  text,
});

describe("tokenize", () => {
  it("folds case and accents, drops stopwords and plural endings", () => {
    expect(tokenize("Les Conditions de la Naturalisation ordinaire")).toEqual([
      "condition",
      "naturalisation",
      "ordinaire",
    ]);
    expect(tokenize("Déclaration d'arrivée")).toEqual([
      "declaration",
      "arrivee",
    ]);
    // Short words keep their ending.
    expect(tokenize("permis B")).toEqual(["permis"]);
  });
});

describe("createBm25", () => {
  const docs = [
    "déclarer la naissance de votre enfant à l'état civil",
    "changer d'adresse auprès du contrôle des habitants",
    "naissance allocations familiales caisse",
  ];
  const index = createBm25(docs, (d) => d);

  it("ranks matching documents first and leaves out the rest", () => {
    const hits = index.search("naissance enfant", 10);
    expect(hits.map((h) => h.item)).toEqual([docs[0], docs[2]]);
  });

  it("returns nothing for a query of stopwords only", () => {
    expect(index.search("de la et", 10)).toEqual([]);
  });

  it("gives every query its own best hit in searchAll", () => {
    const hits = searchAll(index, ["naissance", "adresse"], 2, (d) => d);
    expect(hits.map((h) => h.item)).toContain(docs[1]);
  });
});

describe("passages", () => {
  it("groups lines into passages of about PASSAGE_CHARS", () => {
    const line = "x".repeat(300);
    const passages = toPassages(page("p", [line, line, line].join("\n")));
    expect(passages).toHaveLength(2);
    expect(passages.every((p) => p.text.length <= PASSAGE_CHARS + 300)).toBe(
      true,
    );
  });

  it("finds passages by page title and text, then groups them by page", () => {
    const pages = [
      page("a", "Première ligne.\nLe permis C est requis.", "Naturalisation"),
      page("b", "Rien à voir ici.", "Chiens"),
    ];
    const index = createPassageIndex(pages);
    const found = index.search(["naturalisation"], 5);
    expect(found.map((p) => p.pageId)).toEqual(["a"]);
    const groups = groupByPage(found, pages);
    expect(groups.map((g) => g.page.id)).toEqual(["a"]);
  });
});

describe("loadKnownSources", () => {
  it("loads every pack's snapshots and finds the citizenship pages", async () => {
    const known = await loadKnownSources();
    const ids = known.pages.map((p) => p.id);
    expect(ids).toContain("vd-naturalisation-prestation");
    expect(ids).toContain("vd-changement-adresse");
    expect(new Set(ids).size).toBe(ids.length);
    const hits = known.index.search(
      ["conditions naturalisation ordinaire Vaud"],
      5,
    );
    const pageIds = new Set(hits.map((h) => h.pageId));
    expect(
      [...pageIds].some(
        (id) => id.includes("naturalisation") || id.includes("nationalite"),
      ),
    ).toBe(true);
  });
});

// Co-authored-by: Claude Code <noreply@anthropic.com>
// Keyword search for the AI-drafted tier: BM25 over short French (or
// English) texts. Pure and deterministic, no dependencies: the same corpus
// and query always give the same ranking, so a plan can be re-run.

/** Words too common to tell two passages apart. */
const STOPWORDS = new Set(
  (
    "a au aux avec ce ces dans de des du elle en et eux il je la le les leur lui ma mais me meme mes " +
    "moi mon ne nos notre nous on ou par pas pour qu que qui sa se ses son sur ta te tes toi ton tu " +
    "un une vos votre vous c d j l m n s t y ete etre avoir fait faire est sont peut doit cette cet " +
    "plus tout tous toute toutes si ainsi lors dont ni comme apres avant entre chez sans sous " +
    "the of and to in for on with by an be is are or as at from that this it your you can do"
  ).split(" "),
);

/**
 * Lowercase, accents folded, split on anything that is not a letter or a
 * digit, stopwords and one-letter words dropped, a trailing plural "s" or "x"
 * removed ("permis" stays: words of 6 letters or fewer keep their ending).
 */
export function tokenize(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w))
    .map((w) => (w.length > 6 && /[sx]$/.test(w) ? w.slice(0, -1) : w));
}

export type Bm25Doc<T> = { id: number; tokens: string[]; item: T };

export type Bm25Hit<T> = { item: T; score: number };

/** BM25 with the usual parameters. */
const K1 = 1.2;
const B = 0.75;

export function createBm25<T>(items: readonly T[], text: (item: T) => string) {
  const docs: Bm25Doc<T>[] = items.map((item, id) => ({
    id,
    tokens: tokenize(text(item)),
    item,
  }));
  const avgLength =
    docs.reduce((sum, d) => sum + d.tokens.length, 0) / (docs.length || 1);
  const docFreq = new Map<string, number>();
  const termFreqs = docs.map((d) => {
    const tf = new Map<string, number>();
    for (const t of d.tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) docFreq.set(t, (docFreq.get(t) ?? 0) + 1);
    return tf;
  });
  const idf = (term: string) => {
    const n = docFreq.get(term) ?? 0;
    return Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
  };

  /** Documents scoring above 0 for the query, best first; ties keep corpus order. */
  function search(query: string, limit: number): Bm25Hit<T>[] {
    const terms = [...new Set(tokenize(query))];
    if (terms.length === 0) return [];
    const hits: { id: number; score: number }[] = [];
    docs.forEach((doc, i) => {
      const tf = termFreqs[i]!;
      let score = 0;
      for (const term of terms) {
        const f = tf.get(term);
        if (!f) continue;
        const norm = 1 - B + (B * doc.tokens.length) / (avgLength || 1);
        score += idf(term) * ((f * (K1 + 1)) / (f + K1 * norm));
      }
      if (score > 0) hits.push({ id: doc.id, score });
    });
    hits.sort((a, b) => b.score - a.score || a.id - b.id);
    return hits.slice(0, limit).map((h) => ({
      item: docs[h.id]!.item,
      score: h.score,
    }));
  }

  return { search, size: docs.length };
}

/**
 * Several queries at once: each document keeps its best score over all
 * queries, and every query gets at least its own best hit, so one broad
 * query can't crowd out the others.
 */
export function searchAll<T>(
  index: { search(query: string, limit: number): Bm25Hit<T>[] },
  queries: readonly string[],
  limit: number,
  key: (item: T) => string,
): Bm25Hit<T>[] {
  const best = new Map<string, Bm25Hit<T>>();
  const firsts: string[] = [];
  for (const query of queries) {
    const hits = index.search(query, limit);
    const first = hits[0];
    if (first && !firsts.includes(key(first.item))) {
      firsts.push(key(first.item));
    }
    for (const hit of hits) {
      const k = key(hit.item);
      const seen = best.get(k);
      if (!seen || hit.score > seen.score) best.set(k, hit);
    }
  }
  const ranked = [...best.values()].sort((a, b) => b.score - a.score);
  const out = firsts.flatMap((k) => {
    const hit = best.get(k);
    return hit ? [hit] : [];
  });
  for (const hit of ranked) {
    if (out.length >= limit) break;
    if (!out.includes(hit)) out.push(hit);
  }
  return out.slice(0, limit);
}

// Co-authored-by: Claude Code <noreply@anthropic.com>
// Resolves a commune name the user typed against the official BFS commune
// register (CH_COMMUNES), in code. The model only copies the name the user
// wrote; whether it exists and which canton it is in is decided here, so
// "montreux" is Montreux VD and never "a misspelling of Montreux".
//
// Matching ignores case, accents, punctuation and the register's canton
// suffix ("Zell (ZH)" matches "Zell"). When nothing matches exactly, a
// small typo is accepted if it points to one commune only.

import { CH_COMMUNES } from "@/lib/sources/ch-communes";

export type CommuneMatch = { name: string; canton: string };

export type CommuneResolution =
  | ({ kind: "found" } & CommuneMatch)
  | { kind: "ambiguous"; candidates: CommuneMatch[] }
  | { kind: "none" };

/** Most candidates an ambiguous result lists. */
const MAX_CANDIDATES = 5;

/** Case-, accent- and punctuation-insensitive form of a name. */
export function normalizeCommune(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const SUFFIX = / \(([A-Z]{2})\)$/;

type Entry = CommuneMatch & { keys: string[] };

const ENTRIES: readonly Entry[] = Object.entries(CH_COMMUNES).flatMap(
  ([canton, names]) =>
    names.map((name) => {
      const bare = name.replace(SUFFIX, "");
      const keys = new Set([normalizeCommune(name), normalizeCommune(bare)]);
      return { name, canton, keys: [...keys] };
    }),
);

const BY_KEY: ReadonlyMap<string, readonly Entry[]> = (() => {
  const map = new Map<string, Entry[]>();
  for (const entry of ENTRIES) {
    for (const key of entry.keys) {
      const list = map.get(key) ?? [];
      list.push(entry);
      map.set(key, list);
    }
  }
  return map;
})();

const CANTONS = new Set(Object.keys(CH_COMMUNES).map((c) => c.toLowerCase()));

/** Typos tolerated for a name of this length: none for very short names. */
function tolerance(length: number): number {
  if (length <= 4) return 0;
  if (length <= 8) return 1;
  return 2;
}

/** Levenshtein distance, giving up (returning max + 1) once above max. */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(
        (prev[j] ?? 0) + 1,
        (row[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + cost,
      );
      row.push(value);
      best = Math.min(best, value);
    }
    if (best > max) return max + 1;
    prev = row;
  }
  return prev[b.length] ?? max + 1;
}

function result(entries: readonly Entry[]): CommuneResolution {
  const unique = [
    ...new Map(entries.map((e) => [e.name + e.canton, e])).values(),
  ];
  const [only] = unique;
  if (only && unique.length === 1) {
    return { kind: "found", name: only.name, canton: only.canton };
  }
  if (unique.length === 0) return { kind: "none" };
  return {
    kind: "ambiguous",
    candidates: unique
      .slice(0, MAX_CANDIDATES)
      .map(({ name, canton }) => ({ name, canton })),
  };
}

function lookup(key: string, canton: string | null): CommuneResolution {
  const inCanton = (entries: readonly Entry[]) =>
    canton ? entries.filter((e) => e.canton.toLowerCase() === canton) : entries;

  const exact = inCanton(BY_KEY.get(key) ?? []);
  if (exact.length > 0) return result(exact);

  const max = tolerance(key.length);
  if (max === 0) return { kind: "none" };
  let best = max + 1;
  let closest: Entry[] = [];
  for (const entry of inCanton(ENTRIES)) {
    for (const candidate of entry.keys) {
      const d = distance(key, candidate, max);
      if (d < best) {
        best = d;
        closest = [entry];
      } else if (d === best && d <= max) {
        closest.push(entry);
      }
    }
  }
  return result(closest);
}

/**
 * Finds the commune a user means. A trailing canton code ("Versoix GE",
 * "Zell (LU)") narrows the search to that canton.
 */
export function resolveCommune(text: string): CommuneResolution {
  const key = normalizeCommune(text);
  if (!key) return { kind: "none" };

  const whole = lookup(key, null);
  if (whole.kind !== "none") return whole;

  const words = key.split(" ");
  const last = words.at(-1);
  if (words.length > 1 && last && CANTONS.has(last)) {
    return lookup(words.slice(0, -1).join(" "), last);
  }
  return whole;
}

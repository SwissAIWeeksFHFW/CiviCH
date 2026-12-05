// Co-authored-by: Claude Code <noreply@anthropic.com>
// Bounded in-memory cache of fetched pages, keyed by URL: entries expire
// after `ttlMs`, the least recently used go first once there are more than
// `maxEntries` or their bodies hold more than `maxChars` characters, and a
// failed fetch is never kept. Pages are public; nothing about users is kept.
import type { FetchedPage } from "./safe-fetch";

export type PageCacheOptions = {
  ttlMs: number;
  maxEntries: number;
  maxChars: number;
  now?: () => number;
};

type Entry = { at: number; page: Promise<FetchedPage>; chars: number };

export function createPageCache(options: PageCacheOptions) {
  const now = options.now ?? Date.now;
  /** Map order is use order: the first entry is the least recently used. */
  const entries = new Map<string, Entry>();
  let chars = 0;

  const remove = (key: string) => {
    const entry = entries.get(key);
    if (!entry) return;
    chars -= entry.chars;
    entries.delete(key);
  };

  const prune = () => {
    const t = now();
    for (const [key, entry] of entries) {
      if (t - entry.at >= options.ttlMs) remove(key);
    }
    for (const key of entries.keys()) {
      if (entries.size <= options.maxEntries && chars <= options.maxChars) {
        break;
      }
      remove(key);
    }
  };

  return {
    get(key: string, load: () => Promise<FetchedPage>): Promise<FetchedPage> {
      prune();
      const hit = entries.get(key);
      if (hit) {
        entries.delete(key);
        entries.set(key, hit);
        return hit.page;
      }
      const entry: Entry = { at: now(), page: load(), chars: 0 };
      entries.set(key, entry);
      entry.page.then(
        (page) => {
          if (entries.get(key) !== entry) return;
          entry.chars = page.body.length;
          chars += entry.chars;
          prune();
        },
        () => {
          if (entries.get(key) === entry) remove(key);
        },
      );
      prune();
      return entry.page;
    },
    /** For tests: entries and characters held. */
    stats: () => ({ entries: entries.size, chars }),
  };
}

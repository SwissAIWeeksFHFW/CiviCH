// Co-authored-by: Claude Code <noreply@anthropic.com>
// Loaded packs (pack + packHash + snapshots), cached per server process:
// packs are immutable files in the deployment. A failed load is not cached.
import "server-only";
import { loadPack, type LoadPackOptions } from "@/lib/engine";
import type { LoadedPack } from "@/lib/schemas";

export function cachedPackLoader(options: LoadPackOptions = {}) {
  const cache = new Map<string, Promise<LoadedPack>>();
  return (id: string): Promise<LoadedPack> => {
    let loaded = cache.get(id);
    if (!loaded) {
      loaded = loadPack(id, options);
      cache.set(id, loaded);
      loaded.catch(() => cache.delete(id));
    }
    return loaded;
  };
}

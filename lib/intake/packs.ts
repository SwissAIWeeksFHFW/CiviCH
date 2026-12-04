// Co-authored-by: Claude Code <noreply@anthropic.com>
// The packs the intake can classify into: every packs/<id>/pack.yaml, loaded
// and validated once per server process (packs are immutable files).
import "server-only";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { loadPack } from "@/lib/engine";
import type { Pack } from "@/lib/schemas";

export type PackCatalog = {
  ids(): Promise<string[]>;
  /** The pack, or undefined when there is no such pack. */
  get(id: string): Promise<Pack | undefined>;
};

export function fileCatalog(
  packsDir = path.join(process.cwd(), "packs"),
): PackCatalog {
  let ids: Promise<string[]> | undefined;
  const packs = new Map<string, Promise<Pack>>();

  const list = () =>
    (ids ??= readdir(packsDir, { withFileTypes: true }).then(
      async (entries) => {
        const found: string[] = [];
        for (const entry of entries) {
          if (!entry.isDirectory()) continue;
          const files = await readdir(path.join(packsDir, entry.name));
          if (files.includes("pack.yaml")) found.push(entry.name);
        }
        return found.sort();
      },
    ));

  return {
    ids: list,
    async get(id) {
      if (!(await list()).includes(id)) return undefined;
      let pack = packs.get(id);
      if (!pack) {
        pack = loadPack(id, { packsDir }).then((loaded) => loaded.pack);
        packs.set(id, pack);
      }
      return pack;
    },
  };
}

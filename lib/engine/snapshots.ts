import { readFile } from "node:fs/promises";
import path from "node:path";
import { sha256 } from "@/lib/run-record/canonical";
import type { Source } from "@/lib/schemas";
import { PackLoadError, type PackProblem } from "./pack-errors";

/**
 * Reads a set of source snapshots from a pack directory and checks each one
 * against the sha256 its entry declares.
 *
 * A snapshot that drifted from its hash is no longer evidence — quotes would
 * be checked against text nobody attested to (non-negotiable 4) — so loading
 * fails rather than carrying on with it. Shared by `loadPack` and
 * `loadSourceSet`, which differ only in what else they read.
 */
export async function readSnapshots(
  id: string,
  sources: readonly Source[],
  dir: string,
): Promise<{
  snapshots: Record<string, string>;
  snapshotHashes: Record<string, string>;
}> {
  const snapshots: Record<string, string> = {};
  const snapshotHashes: Record<string, string> = {};
  const missing: PackProblem[] = [];
  const mismatched: PackProblem[] = [];

  for (const [index, source] of sources.entries()) {
    const file = path.join(dir, source.snapshot);
    // Belt and braces: SnapshotPathSchema already rejects "..", but a snapshot
    // must never be able to read outside its own directory.
    if (path.relative(dir, file).startsWith("..")) {
      missing.push({
        path: `sources[${index}].snapshot`,
        message: `"${source.snapshot}" is outside the pack directory`,
      });
      continue;
    }

    let bytes: Buffer;
    try {
      bytes = await readFile(file);
    } catch (cause) {
      const code = errnoOf(cause);
      missing.push({
        path: source.snapshot,
        message:
          code === "ENOENT"
            ? `snapshot for source "${source.id}" does not exist`
            : `snapshot for source "${source.id}" cannot be read (${code ?? "unknown error"})`,
      });
      continue;
    }

    const actual = sha256(bytes);
    if (actual !== source.sha256) {
      mismatched.push({
        path: source.snapshot,
        message: `sha256 mismatch for source "${source.id}": declared ${source.sha256}, file is ${actual}`,
      });
      continue;
    }

    snapshots[source.id] = bytes.toString("utf8");
    snapshotHashes[source.id] = actual;
  }

  if (missing.length > 0) {
    throw new PackLoadError(id, "snapshot_missing", [
      ...missing,
      ...mismatched,
    ]);
  }
  if (mismatched.length > 0) {
    throw new PackLoadError(id, "snapshot_hash_mismatch", mismatched);
  }
  return { snapshots, snapshotHashes };
}

export function errnoOf(cause: unknown): string | undefined {
  return cause !== null &&
    typeof cause === "object" &&
    "code" in cause &&
    typeof cause.code === "string"
    ? cause.code
    : undefined;
}

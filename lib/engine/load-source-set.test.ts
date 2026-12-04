import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { canonicalJson } from "@/lib/run-record/canonical";
import { loadSourceSet } from "./load-source-set";
import { PackLoadError } from "./pack-errors";

const packsDir = fileURLToPath(
  new URL("./__fixtures__/packs", import.meta.url),
);

/** Loads a fixture set and returns the PackLoadError it failed with. */
async function loadFailure(id: string): Promise<PackLoadError> {
  try {
    await loadSourceSet(id, { packsDir });
  } catch (error) {
    if (error instanceof PackLoadError) return error;
    throw error;
  }
  throw new Error(`expected source set "${id}" to fail loading`);
}

describe("loadSourceSet: a valid set", () => {
  it("returns the sources with their snapshot text", async () => {
    const set = await loadSourceSet("set-sample", { packsDir });

    expect(set.id).toBe("set-sample");
    expect(set.sources.map((source) => source.id)).toEqual([
      "chch-overview",
      "vd-office",
    ]);
    expect(Object.keys(set.snapshots).sort()).toEqual([
      "chch-overview",
      "vd-office",
    ]);
    expect(set.snapshots["chch-overview"]).toContain("Contrôle des habitants");
  });

  it("hashes the set over its sources and snapshot hashes", async () => {
    const set = await loadSourceSet("set-sample", { packsDir });

    const snapshotHashes = Object.fromEntries(
      await Promise.all(
        set.sources.map(async (source) => {
          const bytes = await readFile(
            path.join(packsDir, set.id, source.snapshot),
          );
          return [
            source.id,
            createHash("sha256").update(bytes).digest("hex"),
          ] as const;
        }),
      ),
    );

    expect(set.setHash).toBe(
      createHash("sha256")
        .update(canonicalJson({ snapshotHashes, sources: set.sources }))
        .digest("hex"),
    );
  });

  it("is stable across loads, so a run record can pin it", async () => {
    const first = await loadSourceSet("set-sample", { packsDir });
    const second = await loadSourceSet("set-sample", { packsDir });

    expect(second.setHash).toBe(first.setHash);
  });
});

describe("loadSourceSet: a set that cannot be trusted", () => {
  it("rejects an id that is not a pack id, without touching the disk", async () => {
    const error = await loadFailure("../etc");

    expect(error.reason).toBe("invalid_pack_id");
  });

  it("reports a missing sources.json as pack_not_found", async () => {
    const error = await loadFailure("set-does-not-exist");

    expect(error.reason).toBe("pack_not_found");
    expect(error.problems[0]?.path).toBe("sources.json");
  });

  // Not "invalid_yaml": a source set has no YAML, and the wrong reason sends
  // whoever debugs a broken sources.json looking for a file that isn't there.
  it("reports unparseable JSON", async () => {
    const error = await loadFailure("set-bad-json");

    expect(error.reason).toBe("invalid_json");
  });

  it("reports schema problems with their path", async () => {
    const error = await loadFailure("set-bad-schema");

    expect(error.reason).toBe("schema_invalid");
    expect(error.problems.map((problem) => problem.path)).toContain("0.url");
  });

  it("refuses an empty set, which would ground nothing", async () => {
    const error = await loadFailure("set-empty");

    expect(error.reason).toBe("schema_invalid");
  });

  it("refuses duplicate ids, which would hide a snapshot", async () => {
    const error = await loadFailure("set-duplicate-ids");

    expect(error.reason).toBe("references_invalid");
    expect(error.problems[0]?.message).toContain("chch-overview");
  });

  it("refuses a missing snapshot", async () => {
    const error = await loadFailure("set-missing-snapshot");

    expect(error.reason).toBe("snapshot_missing");
  });

  // Non-negotiable 4: the AI-drafted tier is not rule-checked, but its
  // evidence is still verified, so a drifted snapshot must not load.
  it("refuses a snapshot whose sha256 does not match", async () => {
    const error = await loadFailure("set-bad-hash");

    expect(error.reason).toBe("snapshot_hash_mismatch");
  });
});

describe("loadSourceSet: the real vd-citizenship set", () => {
  it("loads every source with a verified snapshot", async () => {
    const set = await loadSourceSet("vd-citizenship");

    expect(set.sources.length).toBeGreaterThanOrEqual(7);
    for (const source of set.sources) {
      expect(set.snapshots[source.id]?.length, source.id).toBeGreaterThan(200);
    }
  });
});

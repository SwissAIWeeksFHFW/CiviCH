// Co-authored-by: Claude Code <noreply@anthropic.com>
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { canonicalJson } from "@/lib/run-record/canonical";
import { LoadedPackSchema } from "@/lib/schemas";
import { loadPack } from "./load-pack";
import { PackLoadError } from "./pack-errors";

const packsDir = fileURLToPath(
  new URL("./__fixtures__/packs", import.meta.url),
);

/** Loads a fixture pack and returns the PackLoadError it failed with. */
async function loadFailure(id: string): Promise<PackLoadError> {
  try {
    await loadPack(id, { packsDir });
  } catch (error) {
    if (error instanceof PackLoadError) return error;
    throw error;
  }
  throw new Error(`expected pack "${id}" to fail loading`);
}

describe("loadPack: a valid pack", () => {
  it("returns a LoadedPack", async () => {
    const loaded = await loadPack("vd-sample", { packsDir });

    expect(LoadedPackSchema.safeParse(loaded).success).toBe(true);
    expect(loaded.pack.id).toBe("vd-sample");
    expect(loaded.pack.steps.map((step) => step.id)).toEqual([
      "tell_old_commune",
      "register_arrival",
      "register_dog",
    ]);
  });

  it("parses JSONLogic conditions as plain JSON", async () => {
    const { pack } = await loadPack("vd-sample", { packsDir });
    const dog = pack.steps.find((step) => step.id === "register_dog");

    expect(dog?.applies_if).toEqual({ "==": [{ var: "has_dog" }, true] });
  });

  it("exposes each source snapshot as text", async () => {
    const { pack, snapshots } = await loadPack("vd-sample", { packsDir });
    const source = pack.sources[0];

    expect(Object.keys(snapshots)).toEqual(["example_arrival"]);
    expect(snapshots["example_arrival"]).toContain("Controle des habitants");
    // Quotes are checked against this text, so it must be the snapshot's bytes.
    const bytes = await readFile(
      path.join(packsDir, "vd-sample", source?.snapshot ?? ""),
    );
    expect(snapshots["example_arrival"]).toBe(bytes.toString("utf8"));
  });

  it("computes packHash as sha256(canonicalJson({ pack, snapshotHashes }))", async () => {
    const loaded = await loadPack("vd-sample", { packsDir });
    const snapshotHashes = Object.fromEntries(
      Object.entries(loaded.snapshots).map(([id, text]) => [
        id,
        createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex"),
      ]),
    );

    expect(loaded.packHash).toBe(
      createHash("sha256")
        .update(canonicalJson({ pack: loaded.pack, snapshotHashes }))
        .digest("hex"),
    );
  });

  it("is deterministic: the same pack always hashes the same", async () => {
    const first = await loadPack("vd-sample", { packsDir });
    const second = await loadPack("vd-sample", { packsDir });

    expect(second.packHash).toBe(first.packHash);
    expect(canonicalJson(second)).toBe(canonicalJson(first));
  });
});

describe("loadPack: a missing or misnamed pack", () => {
  it("rejects a pack id that could escape the packs directory", async () => {
    const error = await loadFailure("../../etc");

    expect(error.reason).toBe("invalid_pack_id");
    expect(error.errorCode).toBe("unknown_pack");
  });

  it("reports a pack that does not exist", async () => {
    const error = await loadFailure("vd-nothing-here");

    expect(error.reason).toBe("pack_not_found");
    expect(error.errorCode).toBe("unknown_pack");
    expect(error.message).toContain("pack.yaml");
  });

  it("reports a pack whose declared id is not its directory", async () => {
    const error = await loadFailure("vd-wrong-id");

    expect(error.reason).toBe("references_invalid");
    expect(error.problems).toEqual([
      {
        path: "id",
        message:
          'pack id "vd-elsewhere" does not match its directory "vd-wrong-id"',
      },
    ]);
  });
});

describe("loadPack: an invalid pack gives a readable error with the path", () => {
  it("reports unparseable YAML with a line and column", async () => {
    const error = await loadFailure("vd-bad-yaml");

    expect(error.reason).toBe("invalid_yaml");
    expect(error.problems.length).toBeGreaterThan(0);
    expect(error.problems[0]?.path).toMatch(/^pack\.yaml:\d+:\d+$/);
  });

  it("reports an unknown key with the path that holds it", async () => {
    const error = await loadFailure("vd-bad-schema");
    const paths = error.problems.map((problem) => problem.path);

    expect(error.reason).toBe("schema_invalid");
    // "aplies_if" instead of "applies_if": a typo must fail, not be dropped.
    expect(paths).toContain("steps[0]");
    expect(error.message).toContain("aplies_if");
  });

  it("reports every broken reference in one go", async () => {
    const error = await loadFailure("vd-bad-refs");
    const byPath = new Map(
      error.problems.map((problem) => [problem.path, problem.message]),
    );

    expect(error.reason).toBe("references_invalid");
    expect(error.errorCode).toBe("invalid_request");
    expect(byPath.get("anchor")).toBe('unknown fact "not_a_fact"');
    expect(byPath.get("facts[1].id")).toContain('duplicate id "move_date"');
    expect(byPath.get("facts[2].options")).toContain("must list options");
    expect(byPath.get("steps[0].phase")).toBe('unknown phase "during"');
    expect(byPath.get("steps[1].office")).toBe(
      'unknown office "cantonal_office"',
    );
    expect(byPath.get("steps[1].sources[0]")).toBe(
      'unknown source "no_such_source"',
    );
    expect(byPath.get("steps[1].after[0]")).toBe('unknown step "no_such_step"');
    expect(byPath.get("steps[1].applies_if")).toBe('unknown fact "has_cat"');
    expect(byPath.get("steps[1].deadline.relative_to")).toContain(
      'must be of type "date"',
    );
    // A step may not wait for one in a later phase (board column order).
    expect(byPath.get("steps[4].after[0]")).toContain("is in a later phase");
  });

  it("reports a cycle in the after graph once, naming the steps", async () => {
    const error = await loadFailure("vd-bad-refs");
    const cycles = error.problems.filter((problem) =>
      problem.message.startsWith('cycle in "after"'),
    );

    expect(cycles).toHaveLength(1);
    expect(cycles[0]?.message).toContain("cycle_a");
    expect(cycles[0]?.message).toContain("cycle_b");
  });
});

describe("loadPack: source snapshots", () => {
  it("fails when a snapshot's sha256 does not match the file", async () => {
    const error = await loadFailure("vd-bad-hash");

    expect(error.reason).toBe("snapshot_hash_mismatch");
    expect(error.problems).toHaveLength(1);
    expect(error.problems[0]?.path).toBe("sources/arrivee.txt");
    expect(error.problems[0]?.message).toContain("sha256 mismatch");
    expect(error.problems[0]?.message).toContain("example_arrival");
  });

  it("fails when a snapshot file is missing", async () => {
    const error = await loadFailure("vd-missing-snapshot");

    expect(error.reason).toBe("snapshot_missing");
    expect(error.problems[0]?.message).toContain("does not exist");
  });
});

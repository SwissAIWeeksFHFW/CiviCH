// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { packExample } from "./examples/pack.example";
import { LoadedPackSchema, PackSchema, SourceSchema } from "./pack";

describe("PackSchema", () => {
  it("parses the example pack", () => {
    expect(PackSchema.parse(packExample)).toEqual(packExample);
  });

  it("rejects unknown keys so pack typos fail loading", () => {
    const [step] = packExample.steps;
    const typo = {
      ...packExample,
      steps: [{ ...step, aplies_if: true }],
    };
    expect(PackSchema.safeParse(typo).success).toBe(false);
  });

  it("rejects a non-semver version and a non-kebab id", () => {
    expect(
      PackSchema.safeParse({ ...packExample, version: "v1" }).success,
    ).toBe(false);
    expect(
      PackSchema.safeParse({ ...packExample, id: "VD_moving" }).success,
    ).toBe(false);
  });
});

describe("SourceSchema", () => {
  const [source] = packExample.sources;

  it("requires https, an ISO date and a lowercase sha256", () => {
    expect(
      SourceSchema.safeParse({ ...source, url: "http://example.org" }).success,
    ).toBe(false);
    expect(
      SourceSchema.safeParse({ ...source, fetched: "04.12.2026" }).success,
    ).toBe(false);
    expect(
      SourceSchema.safeParse({ ...source, sha256: "A".repeat(64) }).success,
    ).toBe(false);
  });

  it("keeps snapshots inside the pack's sources directory", () => {
    for (const snapshot of [
      "../../etc/passwd",
      "/tmp/x.txt",
      "sources/../x.txt",
    ]) {
      expect(SourceSchema.safeParse({ ...source, snapshot }).success).toBe(
        false,
      );
    }
  });
});

describe("LoadedPackSchema", () => {
  it("parses a pack with its hash and snapshots", () => {
    const loaded = {
      pack: packExample,
      packHash: "a".repeat(64),
      snapshots: { example_arrival: "Snapshot text." },
    };
    expect(LoadedPackSchema.parse(loaded)).toEqual(loaded);
  });
});

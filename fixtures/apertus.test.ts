// Co-authored-by: Claude Code <noreply@anthropic.com>
// Every recorded Apertus response in fixtures/apertus/ must parse and be
// filed under the hash of the request it holds, or mock mode would never
// (or wrongly) replay it.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RECORDINGS_DIR, RecordingSchema } from "@/lib/apertus/recording";
import { requestHash } from "@/lib/apertus/request-hash";

const dir = path.join(__dirname, "..", RECORDINGS_DIR);
const files = readdirSync(dir).filter((f) => f.endsWith(".json"));

describe("fixtures/apertus recordings", () => {
  it("holds only recordings and the README", () => {
    const others = readdirSync(dir).filter(
      (f) => !f.endsWith(".json") && f !== "README.md",
    );
    expect(others).toEqual([]);
  });

  // No recordings yet is fine: the tools that need them add them (#44, #73).
  it.skipIf(files.length === 0).each(files)(
    "%s parses and matches its request hash",
    (file) => {
      const recording = RecordingSchema.parse(
        JSON.parse(readFileSync(path.join(dir, file), "utf8")),
      );
      expect(file).toBe(`${recording.requestHash}.json`);
      expect(requestHash(recording.request)).toBe(recording.requestHash);
    },
  );
});

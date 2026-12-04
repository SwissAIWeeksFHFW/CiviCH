// Co-authored-by: Claude Code <noreply@anthropic.com>
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { SourceSchema } from "@/lib/schemas";
import sourcesJson from "./sources.json";

const packDir = __dirname;
const sources = z.array(SourceSchema).parse(sourcesJson);
const sha256 = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");

describe("packs/vd-moving/sources.json", () => {
  it("lists sources in the pack Source shape with unique ids", () => {
    expect(z.array(SourceSchema).safeParse(sourcesJson).success).toBe(true);
    const ids = sources.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("names each snapshot after its source id", () => {
    for (const s of sources) {
      expect(s.snapshot).toBe(`sources/${s.id}.txt`);
    }
  });

  it("has a snapshot whose sha256 matches for every source", () => {
    for (const s of sources) {
      const bytes = readFileSync(join(packDir, s.snapshot));
      expect(bytes.length, s.id).toBeGreaterThan(200);
      expect(sha256(bytes), s.id).toBe(s.sha256);
    }
  });

  it("lists every snapshot file in sources/", () => {
    const files = readdirSync(join(packDir, "sources")).sort();
    expect(files).toEqual(sources.map((s) => `${s.id}.txt`).sort());
  });

  it("keeps snapshots as decoded plain text (no HTML tags or entities)", () => {
    for (const s of sources) {
      const text = readFileSync(join(packDir, s.snapshot), "utf8");
      expect(text, s.id).not.toMatch(/<\/?[a-z][^>]*>/i);
      expect(text, s.id).not.toMatch(/&(#x?[0-9a-f]+|[a-z]+);/i);
      expect(text, s.id).toBe(text.normalize("NFC"));
    }
  });
});

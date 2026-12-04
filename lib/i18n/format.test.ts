// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { format } from "./format";

describe("format", () => {
  it("fills placeholders", () => {
    expect(format("{from} → {to}", { from: "Morges", to: "Lausanne" })).toBe(
      "Morges → Lausanne",
    );
  });

  it("keeps unknown placeholders visible", () => {
    expect(format("{from} → {to}", { from: "Morges" })).toBe("Morges → {to}");
  });
});

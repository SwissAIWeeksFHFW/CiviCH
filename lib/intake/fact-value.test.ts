// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import type { PackFact } from "@/lib/schemas";
import { checkFactValue, isIsoDate, NAME_MAX } from "./fact-value";

const fact = (type: PackFact["type"], options?: string[]): PackFact => ({
  id: "f",
  type,
  question: "?",
  why: "because",
  ...(options && { options }),
});

describe("checkFactValue", () => {
  it("accepts values of the fact's type", () => {
    expect(checkFactValue(fact("boolean"), false)).toEqual({
      ok: true,
      value: false,
    });
    expect(checkFactValue(fact("date"), "2027-03-01").ok).toBe(true);
    expect(checkFactValue(fact("choice", ["B", "C"]), "B").ok).toBe(true);
    expect(checkFactValue(fact("municipality"), "  Lausanne  ")).toEqual({
      ok: true,
      value: "Lausanne",
    });
  });

  it("rejects values of another type", () => {
    expect(checkFactValue(fact("boolean"), "yes").ok).toBe(false);
    expect(checkFactValue(fact("date"), "1 March").ok).toBe(false);
    expect(checkFactValue(fact("date"), "2027-02-30").ok).toBe(false);
    expect(checkFactValue(fact("choice", ["B", "C"]), "B permit").ok).toBe(
      false,
    );
    expect(checkFactValue(fact("text"), "").ok).toBe(false);
    expect(checkFactValue(fact("text"), "x".repeat(NAME_MAX + 1)).ok).toBe(
      false,
    );
  });

  it("never echoes the value in the problem", () => {
    const res = checkFactValue(fact("choice", ["B"]), "secret value");
    expect(res.ok ? "" : res.problem).not.toContain("secret");
  });

  it("knows real calendar days", () => {
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(isIsoDate("2027-02-29")).toBe(false);
  });
});

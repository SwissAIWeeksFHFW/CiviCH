// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import type { PackFact } from "@/lib/schemas";
import { checkFactValue, isIsoDate, NAME_MAX, nextDate } from "./fact-value";

const TODAY = "2026-12-04";

const fact = (type: PackFact["type"], options?: string[]): PackFact => ({
  id: "f",
  type,
  question: "?",
  why: "because",
  ...(options && { options }),
});

describe("checkFactValue", () => {
  it("accepts values of the fact's type", () => {
    expect(checkFactValue(fact("boolean"), false, TODAY)).toEqual({
      ok: true,
      value: false,
    });
    expect(checkFactValue(fact("date"), "2027-03-01", TODAY).ok).toBe(true);
    expect(checkFactValue(fact("choice", ["B", "C"]), "B", TODAY).ok).toBe(
      true,
    );
    expect(checkFactValue(fact("municipality"), "  Lausanne  ", TODAY)).toEqual(
      {
        ok: true,
        value: "Lausanne",
      },
    );
  });

  it("rejects values of another type", () => {
    expect(checkFactValue(fact("boolean"), "yes", TODAY).ok).toBe(false);
    expect(checkFactValue(fact("date"), "1 March", TODAY).ok).toBe(false);
    expect(checkFactValue(fact("date"), "2027-02-30", TODAY).ok).toBe(false);
    expect(
      checkFactValue(fact("choice", ["B", "C"]), "B permit", TODAY).ok,
    ).toBe(false);
    expect(checkFactValue(fact("text"), "", TODAY).ok).toBe(false);
    expect(
      checkFactValue(fact("text"), "x".repeat(NAME_MAX + 1), TODAY).ok,
    ).toBe(false);
  });

  it("never echoes the value in the problem", () => {
    const res = checkFactValue(fact("choice", ["B"]), "secret value", TODAY);
    expect(res.ok ? "" : res.problem).not.toContain("secret");
  });

  it("knows real calendar days", () => {
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(isIsoDate("2027-02-29")).toBe(false);
  });
});

describe("dates without a year", () => {
  it("gives a day and month the next such date on or after today", () => {
    expect(checkFactValue(fact("date"), "--03-01", TODAY)).toEqual({
      ok: true,
      value: "2027-03-01",
    });
    expect(nextDate("--12-04", TODAY)).toBe("2026-12-04");
    expect(nextDate("--12-31", TODAY)).toBe("2026-12-31");
    expect(nextDate("--12-03", TODAY)).toBe("2027-12-03");
  });

  it("finds the next 29 February", () => {
    expect(nextDate("--02-29", TODAY)).toBe("2028-02-29");
  });

  it("rejects days no year has, and other shapes", () => {
    expect(nextDate("--02-30", TODAY)).toBeNull();
    expect(nextDate("--13-01", TODAY)).toBeNull();
    expect(nextDate("03-01", TODAY)).toBeNull();
    expect(checkFactValue(fact("date"), "--02-30", TODAY).ok).toBe(false);
  });

  it("keeps a date the user gave with its year, even in the past", () => {
    expect(checkFactValue(fact("date"), "2024-03-01", TODAY)).toEqual({
      ok: true,
      value: "2024-03-01",
    });
  });
});

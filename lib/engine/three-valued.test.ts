// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import type { Fact } from "@/lib/schemas";
import { evaluateRule, RuleEvaluationError } from "./three-valued";

const available = (...facts: Fact[]): ReadonlyMap<string, Fact> =>
  new Map(facts.map((fact) => [fact.id, fact]));

const fact = (id: string, value: Fact["value"]): Fact => ({
  id,
  value,
  source: "user",
  confirmed: true,
});

const T = available(fact("t", true));
const F = available(fact("f", false));

/** Shorthand: evaluate against facts t=true, f=false, u absent. */
function result(expr: unknown): boolean | null {
  return evaluateRule(expr, available(fact("t", true), fact("f", false)))
    .result;
}

describe("evaluateRule: Kleene truth tables", () => {
  it("and", () => {
    expect(result({ and: [{ var: "t" }, { var: "t" }] })).toBe(true);
    expect(result({ and: [{ var: "t" }, { var: "f" }] })).toBe(false);
    expect(result({ and: [{ var: "f" }, { var: "u" }] })).toBe(false);
    expect(result({ and: [{ var: "u" }, { var: "f" }] })).toBe(false);
    expect(result({ and: [{ var: "t" }, { var: "u" }] })).toBeNull();
    expect(result({ and: [{ var: "u" }, { var: "u" }] })).toBeNull();
  });

  it("or", () => {
    expect(result({ or: [{ var: "f" }, { var: "f" }] })).toBe(false);
    expect(result({ or: [{ var: "t" }, { var: "f" }] })).toBe(true);
    expect(result({ or: [{ var: "t" }, { var: "u" }] })).toBe(true);
    expect(result({ or: [{ var: "u" }, { var: "t" }] })).toBe(true);
    expect(result({ or: [{ var: "f" }, { var: "u" }] })).toBeNull();
    expect(result({ or: [{ var: "u" }, { var: "u" }] })).toBeNull();
  });

  it("not", () => {
    expect(result({ "!": { var: "t" } })).toBe(false);
    expect(result({ "!": { var: "f" } })).toBe(true);
    expect(result({ "!": { var: "u" } })).toBeNull();
  });

  it("literals need no facts at all", () => {
    expect(evaluateRule(true, new Map()).result).toBe(true);
    expect(evaluateRule(false, new Map()).result).toBe(false);
  });
});

describe("evaluateRule: what it refuses", () => {
  it("rejects `missing`, which cannot tell absent from unknown", () => {
    expect(() => evaluateRule({ missing: ["has_dog"] }, T)).toThrow(
      RuleEvaluationError,
    );
    expect(() => evaluateRule({ missing_some: [1, ["has_dog"]] }, T)).toThrow(
      /use "var"/,
    );
  });

  it("rejects a `var` that names no fact", () => {
    expect(() => evaluateRule({ var: "" }, F)).toThrow(RuleEvaluationError);
    expect(() => evaluateRule({ var: 7 }, F)).toThrow(/non-empty fact id/);
  });
});

describe("evaluateRule: nested conditions", () => {
  it("propagates unknown out of nested operators", () => {
    const evaluation = evaluateRule(
      {
        or: [
          { and: [{ var: "a" }, { var: "b" }] },
          { and: [{ var: "c" }, false] },
        ],
      },
      available(fact("a", true)),
    );

    // Left branch: true and unknown → unknown. Right: unknown and false → false.
    // unknown or false → unknown.
    expect(evaluation.result).toBeNull();
    expect(evaluation.missing).toEqual(["b", "c"]);
    expect(evaluation.factsUsed.map((f) => f.id)).toEqual(["a"]);
  });

  it("reads a list fact with `in`", () => {
    const evaluation = evaluateRule(
      { in: ["fr", { var: "langs" }] },
      available(fact("langs", ["de", "fr"])),
    );

    expect(evaluation.result).toBe(true);
  });
});

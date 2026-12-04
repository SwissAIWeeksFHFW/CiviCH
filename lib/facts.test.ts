import { describe, expect, it } from "vitest";
import { answeredFacts, isAnswered } from "./facts";
import type { Fact } from "./schemas";

const fact = (over: Partial<Fact> = {}): Fact => ({
  id: "has_dog",
  value: true,
  source: "user",
  confirmed: true,
  ...over,
});

describe("isAnswered", () => {
  it("accepts a confirmed fact with a value", () => {
    expect(isAnswered(fact())).toBe(true);
    expect(isAnswered(fact({ value: false }))).toBe(true);
    expect(isAnswered(fact({ value: "" }))).toBe(true);
    expect(isAnswered(fact({ value: 0 }))).toBe(true);
    expect(isAnswered(fact({ value: [] }))).toBe(true);
  });

  it("rejects an unconfirmed fact (non-negotiable 3)", () => {
    expect(isAnswered(fact({ confirmed: false }))).toBe(false);
  });

  it("rejects a fact with no value", () => {
    expect(isAnswered(fact({ value: null }))).toBe(false);
  });
});

describe("answeredFacts", () => {
  it("indexes the answered facts by id", () => {
    const dog = fact();
    const car = fact({ id: "has_car" });

    expect([...answeredFacts([dog, car]).keys()]).toEqual([
      "has_dog",
      "has_car",
    ]);
  });

  it("leaves out what is not answered", () => {
    const facts = [
      fact({ id: "a", confirmed: false }),
      fact({ id: "b", value: null }),
      fact({ id: "c" }),
    ];

    expect([...answeredFacts(facts).keys()]).toEqual(["c"]);
  });

  it("lets a correction replace the fact before it", () => {
    const corrected = fact({ value: false });

    expect(answeredFacts([fact(), corrected]).get("has_dog")).toBe(corrected);
  });

  it("drops a fact that was answered and then unanswered", () => {
    // Editing an answer back to "I don't know" has to reopen the question.
    expect(answeredFacts([fact(), fact({ value: null })]).has("has_dog")).toBe(
      false,
    );
  });
});

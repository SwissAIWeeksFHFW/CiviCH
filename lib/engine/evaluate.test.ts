// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import giuliaPlanJson from "@/fixtures/giulia-plan.json";
import {
  type Fact,
  type JsonLogic,
  type Pack,
  PlanResultSchema,
} from "@/lib/schemas";
import { giuliaPack } from "./__fixtures__/giulia-pack";
import { evaluate } from "./evaluate";

const giuliaPlan = PlanResultSchema.parse(giuliaPlanJson);
/** Giulia's confirmed facts, from the fixture everyone else builds against. */
const giuliaFacts: Fact[] = giuliaPlan.manifest.facts;

/** A one-step pack whose only rule is `applies_if`. */
function packWithRule(applies_if: JsonLogic, sources: string[] = ["s1"]): Pack {
  return {
    ...giuliaPack,
    steps: [
      {
        id: "only_step",
        title: "The only step",
        phase: "before",
        applies_if,
        after: [],
        office: "post",
        documents: [],
        subtasks: [],
        sources,
      },
    ],
  };
}

function decide(applies_if: JsonLogic, facts: Fact[], sources?: string[]) {
  const decision = evaluate(packWithRule(applies_if, sources), facts)
    .decisions[0];
  if (decision === undefined) throw new Error("expected one decision");
  return decision;
}

const fact = (id: string, value: Fact["value"]): Fact => ({
  id,
  value,
  source: "user",
  confirmed: true,
});

describe("evaluate: the Giulia rows", () => {
  it("reproduces fixtures/giulia-plan.json exactly", () => {
    const evaluation = evaluate(giuliaPack, giuliaFacts);

    // The whole evaluation, not just the statuses: the trace is what the
    // justification trail and the run record are built from.
    expect(evaluation).toEqual(giuliaPlan.evaluation);
  });

  it("decides each row as the plan says", () => {
    const { decisions } = evaluate(giuliaPack, giuliaFacts);
    const status = Object.fromEntries(
      decisions.map((decision) => [decision.stepId, decision.status]),
    );

    expect(status).toEqual({
      forward_mail: "included",
      health_insurer: "included",
      deregister_morges: "included",
      register_lausanne: "included",
      // Her permit expiry is unknown, so this is not silently dropped.
      renew_permit: "undecidable",
      update_vehicle: "included",
      register_dog: "included",
      // She told us no children are moving, so this is excluded, not unknown.
      enrol_school: "excluded",
    });
  });

  it("is deterministic: the same pack and facts give the same evaluation", () => {
    expect(evaluate(giuliaPack, giuliaFacts)).toEqual(
      evaluate(giuliaPack, giuliaFacts),
    );
  });

  it("does not depend on the order facts arrive in", () => {
    const reversed = [...giuliaFacts].reverse();

    expect(
      evaluate(giuliaPack, reversed).decisions.map((d) => d.status),
    ).toEqual(evaluate(giuliaPack, giuliaFacts).decisions.map((d) => d.status));
  });
});

describe("evaluate: a missing fact is undecidable, not excluded", () => {
  const rule = { "==": [{ var: "has_dog" }, true] };

  it("is undecidable when the fact has not been answered", () => {
    const decision = decide(rule, []);

    expect(decision.status).toBe("undecidable");
    expect(decision.trace.result).toBeNull();
    expect(decision.trace.missing).toEqual(["has_dog"]);
    expect(decision.verification).toBe("unverified");
  });

  it("is excluded only once the user has actually said no", () => {
    const decision = decide(rule, [fact("has_dog", false)]);

    expect(decision.status).toBe("excluded");
    expect(decision.trace.result).toBe(false);
    expect(decision.trace.missing).toEqual([]);
  });

  it("treats an unconfirmed fact as missing (non-negotiable 3)", () => {
    const proposed: Fact = {
      id: "has_dog",
      value: true,
      source: "document",
      confirmed: false,
    };
    const decision = decide(rule, [proposed]);

    // Model output is a proposal until the user ticks it, so it may not decide
    // a step — and it must not appear in the trace as a fact that did.
    expect(decision.status).toBe("undecidable");
    expect(decision.trace.factsUsed).toEqual([]);
    expect(decision.trace.missing).toEqual(["has_dog"]);
  });

  it("treats a null value as no answer", () => {
    const decision = decide(rule, [fact("has_dog", null)]);

    expect(decision.status).toBe("undecidable");
    expect(decision.trace.missing).toEqual(["has_dog"]);
  });

  it("lets a corrected fact replace the one before it", () => {
    const decision = decide(rule, [
      fact("has_dog", true),
      fact("has_dog", false),
    ]);

    expect(decision.status).toBe("excluded");
    expect(decision.trace.factsUsed).toEqual([fact("has_dog", false)]);
  });
});

describe("evaluate: only a fact that matters makes a step undecidable", () => {
  it("decides `and` as false when another operand is already false", () => {
    // false and unknown is false in Kleene logic: the answer cannot change,
    // so the step is excluded rather than parked as unverified.
    const decision = decide(
      {
        and: [
          { "==": [{ var: "has_children" }, true] },
          { "==": [{ var: "has_dog" }, true] },
        ],
      },
      [fact("has_children", false)],
    );

    expect(decision.status).toBe("excluded");
    expect(decision.trace.missing).toEqual([]);
  });

  it("decides `or` as true when another operand is already true", () => {
    const decision = decide(
      {
        or: [
          { "==": [{ var: "has_car" }, true] },
          { "==": [{ var: "has_dog" }, true] },
        ],
      },
      [fact("has_car", true)],
    );

    expect(decision.status).toBe("included");
    expect(decision.trace.missing).toEqual([]);
  });

  it("stays undecidable when `and` has a true operand and an unknown one", () => {
    const decision = decide(
      {
        and: [
          { "==": [{ var: "has_children" }, true] },
          { "==": [{ var: "has_dog" }, true] },
        ],
      },
      [fact("has_children", true)],
    );

    expect(decision.status).toBe("undecidable");
    expect(decision.trace.missing).toEqual(["has_dog"]);
  });

  it("ignores the branch of an `if` it did not take", () => {
    const decision = decide(
      {
        if: [
          { "==": [{ var: "has_car" }, true] },
          true,
          { "==": [{ var: "has_dog" }, true] },
        ],
      },
      [fact("has_car", true)],
    );

    expect(decision.status).toBe("included");
    // has_dog sits in the branch not taken, so it is neither used nor missing.
    expect(decision.trace.factsUsed.map((f) => f.id)).toEqual(["has_car"]);
    expect(decision.trace.missing).toEqual([]);
  });

  it("is undecidable when an `if` condition is unknown", () => {
    const decision = decide({ if: [{ var: "has_car" }, true, false] }, []);

    expect(decision.status).toBe("undecidable");
    expect(decision.trace.missing).toEqual(["has_car"]);
  });

  it("stays decidable when the rule gives the fact a default", () => {
    // `{"var": ["x", <default>]}`: the pack author said what no answer means.
    const decision = decide({ "==": [{ var: ["has_dog", false] }, true] }, []);

    expect(decision.status).toBe("excluded");
    expect(decision.trace.missing).toEqual([]);
    expect(decision.trace.factsUsed).toEqual([]);
  });
});

describe("evaluate: the trace", () => {
  it("names the rule after the step", () => {
    const decision = decide(true, []);

    expect(decision.trace.rule).toEqual({
      id: "only_step.applies_if",
      expr: true,
    });
  });

  it("lists the facts the rule read, in reading order, without repeats", () => {
    const decision = decide(
      {
        and: [
          { "!=": [{ var: "from_municipality" }, { var: "to_municipality" }] },
          { "!=": [{ var: "from_municipality" }, "Nyon"] },
        ],
      },
      [
        fact("to_municipality", "Lausanne"),
        fact("from_municipality", "Morges"),
        fact("has_dog", true),
      ],
    );

    expect(decision.trace.factsUsed.map((f) => f.id)).toEqual([
      "from_municipality",
      "to_municipality",
    ]);
    expect(decision.trace.result).toBe(true);
  });

  it("carries the whole fact, not just its value", () => {
    const decision = decide({ var: "permit" }, [
      { id: "permit", value: "B", source: "document", confirmed: true },
    ]);

    expect(decision.trace.factsUsed).toEqual([
      { id: "permit", value: "B", source: "document", confirmed: true },
    ]);
  });

  it("reports missing facts only when the rule is undecidable", () => {
    const undecided = decide({ var: "has_dog" }, []);
    const decided = decide({ or: [true, { var: "has_dog" }] }, []);

    expect(undecided.trace.missing).toEqual(["has_dog"]);
    // has_dog never mattered here, so calling it a fact that "would decide
    // the rule" would send the user to an office for nothing.
    expect(decided.trace.missing).toEqual([]);
  });
});

describe("evaluate: verification", () => {
  it("is rule_checked when the rules decided a step that has a source", () => {
    expect(decide(true, []).verification).toBe("rule_checked");
    expect(decide(false, []).verification).toBe("rule_checked");
  });

  it("is unverified when the step has no source snapshot to quote", () => {
    expect(decide(true, [], []).verification).toBe("unverified");
  });

  it("is unverified when the step is undecidable", () => {
    expect(decide({ var: "has_dog" }, []).verification).toBe("unverified");
  });
});

describe("evaluate: operators", () => {
  it("evaluates a decidable rule exactly as json-logic-js would", () => {
    const facts = [
      fact("permit", "B"),
      fact("permit_valid_until", "2027-01-31"),
    ];
    const decision = decide(
      {
        and: [
          { in: [{ var: "permit" }, ["B", "L"]] },
          { "<=": [{ var: "permit_valid_until" }, "2027-06-01"] },
        ],
      },
      facts,
    );

    expect(decision.status).toBe("included");
  });

  it("applies json-logic truthiness, where an empty array is false", () => {
    expect(decide({ var: "langs" }, [fact("langs", [])]).status).toBe(
      "excluded",
    );
    expect(decide({ var: "langs" }, [fact("langs", ["fr"])]).status).toBe(
      "included",
    );
  });

  it("negates with ! and !!", () => {
    expect(
      decide({ "!": { var: "has_dog" } }, [fact("has_dog", false)]).status,
    ).toBe("included");
    expect(
      decide({ "!!": { var: "has_dog" } }, [fact("has_dog", false)]).status,
    ).toBe("excluded");
  });

  it("is undecidable when a negated operand is unknown", () => {
    expect(decide({ "!": { var: "has_dog" } }, []).status).toBe("undecidable");
  });
});

describe("evaluate: a pack with no steps", () => {
  it("returns no decisions", () => {
    expect(evaluate({ ...giuliaPack, steps: [] }, giuliaFacts)).toEqual({
      decisions: [],
    });
  });
});

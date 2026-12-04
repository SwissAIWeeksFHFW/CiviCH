// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import giuliaPlanJson from "@/fixtures/giulia-plan.json";
import {
  type Evaluation,
  type Fact,
  type LayoutInput,
  type Pack,
  type Step,
  PlanResultSchema,
} from "@/lib/schemas";
import { layout, LayoutError, layoutSteps } from "./layout";

const giulia = PlanResultSchema.parse(giuliaPlanJson);
const giuliaFacts: Fact[] = giulia.manifest.facts;
const giuliaEvaluation: Evaluation = giulia.evaluation!;

/**
 * Test-only pack with the phases, `after` edges and deadlines behind
 * fixtures/giulia-plan.json's board. Rules are copied from the fixture's
 * evaluation; layout never reads them.
 */
function giuliaPack(): Pack {
  const rule = (id: string) =>
    giuliaEvaluation.decisions.find((d) => d.stepId === id)!.trace.rule.expr;
  const step = (
    id: string,
    phase: string,
    after: string[] = [],
    days?: number,
  ): Step => ({
    id,
    title: id,
    phase,
    applies_if: rule(id),
    after,
    ...(days !== undefined && {
      deadline: { relative_to: "move_date", days },
    }),
    office: "office",
    documents: [],
    subtasks: [],
    sources: [],
  });
  return {
    id: "vd-giulia-layout",
    version: "0.1.0",
    title: "Giulia layout test pack",
    anchor: "move_date",
    phases: [
      { id: "before_move", label: "Before you move" },
      { id: "after_move", label: "After you arrive" },
    ],
    facts: [
      {
        id: "move_date",
        type: "date",
        question: "When do you move in?",
        why: "Deadlines count from this date.",
      },
      {
        id: "has_children",
        type: "boolean",
        question: "Will any children move with you?",
        why: "Children who go to school have extra steps.",
      },
    ],
    steps: [
      // No deadline: the Post only says "quatre jours ouvrables" (a subtask).
      step("forward_mail", "before_move"),
      step("health_insurer", "before_move"),
      step("deregister_morges", "before_move"),
      step("register_lausanne", "after_move", ["deregister_morges"], 14),
      step("renew_permit", "after_move", ["register_lausanne"]),
      step("update_vehicle", "after_move", ["register_lausanne"], 14),
      step("register_dog", "after_move", ["register_lausanne"], 15),
      step("enrol_school", "after_move", ["register_lausanne"]),
    ],
    offices: { office: { name: "Office" } },
    sources: [],
  };
}

const date = (id: string, value: string, confirmed = true): Fact => ({
  id,
  value,
  source: "user",
  confirmed,
});

/** A two-phase input; steps default to included, no deadline, no deps. */
function input(
  steps: (Partial<LayoutInput["steps"][number]> & { id: string })[],
): LayoutInput {
  return {
    phases: [
      { id: "a", label: "A" },
      { id: "b", label: "B" },
    ],
    anchor: "move_date",
    steps: steps.map((s) => ({
      phase: "a",
      after: [],
      status: "included" as const,
      ...s,
    })),
  };
}

describe("layout: Giulia", () => {
  it("reproduces fixtures/giulia-plan.json's layout exactly", () => {
    expect(layout(giuliaPack(), giuliaEvaluation, giuliaFacts)).toEqual(
      giulia.layout,
    );
  });

  it("dates registration at move_date + 14 days = 15.03.2027", () => {
    const node = layout(giuliaPack(), giuliaEvaluation, giuliaFacts).nodes.find(
      (n) => n.stepId === "register_lausanne",
    );
    expect(node?.due).toBe("2027-03-15");
    expect(node?.dueRule).toBe("move_date + 14 days");
  });

  it("is deterministic", () => {
    expect(layout(giuliaPack(), giuliaEvaluation, giuliaFacts)).toEqual(
      layout(giuliaPack(), giuliaEvaluation, giuliaFacts),
    );
  });

  it("throws when a pack step has no decision", () => {
    const evaluation = { decisions: giuliaEvaluation.decisions.slice(1) };
    expect(() => layout(giuliaPack(), evaluation, giuliaFacts)).toThrow(
      LayoutError,
    );
  });
});

describe("layoutSteps", () => {
  it("throws on a cycle in the dependencies", () => {
    const cyclic = input([
      { id: "x", after: ["z"] },
      { id: "y", after: ["x"] },
      { id: "z", after: ["y"] },
    ]);
    expect(() => layoutSteps(cyclic, [])).toThrow(
      expect.objectContaining({ reason: "cycle" }),
    );
  });

  it("throws when a step comes after a step in a later phase", () => {
    const backwards = input([
      { id: "late", phase: "b" },
      { id: "early", phase: "a", after: ["late"] },
    ]);
    expect(() => layoutSteps(backwards, [])).toThrow(
      expect.objectContaining({ reason: "phase_order" }),
    );
  });

  it("throws on an unknown phase or a duplicate step", () => {
    expect(() => layoutSteps(input([{ id: "x", phase: "c" }]), [])).toThrow(
      expect.objectContaining({ reason: "unknown_phase" }),
    );
    expect(() => layoutSteps(input([{ id: "x" }, { id: "x" }]), [])).toThrow(
      expect.objectContaining({ reason: "duplicate_step" }),
    );
  });

  it("sorts topologically, keeping input order between independent steps", () => {
    const result = layoutSteps(
      input([
        { id: "c", after: ["b"] },
        { id: "a" },
        { id: "b", after: ["a"] },
        { id: "d" },
      ]),
      [],
    );
    expect(result.phases[0]?.stepIds).toEqual(["a", "b", "c", "d"]);
    expect(result.nodes.map((n) => [n.stepId, n.lane, n.row])).toEqual([
      ["a", 0, 0],
      ["b", 1, 0],
      ["c", 2, 0],
      ["d", 0, 1],
    ]);
  });

  it("counts lanes only from predecessors in the same phase", () => {
    const result = layoutSteps(
      input([
        { id: "x" },
        { id: "y", after: ["x"] },
        { id: "z", phase: "b", after: ["y"] },
      ]),
      [],
    );
    expect(result.nodes.find((n) => n.stepId === "z")?.lane).toBe(0);
    expect(result.edges).toEqual([
      { from: "x", to: "y" },
      { from: "y", to: "z" },
    ]);
  });

  it("ignores dependencies on steps that are not on the board", () => {
    const result = layoutSteps(input([{ id: "x", after: ["excluded"] }]), []);
    expect(result.edges).toEqual([]);
    expect(result.nodes[0]?.lane).toBe(0);
  });

  it("keeps empty phases as columns", () => {
    const result = layoutSteps(input([{ id: "x" }]), []);
    expect(result.phases.map((p) => p.stepIds)).toEqual([["x"], []]);
  });

  it("counts deadlines in calendar days across months and years", () => {
    const steps = input([
      { id: "before", deadline: { relative_to: "move_date", days: -1 } },
      { id: "after", deadline: { relative_to: "move_date", days: 60 } },
    ]);
    const result = layoutSteps(steps, [date("move_date", "2027-01-01")]);
    expect(result.nodes.map((n) => [n.due, n.dueRule])).toEqual([
      ["2026-12-31", "move_date − 1 day"],
      ["2027-03-02", "move_date + 60 days"],
    ]);
  });

  it("leaves the due date null while the date fact is unknown or unconfirmed", () => {
    const steps = input([
      { id: "x", deadline: { relative_to: "move_date", days: 14 } },
    ]);
    for (const facts of [[], [date("move_date", "2027-03-01", false)]]) {
      expect(layoutSteps(steps, facts).nodes[0]).toEqual({
        stepId: "x",
        phase: "a",
        lane: 0,
        row: 0,
        due: null,
        dueRule: "move_date + 14 days",
      });
    }
  });

  it("returns no notNeeded steps (only layout() knows about exclusions)", () => {
    expect(layoutSteps(input([{ id: "x" }]), []).notNeeded).toEqual([]);
  });
});

// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { DraftPlanSchema } from "./draft";
import { EvaluationSchema, StepDecisionSchema } from "./evaluation";
import { packExample } from "./examples/pack.example";
import { LayoutInputSchema, PlanLayoutSchema } from "./layout";

const undecidable = {
  stepId: "register_dog",
  status: "undecidable",
  trace: {
    rule: {
      id: "register_dog.applies_if",
      expr: { "==": [{ var: "has_dog" }, true] },
    },
    result: null,
    factsUsed: [],
    missing: ["has_dog"],
  },
  verification: "unverified",
} as const;

describe("EvaluationSchema", () => {
  it("parses included and undecidable decisions with traces", () => {
    const evaluation = {
      decisions: [
        {
          stepId: "register_arrival",
          status: "included",
          trace: {
            rule: { id: "register_arrival.applies_if", expr: true },
            result: true,
            factsUsed: [],
            missing: [],
          },
          verification: "rule_checked",
        },
        undecidable,
      ],
    };
    expect(EvaluationSchema.parse(evaluation)).toEqual(evaluation);
  });

  it("rejects an unknown status", () => {
    expect(
      StepDecisionSchema.safeParse({ ...undecidable, status: "maybe" }).success,
    ).toBe(false);
  });
});

describe("LayoutInputSchema and PlanLayoutSchema", () => {
  it("parses a layout input built from the example pack", () => {
    const input = {
      phases: packExample.phases,
      anchor: packExample.anchor,
      steps: packExample.steps.map(({ id, phase, after, deadline }) => ({
        id,
        phase,
        after,
        ...(deadline ? { deadline } : {}),
        status: "included" as const,
      })),
    };
    expect(LayoutInputSchema.parse(input)).toEqual(input);
  });

  it("parses a layout with a dependency edge and a not-needed step", () => {
    const layout = {
      phases: [
        { id: "before", label: "Before you move", stepIds: [] },
        { id: "after", label: "After you move", stepIds: ["register_arrival"] },
      ],
      nodes: [
        {
          stepId: "register_arrival",
          phase: "after",
          lane: 0,
          row: 0,
          due: "2027-03-01",
          dueRule: "move_date + 0 days",
        },
      ],
      edges: [{ from: "register_arrival", to: "register_dog" }],
      notNeeded: [
        { stepId: "register_dog", reason: "You are not moving with a dog." },
      ],
    };
    expect(PlanLayoutSchema.parse(layout)).toEqual(layout);
  });

  it("rejects negative lanes and non-ISO due dates", () => {
    const node = { stepId: "s", phase: "p", lane: -1, row: 0, due: null };
    const base = { phases: [], edges: [], notNeeded: [] };
    expect(PlanLayoutSchema.safeParse({ ...base, nodes: [node] }).success).toBe(
      false,
    );
    expect(
      PlanLayoutSchema.safeParse({
        ...base,
        nodes: [{ ...node, lane: 0, due: "1 March" }],
      }).success,
    ).toBe(false);
  });
});

describe("DraftPlanSchema", () => {
  it("parses a draft whose steps have no applies_if", () => {
    const draft = {
      phases: packExample.phases,
      anchor: null,
      steps: packExample.steps.map(
        ({
          id,
          title,
          phase,
          after,
          office,
          documents,
          subtasks,
          sources,
        }) => ({
          id,
          title,
          phase,
          after,
          office,
          documents,
          subtasks,
          sources,
        }),
      ),
      reasoning_summary: "Drafted from the official pages; not rule-checked.",
    };
    expect(DraftPlanSchema.parse(draft)).toEqual(draft);
  });

  it("rejects a drafted step that sneaks in applies_if", () => {
    expect(
      DraftPlanSchema.safeParse({
        phases: packExample.phases,
        anchor: null,
        steps: packExample.steps,
        reasoning_summary: "x",
      }).success,
    ).toBe(false);
  });
});

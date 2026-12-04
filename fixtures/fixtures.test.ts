// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { PlanResultSchema, QuestionSchema } from "@/lib/schemas";
import giuliaPlanJson from "./giulia-plan.json";
import questionsJson from "./questions.json";

const plan = PlanResultSchema.parse(giuliaPlanJson);
const questions = z.array(QuestionSchema).parse(questionsJson);
const decisions = plan.evaluation?.decisions ?? [];

describe("fixtures/giulia-plan.json", () => {
  it("is a rule-checked PlanResult that validates against the schema", () => {
    expect(PlanResultSchema.safeParse(giuliaPlanJson).success).toBe(true);
    expect(plan.tier).toBe("rule_checked");
    expect(plan.pack).toEqual(plan.manifest.pack);
    expect(plan.draft).toBeNull();
  });

  it("covers included, excluded and undecidable steps", () => {
    const statuses = new Set(decisions.map((d) => d.status));
    expect(statuses).toEqual(new Set(["included", "excluded", "undecidable"]));
  });

  it("places every non-excluded step on the board and gives it a card", () => {
    const shown = decisions.filter((d) => d.status !== "excluded");
    const nodeIds = plan.layout.nodes.map((n) => n.stepId);
    const phaseIds = plan.layout.phases.flatMap((p) => p.stepIds);
    for (const d of shown) {
      expect(nodeIds).toContain(d.stepId);
      expect(phaseIds).toContain(d.stepId);
      expect(plan.cards[d.stepId]?.why.step_id).toBe(d.stepId);
    }
    expect(nodeIds).toHaveLength(shown.length);
    expect(Object.keys(plan.cards).sort()).toEqual(
      shown.map((d) => d.stepId).sort(),
    );
  });

  it("lists excluded steps under notNeeded only", () => {
    const excluded = decisions
      .filter((d) => d.status === "excluded")
      .map((d) => d.stepId);
    expect(plan.layout.notNeeded.map((n) => n.stepId)).toEqual(excluded);
    for (const id of excluded) {
      expect(plan.layout.nodes.some((n) => n.stepId === id)).toBe(false);
    }
  });

  it("marks the undecidable step as unverified with the missing fact", () => {
    const undecidable = decisions.filter((d) => d.status === "undecidable");
    expect(undecidable.length).toBeGreaterThan(0);
    for (const d of undecidable) {
      expect(d.verification).toBe("unverified");
      expect(d.trace.result).toBeNull();
      expect(d.trace.missing.length).toBeGreaterThan(0);
      const why = plan.cards[d.stepId]?.why;
      expect(why?.rule?.result).toBeNull();
      expect(why?.missing).toEqual(d.trace.missing);
    }
  });

  it("has dependency arrows between steps on the board", () => {
    const nodeIds = new Set(plan.layout.nodes.map((n) => n.stepId));
    expect(plan.layout.edges.length).toBeGreaterThan(0);
    for (const e of plan.layout.edges) {
      expect(nodeIds.has(e.from)).toBe(true);
      expect(nodeIds.has(e.to)).toBe(true);
    }
  });

  it("has parallel steps (same phase and lane, different rows)", () => {
    const byLane = new Map<string, number[]>();
    for (const n of plan.layout.nodes) {
      const key = `${n.phase}/${n.lane}`;
      byLane.set(key, [...(byLane.get(key) ?? []), n.row]);
    }
    const parallel = [...byLane.values()].filter((rows) => rows.length > 1);
    expect(parallel.length).toBeGreaterThan(0);
    for (const rows of parallel) {
      expect(new Set(rows).size).toBe(rows.length);
    }
  });

  it("cites only sources recorded in the run manifest", () => {
    const recorded = new Map(
      plan.manifest.sources.map((s) => [s.id, s.sha256]),
    );
    for (const card of Object.values(plan.cards)) {
      for (const e of card.why.evidence) {
        expect(recorded.get(e.source_id)).toBe(e.sha256);
      }
      for (const t of card.tips) {
        expect(recorded.has(t.source_id)).toBe(true);
      }
    }
  });
});

describe("fixtures/questions.json", () => {
  it("validates against the Question schema", () => {
    expect(z.array(QuestionSchema).safeParse(questionsJson).success).toBe(true);
  });

  it("has one question per widget type the intake needs", () => {
    expect(questions.map((q) => q.type).sort()).toEqual(
      ["boolean", "choice", "date", "municipality", "text"].sort(),
    );
  });

  it("gives choice questions their options", () => {
    for (const q of questions.filter((q) => q.type === "choice")) {
      expect(q.options?.length).toBeGreaterThan(1);
    }
  });
});

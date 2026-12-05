// Co-authored-by: Claude Code <noreply@anthropic.com>
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  PlanResultSchema,
  QuestionSchema,
  SourceSchema,
  StepDetailSchema,
} from "@/lib/schemas";
import vdMovingSources from "@/packs/vd-moving/sources.json";
import { loadPack } from "@/lib/engine";
import giuliaPlanJson from "./giulia-plan.json";
import questionsJson from "./questions.json";

const plan = PlanResultSchema.parse(giuliaPlanJson);
const questions = z.array(QuestionSchema).parse(questionsJson);
const decisions = plan.evaluation?.decisions ?? [];

/** The agreed quote-check normalisation: Unicode NFC and collapsed whitespace. */
const normalise = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();
const packSources = new Map(
  z
    .array(SourceSchema)
    .parse(vdMovingSources)
    .map((s) => [
      s.id,
      {
        sha256: s.sha256,
        text: normalise(
          readFileSync(
            join(__dirname, "../packs/vd-moving", s.snapshot),
            "utf8",
          ),
        ),
      },
    ]),
);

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

describe("fixtures/giulia-plan.json quotes", () => {
  it("quotes each source word for word from its vd-moving snapshot", () => {
    for (const card of Object.values(plan.cards)) {
      const quotes = [
        ...card.why.evidence.map((e) => ({ ...e })),
        ...card.tips.map((t) => ({ ...t, sha256: undefined })),
      ];
      for (const q of quotes) {
        const source = packSources.get(q.source_id);
        expect(source, q.source_id).toBeDefined();
        expect(source?.text, `${card.stepId} → ${q.source_id}`).toContain(
          normalise(q.quote),
        );
        if (q.sha256) expect(q.sha256).toBe(source?.sha256);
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

describe("fixtures/giulia-plan.json details", () => {
  it("are the vd-moving pack's detail for every step Giulia's plan decides", async () => {
    const { pack } = await loadPack("vd-moving");
    const details = plan.details;
    expect(details).not.toBeNull();
    expect(plan.pack).toMatchObject({ id: pack.id, version: pack.version });
    const ids = decisions.map((d) => d.stepId);
    const steps = Object.fromEntries(
      ids.map((id) => {
        const step = pack.steps.find((s) => s.id === id);
        expect(step, id).toBeDefined();
        // The board gets everything but the rule and the dependencies.
        const detail = Object.fromEntries(
          Object.entries(step!).filter(
            ([k]) => k !== "applies_if" && k !== "after",
          ),
        );
        return [id, StepDetailSchema.parse(detail)];
      }),
    );
    expect(details?.steps).toEqual(steps);
    const cited = new Set(Object.values(steps).flatMap((s) => s.sources));
    expect(details?.sources).toEqual(
      pack.sources.filter((s) => cited.has(s.id)),
    );
    const offices = new Set(Object.values(steps).map((s) => s.office));
    expect(details?.offices).toEqual(
      Object.fromEntries(
        Object.entries(pack.offices).filter(([id]) => offices.has(id)),
      ),
    );
  });
});

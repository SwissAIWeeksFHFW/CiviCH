// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import giuliaPlanJson from "@/fixtures/giulia-plan.json";
import { evaluate, layout, loadPack, PackLoadError } from "@/lib/engine";
import {
  type CommuneSteps,
  type Fact,
  type PlanEvent,
  PlanEventSchema,
  type PlanRequest,
  PlanResultSchema,
} from "@/lib/schemas";
import type { CommuneStepsContext } from "./commune-steps";
import {
  AI_DRAFTED_UNAVAILABLE,
  FactsUnconfirmedError,
  planDetails,
  startPlan,
} from "./plan-events";

const giulia = PlanResultSchema.parse(giuliaPlanJson);
const deps = { loadPack: (id: string) => loadPack(id) };

async function collect(req: PlanRequest): Promise<PlanEvent[]> {
  const events: PlanEvent[] = [];
  for await (const e of await startPlan(req, deps)) events.push(e);
  return events;
}

const request = (facts: Fact[]): PlanRequest => ({
  packId: "vd-moving",
  procedure: "vd-moving",
  facts,
});

const byType = <T extends PlanEvent["type"]>(events: PlanEvent[], type: T) =>
  events.find((e): e is Extract<PlanEvent, { type: T }> => e.type === type);

describe("startPlan, rule-checked tier", () => {
  it("streams facts → pack → rules → layout, each a valid event", async () => {
    const events = await collect(request(giulia.manifest.facts));
    expect(events.map((e) => e.type)).toEqual([
      "facts_locked",
      "pack_loaded",
      "rules_evaluated",
      "layout_ready",
    ]);
    for (const e of events) expect(PlanEventSchema.parse(e)).toEqual(e);
  });

  it("streams the engine's plan for Giulia, unchanged", async () => {
    const events = await collect(request(giulia.manifest.facts));
    expect(byType(events, "facts_locked")).toEqual({
      type: "facts_locked",
      factsHash: giulia.manifest.factsHash,
      count: giulia.manifest.facts.length,
    });
    expect(byType(events, "pack_loaded")).toMatchObject({
      pack: giulia.pack,
      tier: "rule_checked",
    });
    // Structure comes from the engine only: the stream adds nothing.
    const { pack } = await loadPack("vd-moving");
    const evaluation = evaluate(pack, giulia.manifest.facts);
    expect(byType(events, "rules_evaluated")?.evaluation).toEqual(evaluation);
    expect(byType(events, "layout_ready")?.layout).toEqual(
      layout(pack, evaluation, giulia.manifest.facts),
    );
  });

  it("agrees with every decision in fixtures/giulia-plan.json", async () => {
    // The fixture predates some vd-moving steps (#168), so it is compared
    // decision by decision, not as a whole.
    const events = await collect(request(giulia.manifest.facts));
    const decisions = new Map(
      byType(events, "rules_evaluated")?.evaluation.decisions.map((d) => [
        d.stepId,
        d,
      ]),
    );
    for (const d of giulia.evaluation?.decisions ?? []) {
      expect(decisions.get(d.stepId), d.stepId).toEqual(d);
    }
  });

  it("titles every step on the board and in Not needed", async () => {
    const events = await collect(request(giulia.manifest.facts));
    const ready = byType(events, "layout_ready");
    const ids = [
      ...(ready?.layout.nodes.map((n) => n.stepId) ?? []),
      ...(ready?.layout.notNeeded.map((n) => n.stepId) ?? []),
    ];
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(ready?.titles[id]).toEqual(expect.any(String));
  });

  it("sends the pack's details for every decided step (#141)", async () => {
    const events = await collect(request(giulia.manifest.facts));
    const details = byType(events, "layout_ready")?.details;
    const { pack } = await loadPack("vd-moving");
    const evaluation = evaluate(pack, giulia.manifest.facts);
    expect(details).toEqual(planDetails(pack, evaluation));
    const steps = Object.values(details?.steps ?? {});
    expect(Object.keys(details?.steps ?? {}).sort()).toEqual(
      evaluation.decisions.map((d) => d.stepId).sort(),
    );
    for (const step of steps) {
      expect(step).not.toHaveProperty("applies_if");
      expect(step).not.toHaveProperty("after");
      expect(details?.offices[step.office], step.id).toBeDefined();
      for (const id of step.sources) {
        expect(
          details?.sources.some((s) => s.id === id),
          id,
        ).toBe(true);
      }
    }
    // The fixture predates some vd-moving steps (#168): compare by step.
    for (const [id, step] of Object.entries(giulia.details?.steps ?? {})) {
      expect(details?.steps[id], id).toEqual(step);
    }
  });

  it("plans with missing facts: undecidable steps, no error", async () => {
    const events = await collect(request([]));
    expect(events.at(-1)?.type).toBe("layout_ready");
    const decisions = byType(events, "rules_evaluated")?.evaluation.decisions;
    expect(decisions?.some((d) => d.status === "undecidable")).toBe(true);
  });

  it("refuses unconfirmed facts before any event", async () => {
    const facts = giulia.manifest.facts.map((f, i) =>
      i === 0 ? { ...f, confirmed: false } : f,
    );
    await expect(startPlan(request(facts), deps)).rejects.toBeInstanceOf(
      FactsUnconfirmedError,
    );
  });

  it("refuses an unknown pack before any event", async () => {
    const err = await startPlan(
      { ...request([]), packId: "vd-nothing" },
      deps,
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PackLoadError);
    expect((err as PackLoadError).errorCode).toBe("unknown_pack");
  });
});

describe("startPlan, commune steps (#186)", () => {
  const unreadable = (commune: string, role: "from" | "to"): CommuneSteps => ({
    commune,
    role,
    status: "unreadable",
    site: null,
    pages: [],
    steps: [],
  });

  it("adds one commune_steps event per commune after the layout", async () => {
    const asked: { commune: string; role: string; ctx: CommuneStepsContext }[] =
      [];
    const events: PlanEvent[] = [];
    const stream = await startPlan(request(giulia.manifest.facts), {
      ...deps,
      communeSteps: async (commune, role, ctx) => {
        asked.push({ commune, role, ctx });
        return unreadable(commune, role);
      },
    });
    for await (const e of stream) events.push(e);

    expect(events.map((e) => e.type)).toEqual([
      "facts_locked",
      "pack_loaded",
      "rules_evaluated",
      "layout_ready",
      "commune_steps",
      "commune_steps",
    ]);
    expect(
      events.flatMap((e) =>
        e.type === "commune_steps" ? [[e.commune.commune, e.commune.role]] : [],
      ),
    ).toEqual([
      ["Morges", "from"],
      ["Lausanne", "to"],
    ]);
    const ctx = asked[0]?.ctx;
    expect(ctx?.phases).toEqual(["before_move", "after_move"]);
    // Only the steps that are in the plan, by title.
    const layoutIds = byType(events, "layout_ready")?.layout.nodes.map(
      (n) => n.stepId,
    );
    expect(Object.keys(ctx?.planSteps ?? {}).sort()).toEqual(
      [...(layoutIds ?? [])].sort(),
    );
  });

  it("keeps the move's order when the second commune answers first", async () => {
    const events: PlanEvent[] = [];
    const stream = await startPlan(request(giulia.manifest.facts), {
      ...deps,
      communeSteps: (commune, role) =>
        new Promise((resolve) =>
          setTimeout(
            () => resolve(unreadable(commune, role)),
            role === "from" ? 20 : 0,
          ),
        ),
    });
    for await (const e of stream) events.push(e);
    expect(
      events.flatMap((e) =>
        e.type === "commune_steps" ? [e.commune.role] : [],
      ),
    ).toEqual(["from", "to"]);
  });
});

describe("startPlan, AI-drafted tier without the tier wired", () => {
  it("says the tier is not available", async () => {
    const events = await collect({
      packId: null,
      procedure: "Become Swiss",
      facts: [],
    });
    expect(events).toEqual([
      expect.objectContaining({ type: "facts_locked", count: 0 }),
      { type: "pack_loaded", pack: null, tier: "ai_drafted", sourceCount: 0 },
      {
        type: "error",
        code: "internal_error",
        message: AI_DRAFTED_UNAVAILABLE,
      },
    ]);
  });
});

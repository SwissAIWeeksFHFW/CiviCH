// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it, vi } from "vitest";
import giuliaPlanJson from "@/fixtures/giulia-plan.json";
import { PackLoadError } from "@/lib/engine";
import { giuliaPack } from "@/lib/engine/__fixtures__/giulia-pack";
import {
  PlanEventSchema,
  PlanResultSchema,
  type LoadedPack,
  type Pack,
  type PlanEvent,
} from "@/lib/schemas";
import {
  cachedPackLoader,
  planDetails,
  preparePlan,
  type PackLoader,
  type PlanRequest,
} from "./stream-plan";

const plan = PlanResultSchema.parse(giuliaPlanJson);
const giuliaFacts = plan.manifest.facts;

/**
 * The engine's Giulia test pack with the phases, `after` edges and deadlines
 * of fixtures/giulia-plan.json's board (the same ones lib/engine/layout.test.ts
 * lays out, with its has_children question). Rules and titles stay those of
 * giuliaPack.
 */
const boardAfter: Record<string, string[]> = {
  register_lausanne: ["deregister_morges"],
  renew_permit: ["register_lausanne"],
  update_vehicle: ["register_lausanne"],
  register_dog: ["register_lausanne"],
  enrol_school: ["register_lausanne"],
};
const fixturePack: Pack = {
  ...giuliaPack,
  phases: [
    { id: "before_move", label: "Before you move" },
    { id: "after_move", label: "After you arrive" },
  ],
  facts: giuliaPack.facts.map((fact) =>
    fact.id === "has_children"
      ? { ...fact, question: "Will any children move with you?" }
      : fact,
  ),
  steps: giuliaPack.steps.map(({ deadline, ...step }) => ({
    ...step,
    phase: step.phase === "before" ? "before_move" : "after_move",
    after: boardAfter[step.id] ?? [],
    // The Post only says "quatre jours ouvrables", so the board has no date.
    ...(deadline && step.id !== "forward_mail" && { deadline }),
  })),
};

const giuliaLoaded: LoadedPack = {
  pack: fixturePack,
  packHash: "a".repeat(64),
  snapshots: {},
};
const giuliaLoader: PackLoader = async () => giuliaLoaded;

function request(overrides: Partial<PlanRequest> = {}): PlanRequest {
  return {
    packId: "vd-giulia",
    procedure: "Moving from Morges to Lausanne",
    facts: giuliaFacts,
    ...overrides,
  };
}

async function collect(
  events: AsyncGenerator<PlanEvent, void, undefined>,
): Promise<PlanEvent[]> {
  const list: PlanEvent[] = [];
  for await (const e of events) list.push(PlanEventSchema.parse(e));
  return list;
}

async function streamed(req: PlanRequest, loader = giuliaLoader) {
  const prepared = await preparePlan(req, loader);
  if (!prepared.ok) throw new Error(`refused: ${prepared.code}`);
  return collect(prepared.events);
}

function ofType<T extends PlanEvent["type"]>(
  list: PlanEvent[],
  type: T,
): Extract<PlanEvent, { type: T }> {
  const found = list.find((e) => e.type === type);
  expect(found, type).toBeDefined();
  return found as Extract<PlanEvent, { type: T }>;
}

describe("preparePlan with Giulia's facts", () => {
  it("produces the fixture's evaluation and layout", async () => {
    const list = await streamed(request());
    expect(list.map((e) => e.type)).toEqual([
      "facts_locked",
      "pack_loaded",
      "rules_evaluated",
      "layout_ready",
    ]);
    expect(ofType(list, "facts_locked").factsHash).toBe(
      plan.manifest.factsHash,
    );
    expect(ofType(list, "rules_evaluated").evaluation).toEqual(plan.evaluation);
    expect(ofType(list, "layout_ready").layout).toEqual(plan.layout);
  });

  it("names every decided step with its pack title and sends its details", async () => {
    const ready = ofType(await streamed(request()), "layout_ready");
    const decided = plan.evaluation!.decisions.map((d) => d.stepId);
    expect(Object.keys(ready.titles).sort()).toEqual([...decided].sort());
    for (const id of decided) {
      expect(ready.titles[id]).toBe(
        giuliaPack.steps.find((s) => s.id === id)?.title,
      );
    }
    expect(ready.details).toEqual(planDetails(fixturePack, plan.evaluation!));
    expect(Object.keys(ready.details?.steps ?? {}).sort()).toEqual(
      [...decided].sort(),
    );
  });

  it("reports the loaded pack and its hash", async () => {
    expect(ofType(await streamed(request()), "pack_loaded")).toEqual({
      type: "pack_loaded",
      pack: { id: "vd-giulia", version: "0.1.0", sha256: "a".repeat(64) },
      tier: "rule_checked",
      sourceCount: giuliaPack.sources.length,
    });
  });
});

describe("planDetails", () => {
  it("leaves out the rule and dependencies, and undecided offices and sources", () => {
    const details = planDetails(fixturePack, plan.evaluation!);
    for (const step of Object.values(details.steps)) {
      expect(step).not.toHaveProperty("applies_if");
      expect(step).not.toHaveProperty("after");
      expect(details.offices).toHaveProperty(step.office);
      for (const id of step.sources) {
        expect(details.sources.map((s) => s.id)).toContain(id);
      }
    }
  });
});

describe("preparePlan refusals", () => {
  it("refuses unconfirmed facts before loading the pack", async () => {
    const loader = vi.fn(giuliaLoader);
    const [first, ...rest] = giuliaFacts;
    const prepared = await preparePlan(
      request({ facts: [{ ...first!, confirmed: false }, ...rest] }),
      loader,
    );
    expect(prepared).toMatchObject({ ok: false, status: 422 });
    expect(loader).not.toHaveBeenCalled();
  });

  it("answers 404 for an unknown pack and rethrows other load errors", async () => {
    const unknown: PackLoader = async (id) => {
      throw new PackLoadError(id, "pack_not_found", []);
    };
    expect(await preparePlan(request(), unknown)).toMatchObject({
      ok: false,
      status: 404,
      code: "unknown_pack",
    });
    const broken: PackLoader = async () => {
      throw new Error("disk on fire");
    };
    await expect(preparePlan(request(), broken)).rejects.toThrow(
      "disk on fire",
    );
  });
});

describe("cachedPackLoader", () => {
  it("loads a pack once and forgets a failed load", async () => {
    const load = cachedPackLoader();
    const first = await load("vd-moving");
    expect(await load("vd-moving")).toBe(first);
    await expect(load("vd-no-such-pack")).rejects.toBeInstanceOf(PackLoadError);
    await expect(load("vd-no-such-pack")).rejects.toBeInstanceOf(PackLoadError);
  });
});

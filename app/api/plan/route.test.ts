// Co-authored-by: Claude Code <noreply@anthropic.com>
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import giuliaPlanJson from "@/fixtures/giulia-plan.json";
import { loadPack } from "@/lib/engine";
import { planDetails } from "@/lib/plan/stream-plan";
import {
  PlanEventSchema,
  PlanResultSchema,
  type PlanEvent,
} from "@/lib/schemas";

const plan = PlanResultSchema.parse(giuliaPlanJson);
const giuliaFacts = plan.manifest!.facts;

let POST: (request: Request) => Promise<Response>;

beforeAll(async () => {
  // The demo runs in mock mode; this stage never calls Apertus either way.
  vi.stubEnv("CIVICH_MOCK", "1");
  ({ POST } = await import("./route"));
});

afterAll(() => {
  vi.unstubAllEnvs();
});

function post(body: unknown): Promise<Response> {
  return POST(
    new Request("http://localhost/api/plan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

function giuliaRequest(overrides: Record<string, unknown> = {}) {
  return {
    packId: "vd-moving",
    procedure: "Moving from Morges to Lausanne",
    facts: giuliaFacts,
    ...overrides,
  };
}

/** Reads the NDJSON body; every line must be a valid PlanEvent. */
async function events(response: Response): Promise<PlanEvent[]> {
  const text = await response.text();
  expect(text.endsWith("\n")).toBe(true);
  return text
    .trimEnd()
    .split("\n")
    .map((line) => PlanEventSchema.parse(JSON.parse(line)));
}

function ofType<T extends PlanEvent["type"]>(
  list: PlanEvent[],
  type: T,
): Extract<PlanEvent, { type: T }> {
  const found = list.find((e) => e.type === type);
  expect(found, type).toBeDefined();
  return found as Extract<PlanEvent, { type: T }>;
}

describe("POST /api/plan with Giulia's facts", () => {
  it("streams NDJSON events in pipeline order", async () => {
    const response = await post(giuliaRequest());
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(
      /^application\/x-ndjson/,
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await events(response)).map((e) => e.type)).toEqual([
      "facts_locked",
      "pack_loaded",
      "rules_evaluated",
      "layout_ready",
    ]);
  });

  it("locks the facts with the run record's hash", async () => {
    const locked = ofType(
      await events(await post(giuliaRequest())),
      "facts_locked",
    );
    expect(locked).toEqual({
      type: "facts_locked",
      factsHash: plan.manifest!.factsHash,
      count: giuliaFacts.length,
    });
  });

  it("loads the vd-moving pack as rule-checked", async () => {
    const loaded = ofType(
      await events(await post(giuliaRequest())),
      "pack_loaded",
    );
    expect(loaded.tier).toBe("rule_checked");
    // The fixture's pack sha256 is a placeholder, so only id and version match.
    expect(loaded.pack).toMatchObject({
      id: plan.pack!.id,
      version: plan.pack!.version,
    });
    expect(loaded.pack?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(loaded.sourceCount).toBeGreaterThan(0);
  });

  // The fixture's board is the engine test pack's; the real vd-moving pack
  // decides more steps (lib/plan/stream-plan.test.ts checks the exact layout).
  it("decides, lays out and details every step from the vd-moving pack", async () => {
    const list = await events(await post(giuliaRequest()));
    const { evaluation } = ofType(list, "rules_evaluated");
    const ready = ofType(list, "layout_ready");
    const decided = evaluation.decisions.map((d) => d.stepId);
    for (const id of plan.evaluation!.decisions.map((d) => d.stepId)) {
      expect(decided).toContain(id);
    }
    const shown = evaluation.decisions
      .filter((d) => d.status !== "excluded")
      .map((d) => d.stepId);
    expect(ready.layout.nodes.map((n) => n.stepId).sort()).toEqual(
      [...shown].sort(),
    );
    const { pack } = await loadPack("vd-moving");
    expect(ready.details).toEqual(planDetails(pack, evaluation));
    expect(Object.keys(ready.titles).sort()).toEqual([...decided].sort());
    for (const id of decided) {
      expect(ready.titles[id]).toBe(pack.steps.find((s) => s.id === id)?.title);
    }
  });

  it("accepts cached cards and a locale without changing the plan", async () => {
    const plain = ofType(
      await events(await post(giuliaRequest())),
      "layout_ready",
    );
    const list = await events(
      await post(
        giuliaRequest({
          cachedCards: Object.values(plan.cards),
          locale: "fr-CH",
        }),
      ),
    );
    expect(ofType(list, "layout_ready")).toEqual(plain);
  });
});

describe("POST /api/plan without a pack", () => {
  it("labels the plan AI-drafted and ends with an error until draft_plan exists", async () => {
    const list = await events(await post(giuliaRequest({ packId: null })));
    expect(list.map((e) => e.type)).toEqual([
      "facts_locked",
      "pack_loaded",
      "error",
    ]);
    expect(ofType(list, "pack_loaded")).toEqual({
      type: "pack_loaded",
      pack: null,
      tier: "ai_drafted",
      sourceCount: 0,
    });
  });
});

describe("POST /api/plan refusals", () => {
  async function refused(response: Response, status: number, code: string) {
    expect(response.status).toBe(status);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe(code);
  }

  it("refuses a body that is not JSON", async () => {
    await refused(await post("{"), 400, "invalid_request");
  });

  it("refuses a body that does not match the schema", async () => {
    await refused(await post({ packId: "vd-moving" }), 400, "invalid_request");
    await refused(
      await post(giuliaRequest({ extra: true })),
      400,
      "invalid_request",
    );
  });

  it("refuses a body larger than 64 KB", async () => {
    await refused(
      await post(giuliaRequest({ procedure: "x".repeat(70_000) })),
      400,
      "invalid_request",
    );
  });

  it("refuses a fact given twice", async () => {
    await refused(
      await post(giuliaRequest({ facts: [...giuliaFacts, giuliaFacts[0]] })),
      400,
      "invalid_request",
    );
  });

  it("refuses unconfirmed facts (non-negotiable 3)", async () => {
    const [first, ...rest] = giuliaFacts;
    await refused(
      await post(
        giuliaRequest({ facts: [{ ...first, confirmed: false }, ...rest] }),
      ),
      422,
      "facts_unconfirmed",
    );
  });

  it("answers 404 for a pack that does not exist", async () => {
    await refused(
      await post(giuliaRequest({ packId: "vd-no-such-pack" })),
      404,
      "unknown_pack",
    );
  });
});

// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import giuliaPlanJson from "@/fixtures/giulia-plan.json";
import { type PlanEvent, PlanResultSchema } from "@/lib/schemas";
import {
  initialPlanStream,
  type PlanStreamAction,
  planStreamReducer,
  streamStatus,
} from "./plan-stream";

const giulia = PlanResultSchema.parse(giuliaPlanJson);
const card = Object.values(giulia.cards)[0]!;

const events: PlanEvent[] = [
  { type: "facts_locked", factsHash: "a".repeat(64), count: 8 },
  {
    type: "pack_loaded",
    pack: giulia.pack,
    tier: "rule_checked",
    sourceCount: 12,
  },
  { type: "rules_evaluated", evaluation: giulia.evaluation! },
  {
    type: "layout_ready",
    layout: giulia.layout,
    titles: { forward_mail: "Faire réexpédier votre courrier" },
    details: giulia.details,
  },
];

const run = (...actions: PlanStreamAction[]) =>
  actions.reduce(planStreamReducer, initialPlanStream);
const ev = (event: PlanEvent): PlanStreamAction => ({ type: "event", event });

describe("planStreamReducer", () => {
  it("shows outlines on layout_ready, before any card text", () => {
    const s = run(...events.map(ev));
    expect(s.status).toBe("outline");
    expect(s.layout).toEqual(giulia.layout);
    expect(s.evaluation).toEqual(giulia.evaluation);
    expect(s.factCount).toBe(8);
    expect(s.titles.forward_mail).toBe("Faire réexpédier votre courrier");
    expect(s.details).toEqual(giulia.details);
    expect(s.cards).toEqual({});
  });

  it("fills cards in as card_explained arrives, then ends", () => {
    const s = run(
      ...events.map(ev),
      ev({ type: "card_explained", card, cached: false }),
      { type: "end" },
    );
    expect(s.cards[card.stepId]).toEqual(card);
    expect(s.status).toBe("ready");
  });

  it("keeps each commune's generated steps by role (#186)", () => {
    const commune = (name: string, role: "from" | "to") => ({
      commune: name,
      role,
      status: "unreadable" as const,
      site: null,
      pages: [],
      steps: [],
    });
    const s = run(
      ...events.map(ev),
      ev({ type: "commune_steps", commune: commune("Morges", "from") }),
      ev({ type: "commune_steps", commune: commune("Lausanne", "to") }),
    );
    expect(s.status).toBe("outline");
    expect(s.communes.from?.commune).toBe("Morges");
    expect(s.communes.to?.commune).toBe("Lausanne");
  });

  it("keeps the layout when an error event comes after it", () => {
    const s = run(
      ...events.map(ev),
      ev({ type: "error", code: "apertus_timeout", message: "x" }),
      { type: "end" },
    );
    expect(s.status).toBe("failed");
    expect(s.failure).toBe("apertus_timeout");
    expect(s.layout).toEqual(giulia.layout);
  });

  it("fails a stream that ends without a layout", () => {
    const s = run(ev(events[0]!), { type: "end" });
    expect(s).toMatchObject({ status: "failed", failure: "invalid_response" });
  });

  it("starts over on a new request", () => {
    const s = run(...events.map(ev), { type: "start" });
    expect(s).toEqual(initialPlanStream);
  });
});

describe("streamStatus", () => {
  it("says what is known so far", () => {
    expect(streamStatus(initialPlanStream)).toBe("Building your plan…");
    expect(streamStatus(run(...events.map(ev)))).toBe(
      `8 facts confirmed · ${giulia.layout.nodes.length} steps apply · writing the details…`,
    );
    expect(streamStatus(run(...events.map(ev), { type: "end" }))).toBe(
      `8 facts confirmed · ${giulia.layout.nodes.length} steps apply`,
    );
  });

  it("says when the plan failed, and when there is no pack", () => {
    expect(streamStatus(run({ type: "failed", failure: "network" }))).toBe(
      "I couldn't build your plan.",
    );
    expect(streamStatus(run({ type: "failed", failure: "unknown_pack" }))).toBe(
      "I don't have checked rules for this procedure.",
    );
  });
});

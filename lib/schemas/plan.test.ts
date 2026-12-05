// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import {
  ApiErrorSchema,
  type CardText,
  type PlanDetails,
  type PlanLayout,
  CACHED_CARDS_MAX,
  CachedCardSchema,
  CARD_LIMITS,
  FACT_TEXT_MAX,
  FACTS_MAX,
  PlanEventSchema,
  PlanRequestSchema,
  PlanResultSchema,
  PROCEDURE_MAX,
} from "@/lib/schemas";
import giuliaPlanJson from "@/fixtures/giulia-plan.json";
import {
  justificationExample,
  runManifestExample,
} from "./examples/justification.example";

const layout: PlanLayout = {
  phases: [{ id: "after", label: "After you move", stepIds: ["register_dog"] }],
  nodes: [
    { stepId: "register_dog", phase: "after", lane: 0, row: 0, due: null },
  ],
  edges: [],
  notNeeded: [],
};

const details: PlanDetails = {
  steps: {
    register_dog: {
      id: "register_dog",
      title: "Annoncer son chien",
      phase: "after",
      fee: { chf: 10 },
      office: "population_office",
      how: "in_person",
      documents: ["Passeport pour animal de compagnie"],
      subtasks: ["Mettre à jour AMICUS"],
      sources: ["vd-chiens"],
    },
  },
  offices: { population_office: { name: "Office de la population" } },
  sources: [
    {
      id: "vd-chiens",
      title: "Chiens",
      publisher: "État de Vaud",
      url: "https://www.vd.ch/chiens",
      fetched: "2026-12-04",
      snapshot: "sources/vd-chiens.txt",
      sha256: "e".repeat(64),
    },
  ],
};

const card: CardText = {
  stepId: "register_dog",
  cacheKey: "c".repeat(64),
  summary: "Register your dog with your new commune.",
  why: justificationExample,
  tips: [],
  flags: { droppedClaims: 0 },
  mac: "d".repeat(64),
};

describe("PlanResultSchema", () => {
  it("parses an AI-drafted result with no pack and no evaluation", () => {
    const result = {
      tier: "ai_drafted",
      pack: null,
      evaluation: null,
      draft: {
        phases: [{ id: "after", label: "After you move" }],
        anchor: null,
        steps: [
          {
            id: "register_dog",
            title: "Register your dog",
            phase: "after",
            after: [],
            office: "population_office",
            documents: [],
            subtasks: [],
            sources: [],
          },
        ],
        reasoning_summary: "Drafted from the official pages; not rule-checked.",
      },
      details: null,
      layout,
      cards: { register_dog: card },
      manifest: { ...runManifestExample, tier: "ai_drafted", pack: null },
    };
    expect(PlanResultSchema.parse(result)).toEqual(result);
  });

  it("parses a rule-checked result that carries the pack's step details", () => {
    const result = {
      tier: "rule_checked",
      pack: runManifestExample.pack,
      evaluation: { decisions: [] },
      draft: null,
      details,
      layout,
      cards: {},
      manifest: runManifestExample,
    };
    expect(PlanResultSchema.parse(result)).toEqual(result);
  });

  it("keeps the rule and dependencies out of step details", () => {
    const step = { ...details.steps.register_dog, applies_if: true, after: [] };
    expect(
      PlanResultSchema.shape.details.safeParse({
        ...details,
        steps: { register_dog: step },
      }).success,
    ).toBe(false);
  });
});

describe("PlanEventSchema", () => {
  it("parses a full rule-checked stream, one NDJSON line per event", () => {
    const events = [
      { type: "facts_locked", factsHash: "a".repeat(64), count: 2 },
      {
        type: "pack_loaded",
        pack: runManifestExample.pack,
        tier: "rule_checked",
        sourceCount: 1,
      },
      { type: "rules_evaluated", evaluation: { decisions: [] } },
      {
        type: "layout_ready",
        layout,
        titles: { register_dog: "Register your dog" },
        details,
      },
      { type: "card_explained", card, cached: false },
      { type: "run_record_ready", manifest: runManifestExample },
      {
        type: "error",
        code: "apertus_timeout",
        message: "Apertus did not answer in time.",
        stepId: "register_dog",
      },
    ];
    const ndjson = events.map((e) => JSON.stringify(e)).join("\n");
    const parsed = ndjson
      .split("\n")
      .map((line) => PlanEventSchema.parse(JSON.parse(line)));
    expect(parsed.map((e) => e.type)).toEqual(events.map((e) => e.type));
  });

  it("rejects unknown event types and unknown error codes", () => {
    expect(PlanEventSchema.safeParse({ type: "done" }).success).toBe(false);
    expect(
      PlanEventSchema.safeParse({ type: "error", code: "oops", message: "" })
        .success,
    ).toBe(false);
  });
});

describe("ApiErrorSchema", () => {
  it("parses a typed error body", () => {
    const body = { error: { code: "unknown_pack", message: "No such pack." } };
    expect(ApiErrorSchema.parse(body)).toEqual(body);
  });
});

describe("PlanRequestSchema", () => {
  const fact = { id: "has_dog", value: true, source: "user", confirmed: true };
  const request = {
    packId: "vd-moving",
    procedure: "vd-moving",
    facts: [fact],
  };

  it("accepts a rule-checked and an AI-drafted request", () => {
    expect(PlanRequestSchema.safeParse(request).success).toBe(true);
    expect(
      PlanRequestSchema.safeParse({
        packId: null,
        procedure: "Become Swiss",
        facts: [],
        cachedCards: [card],
        locale: "fr-CH",
      }).success,
    ).toBe(true);
  });

  it("leaves unconfirmed facts to the route (422, not 400)", () => {
    expect(
      PlanRequestSchema.safeParse({
        ...request,
        facts: [{ ...fact, confirmed: false }],
      }).success,
    ).toBe(true);
  });

  it.each([
    ["no packId", { procedure: "x", facts: [] }],
    ["an invalid packId", { ...request, packId: "VD Moving" }],
    ["an empty procedure", { ...request, procedure: "  " }],
    [
      "a long procedure",
      { ...request, procedure: "p".repeat(PROCEDURE_MAX + 1) },
    ],
    ["an unknown key", { ...request, extra: 1 }],
    [
      "too many facts",
      { ...request, facts: Array.from({ length: FACTS_MAX + 1 }, () => fact) },
    ],
    [
      "a fact value over the limit",
      {
        ...request,
        facts: [{ ...fact, value: "v".repeat(FACT_TEXT_MAX + 1) }],
      },
    ],
    [
      "too many cached cards",
      {
        ...request,
        cachedCards: Array.from({ length: CACHED_CARDS_MAX + 1 }, () => card),
      },
    ],
  ])("refuses %s", (_, body) => {
    expect(PlanRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("CachedCardSchema", () => {
  const giulia = PlanResultSchema.parse(giuliaPlanJson);
  const big = (n: number) => "x".repeat(n);
  const tip = { text: "Bring your permit.", source_id: "src", quote: "permis" };
  const evidence = card.why.evidence[0] ?? {
    source_id: "src",
    quote: "q",
    fetched: "2026-12-04",
    sha256: "a".repeat(64),
  };

  it("accepts every card of the Giulia fixture", () => {
    for (const c of Object.values(giulia.cards)) {
      expect(CachedCardSchema.safeParse(c).success, c.stepId).toBe(true);
    }
  });

  it("accepts a card right at the limits", () => {
    const atLimits = {
      ...card,
      summary: big(CARD_LIMITS.textMax),
      why: {
        ...card.why,
        conclusion: big(CARD_LIMITS.textMax),
        evidence: Array.from({ length: CARD_LIMITS.itemsMax }, () => ({
          ...evidence,
          quote: big(CARD_LIMITS.quoteMax),
        })),
      },
      tips: Array.from({ length: CARD_LIMITS.itemsMax }, () => ({
        ...tip,
        text: big(CARD_LIMITS.textMax),
        quote: big(CARD_LIMITS.quoteMax),
      })),
    };
    expect(CachedCardSchema.safeParse(atLimits).success).toBe(true);
  });

  const why = card.why;
  it.each([
    ["a long summary", { summary: big(CARD_LIMITS.textMax + 1) }],
    [
      "a long conclusion",
      { why: { ...why, conclusion: big(CARD_LIMITS.textMax + 1) } },
    ],
    [
      "a long quote",
      {
        why: {
          ...why,
          evidence: [{ ...evidence, quote: big(CARD_LIMITS.quoteMax + 1) }],
        },
      },
    ],
    [
      "too many quotes",
      {
        why: {
          ...why,
          evidence: Array(CARD_LIMITS.itemsMax + 1).fill(evidence),
        },
      },
    ],
    ["too many tips", { tips: Array(CARD_LIMITS.itemsMax + 1).fill(tip) }],
    ["a long tip", { tips: [{ ...tip, text: big(CARD_LIMITS.textMax + 1) }] }],
    [
      "a long tip quote",
      { tips: [{ ...tip, quote: big(CARD_LIMITS.quoteMax + 1) }] },
    ],
    [
      "a long rule",
      {
        why: {
          ...why,
          rule: { id: "r", expr: big(CARD_LIMITS.ruleMax + 1), result: true },
        },
      },
    ],
    [
      "a long reasoning summary",
      { why: { ...why, reasoning_summary: big(CARD_LIMITS.reasoningMax + 1) } },
    ],
    [
      "too many facts used",
      {
        why: {
          ...why,
          facts_used: Array(CARD_LIMITS.factsMax + 1).fill({
            id: "f",
            value: true,
            source: "user",
            confirmed: true,
          }),
        },
      },
    ],
    [
      "an oversized fact used",
      {
        why: {
          ...why,
          facts_used: [
            {
              id: "f",
              value: big(FACT_TEXT_MAX + 1),
              source: "user",
              confirmed: true,
            },
          ],
        },
      },
    ],
    [
      "the review's 200,000-character card",
      {
        summary: big(200_000),
        why: { ...why, evidence: Array(1000).fill(evidence) },
        tips: Array(1000).fill(tip),
      },
    ],
  ])("refuses %s", (_, change) => {
    expect(CachedCardSchema.safeParse({ ...card, ...change }).success).toBe(
      false,
    );
  });

  it("is what PlanRequestSchema checks cached cards with", () => {
    expect(
      PlanRequestSchema.safeParse({
        packId: "vd-moving",
        procedure: "vd-moving",
        facts: [],
        cachedCards: [{ ...card, summary: big(CARD_LIMITS.textMax + 1) }],
      }).success,
    ).toBe(false);
  });
});

describe("commune_steps event", () => {
  const page = {
    id: "lausanne-web-1",
    url: "https://www.lausanne.ch/prestations/controle-des-habitants/arrivee.html",
    title: "Arrivée",
    fetched: "2026-12-05T10:00:00.000Z",
    sha256: "a".repeat(64),
    text: "Vous devez annoncer votre arrivée dans les 8 jours.",
  };
  const step = {
    id: "lausanne-register-arrival",
    commune: "Lausanne",
    role: "to",
    title: "Register your arrival in Lausanne",
    summary: "Announce your arrival at the Contrôle des habitants.",
    phase: "after_move",
    office: "Contrôle des habitants",
    how: "in_person",
    deadline: {
      text: "Within 8 days",
      source_id: "lausanne-web-1",
      quote: "dans les 8 jours",
    },
    fee: null,
    documents: [],
    evidence: [
      { source_id: "lausanne-web-1", quote: "annoncer votre arrivée" },
    ],
    droppedClaims: 0,
  };
  const event = {
    type: "commune_steps",
    commune: {
      commune: "Lausanne",
      role: "to",
      status: "ok",
      site: "https://www.lausanne.ch",
      pages: [page],
      steps: [step],
    },
  };

  it("parses a commune's generated steps", () => {
    expect(PlanEventSchema.parse(event)).toEqual(event);
  });

  it("requires at least one quote per step and https pages", () => {
    const bad = (commune: object) =>
      PlanEventSchema.safeParse({
        ...event,
        commune: { ...event.commune, ...commune },
      }).success;
    expect(bad({ steps: [{ ...step, evidence: [] }] })).toBe(false);
    expect(bad({ pages: [{ ...page, url: "http://www.lausanne.ch/" }] })).toBe(
      false,
    );
    expect(bad({ status: "unreadable", pages: [], steps: [] })).toBe(true);
  });
});

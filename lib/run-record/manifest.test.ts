// Co-authored-by: Claude Code <noreply@anthropic.com>
import { beforeAll, describe, expect, it } from "vitest";
import giuliaPlan from "@/fixtures/giulia-plan.json";
import { loadPack } from "@/lib/engine/load-pack";
import {
  DraftPlanSchema,
  PlanResultSchema,
  RunManifestSchema,
  type ConfirmedFact,
  type DraftPlan,
  type LoadedPack,
  type PlanResult,
} from "@/lib/schemas";
import { canonicalJson, sha256 } from "./canonical";
import {
  RunRecordError,
  buildManifest,
  cardHash,
  draftHash,
  factsHash,
  runRecordJson,
  runRecordReadyEvent,
  structureHash,
  type ManifestInput,
} from "./manifest";

const plan: PlanResult = PlanResultSchema.parse(giuliaPlan);
let pack: LoadedPack;

beforeAll(async () => {
  pack = await loadPack("vd-moving");
});

function input(overrides: Partial<ManifestInput> = {}): ManifestInput {
  return {
    runId: "run-giulia-0001",
    createdAt: "2026-12-04T12:00:00Z",
    app: { version: "0.1.0", commit: "abc1234" },
    model: {
      id: "swiss-ai/apertus-v1.5-70b",
      provider: "fixture",
      weights: { repo: "swiss-ai/Apertus-v1.5-70B" },
      settings: { temperature: 0, maxTokens: 2048 },
    },
    prompts: [
      { id: "explain", version: "v1", text: "Explain the step.\n" },
      { id: "extract", version: "v1", text: "Extract the facts.\n" },
    ],
    pack,
    facts: plan.manifest.facts,
    plan: {
      evaluation: plan.evaluation,
      draft: plan.draft,
      layout: plan.layout,
      cards: plan.cards,
    },
    cachedCards: ["forward_mail"],
    ...overrides,
  };
}

/** Same data, every object's keys and every list the builder sorts reversed. */
function reorderedKeys<T>(value: T): T {
  if (Array.isArray(value)) return value.map(reorderedKeys) as T;
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .reverse()
        .map(([k, v]) => [k, reorderedKeys(v)]),
    ) as T;
  }
  return value;
}

describe("buildManifest", () => {
  it("builds a rule-checked record that validates against RunManifest", () => {
    const manifest = buildManifest(input());

    expect(RunManifestSchema.safeParse(manifest).success).toBe(true);
    expect(manifest.tier).toBe("rule_checked");
    expect(manifest.pack).toEqual({
      id: pack.pack.id,
      version: pack.pack.version,
      sha256: pack.packHash,
    });
    expect(manifest.sources.map((s) => s.id)).toEqual(
      pack.pack.sources.map((s) => s.id).sort(),
    );
    expect(manifest.outputs.draftHash).toBeUndefined();
    expect(Object.keys(manifest.outputs.cardHashes).sort()).toEqual(
      Object.keys(plan.cards).sort(),
    );
    expect(manifest.outputs.cachedCards).toEqual(["forward_mail"]);
  });

  it("gives byte-identical JSON for the same input", () => {
    const one = runRecordJson(buildManifest(input()));
    const two = runRecordJson(buildManifest(input()));
    expect(two).toBe(one);
    expect(sha256(two)).toBe(sha256(one));
  });

  it("does not depend on key order or on the order of facts, prompts and cached cards", () => {
    const base = input({ cachedCards: ["forward_mail", "register_dog"] });
    const shuffled: ManifestInput = {
      ...reorderedKeys(base),
      pack,
      facts: reorderedKeys([...base.facts].reverse()),
      prompts: [...base.prompts].reverse(),
      cachedCards: ["register_dog", "forward_mail", "register_dog"],
    };

    expect(runRecordJson(buildManifest(shuffled))).toBe(
      runRecordJson(buildManifest(base)),
    );
  });

  it("changes the record when a confirmed fact changes", () => {
    const facts = plan.manifest.facts.map((f) =>
      f.id === "has_dog" ? { ...f, value: false } : f,
    );
    const changed = buildManifest(input({ facts }));
    const base = buildManifest(input());
    expect(changed.factsHash).not.toBe(base.factsHash);
    expect(changed.outputs.structureHash).toBe(base.outputs.structureHash);
  });

  it("hashes each part as sha256 of its canonical JSON", () => {
    const manifest = buildManifest(input());
    const sortedFacts = [...plan.manifest.facts].sort((a, b) =>
      a.id < b.id ? -1 : 1,
    );

    expect(manifest.factsHash).toBe(sha256(canonicalJson(sortedFacts)));
    expect(manifest.factsHash).toBe(factsHash(plan.manifest.facts));
    expect(manifest.outputs.structureHash).toBe(
      sha256(
        canonicalJson({ evaluation: plan.evaluation, layout: plan.layout }),
      ),
    );
    expect(manifest.outputs.structureHash).toBe(
      structureHash(plan.evaluation, plan.layout),
    );
    for (const [stepId, card] of Object.entries(plan.cards)) {
      expect(manifest.outputs.cardHashes[stepId]).toBe(
        sha256(canonicalJson(card)),
      );
      expect(manifest.outputs.cardHashes[stepId]).toBe(cardHash(card));
    }
    expect(manifest.prompts).toEqual([
      { id: "explain", version: "v1", sha256: sha256("Explain the step.\n") },
      { id: "extract", version: "v1", sha256: sha256("Extract the facts.\n") },
    ]);
  });

  it("keeps no document image or raw extracted text, only the fact fields", () => {
    const facts = plan.manifest.facts.map((f) =>
      f.source === "document"
        ? {
            ...f,
            rawText: "AUFENTHALTSBEWILLIGUNG B ROSSI GIULIA",
            image: "data:image/jpeg;base64,/9j/4AAQSkZJRg",
            evidence: { box: [1, 2, 3, 4] },
          }
        : f,
    ) as ConfirmedFact[];

    const manifest = buildManifest(input({ facts }));
    const json = runRecordJson(manifest);

    expect(json).not.toContain("rawText");
    expect(json).not.toContain("ROSSI");
    expect(json).not.toContain("base64");
    expect(json).not.toContain("evidence");
    for (const fact of manifest.facts) {
      expect(Object.keys(fact).sort()).toEqual([
        "confirmed",
        "id",
        "source",
        "value",
      ]);
    }
    expect(json).toBe(runRecordJson(buildManifest(input())));
  });

  it("rejects a fact the user has not confirmed", () => {
    const facts = [
      ...plan.manifest.facts,
      { id: "has_garage", value: true, source: "document", confirmed: false },
    ] as unknown as ConfirmedFact[];
    expect(() => buildManifest(input({ facts }))).toThrow();
  });

  it("rejects the same fact twice", () => {
    const first = plan.manifest.facts[0];
    if (!first) throw new Error("fixture has no facts");
    const facts = [...plan.manifest.facts, { ...first, value: "Nyon" }];
    expect(() => buildManifest(input({ facts }))).toThrow(RunRecordError);
  });

  it("rejects two versions of the same prompt", () => {
    const prompts = [
      { id: "explain", version: "v1", text: "a" },
      { id: "explain", version: "v2", text: "b" },
    ];
    expect(() => buildManifest(input({ prompts }))).toThrow(
      /explain.*more than one version/,
    );
  });

  it("rejects a card filed under another step's id", () => {
    const card = plan.cards["forward_mail"];
    if (!card) throw new Error("fixture has no forward_mail card");
    const cards = { ...plan.cards, register_dog: card };
    expect(() =>
      buildManifest(input({ plan: { ...input().plan, cards } })),
    ).toThrow(/register_dog.*forward_mail/);
  });

  it("rejects a cached card that is not in the plan", () => {
    expect(() => buildManifest(input({ cachedCards: ["adopt_cat"] }))).toThrow(
      /adopt_cat/,
    );
  });

  it("rejects a rule-checked plan without an evaluation", () => {
    expect(() =>
      buildManifest(input({ plan: { ...input().plan, evaluation: null } })),
    ).toThrow(/rule-checked/);
  });

  describe("AI-drafted tier", () => {
    function draft(): DraftPlan {
      // Draft steps are pack steps without applies_if (the schema is strict).
      return DraftPlanSchema.parse({
        phases: pack.pack.phases,
        anchor: "move_date",
        steps: pack.pack.steps.map((step) =>
          Object.fromEntries(
            Object.entries(step).filter(([key]) => key !== "applies_if"),
          ),
        ),
        reasoning_summary: "Moving within Vaud with a dog and a car.",
      });
    }

    function drafted(): ManifestInput {
      return input({
        pack: null,
        plan: { ...input().plan, evaluation: null, draft: draft() },
      });
    }

    it("records no pack or sources and pins the draft", () => {
      const manifest = buildManifest(drafted());

      expect(RunManifestSchema.safeParse(manifest).success).toBe(true);
      expect(manifest.tier).toBe("ai_drafted");
      expect(manifest.pack).toBeNull();
      expect(manifest.sources).toEqual([]);
      expect(manifest.outputs.draftHash).toBe(draftHash(draft()));
      expect(manifest.outputs.draftHash).toBe(sha256(canonicalJson(draft())));
      expect(manifest.outputs.structureHash).toBe(
        sha256(canonicalJson({ evaluation: null, layout: plan.layout })),
      );
      expect(runRecordJson(buildManifest(drafted()))).toBe(
        runRecordJson(manifest),
      );
    });

    it("rejects an AI-drafted plan without a draft or with an evaluation", () => {
      expect(() => buildManifest(input({ pack: null }))).toThrow(/AI-drafted/);
      expect(() =>
        buildManifest({
          ...drafted(),
          plan: { ...drafted().plan, evaluation: plan.evaluation },
        }),
      ).toThrow(RunRecordError);
    });
  });
});

describe("runRecordReadyEvent", () => {
  it("wraps the manifest as the run_record_ready stream event", () => {
    const manifest = buildManifest(input());
    const event = runRecordReadyEvent(manifest);

    expect(event).toEqual({ type: "run_record_ready", manifest });
  });
});

// Co-authored-by: Claude Code <noreply@anthropic.com>
import { beforeAll, describe, expect, it } from "vitest";
import giuliaPlanJson from "@/fixtures/giulia-plan.json";
import {
  type Evaluation,
  type Fact,
  JustificationSchema,
  type Pack,
  PlanResultSchema,
  type StepDecision,
} from "@/lib/schemas";
import { evaluate } from "./evaluate";
import {
  buildJustification,
  buildJustifications,
  JustificationError,
} from "./justification";
import { loadPack } from "./load-pack";

const giuliaPlan = PlanResultSchema.parse(giuliaPlanJson);
/** Giulia's confirmed facts, from the fixture everyone else builds against. */
const giuliaFacts: Fact[] = giuliaPlan.manifest.facts;

let pack: Pack;
let evaluation: Evaluation;

beforeAll(async () => {
  ({ pack } = await loadPack("vd-moving"));
  evaluation = evaluate(pack, giuliaFacts);
});

function decisionFor(stepId: string): StepDecision {
  const decision = evaluation.decisions.find((d) => d.stepId === stepId);
  if (decision === undefined) throw new Error(`no decision for ${stepId}`);
  return decision;
}

function sourceRef(id: string) {
  const source = pack.sources.find((s) => s.id === id);
  if (source === undefined) throw new Error(`no source ${id}`);
  return { source_id: id, fetched: source.fetched, sha256: source.sha256 };
}

describe("buildJustification", () => {
  it("matches the fixture's renew_permit why, minus the Apertus fields", () => {
    const decision = decisionFor("renew_permit");
    expect(decision.status).toBe("undecidable");

    const draft = buildJustification(pack, decision);
    const why = giuliaPlan.cards.renew_permit?.why;
    expect(why).toBeDefined();

    expect(draft).toEqual({
      step_id: why?.step_id,
      facts_used: why?.facts_used,
      rule: why?.rule,
      missing: why?.missing,
      sources: [
        sourceRef("vd-edemenagement"),
        sourceRef("vd-spop-arrivee-autre-canton-ue-aele"),
        sourceRef("morges-renouvellement-permis"),
      ],
    });
    expect(draft.missing).toEqual(["permit_expires_soon"]);
  });

  it("offers the sources the fixture's evidence quotes from", () => {
    const draft = buildJustification(pack, decisionFor("renew_permit"));
    for (const evidence of giuliaPlan.cards.renew_permit?.why.evidence ?? []) {
      expect(draft.sources).toContainEqual({
        source_id: evidence.source_id,
        fetched: evidence.fetched,
        sha256: evidence.sha256,
      });
    }
  });

  it("builds an included step with its rule result and no missing facts", () => {
    const decision = decisionFor("register_dog");
    expect(decision.status).toBe("included");

    const draft = buildJustification(pack, decision);
    expect(draft.step_id).toBe("register_dog");
    expect(draft.rule).toEqual({
      id: "register_dog.applies_if",
      expr: JSON.stringify(
        pack.steps.find((s) => s.id === "register_dog")?.applies_if,
      ),
      result: true,
    });
    expect(draft.facts_used.map((f) => f.id)).toContain("has_dog");
    expect(draft).not.toHaveProperty("missing");
    expect(draft.sources.length).toBeGreaterThan(0);
  });

  it("completes into a valid Justification once Apertus adds its fields", () => {
    const why = giuliaPlan.cards.renew_permit?.why;
    const draft = buildJustification(pack, decisionFor("renew_permit"));
    const merged = {
      step_id: draft.step_id,
      facts_used: draft.facts_used,
      rule: draft.rule,
      missing: draft.missing,
      evidence: why?.evidence,
      conclusion: why?.conclusion,
      conclusion_by: "apertus",
      quotes_verified: why?.quotes_verified,
    };
    expect(JustificationSchema.parse(merged)).toEqual(merged);
  });

  it("throws for a step that is not in the pack", () => {
    const decision = { ...decisionFor("register_dog"), stepId: "no_such_step" };
    expect(() => buildJustification(pack, decision)).toThrow(
      expect.objectContaining({
        name: "JustificationError",
        reason: "unknown_step",
      }),
    );
  });

  it("throws when a step cites a source the pack lacks", () => {
    const brokenPack: Pack = {
      ...pack,
      sources: pack.sources.filter((s) => s.id !== "vd-edemenagement"),
    };
    let error: unknown;
    try {
      buildJustification(brokenPack, decisionFor("renew_permit"));
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(JustificationError);
    expect(error).toMatchObject({ reason: "unknown_source" });
  });
});

describe("buildJustifications", () => {
  it("drafts exactly the included and undecidable steps", () => {
    const drafts = buildJustifications(pack, evaluation);
    const expected = evaluation.decisions
      .filter((d) => d.status !== "excluded")
      .map((d) => d.stepId);

    expect(Object.keys(drafts)).toEqual(expected);
    for (const stepId of [
      "forward_mail",
      "health_insurer",
      "deregister_morges",
      "register_lausanne",
      "update_vehicle",
      "register_dog",
      "renew_permit",
    ]) {
      expect(drafts).toHaveProperty(stepId);
    }
    expect(drafts).not.toHaveProperty("enrol_school");
  });

  it("is deterministic", () => {
    expect(buildJustifications(pack, evaluation)).toEqual(
      buildJustifications(pack, evaluate(pack, giuliaFacts)),
    );
  });
});

import { describe, expect, it } from "vitest";
import giuliaPlanJson from "@/fixtures/giulia-plan.json";
import { PlanResultSchema } from "@/lib/schemas";
import { evaluate } from "./evaluate";
import {
  buildJustification,
  buildJustifications,
  completeJustification,
} from "./justification";
import { loadPack } from "./load-pack";

const plan = PlanResultSchema.parse(giuliaPlanJson);
const giuliaFacts = plan.manifest.facts;
const cards = plan.cards ?? {};

/** The real pack the demo runs on, with Giulia's confirmed facts. */
const loaded = await loadPack("vd-moving");
const drafts = buildJustifications(
  loaded.pack,
  evaluate(loaded.pack, giuliaFacts),
);
const draftFor = (stepId: string) => {
  const draft = drafts.find((d) => d.step_id === stepId);
  if (draft === undefined) throw new Error(`no draft for ${stepId}`);
  return draft;
};

describe("buildJustifications: Giulia on the real vd-moving pack", () => {
  it("rebuilds renew_permit's trail as the plan fixture records it", () => {
    // The issue calls this step update_permit; the pack renamed it.
    const draft = draftFor("renew_permit");
    const want = cards["renew_permit"]?.why;

    expect(draft.rule).toEqual(want?.rule);
    expect(draft.facts_used).toEqual(want?.facts_used);
    expect(draft.missing).toEqual(want?.missing);
  });

  it("rebuilds register_dog's trail too", () => {
    const draft = draftFor("register_dog");
    const want = cards["register_dog"]?.why;

    expect(draft.rule).toEqual(want?.rule);
    expect(draft.facts_used).toEqual(want?.facts_used);
  });

  it("serialises the rule as a string, not as JSONLogic", () => {
    const draft = draftFor("register_dog");

    expect(typeof draft.rule.expr).toBe("string");
    expect(JSON.parse(draft.rule.expr)).toEqual(
      loaded.pack.steps.find((s) => s.id === "register_dog")?.applies_if,
    );
  });

  it("serialises the same rule the same way every time", () => {
    const again = buildJustifications(
      loaded.pack,
      evaluate(loaded.pack, giuliaFacts),
    );

    expect(again).toEqual(drafts);
  });
});

describe("buildJustifications: missing", () => {
  it("lists what to ask the office about on an undecidable step", () => {
    expect(draftFor("renew_permit").missing).toEqual(["permit_expires_soon"]);
  });

  it("leaves the key out entirely when the rules settled the step", () => {
    const draft = draftFor("register_dog");

    expect(draft.rule.result).toBe(true);
    expect(draft.missing).toBeUndefined();
    expect("missing" in draft).toBe(false);
  });

  it("covers excluded steps as well: the trail is the same trail", () => {
    const draft = draftFor("enrol_school");

    expect(draft.rule.result).toBe(false);
    expect(draft.facts_used.map((f) => f.id)).toContain("has_children");
  });

  it("builds one draft per decision", () => {
    expect(drafts).toHaveLength(loaded.pack.steps.length);
  });
});

describe("buildJustifications: citable sources", () => {
  it("pins each source's fetched date and hash from the pack", () => {
    const draft = draftFor("register_dog");
    const step = loaded.pack.steps.find((s) => s.id === "register_dog");

    expect(draft.sources.map((s) => s.source_id)).toEqual(step?.sources);
    for (const source of draft.sources) {
      const inPack = loaded.pack.sources.find((s) => s.id === source.source_id);
      expect(source.fetched).toBe(inPack?.fetched);
      expect(source.sha256).toBe(inPack?.sha256);
    }
  });

  it("offers the same source metadata the plan fixture cites", () => {
    const draft = draftFor("register_dog");
    const cited = cards["register_dog"]?.why.evidence ?? [];

    for (const evidence of cited) {
      expect(draft.sources).toContainEqual({
        source_id: evidence.source_id,
        fetched: evidence.fetched,
        sha256: evidence.sha256,
      });
    }
  });
});

describe("completeJustification", () => {
  it("rebuilds the fixture's card justification word for word", () => {
    const draft = draftFor("renew_permit");
    const want = cards["renew_permit"]?.why;
    if (want === undefined) throw new Error("fixture card missing");

    const { justification, droppedSourceIds } = completeJustification(
      draft,
      {
        // All Apertus supplies is which source and which quote.
        evidence: want.evidence.map((e) => ({
          source_id: e.source_id,
          quote: e.quote,
        })),
        conclusion: want.conclusion,
      },
      want.quotes_verified,
    );

    expect(droppedSourceIds).toEqual([]);
    expect(justification).toEqual(want);
  });

  it("takes fetched and sha256 from the pack, never from the model", () => {
    const draft = draftFor("register_dog");
    const source = draft.sources[0];
    if (source === undefined) throw new Error("step cites no source");

    const { justification } = completeJustification(
      draft,
      {
        evidence: [{ source_id: source.source_id, quote: "A quote." }],
        conclusion: "A conclusion.",
      },
      true,
    );

    expect(justification.evidence[0]).toEqual({
      source_id: source.source_id,
      quote: "A quote.",
      fetched: source.fetched,
      sha256: source.sha256,
    });
  });

  it("drops evidence citing a source the step does not declare", () => {
    const draft = draftFor("register_dog");

    const { justification, droppedSourceIds } = completeJustification(
      draft,
      {
        evidence: [{ source_id: "invented-source", quote: "Made up." }],
        conclusion: "A conclusion.",
      },
      true,
    );

    // Dropped, not repaired, so a fabricated citation cannot reach a card.
    expect(droppedSourceIds).toEqual(["invented-source"]);
    expect(justification.evidence).toEqual([]);
  });

  it("always credits the conclusion to Apertus", () => {
    const { justification } = completeJustification(
      draftFor("register_dog"),
      { evidence: [], conclusion: "A conclusion." },
      false,
    );

    expect(justification.conclusion_by).toBe("apertus");
    expect(justification.quotes_verified).toBe(false);
  });

  it("refuses an empty conclusion", () => {
    expect(() =>
      completeJustification(
        draftFor("register_dog"),
        { evidence: [], conclusion: "" },
        true,
      ),
    ).toThrow();
  });
});

describe("buildJustification: one decision at a time", () => {
  it("agrees with the batch build", () => {
    const evaluation = evaluate(loaded.pack, giuliaFacts);
    const one = evaluation.decisions.find((d) => d.stepId === "register_dog");
    if (one === undefined) throw new Error("no decision");

    expect(buildJustification(loaded.pack, one)).toEqual(
      draftFor("register_dog"),
    );
  });

  it("refuses a decision for a step the pack does not have", () => {
    const evaluation = evaluate(loaded.pack, giuliaFacts);
    const one = evaluation.decisions[0];
    if (one === undefined) throw new Error("no decision");

    expect(() =>
      buildJustification(loaded.pack, { ...one, stepId: "not_a_step" }),
    ).toThrow(/is not in this pack/);
  });
});

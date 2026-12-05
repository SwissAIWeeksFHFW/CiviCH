// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { AiDraftSchema, IntakeResponseSchema, PlanEventSchema } from ".";

const sha = "a".repeat(64);

export const aiDraftExample = {
  task: "Become a Swiss citizen in Vaud",
  reasoning_summary: "Federal conditions first, then the cantonal application.",
  phases: [
    { id: "check", label: "Check you can apply" },
    { id: "apply", label: "Apply" },
  ],
  steps: [
    {
      id: "check-conditions",
      title: "Check the federal conditions",
      summary: "You need a C permit and enough years in Switzerland.",
      phase: "check",
      after: [],
      office: "SEM",
      how: null,
      deadline: null,
      fee: null,
      documents: [],
      evidence: [{ source_id: "sem-faq", quote: "permis C" }],
      sources: ["sem-faq"],
      droppedClaims: 0,
    },
    {
      id: "apply",
      title: "Apply to your commune",
      summary: "Ask your commune for the form.",
      phase: "apply",
      after: ["check-conditions"],
      office: "Bureau des naturalisations",
      how: "in_person",
      deadline: null,
      fee: { text: "CHF 100", source_id: "vd-x", quote: "100 francs" },
      documents: [],
      // Every quote failed: no page backs it.
      evidence: [],
      sources: [],
      droppedClaims: 2,
    },
  ],
  sources: [
    {
      id: "sem-faq",
      title: "FAQ",
      url: "https://www.sem.admin.ch/fr/faq",
      origin: "known",
      fetched: "2026-12-04",
      sha256: sha,
    },
  ],
  searchedWeb: false,
};

describe("AI-drafted plan schemas", () => {
  it("parses a draft with verified and unverified steps", () => {
    expect(AiDraftSchema.parse(aiDraftExample)).toEqual(aiDraftExample);
  });

  it("refuses a draft without steps or with a non-https source", () => {
    expect(
      AiDraftSchema.safeParse({ ...aiDraftExample, steps: [] }).success,
    ).toBe(false);
    expect(
      AiDraftSchema.safeParse({
        ...aiDraftExample,
        sources: [
          { ...aiDraftExample.sources[0], url: "http://www.sem.admin.ch/" },
        ],
      }).success,
    ).toBe(false);
  });

  it("parses the research and draft_ready events", () => {
    expect(
      PlanEventSchema.parse({ type: "research", stage: "web", sources: 3 }),
    ).toEqual({ type: "research", stage: "web", sources: 3 });
    expect(
      PlanEventSchema.safeParse({
        type: "research",
        stage: "guessing",
        sources: 0,
      }).success,
    ).toBe(false);
    expect(
      PlanEventSchema.parse({ type: "draft_ready", draft: aiDraftExample }),
    ).toMatchObject({ type: "draft_ready" });
  });

  it("carries the task of an AI-drafted procedure in the intake response", () => {
    const res = {
      procedure: {
        packId: null,
        confidence: 0.8,
        restatement: "You want to become Swiss. Is that right?",
        task: "Become a Swiss citizen in Vaud",
      },
      proposedFacts: [],
      next: [],
      done: true,
    };
    expect(IntakeResponseSchema.parse(res)).toEqual(res);
  });
});

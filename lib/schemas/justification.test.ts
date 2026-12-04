// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { CardTextSchema } from "./card";
import {
  justificationExample,
  runManifestExample,
} from "./examples/justification.example";
import { JustificationSchema } from "./justification";
import { RunManifestSchema } from "./run-manifest";

describe("JustificationSchema", () => {
  it("parses the example justification", () => {
    expect(JustificationSchema.parse(justificationExample)).toEqual(
      justificationExample,
    );
  });

  it("parses an undecidable step (result null, missing facts)", () => {
    const undecidable = {
      ...justificationExample,
      facts_used: [],
      rule: { ...justificationExample.rule, result: null },
      missing: ["has_dog"],
      quotes_verified: true,
    };
    expect(JustificationSchema.safeParse(undecidable).success).toBe(true);
  });

  it("parses an AI-drafted step (no rule, reasoning summary)", () => {
    const drafted = {
      ...justificationExample,
      rule: null,
      reasoning_summary: "Drafted from the official pages; not rule-checked.",
    };
    expect(JustificationSchema.safeParse(drafted).success).toBe(true);
  });

  it("only allows Apertus as the conclusion author", () => {
    expect(
      JustificationSchema.safeParse({
        ...justificationExample,
        conclusion_by: "user",
      }).success,
    ).toBe(false);
  });
});

describe("CardTextSchema", () => {
  it("parses a card that wraps the justification", () => {
    const card = {
      stepId: "register_dog",
      cacheKey: "c".repeat(64),
      summary: "Register your dog with your new commune.",
      why: justificationExample,
      tips: [],
      flags: { droppedClaims: 0 },
      mac: "d".repeat(64),
    };
    expect(CardTextSchema.parse(card)).toEqual(card);
  });
});

describe("RunManifestSchema", () => {
  it("parses the example manifest", () => {
    expect(RunManifestSchema.parse(runManifestExample)).toEqual(
      runManifestExample,
    );
  });

  it("rejects unconfirmed facts and non-zero temperature", () => {
    const [first] = runManifestExample.facts;
    expect(
      RunManifestSchema.safeParse({
        ...runManifestExample,
        facts: [{ ...first, confirmed: false }],
      }).success,
    ).toBe(false);
    expect(
      RunManifestSchema.safeParse({
        ...runManifestExample,
        model: {
          ...runManifestExample.model,
          settings: { temperature: 0.7, maxTokens: 2048 },
        },
      }).success,
    ).toBe(false);
  });
});

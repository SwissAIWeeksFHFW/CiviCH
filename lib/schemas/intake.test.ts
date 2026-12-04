// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import {
  INTAKE_TEXT_MAX,
  IntakeRequestSchema,
  IntakeResponseSchema,
} from "./intake";

const fact = { id: "has_dog", value: true, source: "user", confirmed: true };
const question = {
  factId: "has_car",
  type: "boolean",
  text: "Avez-vous un véhicule ?",
  why: "Le SAN doit connaître votre adresse.",
};

describe("IntakeRequestSchema", () => {
  it("accepts a first turn and an answer turn", () => {
    expect(
      IntakeRequestSchema.safeParse({ text: "I'm moving", facts: [] }).success,
    ).toBe(true);
    expect(
      IntakeRequestSchema.safeParse({
        text: "Yes",
        facts: [fact],
        packId: "vd-moving",
        answering: question,
      }).success,
    ).toBe(true);
  });

  it("rejects empty, oversized and unknown input", () => {
    for (const body of [
      { text: "   ", facts: [] },
      { text: "x".repeat(INTAKE_TEXT_MAX + 1), facts: [] },
      { text: "hi", facts: [], extra: 1 },
      { text: "hi", facts: [{ ...fact, value: "x".repeat(501) }] },
      { text: "hi", facts: [], packId: "../etc" },
    ]) {
      expect(IntakeRequestSchema.safeParse(body).success).toBe(false);
    }
  });
});

describe("IntakeResponseSchema", () => {
  it("accepts a classification turn", () => {
    const res = {
      procedure: { packId: "vd-moving", confidence: 0.9, restatement: "…" },
      proposedFacts: [{ ...fact, confirmed: false }],
      next: [question],
      done: false,
    };
    expect(IntakeResponseSchema.parse(res)).toEqual(res);
  });

  it("only carries proposals, never confirmed facts", () => {
    expect(
      IntakeResponseSchema.safeParse({
        proposedFacts: [fact],
        next: [],
        done: true,
      }).success,
    ).toBe(false);
  });
});

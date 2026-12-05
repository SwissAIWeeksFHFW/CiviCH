// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { FACT_LIST_MAX, FACT_TEXT_MAX } from "./fact";
import {
  INTAKE_TEXT_MAX,
  IntakeRequestSchema,
  IntakeResponseSchema,
  QUESTION_OPTIONS_MAX,
  QUESTION_TEXT_MAX,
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

  it("accepts values and questions right at the size limits", () => {
    const option = {
      value: "v".repeat(QUESTION_TEXT_MAX),
      label: "l".repeat(QUESTION_TEXT_MAX),
    };
    expect(
      IntakeRequestSchema.safeParse({
        text: "hi",
        facts: [
          {
            ...fact,
            value: Array<string>(FACT_LIST_MAX).fill("y".repeat(FACT_TEXT_MAX)),
          },
        ],
        answering: {
          ...question,
          type: "choice",
          text: "t".repeat(QUESTION_TEXT_MAX),
          why: "w".repeat(QUESTION_TEXT_MAX),
          options: Array<typeof option>(QUESTION_OPTIONS_MAX).fill(option),
        },
      }).success,
    ).toBe(true);
  });

  it("rejects empty, oversized and unknown input", () => {
    const tooLong = "z".repeat(QUESTION_TEXT_MAX + 1);
    const option = { value: "a", label: "A" };
    const choice = { ...question, type: "choice", options: [option] };
    const cases: Record<string, unknown> = {
      "blank text": { text: "   ", facts: [] },
      "text too long": { text: "x".repeat(INTAKE_TEXT_MAX + 1), facts: [] },
      "unknown key": { text: "hi", facts: [], extra: 1 },
      "fact string too long": {
        text: "hi",
        facts: [{ ...fact, value: "x".repeat(FACT_TEXT_MAX + 1) }],
      },
      "fact list too long": {
        text: "hi",
        facts: [{ ...fact, value: Array<string>(FACT_LIST_MAX + 1).fill("y") }],
      },
      "fact list item too long": {
        text: "hi",
        facts: [{ ...fact, value: ["ok", "y".repeat(FACT_TEXT_MAX + 1)] }],
      },
      "bad pack id": { text: "hi", facts: [], packId: "../etc" },
      "question text too long": {
        text: "hi",
        facts: [],
        answering: { ...question, text: tooLong },
      },
      "question why too long": {
        text: "hi",
        facts: [],
        answering: { ...question, why: tooLong },
      },
      "too many options": {
        text: "hi",
        facts: [],
        answering: {
          ...choice,
          options: Array<typeof option>(QUESTION_OPTIONS_MAX + 1).fill(option),
        },
      },
      "option value too long": {
        text: "hi",
        facts: [],
        answering: { ...choice, options: [{ ...option, value: tooLong }] },
      },
      "option label too long": {
        text: "hi",
        facts: [],
        answering: { ...choice, options: [{ ...option, label: tooLong }] },
      },
    };
    for (const [name, body] of Object.entries(cases)) {
      expect(IntakeRequestSchema.safeParse(body).success, name).toBe(false);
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

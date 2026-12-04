// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { ConfirmedFactSchema, FactSchema } from "./fact";
import { ProfileSchema } from "./profile";
import { QuestionSchema } from "./question";

const fact = {
  id: "has_dog",
  value: true,
  source: "user",
  confirmed: true,
} as const;

describe("FactSchema", () => {
  it("accepts every FactValue kind", () => {
    for (const value of ["Lausanne", 3, false, ["car", "dog"], null]) {
      expect(FactSchema.safeParse({ ...fact, value }).success).toBe(true);
    }
  });

  it("rejects an unknown source and non-finite numbers", () => {
    expect(FactSchema.safeParse({ ...fact, source: "model" }).success).toBe(
      false,
    );
    expect(FactSchema.safeParse({ ...fact, value: Infinity }).success).toBe(
      false,
    );
  });

  it("ConfirmedFactSchema rejects unconfirmed facts", () => {
    expect(ConfirmedFactSchema.safeParse(fact).success).toBe(true);
    expect(
      ConfirmedFactSchema.safeParse({ ...fact, confirmed: false }).success,
    ).toBe(false);
  });
});

describe("QuestionSchema", () => {
  it("parses a choice question with a reason", () => {
    const q = {
      factId: "permit_type",
      type: "choice",
      text: "Which residence permit do you have?",
      why: "Foreign nationals also report the move to the cantonal migration office.",
      options: [
        { value: "B", label: "B permit" },
        { value: "C", label: "C permit" },
      ],
    };
    expect(QuestionSchema.parse(q)).toEqual(q);
  });

  it("requires a non-empty why", () => {
    expect(
      QuestionSchema.safeParse({
        factId: "has_dog",
        type: "boolean",
        text: "Do you have a dog?",
        why: "",
      }).success,
    ).toBe(false);
  });
});

describe("ProfileSchema", () => {
  it("parses a profile in the AI-drafted tier", () => {
    const profile = {
      facts: [fact],
      procedure: {
        packId: null,
        restatement: "You want to apply for citizenship.",
      },
      progress: { register_arrival: "done" },
      updatedAt: "2026-12-04T15:00:00.000Z",
    };
    expect(ProfileSchema.parse(profile)).toEqual(profile);
  });

  it("rejects a pack id that could escape the packs directory", () => {
    expect(
      ProfileSchema.safeParse({
        facts: [],
        procedure: { packId: "../secrets", restatement: "" },
        progress: {},
        updatedAt: "2026-12-04T15:00:00Z",
      }).success,
    ).toBe(false);
  });
});

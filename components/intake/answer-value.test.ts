// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { plainLabel } from "@/lib/i18n/plain-label";
import { z } from "zod";
import questionsJson from "@/fixtures/questions.json";
import { FactValueSchema, QuestionSchema } from "@/lib/schemas";
import {
  booleanAnswer,
  choiceAnswer,
  dateAnswer,
  formatDate,
  MAX_TEXT_ANSWER,
  textAnswer,
} from "./answer-value";

const questions = z.array(QuestionSchema).parse(questionsJson);
const permit = questions.find((q) => q.factId === "permit");
if (!permit) throw new Error("fixture lost the permit question");

describe("answer widgets' values", () => {
  it("every answer kind parses as a FactValue", () => {
    const answers = [
      booleanAnswer(true),
      booleanAnswer(false),
      choiceAnswer(permit, "B"),
      dateAnswer("2027-03-01"),
      textAnswer("  Lausanne "),
    ];
    for (const answer of answers) {
      expect(answer).not.toBeNull();
      expect(FactValueSchema.safeParse(answer?.value).success).toBe(true);
    }
  });

  it("boolean answers carry Yes / No labels", () => {
    expect(booleanAnswer(false)).toEqual({ value: false, label: "No" });
  });

  it("choice answers use the option label and reject unknown values", () => {
    expect(choiceAnswer(permit, "B")).toEqual({
      value: "B",
      label: "B permit",
    });
    expect(choiceAnswer(permit, "X")).toBeNull();
  });

  it("date answers keep the ISO value and show a readable date", () => {
    const date = dateAnswer("2027-03-01");
    expect(date?.value).toBe("2027-03-01");
    expect(plainLabel(date?.label ?? "")).toBe("1 March 2027");
    expect(dateAnswer("2027-02-30")).toBeNull();
    expect(dateAnswer("")).toBeNull();
    expect(dateAnswer("1.3.2027")).toBeNull();
    expect(formatDate("not a date")).toBe("not a date");
  });

  it("text answers are trimmed, non-empty and capped", () => {
    expect(textAnswer("  Lausanne   VD ")).toEqual({
      value: "Lausanne VD",
      label: "Lausanne VD",
    });
    expect(textAnswer("   ")).toBeNull();
    expect(textAnswer("x".repeat(MAX_TEXT_ANSWER + 1))).toBeNull();
  });
});

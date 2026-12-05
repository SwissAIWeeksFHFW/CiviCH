// Co-authored-by: Claude Code <noreply@anthropic.com>
// The /api/intake contract (ARCHITECTURE.md section 6). The browser sends
// what the user said plus the facts it holds; the server answers with what it
// understood (proposals only) and the questions still worth asking.
import { z } from "zod";
import { PackIdSchema } from "./common";
import { FactSchema, type FactValue } from "./fact";
import { QuestionOptionSchema, QuestionSchema } from "./question";

// Every size limit below applies to what the browser sends. This schema is
// the shared contract, so it caps input itself instead of relying on a route's
// body-size guard (AGENTS.md section 6, "Validate and size-limit all input").

/** Longest user message accepted. */
export const INTAKE_TEXT_MAX = 2000;
/** Longest string fact value, alone or as an item of a list value. */
export const FACT_TEXT_MAX = 500;
/** Most items in a list fact value. */
export const FACT_LIST_MAX = 50;
/** Longest question text, "why" text, option value or option label. */
export const QUESTION_TEXT_MAX = 500;
/** Most options on a question. */
export const QUESTION_OPTIONS_MAX = 50;

function withinLimits(value: FactValue): boolean {
  if (typeof value === "string") return value.length <= FACT_TEXT_MAX;
  if (Array.isArray(value)) {
    return (
      value.length <= FACT_LIST_MAX &&
      value.every((item) => item.length <= FACT_TEXT_MAX)
    );
  }
  return true;
}

/** Most facts a request may carry (/api/intake, /api/plan). */
export const FACTS_MAX = 100;

/** A fact as the browser sends it, with its value capped. */
export const BoundedFactSchema = FactSchema.refine(
  (f) => withinLimits(f.value),
  {
    message: `fact values are at most ${FACT_TEXT_MAX} characters, lists at most ${FACT_LIST_MAX} items`,
  },
);

const questionText = z.string().min(1).max(QUESTION_TEXT_MAX);

/** A Question as the browser sends it back, with every string capped. */
const AnsweringSchema = QuestionSchema.extend({
  text: questionText,
  why: questionText,
  options: z
    .array(
      QuestionOptionSchema.extend({ value: questionText, label: questionText }),
    )
    .min(1)
    .max(QUESTION_OPTIONS_MAX)
    .optional(),
});

export const IntakeRequestSchema = z.strictObject({
  /** The user's words, or the label of the widget answer they picked. */
  text: z.string().trim().min(1).max(INTAKE_TEXT_MAX),
  /** Everything the browser holds; only confirmed facts decide anything. */
  facts: z.array(BoundedFactSchema).max(FACTS_MAX),
  /**
   * Absent on the first turn: the server classifies the request. A pack id
   * (or null for the AI-drafted tier) once the procedure is known.
   */
  packId: PackIdSchema.nullable().optional(),
  /**
   * The question `text` answers, when it answers one. The server only trusts
   * its factId and takes the wording from the pack.
   */
  answering: AnsweringSchema.optional(),
  locale: z.string().max(20).optional(),
});
export type IntakeRequest = z.infer<typeof IntakeRequestSchema>;

export const IntakeResponseSchema = z.object({
  /** Set on the classification turn. packId null → AI-drafted tier. */
  procedure: z
    .object({
      packId: PackIdSchema.nullable(),
      confidence: z.number().min(0).max(1),
      restatement: z.string().min(1),
    })
    .optional(),
  /** One clarifying question when the request was not understood well enough. */
  clarify: z.string().min(1).optional(),
  /** What the model read: proposals until the user confirms them. */
  proposedFacts: z.array(FactSchema.extend({ confirmed: z.literal(false) })),
  /**
   * Questions still worth asking, in pack order, from nextQuestions(). They
   * assume the proposals above are confirmed; if the user rejects one, the
   * browser asks again.
   */
  next: z.array(QuestionSchema),
  /** Model wording for next[0], if any. The pack wording stays the source. */
  phrasing: z.string().min(1).optional(),
  /** True once nothing is left to ask. */
  done: z.boolean(),
});
export type IntakeResponse = z.infer<typeof IntakeResponseSchema>;

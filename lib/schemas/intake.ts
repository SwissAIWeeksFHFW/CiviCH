// Co-authored-by: Claude Code <noreply@anthropic.com>
// The /api/intake contract (ARCHITECTURE.md section 6). The browser sends
// what the user said plus the facts it holds; the server answers with what it
// understood (proposals only) and the questions still worth asking.
import { z } from "zod";
import { PackIdSchema } from "./common";
import { FactSchema } from "./fact";
import { QuestionSchema } from "./question";

/** Longest user message accepted (input is size-limited, AGENTS.md). */
export const INTAKE_TEXT_MAX = 2000;
/** Longest string fact value accepted from the browser. */
export const FACT_TEXT_MAX = 500;

export const IntakeRequestSchema = z.strictObject({
  /** The user's words, or the label of the widget answer they picked. */
  text: z.string().trim().min(1).max(INTAKE_TEXT_MAX),
  /** Everything the browser holds; only confirmed facts decide anything. */
  facts: z
    .array(
      FactSchema.refine(
        (f) => typeof f.value !== "string" || f.value.length <= FACT_TEXT_MAX,
        { message: `fact values are at most ${FACT_TEXT_MAX} characters` },
      ),
    )
    .max(100),
  /**
   * Absent on the first turn: the server classifies the request. A pack id
   * (or null for the AI-drafted tier) once the procedure is known.
   */
  packId: PackIdSchema.nullable().optional(),
  /** The question `text` answers, when it answers one. */
  answering: QuestionSchema.optional(),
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

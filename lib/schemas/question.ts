// Co-authored-by: Claude Code <noreply@anthropic.com>
import { z } from "zod";
import { IdSchema } from "./common";

export const QuestionTypeSchema = z.enum([
  "boolean",
  "choice",
  "date",
  "canton",
  "municipality",
  "text",
]);
export type QuestionType = z.infer<typeof QuestionTypeSchema>;

export const QuestionOptionSchema = z.object({
  value: z.string().min(1),
  label: z.string().min(1),
});
export type QuestionOption = z.infer<typeof QuestionOptionSchema>;

/** A question derived from a pack fact by nextQuestions(). */
export const QuestionSchema = z.object({
  factId: IdSchema,
  type: QuestionTypeSchema,
  /** Pack wording; Apertus may rephrase it for the chat. */
  text: z.string().min(1),
  /** "Why I need this" (non-negotiable 7). */
  why: z.string().min(1),
  options: z.array(QuestionOptionSchema).min(1).optional(),
});
export type Question = z.infer<typeof QuestionSchema>;

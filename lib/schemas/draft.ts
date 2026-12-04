// Co-authored-by: Claude Code <noreply@anthropic.com>
import { z } from "zod";
import { IdSchema } from "./common";
import { PhaseSchema, StepSchema } from "./pack";

/**
 * draft_plan output, AI-drafted tier only: the pack Step shape without
 * applies_if. Shape only; ids, after references, phase rule and cycles are
 * validated by the pipeline before layout.
 */
export const DraftPlanSchema = z.object({
  phases: z.array(PhaseSchema).min(1),
  /** A confirmed date fact id, or null → no due dates. */
  anchor: IdSchema.nullable(),
  steps: z.array(StepSchema.omit({ applies_if: true })).min(1),
  reasoning_summary: z.string().min(1),
});
export type DraftPlan = z.infer<typeof DraftPlanSchema>;

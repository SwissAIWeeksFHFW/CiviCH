// Co-authored-by: Claude Code <noreply@anthropic.com>
import { z } from "zod";
import { IdSchema } from "./common";
import { FactSchema } from "./fact";
import { RuleSchema } from "./pack";

export const StepStatusSchema = z.enum(["included", "excluded", "undecidable"]);
export type StepStatus = z.infer<typeof StepStatusSchema>;

/** unverified: undecidable, or the step has no source snapshot. */
export const VerificationSchema = z.enum(["rule_checked", "unverified"]);
export type Verification = z.infer<typeof VerificationSchema>;

/** The engine's decision for one step, with the trace that justifies it. */
export const StepDecisionSchema = z.object({
  stepId: IdSchema,
  status: StepStatusSchema,
  trace: z.object({
    rule: RuleSchema,
    /** Three-valued: null when a fact that matters is missing. */
    result: z.boolean().nullable(),
    factsUsed: z.array(FactSchema),
    /** Fact ids that would decide the rule. */
    missing: z.array(IdSchema),
  }),
  verification: VerificationSchema,
});
export type StepDecision = z.infer<typeof StepDecisionSchema>;

/** Output of evaluate(pack, facts). */
export const EvaluationSchema = z.object({
  decisions: z.array(StepDecisionSchema),
});
export type Evaluation = z.infer<typeof EvaluationSchema>;

// Co-authored-by: Claude Code <noreply@anthropic.com>
import { z } from "zod";
import { IdSchema, Sha256Schema, TierSchema } from "./common";
import { CardTextSchema } from "./card";
import { DraftPlanSchema } from "./draft";
import { ErrorCodeSchema } from "./errors";
import { EvaluationSchema } from "./evaluation";
import { PlanLayoutSchema } from "./layout";
import { OfficeSchema, PackRefSchema, SourceSchema, StepSchema } from "./pack";
import { RunManifestSchema } from "./run-manifest";

/** What the board shows of a pack step; the rule and dependencies stay in the engine. */
export const StepDetailSchema = StepSchema.omit({
  applies_if: true,
  after: true,
});
export type StepDetail = z.infer<typeof StepDetailSchema>;

/**
 * The pack data the board renders for the steps of one plan (rule-checked
 * tier only; the AI-drafted tier has its steps in DraftPlan).
 */
export const PlanDetailsSchema = z.object({
  /** Step id → the pack step without applies_if and after, for every step the plan decides. */
  steps: z.record(IdSchema, StepDetailSchema),
  /** Office id → office, for the offices those steps name. */
  offices: z.record(IdSchema, OfficeSchema),
  /** The pack sources those steps cite, in pack order. */
  sources: z.array(SourceSchema),
});
export type PlanDetails = z.infer<typeof PlanDetailsSchema>;

/** Everything the board and audit panel need for one plan. */
export const PlanResultSchema = z.object({
  tier: TierSchema,
  /** null in the AI-drafted tier. */
  pack: PackRefSchema.nullable(),
  /** null in the AI-drafted tier. */
  evaluation: EvaluationSchema.nullable(),
  /** null in the rule-checked tier. */
  draft: DraftPlanSchema.nullable(),
  /** Pack step details for the board; null in the AI-drafted tier. */
  details: PlanDetailsSchema.nullable(),
  layout: PlanLayoutSchema,
  /** Step id → card text. */
  cards: z.record(IdSchema, CardTextSchema),
  manifest: RunManifestSchema,
});
export type PlanResult = z.infer<typeof PlanResultSchema>;

/**
 * One line of the /api/plan NDJSON stream. Order: facts_locked → pack_loaded →
 * rules_evaluated (rule-checked only) → layout_ready → card_explained × n →
 * run_record_ready; error may appear at any point.
 */
export const PlanEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("facts_locked"),
    factsHash: Sha256Schema,
    count: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("pack_loaded"),
    pack: PackRefSchema.nullable(),
    tier: TierSchema,
    sourceCount: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("rules_evaluated"),
    evaluation: EvaluationSchema,
  }),
  z.object({
    type: z.literal("layout_ready"),
    layout: PlanLayoutSchema,
    /** Step id → pack (or draft) title, for outline cards. */
    titles: z.record(IdSchema, z.string()),
    /** Pack step details for the board; null in the AI-drafted tier. */
    details: PlanDetailsSchema.nullable(),
  }),
  z.object({
    type: z.literal("card_explained"),
    card: CardTextSchema,
    cached: z.boolean(),
  }),
  z.object({
    type: z.literal("run_record_ready"),
    manifest: RunManifestSchema,
  }),
  z.object({
    type: z.literal("error"),
    code: ErrorCodeSchema,
    message: z.string(),
    stepId: IdSchema.optional(),
  }),
]);
export type PlanEvent = z.infer<typeof PlanEventSchema>;
export type PlanEventType = PlanEvent["type"];

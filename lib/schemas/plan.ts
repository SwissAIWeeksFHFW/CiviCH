// Co-authored-by: Claude Code <noreply@anthropic.com>
import { z } from "zod";
import { IdSchema, PackIdSchema, Sha256Schema, TierSchema } from "./common";
import { CardTextSchema } from "./card";
import { DraftPlanSchema } from "./draft";
import { ErrorCodeSchema } from "./errors";
import { EvaluationSchema } from "./evaluation";
import { BoundedFactSchema, FACTS_MAX } from "./intake";
import { PlanLayoutSchema } from "./layout";
import { PackRefSchema } from "./pack";
import { RunManifestSchema } from "./run-manifest";

/** Longest procedure name the browser may send (AI-drafted tier). */
export const PROCEDURE_MAX = 200;
/** Most cached cards a plan request may carry: more than any pack has steps. */
export const CACHED_CARDS_MAX = 50;

/**
 * POST /api/plan (ARCHITECTURE.md section 6). Facts arrive as the browser
 * holds them; the server answers 422 `facts_unconfirmed` if any is not
 * confirmed, rather than the schema refusing them with a 400.
 */
export const PlanRequestSchema = z.strictObject({
  /** The pack to plan with, or null for the AI-drafted tier. */
  packId: PackIdSchema.nullable(),
  /** The procedure as classified or named, e.g. for the AI-drafted tier. */
  procedure: z.string().trim().min(1).max(PROCEDURE_MAX),
  facts: z.array(BoundedFactSchema).max(FACTS_MAX),
  /** Cards from the browser's cache; the server re-checks each one. */
  cachedCards: z.array(CardTextSchema).max(CACHED_CARDS_MAX).optional(),
  locale: z.string().max(20).optional(),
});
export type PlanRequest = z.infer<typeof PlanRequestSchema>;

/** Everything the board and audit panel need for one plan. */
export const PlanResultSchema = z.object({
  tier: TierSchema,
  /** null in the AI-drafted tier. */
  pack: PackRefSchema.nullable(),
  /** null in the AI-drafted tier. */
  evaluation: EvaluationSchema.nullable(),
  /** null in the rule-checked tier. */
  draft: DraftPlanSchema.nullable(),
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

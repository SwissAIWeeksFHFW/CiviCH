// Co-authored-by: Claude Code <noreply@anthropic.com>
import { CommuneStepsSchema } from "./commune";
import { z } from "zod";
import { IdSchema, PackIdSchema, Sha256Schema, TierSchema } from "./common";
import { CardTextSchema, TipSchema } from "./card";
import { AiDraftSchema, DraftPlanSchema } from "./draft";
import { ErrorCodeSchema } from "./errors";
import { EvaluationSchema } from "./evaluation";
import { EvidenceSchema, JustificationSchema } from "./justification";
import { BoundedFactSchema, FACTS_MAX } from "./fact";
import { PlanLayoutSchema } from "./layout";
import { OfficeSchema, PackRefSchema, SourceSchema, StepSchema } from "./pack";
import { RunManifestSchema } from "./run-manifest";

/** Longest procedure name the browser may send (AI-drafted tier). */
export const PROCEDURE_MAX = 200;
/** Most cached cards a plan request may carry: more than any pack has steps. */
export const CACHED_CARDS_MAX = 50;

/**
 * Caps for a cached card the browser sends back. CardTextSchema describes
 * server output and has none, so a client could otherwise send megabytes per
 * card before the route checks its mac. The largest card in
 * fixtures/giulia-plan.json is 1.4 KB (summary 84, conclusion 127, quote 252,
 * rule 89 characters; 2 quotes, 1 tip, 2 facts); these leave model-written
 * cards several times that room.
 */
export const CARD_LIMITS = {
  /** summary, conclusion and tip text. */
  textMax: 1000,
  /** One quote from a source snapshot. */
  quoteMax: 2000,
  /** AI-drafted tier: the model's reasoning summary. */
  reasoningMax: 2000,
  /** The step's JSONLogic rule, serialised. */
  ruleMax: 4000,
  /** Quotes in the justification; tips. */
  itemsMax: 10,
  /** Facts the step's rule reads, plus the anchor fact. */
  factsMax: 20,
} as const;

const cardText = z.string().min(1).max(CARD_LIMITS.textMax);
const quote = z.string().min(1).max(CARD_LIMITS.quoteMax);

/** A CardText as the browser sends it back, with every field capped. */
export const CachedCardSchema = CardTextSchema.extend({
  summary: cardText,
  why: JustificationSchema.extend({
    facts_used: z.array(BoundedFactSchema).max(CARD_LIMITS.factsMax),
    rule: z
      .object({
        id: IdSchema,
        expr: z.string().max(CARD_LIMITS.ruleMax),
        result: z.boolean().nullable(),
      })
      .nullable(),
    missing: z.array(IdSchema).max(FACTS_MAX).optional(),
    reasoning_summary: z.string().max(CARD_LIMITS.reasoningMax).optional(),
    evidence: z
      .array(EvidenceSchema.extend({ quote }))
      .max(CARD_LIMITS.itemsMax),
    conclusion: cardText,
  }),
  tips: z
    .array(TipSchema.extend({ text: cardText, quote }))
    .max(CARD_LIMITS.itemsMax),
});
export type CachedCard = z.infer<typeof CachedCardSchema>;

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
  cachedCards: z.array(CachedCardSchema).max(CACHED_CARDS_MAX).optional(),
  locale: z.string().max(20).optional(),
});
export type PlanRequest = z.infer<typeof PlanRequestSchema>;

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

/** What the AI-drafted tier is doing before its draft is ready. */
export const ResearchStageSchema = z.enum([
  /** Searching the official pages we already hold. */
  "known_sources",
  /** Searching official websites for what those pages don't cover. */
  "web",
  /** Writing the plan from the pages found. */
  "drafting",
]);
export type ResearchStage = z.infer<typeof ResearchStageSchema>;

/**
 * One line of the /api/plan NDJSON stream. Order: facts_locked → pack_loaded →
 * rules_evaluated (rule-checked only) → layout_ready → card_explained × n
 * and commune_steps × 0–2, interleaved → run_record_ready; error may appear
 * at any point. AI-drafted tier: facts_locked → pack_loaded → research × 1–3
 * → draft_ready → layout_ready.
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
    /** Steps generated from one commune's official pages (stage 7c). */
    type: z.literal("commune_steps"),
    commune: CommuneStepsSchema,
  }),
  z.object({
    /** AI-drafted tier: a research stage started; `sources` pages so far. */
    type: z.literal("research"),
    stage: ResearchStageSchema,
    sources: z.number().int().nonnegative(),
  }),
  z.object({
    /** AI-drafted tier: the drafted steps, quotes checked. */
    type: z.literal("draft_ready"),
    draft: AiDraftSchema,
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

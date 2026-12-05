// Co-authored-by: Claude Code <noreply@anthropic.com>
import { z } from "zod";
import { IdSchema, Sha256Schema } from "./common";
import { CommuneClaimSchema, QuotedTextSchema } from "./commune";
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

/**
 * An official page an AI-drafted plan was written from: a snapshot we already
 * hold ("known", from packs/<id>/sources) or a page found and read for this
 * plan ("web"). Quotes were checked against its text, whose hash this is.
 */
export const DraftSourceSchema = z.object({
  id: IdSchema,
  title: z.string(),
  url: z.url({ protocol: /^https$/ }),
  origin: z.enum(["known", "web"]),
  /** ISO date or date-time the text was fetched. */
  fetched: z.string().min(1),
  /** sha256 of the text the quotes were checked against. */
  sha256: Sha256Schema,
});
export type DraftSource = z.infer<typeof DraftSourceSchema>;

/**
 * One step of an AI-drafted plan, after the quote check. A step whose
 * evidence all failed is kept but unverified: no evidence, and no deadline,
 * fee or documents (non-negotiable 8, "say I don't know").
 */
export const DraftedStepSchema = z.object({
  id: IdSchema,
  title: z.string().min(1),
  summary: z.string().min(1),
  /** A phase id of the draft. */
  phase: IdSchema,
  /** Step ids that come first. */
  after: z.array(IdSchema),
  /** The office to confirm with, by name ("Confirm with: {office}"). */
  office: z.string().min(1),
  how: z.enum(["in_person", "online", "post", "phone"]).nullable(),
  deadline: QuotedTextSchema.nullable(),
  fee: QuotedTextSchema.nullable(),
  documents: z.array(QuotedTextSchema),
  /**
   * Verified quotes showing the step applies. Empty with `sources` → the
   * step was written from those pages but no quote matched word for word;
   * empty without → ⚠ Unverified.
   */
  evidence: z.array(CommuneClaimSchema),
  /**
   * Ids of the pages (in the draft's `sources`) this step was written from:
   * pages read for this plan that its claims cite, whether or not each
   * quote matched. Verified pages first.
   */
  sources: z.array(IdSchema),
  /** Claims dropped because their quote was not in the page. */
  droppedClaims: z.number().int().nonnegative(),
});
export type DraftedStep = z.infer<typeof DraftedStepSchema>;

/** The AI-drafted plan the board renders (draft_ready event). */
export const AiDraftSchema = z.object({
  /** The procedure, as Apertus understood it. */
  task: z.string().min(1),
  /** Why these steps, in a few sentences (shown under the tier label). */
  reasoning_summary: z.string().min(1),
  phases: z.array(PhaseSchema).min(1),
  steps: z.array(DraftedStepSchema).min(1),
  /** Every page a step was written from (see DraftedStep.sources). */
  sources: z.array(DraftSourceSchema),
  /** True when official pages beyond our snapshots were searched. */
  searchedWeb: z.boolean(),
});
export type AiDraft = z.infer<typeof AiDraftSchema>;

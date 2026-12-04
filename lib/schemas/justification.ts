// Co-authored-by: Claude Code <noreply@anthropic.com>
import { z } from "zod";
import { IdSchema, IsoDateSchema, Sha256Schema } from "./common";
import { FactSchema } from "./fact";

/** A quote from a source snapshot; must match it verbatim (non-negotiable 4). */
export const EvidenceSchema = z.object({
  source_id: IdSchema,
  quote: z.string().min(1),
  fetched: IsoDateSchema,
  sha256: Sha256Schema,
});
export type Evidence = z.infer<typeof EvidenceSchema>;

/**
 * The trail behind a card: You (facts) → Rule → Source (evidence) → So (conclusion).
 * Facts and rule come from the engine trace; evidence and conclusion from Apertus.
 */
export const JustificationSchema = z.object({
  step_id: IdSchema,
  facts_used: z.array(FactSchema),
  /** result null: undecidable. rule null: AI-drafted tier. */
  rule: z
    .object({
      id: IdSchema,
      /** The JSONLogic expression, serialised for display. */
      expr: z.string(),
      result: z.boolean().nullable(),
    })
    .nullable(),
  /** Undecidable steps: fact ids to ask the office about. */
  missing: z.array(IdSchema).optional(),
  /** AI-drafted tier only. */
  reasoning_summary: z.string().optional(),
  evidence: z.array(EvidenceSchema),
  conclusion: z.string().min(1),
  conclusion_by: z.literal("apertus"),
  quotes_verified: z.boolean(),
});
export type Justification = z.infer<typeof JustificationSchema>;

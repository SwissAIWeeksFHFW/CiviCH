// Co-authored-by: Claude Code <noreply@anthropic.com>
import { z } from "zod";
import { IdSchema, Sha256Schema } from "./common";
import { JustificationSchema } from "./justification";

export const TipSchema = z.object({
  text: z.string().min(1),
  source_id: IdSchema,
  quote: z.string().min(1),
});
export type Tip = z.infer<typeof TipSchema>;

/** Apertus-written text for one step, after the quote check. */
export const CardTextSchema = z.object({
  stepId: IdSchema,
  /** sha256 of the canonical explain input (ARCHITECTURE.md section 5). */
  cacheKey: Sha256Schema,
  summary: z.string().min(1),
  why: JustificationSchema,
  tips: z.array(TipSchema),
  flags: z.object({ droppedClaims: z.number().int().nonnegative() }),
  /** Hex HMAC-SHA256 by the server over the card without `mac`. */
  mac: Sha256Schema,
});
export type CardText = z.infer<typeof CardTextSchema>;

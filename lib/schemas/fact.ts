// Co-authored-by: Claude Code <noreply@anthropic.com>
import { z } from "zod";
import { IdSchema } from "./common";

export const FactValueSchema = z.union([
  z.string(),
  z.number().finite(),
  z.boolean(),
  z.array(z.string()),
  z.null(),
]);
export type FactValue = z.infer<typeof FactValueSchema>;

/** Where a fact came from: typed/said by the user, or read from a document they uploaded. */
export const FactSourceSchema = z.enum(["user", "document"]);
export type FactSource = z.infer<typeof FactSourceSchema>;

/**
 * A fact about the user. Model output is only a proposal (`confirmed: false`)
 * until the user ticks or edits it (non-negotiable 3).
 */
export const FactSchema = z.object({
  id: IdSchema,
  value: FactValueSchema,
  source: FactSourceSchema,
  confirmed: z.boolean(),
});
export type Fact = z.infer<typeof FactSchema>;

/** A fact the user has confirmed. Required by /api/plan and the run record. */
export const ConfirmedFactSchema = FactSchema.extend({
  confirmed: z.literal(true),
});
export type ConfirmedFact = z.infer<typeof ConfirmedFactSchema>;

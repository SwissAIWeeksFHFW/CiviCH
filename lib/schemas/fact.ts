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

// Caps for facts the browser sends (/api/intake, /api/plan). Request schemas
// are the shared contract, so they cap input themselves instead of relying on
// a route's body-size guard (AGENTS.md section 6).

/** Longest string fact value, alone or as an item of a list value. */
export const FACT_TEXT_MAX = 500;
/** Most items in a list fact value. */
export const FACT_LIST_MAX = 50;
/** Most facts a request may carry. */
export const FACTS_MAX = 100;

function withinLimits(value: FactValue): boolean {
  if (typeof value === "string") return value.length <= FACT_TEXT_MAX;
  if (Array.isArray(value)) {
    return (
      value.length <= FACT_LIST_MAX &&
      value.every((item) => item.length <= FACT_TEXT_MAX)
    );
  }
  return true;
}

/** A fact as the browser sends it, with its value capped. */
export const BoundedFactSchema = FactSchema.refine(
  (f) => withinLimits(f.value),
  {
    message: `fact values are at most ${FACT_TEXT_MAX} characters, lists at most ${FACT_LIST_MAX} items`,
  },
);

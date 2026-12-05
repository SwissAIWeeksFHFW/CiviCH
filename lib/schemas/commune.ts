// Co-authored-by: Claude Code <noreply@anthropic.com>
// Steps Apertus generates from a commune's official pages, fetched live for
// one plan (ARCHITECTURE.md section 5, stage 7c). Every claim carries the
// source id and verbatim quote code checked; claims that failed the check
// are already dropped and counted.
import { z } from "zod";
import { IdSchema, Sha256Schema } from "./common";

/** A commune page as read for this plan: what the quotes were checked against. */
export const CommunePageSchema = z.object({
  /** Source id the steps cite, e.g. "morges-web-1". */
  id: IdSchema,
  url: z.url({ protocol: /^https$/ }),
  title: z.string(),
  /** ISO date-time of the fetch. */
  fetched: z.string().min(1),
  /** sha256 of `text`. */
  sha256: Sha256Schema,
  text: z.string(),
});
export type CommunePage = z.infer<typeof CommunePageSchema>;

/** A verbatim passage of a commune page. */
export const CommuneClaimSchema = z.object({
  source_id: IdSchema,
  quote: z.string().min(1),
});

/** A fact on the card (deadline, fee, document) with the quote behind it. */
export const QuotedTextSchema = CommuneClaimSchema.extend({
  text: z.string().min(1),
});

export const CommuneRoleSchema = z.enum(["from", "to"]);

export const CommuneStepSchema = z.object({
  /** Unique within the plan, e.g. "lausanne-register-arrival". */
  id: IdSchema,
  commune: z.string().min(1),
  role: CommuneRoleSchema,
  title: z.string().min(1),
  summary: z.string().min(1),
  /** A phase id of the plan's layout. */
  phase: IdSchema,
  office: z.string().min(1),
  how: z.enum(["in_person", "online", "post", "phone"]).nullable(),
  deadline: QuotedTextSchema.nullable(),
  fee: QuotedTextSchema.nullable(),
  documents: z.array(QuotedTextSchema),
  /** At least one verified quote shows the step applies. */
  evidence: z.array(CommuneClaimSchema).min(1),
  /** Claims dropped because their quote was not in the page. */
  droppedClaims: z.number().int().nonnegative(),
});
export type CommuneStep = z.infer<typeof CommuneStepSchema>;

/** Why a commune has no generated steps. */
export const CommuneStatusSchema = z.enum([
  "ok",
  "no_site",
  "blocked_by_robots",
  "unreadable",
  "failed",
]);

export const CommuneStepsSchema = z.object({
  commune: z.string().min(1),
  role: CommuneRoleSchema,
  status: CommuneStatusSchema,
  /** Origin of the commune's site, when one was found. */
  site: z.url().nullable(),
  /** The pages read; empty unless status is "ok". */
  pages: z.array(CommunePageSchema),
  steps: z.array(CommuneStepSchema),
});
export type CommuneSteps = z.infer<typeof CommuneStepsSchema>;

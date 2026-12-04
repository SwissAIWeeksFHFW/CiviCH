// Co-authored-by: Claude Code <noreply@anthropic.com>
import { z } from "zod";
import {
  type Evaluation,
  EvidenceSchema,
  JustificationSchema,
  type Pack,
  type StepDecision,
} from "@/lib/schemas";
import { canonicalJson } from "@/lib/run-record/canonical";

/**
 * The engine's half of a card's Justification (ARCHITECTURE.md section 6,
 * step 7): You (facts) → Rule, straight from the evaluation trace, plus the
 * sources a quote may cite.
 *
 * The rest of a Justification (evidence quotes, conclusion, quotes_verified)
 * comes from Apertus and the quote check, which the engine cannot produce:
 * packs hold no quotes. The server merges the two halves and parses the result
 * with JustificationSchema.
 *
 * Derived from JustificationSchema so the shared schemas stay unchanged.
 */
export const JustificationDraftSchema = JustificationSchema.pick({
  step_id: true,
  facts_used: true,
  missing: true,
}).extend({
  // A pack step always has a rule; null is only for the AI-drafted tier.
  rule: JustificationSchema.shape.rule.unwrap(),
  /** Evidence slots: the step's sources, in pack order, without a quote yet. */
  sources: z.array(EvidenceSchema.omit({ quote: true })),
});
export type JustificationDraft = z.infer<typeof JustificationDraftSchema>;

export type JustificationErrorReason = "unknown_step" | "unknown_source";

/**
 * The decision does not belong to this pack. The pack loader rejects bad
 * source references first, so this means the caller mixed packs up.
 */
export class JustificationError extends Error {
  constructor(
    readonly reason: JustificationErrorReason,
    message: string,
  ) {
    super(message);
    this.name = "JustificationError";
  }
}

/** Builds the engine's half of the Justification for one evaluated step. */
export function buildJustification(
  pack: Pack,
  decision: StepDecision,
): JustificationDraft {
  const step = pack.steps.find((s) => s.id === decision.stepId);
  if (step === undefined) {
    throw new JustificationError(
      "unknown_step",
      `step "${decision.stepId}" is not in pack "${pack.id}"`,
    );
  }

  const sources = step.sources.map((sourceId) => {
    const source = pack.sources.find((s) => s.id === sourceId);
    if (source === undefined) {
      throw new JustificationError(
        "unknown_source",
        `step "${step.id}" cites source "${sourceId}", which is not in pack "${pack.id}"`,
      );
    }
    return {
      source_id: source.id,
      fetched: source.fetched,
      sha256: source.sha256,
    };
  });

  const { trace } = decision;
  return JustificationDraftSchema.parse({
    step_id: step.id,
    facts_used: trace.factsUsed,
    rule: {
      id: trace.rule.id,
      // Canonical JSON, the form cards display and the fixture records.
      expr: canonicalJson(trace.rule.expr),
      result: trace.result,
    },
    // Only an undecidable step has facts to ask the office about.
    ...(trace.result === null && { missing: trace.missing }),
    sources,
  } satisfies JustificationDraft);
}

/**
 * Builds the drafts for every step that gets a card: included and undecidable
 * ones. Excluded steps go to "Not needed for you", whose reason comes from
 * `layout`. Keyed by step id, in pack evaluation order.
 */
export function buildJustifications(
  pack: Pack,
  evaluation: Evaluation,
): Record<string, JustificationDraft> {
  const drafts: Record<string, JustificationDraft> = {};
  for (const decision of evaluation.decisions) {
    if (decision.status === "excluded") continue;
    drafts[decision.stepId] = buildJustification(pack, decision);
  }
  return drafts;
}

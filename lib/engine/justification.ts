import { canonicalJson } from "@/lib/run-record/canonical";
import {
  type Evaluation,
  type Evidence,
  type Fact,
  type Justification,
  JustificationSchema,
  type Pack,
  type StepDecision,
} from "@/lib/schemas";

/**
 * A source a step is allowed to be quoted from, with the `fetched` date and
 * `sha256` the pack pins. The model only ever supplies a `source_id` and a
 * quote; these two come from the pack, so a card can never carry a hash the
 * model made up.
 */
export type CitableSource = Omit<Evidence, "quote">;

/**
 * The engine's half of a `Justification`: the "You (facts) → Rule" part of the
 * trail, plus the sources the step may be quoted from. The "Source (evidence)
 * → So (conclusion)" half is Apertus's and arrives with #73, which is why this
 * is not a `Justification` yet — that type requires a conclusion.
 */
export type JustificationDraft = {
  step_id: string;
  facts_used: Fact[];
  rule: { id: string; expr: string; result: boolean | null };
  /** Only for an undecidable step: what to ask the office about. */
  missing?: string[];
  sources: CitableSource[];
};

/** What Apertus adds to a draft. */
export type WrittenJustification = {
  evidence: { source_id: string; quote: string }[];
  conclusion: string;
};

/** Thrown when a draft cannot be built, which means the pack and the evaluation disagree. */
export class JustificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JustificationError";
  }
}

/**
 * Turns an evaluation into one draft per step, in the evaluation's order.
 *
 * Every decision gets one, excluded steps included: the trace behind "not
 * needed for you" is the same trace. #73 only asks the model to write text for
 * the steps that reach the board.
 */
export function buildJustifications(
  pack: Pack,
  evaluation: Evaluation,
): JustificationDraft[] {
  const steps = new Map(pack.steps.map((step) => [step.id, step]));
  const sources = new Map(pack.sources.map((source) => [source.id, source]));

  return evaluation.decisions.map((decision) =>
    draftFor(decision, steps, sources),
  );
}

/** The draft for one decision. */
export function buildJustification(
  pack: Pack,
  decision: StepDecision,
): JustificationDraft {
  return draftFor(
    decision,
    new Map(pack.steps.map((step) => [step.id, step])),
    new Map(pack.sources.map((source) => [source.id, source])),
  );
}

function draftFor(
  decision: StepDecision,
  steps: ReadonlyMap<string, Pack["steps"][number]>,
  sources: ReadonlyMap<string, Pack["sources"][number]>,
): JustificationDraft {
  const step = steps.get(decision.stepId);
  if (step === undefined) {
    throw new JustificationError(
      `step "${decision.stepId}" is not in this pack`,
    );
  }

  return {
    step_id: decision.stepId,
    // Exactly the facts the rule read. The anchor is not added here: it is
    // part of the explain input the model sees (ARCHITECTURE.md section 6),
    // not of the trail shown to the user.
    facts_used: decision.trace.factsUsed,
    rule: {
      id: decision.trace.rule.id,
      // Serialised for display and for the card hash, so the same rule always
      // prints the same string.
      expr: canonicalJson(decision.trace.rule.expr),
      result: decision.trace.result,
    },
    // Absent rather than empty for a step the rules settled, so "there is
    // something to ask about" is never confused with "there is nothing".
    ...(decision.trace.missing.length > 0
      ? { missing: decision.trace.missing }
      : {}),
    sources: step.sources.map((id) => {
      const source = sources.get(id);
      if (source === undefined) {
        throw new JustificationError(
          `step "${step.id}" cites source "${id}", which is not in this pack`,
        );
      }
      return { source_id: id, fetched: source.fetched, sha256: source.sha256 };
    }),
  };
}

/**
 * Merges a draft with what Apertus wrote into a full `Justification`
 * (ARCHITECTURE.md section 6, step 7).
 *
 * `fetched` and `sha256` are taken from the draft, never from the model.
 * Evidence citing a source the step does not declare is **dropped**, not
 * repaired, and returned in `droppedSourceIds` so the caller can flag the card
 * — the same rule non-negotiable 4 applies to a quote that fails its check.
 * `quotesVerified` is passed through as given; the quote check itself is #74.
 */
export function completeJustification(
  draft: JustificationDraft,
  written: WrittenJustification,
  quotesVerified: boolean,
): { justification: Justification; droppedSourceIds: string[] } {
  const citable = new Map(
    draft.sources.map((source) => [source.source_id, source]),
  );
  const evidence: Evidence[] = [];
  const droppedSourceIds: string[] = [];

  for (const cited of written.evidence) {
    const source = citable.get(cited.source_id);
    if (source === undefined) {
      droppedSourceIds.push(cited.source_id);
      continue;
    }
    evidence.push({ ...source, quote: cited.quote });
  }

  const justification = JustificationSchema.parse({
    step_id: draft.step_id,
    facts_used: draft.facts_used,
    rule: draft.rule,
    ...(draft.missing === undefined ? {} : { missing: draft.missing }),
    evidence,
    conclusion: written.conclusion,
    conclusion_by: "apertus",
    quotes_verified: quotesVerified,
  } satisfies Justification);

  return { justification, droppedSourceIds };
}

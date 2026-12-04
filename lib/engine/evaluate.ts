// Co-authored-by: Claude Code <noreply@anthropic.com>
import { answeredFacts } from "@/lib/facts";
import {
  type Evaluation,
  EvaluationSchema,
  type Fact,
  type Pack,
  type StepDecision,
  type StepStatus,
  type Verification,
} from "@/lib/schemas";
import { evaluateRule } from "./three-valued";

/**
 * Decides which of a pack's steps apply to this user, with the trace that
 * justifies each decision (ARCHITECTURE.md section 6, step 5).
 *
 * Pure and deterministic: the same pack and the same facts always give the same
 * Evaluation, which is what replay re-runs and compares.
 *
 * Apertus never sees this function. Plan structure comes from code
 * (non-negotiable 5); the model only writes text for the steps it returns.
 */
export function evaluate(pack: Pack, facts: readonly Fact[]): Evaluation {
  const available = answeredFacts(facts);
  const decisions = pack.steps.map((step): StepDecision => {
    const { result, factsUsed, missing } = evaluateRule(
      step.applies_if,
      available,
    );
    const status = statusOf(result);

    return {
      stepId: step.id,
      status,
      trace: {
        // Rule ids are "<step id>.applies_if" so a card can name the rule that
        // decided it without the pack having to spell one out per step.
        rule: { id: `${step.id}.applies_if`, expr: step.applies_if },
        result,
        factsUsed,
        missing,
      },
      verification: verificationOf(status, step.sources),
    };
  });

  return EvaluationSchema.parse({ decisions } satisfies Evaluation);
}

function statusOf(result: boolean | null): StepStatus {
  if (result === null) return "undecidable";
  return result ? "included" : "excluded";
}

/**
 * A step is only rule-checked when the rules decided it *and* it has a source
 * snapshot to quote; otherwise the board shows "⚠ Unverified · ask {office}"
 * (ARCHITECTURE.md section 8, and non-negotiable 8: say "I don't know").
 */
function verificationOf(
  status: StepStatus,
  sources: readonly string[],
): Verification {
  return status === "undecidable" || sources.length === 0
    ? "unverified"
    : "rule_checked";
}

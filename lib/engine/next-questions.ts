import { answeredFacts } from "@/lib/facts";
import type { Fact, Pack, PackFact, Question } from "@/lib/schemas";
import { QuestionSchema } from "@/lib/schemas";
import { evaluate } from "./evaluate";

/**
 * The questions still worth asking: those whose answer can still change the
 * plan (non-negotiable 7 — ask only what's needed, and say why).
 *
 * Two kinds of answer change a plan, so two kinds of fact are asked for:
 *
 * 1. **Which steps apply.** Every fact an undecidable step's rule is still
 *    waiting on, which is exactly `StepDecision.trace.missing` from
 *    `evaluate`. A fact that only appears in rules already settled is not
 *    asked: once `has_dog` is false, nothing behind it can come back.
 * 2. **When they are due.** The `deadline.relative_to` of any step that may
 *    still appear, plus the pack's anchor when there is a deadline at all.
 *    No `applies_if` reads the moving date, so without this the user would
 *    never be asked for it and the whole board would have no dates.
 *
 * Returned in the pack's own `facts` order, so the intake asks in the order
 * the pack author chose, and the same facts always give the same list.
 *
 * An empty list means intake is complete: every rule is decided, or waiting on
 * something no question can supply.
 */
export function nextQuestions(pack: Pack, facts: readonly Fact[]): Question[] {
  const answered = answeredFacts(facts);
  const needed = neededFactIds(pack, facts);

  return pack.facts
    .filter((fact) => needed.has(fact.id) && !answered.has(fact.id))
    .map((fact) => toQuestion(fact));
}

function neededFactIds(
  pack: Pack,
  facts: readonly Fact[],
): ReadonlySet<string> {
  const needed = new Set<string>();
  const stepsById = new Map(pack.steps.map((step) => [step.id, step]));
  let anyDeadline = false;

  for (const decision of evaluate(pack, facts).decisions) {
    // What the rules are still waiting on, to decide whether the step applies.
    for (const factId of decision.trace.missing) needed.add(factId);

    // An excluded step will not be on the board, so its deadline cannot
    // change anything; an undecidable one still might appear.
    if (decision.status === "excluded") continue;
    const deadline = stepsById.get(decision.stepId)?.deadline;
    if (deadline === undefined) continue;
    anyDeadline = true;
    needed.add(deadline.relative_to);
  }

  // The anchor dates the board itself, so it is only worth asking for once
  // something on the board is actually dated.
  if (anyDeadline) needed.add(pack.anchor);

  return needed;
}

/**
 * A pack fact as a question for the intake. The pack's own wording and its
 * `why` are carried through unchanged: every question has to be able to say
 * why it is being asked (non-negotiable 7), and Apertus may rephrase the text
 * for the chat but never invents the reason.
 */
function toQuestion(fact: PackFact): Question {
  return QuestionSchema.parse({
    factId: fact.id,
    type: fact.type,
    text: fact.question,
    why: fact.why,
    // A pack lists options as plain values; the label is the value until the
    // Pack schema carries a label per option (see the PR notes).
    ...(fact.options === undefined
      ? {}
      : {
          options: fact.options.map((option) => ({
            value: option,
            label: option,
          })),
        }),
  } satisfies Question);
}

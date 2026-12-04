import type { Fact } from "@/lib/schemas";

/**
 * Whether a fact can be used to decide anything.
 *
 * Two kinds cannot, and both mean the question still has to be asked:
 * - **unconfirmed**: model output is a proposal until the user ticks or edits
 *   it (non-negotiable 3), so it must never shape the plan;
 * - **null-valued**: the user has no answer, which decides nothing.
 *
 * One definition, used by the engine and by the intake, so "answered" cannot
 * come to mean two different things on either side of the API.
 */
export function isAnswered(fact: Fact): boolean {
  return fact.confirmed && fact.value !== null;
}

/**
 * The answered facts, by id. A repeated id keeps the last entry, so a
 * correction wins over the fact it replaced, and an id that was answered and
 * then unanswered is dropped.
 */
export function answeredFacts(
  facts: readonly Fact[],
): ReadonlyMap<string, Fact> {
  const answered = new Map<string, Fact>();
  for (const fact of facts) {
    if (isAnswered(fact)) answered.set(fact.id, fact);
    else answered.delete(fact.id);
  }
  return answered;
}

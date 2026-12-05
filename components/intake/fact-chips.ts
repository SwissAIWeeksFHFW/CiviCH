// Co-authored-by: Claude Code <noreply@anthropic.com>
// Confirmed facts → chips for the "What I know about you" card (Figma v2
// 38:615). Labels come from the catalogue and the questions' option labels,
// never from model output.
import { answeredFacts } from "@/lib/facts";
import type { Fact, Question } from "@/lib/schemas";
import { format } from "@/lib/i18n/format";
import { locale, messages } from "@/lib/i18n/messages";
import { formatDate, parseIsoDate } from "./answer-value";

export type FactChip = {
  /** Unique key; the route chip combines two fact ids. */
  key: string;
  /** Fact ids this chip shows, for editing and removing (#56). */
  factIds: string[];
  label: string;
  fromDocument: boolean;
};

const ROUTE_KEY = "from_municipality+to_municipality";

const booleanLabels: Record<string, { yes: string; no: string }> =
  messages.facts.boolean;

/**
 * The catalogue's English wording by fact id. A fact restored from the
 * profile store (#56) was never asked in this conversation, so its question
 * (and option labels) may not be in `questions`.
 */
const wordings: Record<
  string,
  { text: string; options?: Record<string, string> } | undefined
> = messages.questions;

function regionName(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return code;
  return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
}

function chipLabel(fact: Fact, questions: readonly Question[]): string | null {
  const { id, value } = fact;
  if (value === null) return null;
  if (typeof value === "boolean") {
    const labels = booleanLabels[id];
    if (labels) return value ? labels.yes : labels.no;
    return format(messages.facts.booleanFallback, {
      fact:
        questions.find((q) => q.factId === id)?.text ??
        wordings[id]?.text ??
        id,
      answer: value ? messages.answers.yes : messages.answers.no,
    });
  }
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "number") return String(value);
  const option = questions
    .find((q) => q.factId === id)
    ?.options?.find((o) => o.value === value);
  if (option) return option.label;
  const catalogued = wordings[id]?.options?.[value];
  if (catalogued) return catalogued;
  if (parseIsoDate(value)) return formatDate(value);
  if (id === "nationality") return regionName(value);
  return value;
}

/**
 * Only answered facts are shown; the route is one "From → To" chip.
 *
 * Answered means `answeredFacts`: confirmed, with a value, and last-wins per
 * id. Filtering on `confirmed` alone let a null value through, and the route
 * chip stringifies its two values, so a half-known route rendered as
 * "Morges → null".
 *
 * The chips read the same map `nextQuestion` does, so a corrected or cleared
 * fact cannot leave a chip on screen for a question that is being asked again.
 */
export function factChips(
  facts: readonly Fact[],
  questions: readonly Question[] = [],
): FactChip[] {
  const answered = [...answeredFacts(facts).values()];
  const from = answered.find((f) => f.id === "from_municipality");
  const to = answered.find((f) => f.id === "to_municipality");
  const chips: FactChip[] = [];

  for (const fact of answered) {
    if (from && to && (fact === from || fact === to)) {
      // Show the route once, where the first of the two facts sits.
      if (chips.some((c) => c.key === ROUTE_KEY)) continue;
      chips.push({
        key: ROUTE_KEY,
        factIds: [from.id, to.id],
        label: format(messages.facts.route, {
          from: String(from.value),
          to: String(to.value),
        }),
        fromDocument: from.source === "document" || to.source === "document",
      });
      continue;
    }
    const label = chipLabel(fact, questions);
    if (label) {
      chips.push({
        key: fact.id,
        factIds: [fact.id],
        label,
        fromDocument: fact.source === "document",
      });
    }
  }
  return chips;
}

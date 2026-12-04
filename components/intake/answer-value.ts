// Co-authored-by: Claude Code <noreply@anthropic.com>
// Turns what the user picked or typed in an answer widget into a FactValue
// plus the text shown in their chat bubble. Pure, so the widgets stay thin.
import type { FactValue, Question } from "@/lib/schemas";
import { locale, messages } from "@/lib/i18n/messages";

export type Answer = { value: FactValue; label: string };

/** Longest free-text answer accepted (input is size-limited, AGENTS.md). */
export const MAX_TEXT_ANSWER = 200;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "2027-03-01" → Date at UTC midnight, or null if not a real calendar day. */
export function parseIsoDate(raw: string): Date | null {
  const m = ISO_DATE.exec(raw);
  if (!m) return null;
  const [, y, mo, d] = m.map(Number);
  if (y === undefined || mo === undefined || d === undefined) return null;
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y &&
    date.getUTCMonth() === mo - 1 &&
    date.getUTCDate() === d
    ? date
    : null;
}

/** "2027-03-01" → "1 March 2027"; anything else is returned unchanged. */
export function formatDate(raw: string): string {
  const date = parseIsoDate(raw);
  if (!date) return raw;
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function booleanAnswer(value: boolean): Answer {
  return { value, label: value ? messages.answers.yes : messages.answers.no };
}

/** Only values offered by the question are accepted. */
export function choiceAnswer(question: Question, value: string): Answer | null {
  const option = question.options?.find((o) => o.value === value);
  return option ? { value: option.value, label: option.label } : null;
}

export function dateAnswer(raw: string): Answer | null {
  return parseIsoDate(raw) ? { value: raw, label: formatDate(raw) } : null;
}

/** Free text, municipality and canton answers: trimmed, non-empty, capped. */
export function textAnswer(raw: string): Answer | null {
  const text = raw.trim().replace(/\s+/g, " ");
  if (!text || text.length > MAX_TEXT_ANSWER) return null;
  return { value: text, label: text };
}

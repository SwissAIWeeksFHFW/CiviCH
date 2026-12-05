// Co-authored-by: Claude Code <noreply@anthropic.com>
// Does a value fit a pack fact's type? Used on every value the model
// proposes, so a fact never reaches the user with the wrong shape.
import type { FactValue, PackFact } from "@/lib/schemas";

/** Longest name or free-text value a fact may hold. */
export const NAME_MAX = 200;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDate(value: string): boolean {
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === mo - 1 &&
    date.getUTCDate() === d
  );
}

const NO_YEAR = /^--(\d{2})-(\d{2})$/;

/**
 * A day and month without a year ("--MM-DD", ISO 8601) as the next such date
 * on or after `today` (YYYY-MM-DD), or null if no year has that day. The model
 * only reports what the user said; the year is computed here, because the
 * model gets it wrong (it answered 2024 for "1 March" asked in December 2026).
 */
export function nextDate(monthDay: string, today: string): string | null {
  const m = NO_YEAR.exec(monthDay);
  if (!m || !isIsoDate(today)) return null;
  const startYear = Number(today.slice(0, 4));
  // 8 years always include a leap year, for 29 February.
  for (let year = startYear; year < startYear + 8; year++) {
    const date = `${year}-${m[1]}-${m[2]}`;
    if (isIsoDate(date) && date >= today) return date;
  }
  return null;
}

/**
 * The value cleaned up for its type, or a problem description (sent to the
 * model in a repair retry; it never contains user text, only the type rule).
 * `today` (YYYY-MM-DD) gives a year to a date the user said without one.
 */
export function checkFactValue(
  fact: PackFact,
  value: FactValue,
  today: string,
): { ok: true; value: FactValue } | { ok: false; problem: string } {
  switch (fact.type) {
    case "boolean":
      return typeof value === "boolean"
        ? { ok: true, value }
        : { ok: false, problem: `${fact.id} must be true or false.` };
    case "date": {
      const date =
        typeof value !== "string"
          ? null
          : isIsoDate(value)
            ? value
            : nextDate(value, today);
      return date
        ? { ok: true, value: date }
        : {
            ok: false,
            problem: `${fact.id} must be a date as "YYYY-MM-DD", or "--MM-DD" when the user gave no year.`,
          };
    }
    case "choice": {
      const options = fact.options ?? [];
      return typeof value === "string" && options.includes(value)
        ? { ok: true, value }
        : {
            ok: false,
            problem: `${fact.id} must be one of: ${options.join(", ")}.`,
          };
    }
    case "canton":
    case "municipality":
    case "text": {
      const text =
        typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
      return text.length > 0 && text.length <= NAME_MAX
        ? { ok: true, value: text }
        : {
            ok: false,
            problem: `${fact.id} must be a short text of at most ${NAME_MAX} characters.`,
          };
    }
  }
}

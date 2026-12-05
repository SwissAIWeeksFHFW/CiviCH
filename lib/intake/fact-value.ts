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

/**
 * The value cleaned up for its type, or a problem description (sent to the
 * model in a repair retry; it never contains user text, only the type rule).
 */
export function checkFactValue(
  fact: PackFact,
  value: FactValue,
): { ok: true; value: FactValue } | { ok: false; problem: string } {
  switch (fact.type) {
    case "boolean":
      return typeof value === "boolean"
        ? { ok: true, value }
        : { ok: false, problem: `${fact.id} must be true or false.` };
    case "date":
      return typeof value === "string" && isIsoDate(value)
        ? { ok: true, value }
        : { ok: false, problem: `${fact.id} must be a date as "YYYY-MM-DD".` };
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

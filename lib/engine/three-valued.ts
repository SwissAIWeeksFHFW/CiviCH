// Co-authored-by: Claude Code <noreply@anthropic.com>
import jsonLogic, {
  type AdditionalOperation,
  type RulesLogic,
} from "json-logic-js";
import type { Fact } from "@/lib/schemas";

/**
 * Three-valued (Kleene) evaluation of a JSONLogic condition against the facts
 * we have, for ARCHITECTURE.md section 6 step 5: true → the step applies,
 * false → it does not, unknown → a fact *that matters* is missing, so the step
 * is undecidable rather than silently excluded.
 *
 * json-logic-js has no notion of "unknown": a missing `var` reads as `null`,
 * which is falsy, so `{"==": [{"var": "has_dog"}, true]}` with no answer yet
 * would exclude the step and quietly drop it from the plan. So `and`, `or`,
 * `!`, `!!` and `if` are given Kleene semantics here, and every other operator
 * is handed to json-logic-js once all its operands are known — decidable
 * expressions therefore keep exactly the library's semantics, which is what
 * replay compares against.
 */
export type RuleEvaluation = {
  /** null when the condition is undecidable on the facts we have. */
  result: boolean | null;
  /** Facts the condition actually read, in the order it read them. */
  factsUsed: Fact[];
  /** Fact ids that would decide it; empty unless `result` is null. */
  missing: string[];
};

/** A value the condition produced, or "we cannot know it yet". */
type Resolved = { known: true; value: unknown } | { known: false };

const UNKNOWN: Resolved = { known: false };

type Trace = {
  available: ReadonlyMap<string, Fact>;
  /** Insertion-ordered, so the trace reads in evaluation order. */
  used: Map<string, Fact>;
  unknown: Set<string>;
};

/** Thrown for a condition this engine cannot evaluate three-valued. */
export class RuleEvaluationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RuleEvaluationError";
  }
}

/**
 * Evaluates one `applies_if` against the facts available to it.
 *
 * `available` holds only facts that can decide a rule: the caller drops
 * unconfirmed ones (non-negotiable 3 — an unconfirmed fact is a model
 * proposal, not a fact) and ones whose value is null (the user has no answer).
 */
export function evaluateRule(
  expr: unknown,
  available: ReadonlyMap<string, Fact>,
): RuleEvaluation {
  const trace: Trace = { available, used: new Map(), unknown: new Set() };
  const resolved = resolve(expr, trace);
  const result = resolved.known ? truthy(resolved.value) : null;

  return {
    result,
    factsUsed: [...trace.used.values()],
    // Only an undecidable rule has facts that "would decide" it; for a decided
    // one the unknowns did not matter, so listing them would mislead the card.
    missing: result === null ? [...trace.unknown] : [],
  };
}

function resolve(expr: unknown, trace: Trace): Resolved {
  if (Array.isArray(expr)) {
    const items = expr.map((item) => resolve(item, trace));
    return items.every((item) => item.known)
      ? { known: true, value: items.map((item) => unwrap(item)) }
      : UNKNOWN;
  }

  if (expr === null || typeof expr !== "object") {
    return { known: true, value: expr };
  }

  const entries = Object.entries(expr);
  // Not a single-key operator object: a literal, as json-logic-js treats it.
  if (entries.length !== 1) return { known: true, value: expr };

  const [operator, rawOperands] = entries[0] as [string, unknown];
  const operands = Array.isArray(rawOperands) ? rawOperands : [rawOperands];

  switch (operator) {
    case "var":
      return resolveVar(operands, trace);

    // These read the shape of the data rather than a value, so they cannot be
    // given a three-valued reading: "absent" and "unknown" are the same input
    // here but must give different answers. Pack rules use `var` instead.
    case "missing":
    case "missing_some":
      throw new RuleEvaluationError(
        `"${operator}" is not supported in a pack rule: use "var" so a missing fact makes the step undecidable`,
      );

    case "and":
      return resolveAnd(operator, operands, trace);
    case "or":
      return resolveOr(operator, operands, trace);

    case "if":
    case "?:":
      return resolveIf(operands, trace);

    default:
      return delegate(
        operator,
        operands.map((o) => resolve(o, trace)),
      );
  }
}

function resolveVar(operands: readonly unknown[], trace: Trace): Resolved {
  const [rawName, ...fallback] = operands;
  const name = resolve(rawName, trace);
  if (!name.known) return UNKNOWN;
  if (typeof name.value !== "string" || name.value === "") {
    // `{"var": ""}` means "the whole data object" in json-logic; a pack rule
    // has to name the fact it reads. loadPack rejects this too.
    throw new RuleEvaluationError(
      'a pack rule must name the fact it reads: "var" needs a non-empty fact id',
    );
  }

  const fact = trace.available.get(name.value);
  if (fact !== undefined) {
    trace.used.set(fact.id, fact);
    return { known: true, value: fact.value };
  }

  // `{"var": ["x", <default>]}`: the pack author chose what an unanswered x
  // means, so the rule stays decidable and x is not missing.
  if (fallback.length > 0) return resolve(fallback[0], trace);

  trace.unknown.add(name.value);
  return UNKNOWN;
}

/** false if any operand is false, true if all are true, else unknown. */
function resolveAnd(
  operator: string,
  operands: readonly unknown[],
  trace: Trace,
): Resolved {
  // Kleene cannot short-circuit on unknown — `and(unknown, false)` is false —
  // so every operand is evaluated, which also completes the trace.
  const items = operands.map((operand) => resolve(operand, trace));
  if (items.every((item) => item.known)) return delegate(operator, items);
  return items.some((item) => item.known && !truthy(unwrap(item)))
    ? { known: true, value: false }
    : UNKNOWN;
}

/** true if any operand is true, false if all are false, else unknown. */
function resolveOr(
  operator: string,
  operands: readonly unknown[],
  trace: Trace,
): Resolved {
  const items = operands.map((operand) => resolve(operand, trace));
  if (items.every((item) => item.known)) return delegate(operator, items);
  return items.some((item) => item.known && truthy(unwrap(item)))
    ? { known: true, value: true }
    : UNKNOWN;
}

/**
 * `if` is lazy: once a condition is known, the branch not taken cannot change
 * the answer, so its facts are left out of the trace. An unknown condition
 * makes the whole expression unknown.
 */
function resolveIf(operands: readonly unknown[], trace: Trace): Resolved {
  let at = 0;
  while (at + 1 < operands.length) {
    const condition = resolve(operands[at], trace);
    if (!condition.known) return UNKNOWN;
    if (truthy(unwrap(condition))) return resolve(operands[at + 1], trace);
    at += 2;
  }
  // The trailing else, or null when there is none, as json-logic-js does.
  return at < operands.length
    ? resolve(operands[at], trace)
    : { known: true, value: null };
}

/**
 * Hands a fully known expression to json-logic-js. Every `var` has already
 * been replaced by its value, so the library needs no data.
 */
function delegate(operator: string, operands: readonly Resolved[]): Resolved {
  if (!operands.every((operand) => operand.known)) return UNKNOWN;
  const values = operands.map((operand) => unwrap(operand));
  // The operator is a string only at runtime, so the library's union of
  // literal operator shapes cannot describe it. Every `var` is already
  // resolved, so the data argument is empty.
  const logic = { [operator]: values } as RulesLogic<AdditionalOperation>;
  try {
    return { known: true, value: jsonLogic.apply(logic, {}) };
  } catch (cause) {
    throw new RuleEvaluationError(
      `"${operator}" could not be evaluated: ${cause instanceof Error ? cause.message : "unknown error"}`,
    );
  }
}

function unwrap(resolved: Resolved): unknown {
  return resolved.known ? resolved.value : undefined;
}

/**
 * The library's own truthiness (an empty array is falsy, unlike plain JS), so
 * a decidable rule here can never disagree with json-logic-js.
 */
function truthy(value: unknown): boolean {
  return jsonLogic.truthy(value);
}

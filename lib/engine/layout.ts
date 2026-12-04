// Co-authored-by: Claude Code <noreply@anthropic.com>
import {
  type Evaluation,
  type Fact,
  IsoDateSchema,
  type LayoutInput,
  type Pack,
  type PlanLayout,
  PlanLayoutSchema,
} from "@/lib/schemas";

export type LayoutErrorReason =
  | "duplicate_step"
  | "unknown_phase"
  | "phase_order"
  | "cycle"
  | "missing_decision";

/**
 * The steps cannot be arranged. For a pack this means the pack is invalid
 * (the loader rejects these cases first); for an AI draft, the draft is.
 */
export class LayoutError extends Error {
  constructor(
    readonly reason: LayoutErrorReason,
    message: string,
  ) {
    super(message);
    this.name = "LayoutError";
  }
}

type LayoutStep = LayoutInput["steps"][number];

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Arranges a pack's evaluated steps on the board (ARCHITECTURE.md section 6,
 * step 6): excluded steps go to "Not needed for you" with the answers that
 * excluded them, and the rest go through `layoutSteps`.
 */
export function layout(
  pack: Pack,
  evaluation: Evaluation,
  facts: readonly Fact[],
): PlanLayout {
  const decisions = new Map(evaluation.decisions.map((d) => [d.stepId, d]));
  const questions = new Map(pack.facts.map((f) => [f.id, f.question]));
  const steps: LayoutStep[] = [];
  const notNeeded: PlanLayout["notNeeded"] = [];

  for (const step of pack.steps) {
    const decision = decisions.get(step.id);
    if (decision === undefined) {
      throw new LayoutError(
        "missing_decision",
        `no decision for step "${step.id}"`,
      );
    }
    if (decision.status === "excluded") {
      notNeeded.push({
        stepId: step.id,
        reason: excludedReason(decision.trace.factsUsed, questions),
      });
      continue;
    }
    steps.push({
      id: step.id,
      phase: step.phase,
      after: step.after,
      ...(step.deadline && { deadline: step.deadline }),
      status: decision.status,
    });
  }

  const arranged = layoutSteps(
    { phases: pack.phases, anchor: pack.anchor, steps },
    facts,
  );
  return PlanLayoutSchema.parse({ ...arranged, notNeeded });
}

/**
 * Places steps on the board. Pure and deterministic: the same input and facts
 * always give the same layout, which replay compares exactly.
 *
 * - Steps are sorted topologically along their `after` edges; ties keep the
 *   input order. A cycle throws.
 * - Each step sits in its phase column. `lane` is its depth among same-phase
 *   predecessors; steps at the same depth stack as parallel `row`s.
 * - A deadline becomes an ISO date counted from the confirmed date fact it is
 *   relative to, or null while that fact is unknown.
 *
 * `after` references to steps that are not in the input (excluded ones) are
 * ignored. A predecessor in a later phase throws (the phase rule).
 */
export function layoutSteps(
  input: LayoutInput,
  facts: readonly Fact[],
): PlanLayout {
  const phaseIndex = new Map(input.phases.map((p, i) => [p.id, i]));
  const byId = new Map<string, LayoutStep>();
  for (const step of input.steps) {
    if (byId.has(step.id)) {
      throw new LayoutError(
        "duplicate_step",
        `step "${step.id}" is listed twice`,
      );
    }
    if (!phaseIndex.has(step.phase)) {
      throw new LayoutError(
        "unknown_phase",
        `step "${step.id}" is in unknown phase "${step.phase}"`,
      );
    }
    byId.set(step.id, step);
  }

  // Edges between steps that are on the board, in input order.
  const predecessors = new Map<string, string[]>();
  const edges: PlanLayout["edges"] = [];
  for (const step of input.steps) {
    const preds = step.after.filter((id) => byId.has(id));
    for (const pred of preds) {
      const from = byId.get(pred)!;
      if (phaseIndex.get(from.phase)! > phaseIndex.get(step.phase)!) {
        throw new LayoutError(
          "phase_order",
          `step "${step.id}" comes after "${pred}", which is in a later phase`,
        );
      }
      edges.push({ from: pred, to: step.id });
    }
    predecessors.set(step.id, preds);
  }

  const order = topologicalOrder(input.steps, predecessors);

  // Lane = depth among same-phase predecessors; row = position in that lane.
  const lanes = new Map<string, number>();
  const rowsUsed = new Map<string, number>();
  const placed = new Map<string, { lane: number; row: number }>();
  for (const step of order) {
    const lane = Math.max(
      0,
      ...predecessors
        .get(step.id)!
        .filter((id) => byId.get(id)!.phase === step.phase)
        .map((id) => lanes.get(id)! + 1),
    );
    lanes.set(step.id, lane);
    const key = `${step.phase}\u0000${lane}`;
    const row = rowsUsed.get(key) ?? 0;
    rowsUsed.set(key, row + 1);
    placed.set(step.id, { lane, row });
  }

  // Board order: phase by phase, topological order within a phase.
  const sorted = [...order].sort(
    (a, b) => phaseIndex.get(a.phase)! - phaseIndex.get(b.phase)!,
  );
  const dates = confirmedDates(facts);

  return PlanLayoutSchema.parse({
    phases: input.phases.map((phase) => ({
      ...phase,
      stepIds: sorted.filter((s) => s.phase === phase.id).map((s) => s.id),
    })),
    nodes: sorted.map((step) => {
      const { lane, row } = placed.get(step.id)!;
      if (!step.deadline) {
        return { stepId: step.id, phase: step.phase, lane, row, due: null };
      }
      const { relative_to, days } = step.deadline;
      const from = dates.get(relative_to);
      return {
        stepId: step.id,
        phase: step.phase,
        lane,
        row,
        due: from === undefined ? null : addDays(from, days),
        dueRule: dueRule(relative_to, days),
      };
    }),
    edges,
    notNeeded: [],
  } satisfies PlanLayout);
}

/** Kahn's algorithm; among ready steps the earliest in the input goes first. */
function topologicalOrder(
  steps: readonly LayoutStep[],
  predecessors: ReadonlyMap<string, readonly string[]>,
): LayoutStep[] {
  const done = new Set<string>();
  const order: LayoutStep[] = [];
  while (order.length < steps.length) {
    const next = steps.find(
      (s) =>
        !done.has(s.id) && predecessors.get(s.id)!.every((p) => done.has(p)),
    );
    if (next === undefined) {
      const stuck = steps.filter((s) => !done.has(s.id)).map((s) => s.id);
      throw new LayoutError(
        "cycle",
        `steps depend on each other in a cycle: ${stuck.join(", ")}`,
      );
    }
    done.add(next.id);
    order.push(next);
  }
  return order;
}

/** Confirmed facts holding an ISO date, by id. Unconfirmed facts never date a step. */
function confirmedDates(facts: readonly Fact[]): Map<string, string> {
  const dates = new Map<string, string>();
  for (const fact of facts) {
    if (fact.confirmed && IsoDateSchema.safeParse(fact.value).success) {
      dates.set(fact.id, fact.value as string);
    } else {
      dates.delete(fact.id);
    }
  }
  return dates;
}

/** Calendar arithmetic in UTC, so the result never depends on the time zone. */
function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

function dueRule(relativeTo: string, days: number): string {
  const n = Math.abs(days);
  return `${relativeTo} ${days < 0 ? "−" : "+"} ${n} ${n === 1 ? "day" : "days"}`;
}

/** "You answered No to “…”", built from the facts that decided the rule. */
function excludedReason(
  factsUsed: readonly Fact[],
  questions: ReadonlyMap<string, string>,
): string {
  if (factsUsed.length === 0) return "Its rule does not apply to you.";
  return factsUsed
    .map((f) => {
      const question = questions.get(f.id) ?? f.id;
      return `You answered ${answer(f.value)} to “${question}”`;
    })
    .join("; ")
    .concat(".");
}

function answer(value: Fact["value"]): string {
  if (value === true) return "Yes";
  if (value === false) return "No";
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
}

// Co-authored-by: Claude Code <noreply@anthropic.com>
// Turns a plan (layout + card text) and the pack's step details into the rows
// of the vertical timeline (Figma v2, 03 Your plan). Pure: today's date and
// the user's progress come in as arguments, so the board renders the same
// for the same input.
import type { CardText, PlanLayout, Step, StepProgress } from "@/lib/schemas";

/** What the board shows of a pack step; the rule and dependencies stay in the engine. */
export type StepDetail = Omit<Step, "applies_if" | "after">;

export type CardStatus = "done" | "next" | "todo";

export type TimelineStep = {
  kind: "step";
  stepId: string;
  /** 1-based position on the rail. */
  number: number;
  /** Index of the step's phase, for its accent colour. */
  phaseIndex: number;
  status: CardStatus;
  /** Due date (ISO) from the layout, or null. */
  due: string | null;
  /** Days from today to the due date; negative when it has passed. */
  daysLeft: number | null;
  overdue: boolean;
  title: string;
  /** Apertus summary, or null while the card is still being explained. */
  summary: string | null;
  fee: StepDetail["fee"] | null;
};

export type TimelinePhase = {
  kind: "phase";
  id: string;
  label: string;
  phaseIndex: number;
  /** Earliest and latest due date in the phase, or null if none is dated. */
  range: { from: string; to: string } | null;
};

export type TimelineMovingDay = { kind: "moving_day"; date: string };

export type TimelineItem = TimelinePhase | TimelineStep | TimelineMovingDay;

export type PlanView = {
  items: TimelineItem[];
  total: number;
  done: number;
  notNeeded: { stepId: string; title: string; reason: string }[];
};

export type PlanViewInput = {
  layout: PlanLayout;
  cards: Readonly<Record<string, CardText>>;
  steps: Readonly<Record<string, StepDetail>>;
  progress: Readonly<Record<string, StepProgress>>;
  /** The anchor fact's date (move_date), or null when unknown. */
  anchorDate: string | null;
  /** Today as an ISO date (YYYY-MM-DD), in the user's time zone. */
  today: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from `from` to `to`, both ISO dates. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

export function buildPlanView(input: PlanViewInput): PlanView {
  const { layout, cards, steps, progress, anchorDate, today } = input;
  const nodes = new Map(layout.nodes.map((n) => [n.stepId, n]));
  const title = (id: string) => steps[id]?.title ?? id;

  // Steps in PlanLayout order, never re-sorted (phase by phase).
  const ordered = layout.phases.flatMap((phase, phaseIndex) =>
    phase.stepIds.map((stepId) => ({ stepId, phaseIndex, phase })),
  );
  const nextId = ordered.find((s) => progress[s.stepId] !== "done")?.stepId;

  let number = 0;
  const items: TimelineItem[] = [];
  let movingDayPlaced = anchorDate === null;

  layout.phases.forEach((phase, phaseIndex) => {
    const dues = phase.stepIds
      .map((id) => nodes.get(id)?.due ?? null)
      .filter((d): d is string => d !== null)
      .sort();
    const from = dues[0];
    const to = dues.at(-1);

    // Moving day goes before the first phase whose steps are all dated on or
    // after it; phases without dates cannot be placed and are skipped.
    if (!movingDayPlaced && anchorDate && from && from >= anchorDate) {
      items.push({ kind: "moving_day", date: anchorDate });
      movingDayPlaced = true;
    }

    items.push({
      kind: "phase",
      id: phase.id,
      label: phase.label,
      phaseIndex,
      range: from && to ? { from, to } : null,
    });

    for (const stepId of phase.stepIds) {
      number += 1;
      const due = nodes.get(stepId)?.due ?? null;
      const done = progress[stepId] === "done";
      const daysLeft = due === null ? null : daysBetween(today, due);
      items.push({
        kind: "step",
        stepId,
        number,
        phaseIndex,
        status: done ? "done" : stepId === nextId ? "next" : "todo",
        due,
        daysLeft,
        overdue: !done && daysLeft !== null && daysLeft < 0,
        title: title(stepId),
        summary: cards[stepId]?.summary ?? null,
        fee: steps[stepId]?.fee ?? null,
      });
    }
  });

  if (!movingDayPlaced && anchorDate) {
    items.push({ kind: "moving_day", date: anchorDate });
  }

  return {
    items,
    total: ordered.length,
    done: ordered.filter((s) => progress[s.stepId] === "done").length,
    notNeeded: layout.notNeeded.map((n) => ({
      stepId: n.stepId,
      title: title(n.stepId),
      reason: n.reason,
    })),
  };
}

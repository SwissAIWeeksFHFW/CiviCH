// Co-authored-by: Claude Code <noreply@anthropic.com>
// The board for the user's own facts, built by the /api/plan stream (#69).
// Outline cards appear on layout_ready, card text as card_explained arrives
// (#73), then each commune's generated steps (#186). A procedure without a
// pack gets its AI-drafted plan instead (#78). Progress is announced
// in a polite live region; a failed stream keeps what was already shown and
// offers a retry.
"use client";

import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n/messages";
import { communesOfMove } from "@/lib/plan/commune-steps";
import type { PlanRequest } from "@/lib/schemas";
import { CommuneSections } from "./commune-section";
import { DraftedPlan } from "./drafted-plan";
import { PlanBoard } from "./plan-board";
import { localToday } from "./plan-format";
import { streamStatus } from "./plan-stream";
import { PlanTimeline } from "./plan-timeline";
import { usePlanStream } from "./use-plan-stream";

const t = messages.plan.stream;

export function LivePlanBoard({
  request,
  to,
  anchorDate,
}: {
  request: PlanRequest;
  /** Destination commune for the title and moving day; "" if unknown. */
  to: string;
  /** The anchor fact's date (move_date), or null. */
  anchorDate: string | null;
}) {
  const { state, retry } = usePlanStream(request);
  // Fees, offices, how-to and sources come with layout_ready (#141); until
  // then, and for steps without details, cards show the stream's title only.
  const details = state.details;
  const communes = communesOfMove(request.facts);

  return (
    <div className="flex flex-col gap-4">
      <p
        role="status"
        aria-live="polite"
        className="text-sm text-muted-foreground empty:hidden"
      >
        {streamStatus(state)}
      </p>
      {state.status === "failed" && state.failure !== "unknown_pack" ? (
        <div>
          <Button variant="outline" onClick={retry}>
            {t.retry}
          </Button>
        </div>
      ) : null}
      {state.layout && state.draft ? (
        <DraftedPlan draft={state.draft} layout={state.layout} />
      ) : state.layout ? (
        <>
          <PlanBoard
            layout={state.layout}
            cards={state.cards}
            steps={details?.steps ?? {}}
            titles={state.titles}
            progress={{}}
            evaluation={state.evaluation}
            offices={details?.offices ?? {}}
            sources={details?.sources ?? []}
            anchorDate={anchorDate}
            today={localToday()}
            to={to}
          />
          <CommuneSections
            expected={communes}
            communes={state.communes}
            pending={state.status === "outline"}
          />
        </>
      ) : state.status === "loading" ? (
        <PlanTimeline items={[]} to={to} building />
      ) : null}
    </div>
  );
}

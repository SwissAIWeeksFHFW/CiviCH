// Co-authored-by: Claude Code <noreply@anthropic.com>
// The board for the user's own facts, built by the /api/plan stream (#69).
// Outline cards appear on layout_ready, card text as card_explained arrives
// (#73). Progress is announced in a polite live region; a failed stream
// keeps what was already shown and offers a retry.
"use client";

import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n/messages";
import type { PlanRequest } from "@/lib/schemas";
import {
  giuliaOffices,
  giuliaPlan,
  giuliaSources,
  giuliaSteps,
} from "./giulia-demo";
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
  // Fees, offices, how-to and sources are not in the stream yet (#141): for vd-moving
  // they come from fixtures/giulia-steps.json, which fixtures.test.ts keeps
  // equal to the pack. Other steps show the stream's title only.
  const forPack = request.packId === giuliaPlan.pack?.id;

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
      {state.layout ? (
        <PlanBoard
          layout={state.layout}
          cards={state.cards}
          steps={forPack ? giuliaSteps : {}}
          titles={state.titles}
          progress={{}}
          evaluation={state.evaluation}
          offices={forPack ? giuliaOffices : {}}
          sources={forPack ? giuliaSources : []}
          anchorDate={anchorDate}
          today={localToday()}
          to={to}
        />
      ) : state.status === "loading" ? (
        <PlanTimeline items={[]} to={to} building />
      ) : null}
    </div>
  );
}

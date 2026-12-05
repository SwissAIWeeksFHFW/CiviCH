// Co-authored-by: Claude Code <noreply@anthropic.com>
// The plan side (Figma v2, 03 Your plan): header + timeline, presentational.
// Callers pass the plan, the pack's step details and the user's progress;
// stream and profile wiring come with #69 and #40.
import { format } from "@/lib/i18n/format";
import { messages } from "@/lib/i18n/messages";
import { PlanTimeline } from "./plan-timeline";
import { buildPlanView, type PlanViewInput } from "./plan-view";
import { StepsHeader } from "./steps-header";

export type PlanBoardProps = PlanViewInput & {
  /** Destination commune for the title and moving day; "" if unknown. */
  to: string;
  building?: boolean;
};

export function PlanBoard({ to, building = false, ...input }: PlanBoardProps) {
  const view = buildPlanView(input);
  return (
    <div className="flex flex-col">
      <StepsHeader
        title={
          to ? format(messages.plan.title, { to }) : messages.plan.titleFallback
        }
        done={view.done}
        total={view.total}
        notNeeded={view.notNeeded}
      />
      <PlanTimeline
        items={view.items}
        sources={view.sources}
        to={to}
        building={building}
      />
    </div>
  );
}

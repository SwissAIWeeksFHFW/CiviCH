// Co-authored-by: Claude Code <noreply@anthropic.com>
// The vertical timeline (Figma v2 38:236): phase headers, numbered rail,
// moving day and, while the plan is building, a dashed placeholder. A
// semantic ordered list in PlanLayout order; no React Flow.
import check from "@/public/icons/check.svg";
import truck from "@/public/icons/truck.svg";
import { format } from "@/lib/i18n/format";
import { messages } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils";
import { MaskIcon } from "./mask-icon";
import { formatLongDay, formatRange } from "./plan-format";
import { phaseAccent } from "./plan-style";
import type {
  TimelineItem,
  TimelineMovingDay,
  TimelinePhase,
  TimelineStep,
} from "./plan-view";
import { StepCard } from "./step-card";

const t = messages.plan;

/** Left column: a marker with the rail line continuing below it. */
function Rail({
  children,
  lead = false,
  line = true,
}: {
  children: React.ReactNode;
  lead?: boolean;
  line?: boolean;
}) {
  return (
    <div className="flex w-8 shrink-0 flex-col items-center self-stretch">
      {lead ? <div className="h-2 w-0.5 bg-border" /> : null}
      {children}
      {line ? <div className="w-0.5 flex-1 bg-border" /> : null}
    </div>
  );
}

function PhaseRow({ phase }: { phase: TimelinePhase }) {
  const accent = phaseAccent(phase.phaseIndex);
  return (
    <li className="flex gap-4">
      <Rail lead>
        <span className={cn("size-3 shrink-0 rounded-full", accent.dot)} />
      </Rail>
      <div className="flex items-center gap-2.5 pt-1 pb-3.5 leading-[1.4]">
        <h3
          className={cn(
            "text-[13px] font-bold tracking-[0.06em] uppercase",
            accent.label,
          )}
        >
          {t.phases[phase.id] ?? phase.label}
        </h3>
        {phase.range ? (
          <span className="text-sm font-medium text-subtle-foreground">
            {formatRange(phase.range)}
          </span>
        ) : null}
      </div>
    </li>
  );
}

function StepNumber({ step }: { step: TimelineStep }) {
  const n = String(step.number);
  if (step.status === "done") {
    return (
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-success text-white">
        <MaskIcon src={check} className="size-4" />
        <span className="sr-only">{format(t.stepDone, { n })}</span>
      </span>
    );
  }
  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-full text-sm leading-[1.4]",
        step.status === "next"
          ? "bg-primary font-bold text-primary-foreground"
          : "border-[1.5px] border-rail bg-card font-semibold text-foreground",
      )}
    >
      <span aria-hidden="true">{n}</span>
      <span className="sr-only">{format(t.stepNumber, { n })}</span>
    </span>
  );
}

function StepRow({ step }: { step: TimelineStep }) {
  return (
    <li className="flex gap-4">
      <Rail>
        <StepNumber step={step} />
      </Rail>
      <div className="min-w-0 flex-1 pb-4">
        <StepCard step={step} />
      </div>
    </li>
  );
}

function MovingDayRow({ day, to }: { day: TimelineMovingDay; to: string }) {
  const date = formatLongDay(day.date);
  return (
    <li className="flex gap-4">
      <Rail>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand text-white">
          <MaskIcon src={truck} className="size-4" />
        </span>
      </Rail>
      <div className="min-w-0 flex-1 pb-6">
        <div className="flex flex-col gap-0.5 rounded-panel bg-brand px-5 py-4 leading-[1.4] text-white">
          <h3 className="text-xl font-bold">{t.movingDay}</h3>
          <p className="text-label font-medium">
            {to
              ? format(t.movingDayDetail, { date, to })
              : format(t.movingDayDetailFallback, { date })}
          </p>
        </div>
      </div>
    </li>
  );
}

function BuildingRow() {
  return (
    <li className="flex gap-4">
      <Rail line={false}>
        <span className="mt-[22px] size-2.5 shrink-0 rounded-full bg-rail" />
      </Rail>
      <p className="min-w-0 flex-1 rounded-panel border-[1.5px] border-dashed border-rail px-5 py-[18px] text-label leading-[1.4] text-muted-foreground">
        {t.building}
      </p>
    </li>
  );
}

export function PlanTimeline({
  items,
  to,
  building = false,
}: {
  items: readonly TimelineItem[];
  /** Destination for the moving-day banner, e.g. "Lausanne". */
  to: string;
  /** Show the "more steps are on their way" placeholder. */
  building?: boolean;
}) {
  return (
    <ol aria-label={t.stepsLabel} className="flex flex-col">
      {items.map((item) =>
        item.kind === "phase" ? (
          <PhaseRow key={`phase-${item.id}`} phase={item} />
        ) : item.kind === "step" ? (
          <StepRow key={item.stepId} step={item} />
        ) : (
          <MovingDayRow key="moving-day" day={item} to={to} />
        ),
      )}
      {building ? <BuildingRow /> : null}
    </ol>
  );
}

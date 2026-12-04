// Co-authored-by: Claude Code <noreply@anthropic.com>
// Step card v2 (Figma 35:192): To do, Next up and Done, plus Unverified
// (non-negotiable 8). Done, Overdue and Unverified are said in text, never by
// colour alone. Expanding the card comes with the
// expanded card (#112, part 2).
import calendar from "@/public/icons/calendar.svg";
import check from "@/public/icons/check.svg";
import { format } from "@/lib/i18n/format";
import { messages } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils";
import { MaskIcon } from "./mask-icon";
import { formatDay, formatFee, formatWhen } from "./plan-format";
import { phaseAccent, stepIcon } from "./plan-style";
import type { TimelineStep } from "./plan-view";

const t = messages.plan;

function Pill({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-pill px-2.5 py-[5px] text-[13px] leading-[1.35] font-medium text-foreground">
      {children}
    </span>
  );
}

function StatusBadge({ step }: { step: TimelineStep }) {
  if (step.unverified && step.status !== "done") {
    return (
      <span className="inline-flex rounded-full bg-warning-soft px-2.5 py-[5px] text-[13px] leading-[1.35] font-medium text-warning">
        {step.office
          ? format(t.unverified, { office: step.office })
          : t.unverifiedFallback}
      </span>
    );
  }
  if (step.status === "done") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-[5px] text-[13px] leading-[1.35] font-medium text-success">
        <MaskIcon src={check} className="size-3.5" />
        {t.done}
      </span>
    );
  }
  if (step.overdue && step.due) {
    return (
      <span className="inline-flex rounded-full bg-destructive px-2.5 py-[5px] text-[13px] leading-[1.35] font-medium text-white">
        {format(t.overdue, { date: formatDay(step.due) })}
      </span>
    );
  }
  if (step.status === "next") {
    return (
      <span className="inline-flex rounded-full bg-primary px-2.5 py-[5px] text-[13px] leading-[1.35] font-medium text-primary-foreground">
        {step.daysLeft === null
          ? t.nextUp
          : format(t.nextUpIn, { when: formatWhen(step.daysLeft) })}
      </span>
    );
  }
  return null;
}

export function StepCard({ step }: { step: TimelineStep }) {
  const done = step.status === "done";
  const accent = phaseAccent(step.phaseIndex);
  return (
    <div
      className={cn(
        "flex w-full items-start gap-4 rounded-panel p-5",
        done
          ? "border border-border bg-card-done"
          : step.status === "next"
            ? "border-2 border-foreground bg-card shadow-card"
            : "border border-border bg-card shadow-card",
      )}
    >
      <div
        className={cn(
          "flex size-[52px] shrink-0 items-center justify-center rounded-tile",
          accent.tile,
          done && "opacity-55",
        )}
      >
        <MaskIcon src={stepIcon(step.stepId)} className="size-[26px]" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
        <StatusBadge step={step} />
        <h4
          className={cn(
            "text-lg leading-[1.35] font-semibold",
            done ? "text-subtle-foreground" : "text-foreground",
          )}
        >
          {step.title}
        </h4>
        {step.summary ? (
          <p className="text-label leading-[1.35] text-muted-foreground">
            {step.summary}
          </p>
        ) : null}
        {step.due || step.fee ? (
          <div className="flex flex-wrap gap-2 pt-1">
            {step.due ? (
              <Pill>
                <MaskIcon src={calendar} className="size-3.5" />
                {format(t.due, { date: formatDay(step.due) })}
              </Pill>
            ) : null}
            {step.fee ? <Pill>{formatFee(step.fee)}</Pill> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

// Co-authored-by: Claude Code <noreply@anthropic.com>
// Step card v2 (Figma 35:192): To do, Next up and Done, plus Unverified
// (non-negotiable 8). Done, Overdue and Unverified are said in text, never by
// colour alone. The title is a disclosure button (heading > button): Enter or
// Space opens the expanded card (Figma 38:863), Esc closes it, and focus
// stays on the title. Everything in it comes from the pack or the checked
// card text; Mark as done (#40) and Ask a question (#89) come later.
"use client";

import { useId, useRef, useState } from "react";
import calendar from "@/public/icons/calendar.svg";
import check from "@/public/icons/check.svg";
import chevUp from "@/public/icons/chevup.svg";
import file from "@/public/icons/file.svg";
import link from "@/public/icons/link.svg";
import { format } from "@/lib/i18n/format";
import { messages } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils";
import { MaskIcon } from "./mask-icon";
import { formatDay, formatFee, formatWhen } from "./plan-format";
import { phaseAccent, stepIcon } from "./plan-style";
import type { TimelineSource, TimelineStep } from "./plan-view";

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
  const [expanded, setExpanded] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const done = step.status === "done";
  const accent = phaseAccent(step.phaseIndex);
  return (
    <div
      onKeyDown={(e) => {
        if (e.key === "Escape" && expanded) {
          e.stopPropagation();
          setExpanded(false);
          toggle.current?.focus();
        }
      }}
      className={cn(
        "flex w-full flex-col rounded-panel",
        expanded ? "gap-[22px] p-6" : "p-5",
        done
          ? "border border-border bg-card-done"
          : step.status === "next" || expanded
            ? "border-2 border-foreground bg-card shadow-card"
            : "border border-border bg-card shadow-card",
      )}
    >
      {/* The title's button covers this whole row, so the row is the target. */}
      <div className="relative flex items-start gap-4">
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
              "leading-[1.35]",
              expanded ? "text-[22px] font-bold" : "text-lg font-semibold",
              done ? "text-subtle-foreground" : "text-foreground",
            )}
          >
            <button
              ref={toggle}
              type="button"
              aria-expanded={expanded}
              aria-controls={panelId}
              onClick={() => setExpanded((open) => !open)}
              className="text-left outline-none after:absolute after:-inset-2 after:rounded-panel focus-visible:after:outline-2 focus-visible:after:outline-ring"
            >
              {step.title}
            </button>
          </h4>
          {step.summary ? (
            <p className="text-label leading-[1.35] text-muted-foreground">
              {step.summary}
            </p>
          ) : null}
          {step.due || step.fee || (expanded && step.how) ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {step.due ? (
                <Pill>
                  <MaskIcon src={calendar} className="size-3.5" />
                  {format(t.due, { date: formatDay(step.due) })}
                </Pill>
              ) : null}
              {step.fee ? <Pill>{formatFee(step.fee)}</Pill> : null}
              {expanded && step.how ? <Pill>{t.how[step.how]}</Pill> : null}
            </div>
          ) : null}
        </div>
        <MaskIcon
          src={chevUp}
          className={cn(
            "size-[22px] shrink-0 text-subtle-foreground transition-transform motion-reduce:transition-none",
            !expanded && "rotate-180",
          )}
        />
      </div>
      <div id={panelId} hidden={!expanded} className="flex flex-col gap-[22px]">
        {expanded ? <StepDetails step={step} /> : null}
      </div>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h5 className="text-xs leading-[1.4] font-bold tracking-[0.06em] text-subtle-foreground uppercase">
      {children}
    </h5>
  );
}

function StepDetails({ step }: { step: TimelineStep }) {
  const accent = phaseAccent(step.phaseIndex);
  return (
    <>
      <div className="h-px bg-border" />
      {step.subtasks.length > 0 ? (
        <section className="flex flex-col gap-2.5">
          <SectionTitle>{t.whatToDo}</SectionTitle>
          <ol className="flex flex-col gap-2.5">
            {step.subtasks.map((task, i) => (
              <li key={task} className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-[26px] shrink-0 items-center justify-center rounded-full text-[13px] leading-[1.4] font-bold",
                    accent.number,
                  )}
                >
                  {i + 1}
                </span>
                <p className="min-w-0 flex-1 pt-px text-base leading-[1.4]">
                  {task}
                </p>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      {step.documents.length > 0 ? (
        <section className="flex flex-col gap-2.5">
          <SectionTitle>{t.haveReady}</SectionTitle>
          <ul className="flex flex-wrap gap-2.5">
            {step.documents.map((doc) => (
              <li
                key={doc}
                className="flex items-start gap-2 rounded-xl bg-secondary px-3.5 py-2.5 text-label leading-[1.4] font-medium"
              >
                <MaskIcon src={file} className="mt-0.5 size-4 shrink-0" />
                {doc}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {step.why ? (
        <section className="flex flex-col gap-2.5">
          <SectionTitle>{t.whyTitle}</SectionTitle>
          <p className="text-base leading-[1.4]">{step.why}</p>
          {step.source ? (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-[1.4] text-muted-foreground">
              {step.checked ? (
                <>
                  <MaskIcon src={check} className="size-4 text-success" />
                  <span>{t.checked} ·</span>
                </>
              ) : (
                <span>{t.officialPage} ·</span>
              )}
              <SourceLink source={step.source} />
            </p>
          ) : null}
        </section>
      ) : null}
    </>
  );
}

/** An official page, opened in a new tab; the label says where it goes. */
export function SourceLink({
  source,
  label = source.title,
}: {
  source: TimelineSource;
  label?: string;
}) {
  return (
    <a
      href={source.url}
      target="_blank"
      rel="noopener noreferrer"
      className="rounded-sm font-semibold text-link underline decoration-1 underline-offset-2 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {label}
      {/* Inline, so the icon follows the last word when the label wraps. */}
      <MaskIcon src={link} className="ml-1.5 size-3.5 align-[-2px]" />
      <span className="sr-only"> {t.newTab}</span>
    </a>
  );
}

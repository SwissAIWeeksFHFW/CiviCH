// Co-authored-by: Claude Code <noreply@anthropic.com>
// Steps Apertus generated from a commune's own official pages (#186), under
// the rule-checked timeline: one section for the commune left, one for the
// commune moved to. Labelled as generated, every quote shown with the page
// it was checked against. A commune whose site couldn't be read says so and
// names who to ask (non-negotiable 8). Links point to the pages our fetcher
// read, never to a URL the model wrote.
"use client";

import { useId, useRef, useState } from "react";
import building from "@/public/icons/building.svg";
import calendar from "@/public/icons/calendar.svg";
import check from "@/public/icons/check.svg";
import chevUp from "@/public/icons/chevup.svg";
import file from "@/public/icons/file.svg";
import { format } from "@/lib/i18n/format";
import { messages } from "@/lib/i18n/messages";
import type { CommunePage, CommuneStep, CommuneSteps } from "@/lib/schemas";
import { cn } from "@/lib/utils";
import { MaskIcon } from "./mask-icon";
import { phaseAccent } from "./plan-style";
import { SourceLink } from "./step-card";
import type { TimelineSource } from "./plan-view";

const t = messages.plan;
const c = messages.plan.commune;

export type ExpectedCommune = { commune: string; role: "from" | "to" };

function toSource(page: CommunePage): TimelineSource {
  return { title: page.title, url: page.url, host: new URL(page.url).host };
}

function Pill({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-pill px-2.5 py-[5px] text-[13px] leading-[1.35] font-medium text-foreground">
      {children}
    </span>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h5 className="text-xs leading-[1.4] font-bold tracking-[0.06em] text-subtle-foreground uppercase">
      {children}
    </h5>
  );
}

function CommuneStepCard({
  step,
  pages,
}: {
  step: CommuneStep;
  pages: ReadonlyMap<string, CommunePage>;
}) {
  const [expanded, setExpanded] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const accent = phaseAccent(step.role === "from" ? 0 : 1);
  const page = pages.get(step.evidence[0]?.source_id ?? "");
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
        "flex w-full flex-col rounded-panel bg-card shadow-card",
        expanded
          ? "gap-[22px] border-2 border-foreground p-6"
          : "border border-border p-5",
      )}
    >
      <div className="relative flex items-start gap-4">
        <div
          className={cn(
            "flex size-[52px] shrink-0 items-center justify-center rounded-tile",
            accent.tile,
          )}
        >
          <MaskIcon src={building} className="size-[26px]" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
          <h4
            className={cn(
              "leading-[1.35] text-foreground",
              expanded ? "text-[22px] font-bold" : "text-lg font-semibold",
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
          <p className="text-label leading-[1.35] text-muted-foreground">
            {step.summary}
          </p>
          {step.deadline || step.fee || step.how ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {step.deadline ? (
                <Pill>
                  <MaskIcon src={calendar} className="size-3.5" />
                  {step.deadline.text}
                </Pill>
              ) : null}
              {step.fee ? <Pill>{step.fee.text}</Pill> : null}
              {step.how ? <Pill>{t.how[step.how]}</Pill> : null}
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
        {expanded ? (
          <>
            <div className="h-px bg-border" />
            {step.documents.length > 0 ? (
              <section className="flex flex-col gap-2.5">
                <SectionTitle>{t.haveReady}</SectionTitle>
                <ul className="flex flex-wrap gap-2.5">
                  {step.documents.map((doc) => (
                    <li
                      key={doc.text}
                      className="flex items-start gap-2 rounded-xl bg-secondary px-3.5 py-2.5 text-label leading-[1.4] font-medium"
                    >
                      <MaskIcon src={file} className="mt-0.5 size-4 shrink-0" />
                      {doc.text}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            <section className="flex flex-col gap-2.5">
              <SectionTitle>{c.onPage}</SectionTitle>
              {step.evidence.map((claim) => (
                // Quotes stay in the page's language (AGENTS.md i18n).
                <blockquote
                  key={`${claim.source_id}:${claim.quote}`}
                  lang="fr"
                  className="border-l-2 border-rail pl-3 text-base leading-[1.4]"
                >
                  «&nbsp;{claim.quote}&nbsp;»
                </blockquote>
              ))}
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-[1.4] text-muted-foreground">
                <MaskIcon src={check} className="size-4 text-success" />
                <span>{page ? `${c.quoteChecked} ·` : c.quoteChecked}</span>
                {page ? <SourceLink source={toSource(page)} /> : null}
              </p>
              {step.droppedClaims > 0 ? (
                <p className="text-sm leading-[1.4] text-muted-foreground">
                  {step.droppedClaims === 1
                    ? c.droppedOne
                    : format(c.dropped, { n: String(step.droppedClaims) })}
                </p>
              ) : null}
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}

function CommuneSection({
  expected,
  data,
}: {
  expected: ExpectedCommune;
  /** undefined while the commune's pages are being read. */
  data: CommuneSteps | undefined;
}) {
  const titleId = useId();
  const commune = data?.commune ?? expected.commune;
  const vars = { commune };
  const pages = new Map((data?.pages ?? []).map((p) => [p.id, p]));
  return (
    <section
      aria-labelledby={titleId}
      aria-busy={data === undefined}
      className="flex flex-col gap-3.5"
    >
      <div className="flex flex-col gap-1 leading-[1.4]">
        <h3 id={titleId} className="text-lg font-semibold">
          {format(expected.role === "from" ? c.fromTitle : c.toTitle, vars)}
        </h3>
        {data?.status === "ok" ? (
          <p className="text-sm font-medium text-muted-foreground">
            {format(c.tier, vars)}
          </p>
        ) : null}
      </div>
      {data === undefined ? (
        <p className="rounded-panel border-[1.5px] border-dashed border-rail px-5 py-[18px] text-label leading-[1.4] text-muted-foreground">
          {format(c.reading, vars)}
        </p>
      ) : data.status !== "ok" ? (
        <p className="rounded-panel bg-warning-soft px-5 py-4 text-label leading-[1.4] font-medium text-warning">
          {format(data.status === "failed" ? c.failed : c.unreadable, vars)}
        </p>
      ) : data.steps.length === 0 ? (
        <p className="text-label leading-[1.4] text-muted-foreground">
          {format(c.nothingMore, vars)}
        </p>
      ) : (
        <ol
          aria-label={format(c.stepsLabel, vars)}
          className="flex flex-col gap-4"
        >
          {data.steps.map((step) => (
            <li key={step.id}>
              <CommuneStepCard step={step} pages={pages} />
            </li>
          ))}
        </ol>
      )}
      {data?.status === "ok" && data.pages.length > 0 ? (
        <details className="text-sm leading-[1.4] text-muted-foreground">
          <summary className="cursor-pointer rounded-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            {c.readPages} ({data.pages.length})
          </summary>
          <ul className="mt-2 flex flex-col gap-1.5 pl-4">
            {data.pages.map((p) => (
              <li key={p.id}>
                <SourceLink source={toSource(p)} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

/**
 * One section per commune of the move. A commune with no event yet shows
 * "Reading…" while the stream runs (`pending`), and nothing once it ended.
 */
export function CommuneSections({
  expected,
  communes,
  pending,
}: {
  expected: readonly ExpectedCommune[];
  communes: Readonly<Partial<Record<"from" | "to", CommuneSteps>>>;
  pending: boolean;
}) {
  const shown = expected.filter((e) => pending || communes[e.role]);
  if (shown.length === 0) return null;
  return (
    <div className="flex flex-col gap-8 pt-4">
      {shown.map((e) => (
        <CommuneSection key={e.role} expected={e} data={communes[e.role]} />
      ))}
    </div>
  );
}

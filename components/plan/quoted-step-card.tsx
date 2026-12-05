// Co-authored-by: Claude Code <noreply@anthropic.com>
// A step Apertus wrote from official pages, every claim with the quote code
// checked against its page: commune steps (#186) and AI-drafted steps (#78).
// The title is a disclosure button (heading > button): Enter or Space opens
// the details, Esc closes them, and focus stays on the title. Every step
// names the pages it was written from ("Source: …"). A step whose quotes
// didn't match word for word still names them, and says so; only a step no
// page backs says "⚠ Unverified · ask {office}" (non-negotiable 8).
// Links point to the pages our fetcher read, never to a URL the model wrote.
"use client";

import { useId, useRef, useState } from "react";
import building from "@/public/icons/building.svg";
import calendar from "@/public/icons/calendar.svg";
import check from "@/public/icons/check.svg";
import chevUp from "@/public/icons/chevup.svg";
import file from "@/public/icons/file.svg";
import { format } from "@/lib/i18n/format";
import { messages } from "@/lib/i18n/messages";
import type { DraftedStep } from "@/lib/schemas";
import { cn } from "@/lib/utils";
import { MaskIcon } from "./mask-icon";
import { phaseAccent } from "./plan-style";
import type { TimelineSource } from "./plan-view";
import { SourceLink } from "./step-card";

const t = messages.plan;
const c = messages.plan.commune;

/** What both commune steps and drafted steps carry. */
export type QuotedStep = Pick<
  DraftedStep,
  | "title"
  | "summary"
  | "office"
  | "how"
  | "deadline"
  | "fee"
  | "documents"
  | "evidence"
  | "droppedClaims"
> & {
  /** Pages the step was written from (AI-drafted); else its evidence pages. */
  sources?: readonly string[];
};

/** A page a quote was checked against. */
export type QuotedPage = { title: string; url: string };

export function toSource(page: QuotedPage): TimelineSource {
  return { title: page.title, url: page.url, host: new URL(page.url).host };
}

/** The pages a step was written from, verified pages first, no repeats. */
function stepPages(
  step: QuotedStep,
  pages: ReadonlyMap<string, QuotedPage>,
): QuotedPage[] {
  const ids = [
    ...new Set([
      ...step.evidence.map((c) => c.source_id),
      ...(step.sources ?? []),
    ]),
  ];
  return ids.flatMap((id) => pages.get(id) ?? []);
}

function SourceLine({ sources }: { sources: readonly QuotedPage[] }) {
  return (
    <p className="text-sm leading-[1.4] text-muted-foreground">
      {sources.length === 1 ? t.drafted.source : t.drafted.sources}{" "}
      {sources.map((p, i) => (
        <span key={p.url}>
          {i > 0 ? " · " : null}
          <SourceLink source={toSource(p)} label={toSource(p).host} />
        </span>
      ))}
    </p>
  );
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

export function QuotedStepCard({
  step,
  pages,
  accentIndex,
  confirmWith = false,
}: {
  step: QuotedStep;
  pages: ReadonlyMap<string, QuotedPage>;
  /** Phase index, for the tile's accent colour. */
  accentIndex: number;
  /** AI-drafted tier: say which office to confirm the step with. */
  confirmWith?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const accent = phaseAccent(accentIndex);
  const unverified = step.evidence.length === 0;
  const page = pages.get(step.evidence[0]?.source_id ?? "");
  const sources = stepPages(step, pages);
  // Written from a page, but no quote matched it word for word.
  const unmatched = unverified && sources.length > 0;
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
          {unmatched ? (
            <span className="inline-flex rounded-full bg-pill px-2.5 py-[5px] text-[13px] leading-[1.35] font-medium text-foreground">
              {format(t.drafted.unmatched, { office: step.office })}
            </span>
          ) : unverified ? (
            <span className="inline-flex rounded-full bg-warning-soft px-2.5 py-[5px] text-[13px] leading-[1.35] font-medium text-warning">
              {format(t.unverified, { office: step.office })}
            </span>
          ) : confirmWith ? (
            <p className="text-sm leading-[1.4] font-medium text-foreground">
              {format(t.drafted.confirmWith, { office: step.office })}
            </p>
          ) : null}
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
          {sources.length > 0 ? <SourceLine sources={sources} /> : null}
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
              {unverified ? (
                <p className="text-sm leading-[1.4] text-muted-foreground">
                  {format(
                    unmatched ? t.drafted.notMatched : t.drafted.noQuote,
                    {
                      office: step.office,
                    },
                  )}
                </p>
              ) : (
                <>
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
                </>
              )}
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

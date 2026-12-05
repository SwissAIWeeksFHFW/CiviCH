// Co-authored-by: Claude Code <noreply@anthropic.com>
// Steps Apertus generated from a commune's own official pages (#186), under
// the rule-checked timeline: one section for the commune left, one for the
// commune moved to. Labelled as generated, every quote shown with the page
// it was checked against. A commune whose site couldn't be read says so and
// names who to ask (non-negotiable 8). Links point to the pages our fetcher
// read, never to a URL the model wrote.
"use client";

import { useId } from "react";
import { format } from "@/lib/i18n/format";
import { messages } from "@/lib/i18n/messages";
import type { CommuneSteps } from "@/lib/schemas";
import { QuotedStepCard, toSource } from "./quoted-step-card";
import { SourceLink } from "./step-card";

const c = messages.plan.commune;

export type ExpectedCommune = { commune: string; role: "from" | "to" };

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
              <QuotedStepCard
                step={step}
                pages={pages}
                accentIndex={step.role === "from" ? 0 : 1}
              />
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

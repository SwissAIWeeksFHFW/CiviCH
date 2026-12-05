// Co-authored-by: Claude Code <noreply@anthropic.com>
// The board of an AI-drafted plan (#78): a procedure CiviCH has no pack for.
// Labelled "AI-drafted · not rule-checked" above everything else
// (non-negotiable 8), with Apertus's reasoning summary, the steps in the
// engine's layout order (phase by phase) and the pages they were written
// from. Each step names its own source pages; every quote shown passed the
// quote check; a step no page backs says "⚠ Unverified · ask {office}".
"use client";

import { useId } from "react";
import { messages } from "@/lib/i18n/messages";
import type { AiDraft, PlanLayout } from "@/lib/schemas";
import { QuotedStepCard, toSource } from "./quoted-step-card";
import { SourceLink } from "./step-card";

const d = messages.plan.drafted;

export function DraftedPlan({
  draft,
  layout,
}: {
  draft: AiDraft;
  layout: PlanLayout;
}) {
  const titleId = useId();
  const steps = new Map(draft.steps.map((s) => [s.id, s]));
  const pages = new Map(draft.sources.map((s) => [s.id, s]));
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <h2 id={titleId} className="text-[28px] leading-[1.2] font-bold">
          {draft.task}
        </h2>
        <p className="w-fit rounded-full bg-warning-soft px-3 py-1.5 text-sm leading-[1.35] font-semibold text-warning">
          {d.tier}
        </p>
        <p className="text-label leading-[1.45] text-muted-foreground">
          {d.intro}
        </p>
        <details className="text-sm leading-[1.45] text-muted-foreground">
          <summary className="cursor-pointer rounded-sm font-medium text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            {d.reasoningLabel}
          </summary>
          <p className="mt-2">{draft.reasoning_summary}</p>
          {draft.searchedWeb ? <p className="mt-1">{d.searchedWeb}</p> : null}
        </details>
      </header>

      {layout.phases.every((p) => p.stepIds.length === 0) ? (
        <p className="text-label text-muted-foreground">{d.empty}</p>
      ) : (
        <ol aria-label={d.stepsLabel} className="flex flex-col gap-8">
          {layout.phases.map((phase, phaseIndex) =>
            phase.stepIds.length === 0 ? null : (
              <li key={phase.id} className="flex flex-col gap-3.5">
                <h3 className="text-lg font-semibold">{phase.label}</h3>
                <ol className="flex flex-col gap-4">
                  {phase.stepIds.map((id) => {
                    const step = steps.get(id);
                    return step ? (
                      <li key={id}>
                        <QuotedStepCard
                          step={step}
                          pages={pages}
                          accentIndex={phaseIndex}
                          confirmWith
                        />
                      </li>
                    ) : null;
                  })}
                </ol>
              </li>
            ),
          )}
        </ol>
      )}

      {draft.sources.length > 0 ? (
        <details className="text-sm leading-[1.4] text-muted-foreground">
          <summary className="cursor-pointer rounded-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            {d.readPages} ({draft.sources.length})
          </summary>
          <ul className="mt-2 flex flex-col gap-1.5 pl-4">
            {draft.sources.map((s) => (
              <li key={s.id}>
                <SourceLink source={toSource(s)} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

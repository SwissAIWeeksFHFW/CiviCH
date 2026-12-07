// Co-authored-by: Claude Code <noreply@anthropic.com>
// Top-level intake flow: home (full width) → conversation + steps (50/50
// split, Figma v2 36:151). The conversation talks to /api/intake; when that
// fails the user can switch to the fixture demo (demo-script.ts). While the
// intake runs, the steps panel shows a placeholder; once it is done, the plan
// streamed from /api/plan for the confirmed facts (#69). The demo, which runs
// offline, shows Giulia's plan from fixtures.
"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { SiteFooter } from "@/app/(main)/_components/site-footer";
import { SiteHeader } from "@/app/(main)/_components/site-header";
import {
  giuliaMoveDate,
  giuliaOffices,
  giuliaPlan,
  giuliaSources,
  giuliaSteps,
  giuliaTo,
} from "@/components/plan/giulia-demo";
import { LivePlanBoard } from "@/components/plan/live-plan-board";
import { PlanBoard } from "@/components/plan/plan-board";
import { localToday } from "@/components/plan/plan-format";
import { PlanTimeline } from "@/components/plan/plan-timeline";
import { messages } from "@/lib/i18n/messages";
import { type ConfirmedFact, PROCEDURE_MAX } from "@/lib/schemas";
import { AnswerPills, AnswerWidget } from "./answer-widgets";
import { AssistantMessage, UserBubble } from "./chat-messages";
import { demoScript } from "./demo-script";
import { factChips } from "./fact-chips";
import { FactsCard } from "./facts-card";
import { HomeScreen, type IntakeStart } from "./home-screen";
import { postIntake } from "./intake-api";
import {
  initialIntakeState,
  intakeReducer,
  pendingAsk,
  type IntakeAction,
  type IntakeState,
} from "./intake-flow";
import { PromptInput } from "./prompt-input";
import { useProfileFacts } from "./use-profile-facts";
import { WhyPopover } from "./why-popover";

/** A confirmed fact's value as text, or null. */
function factText(facts: readonly ConfirmedFact[], id: string): string | null {
  const value = facts.find((f) => f.id === id)?.value;
  return typeof value === "string" ? value : null;
}

/**
 * /api/plan's `procedure`: the pack id, or for a procedure without a pack
 * what Apertus understood it to be (falling back to the user's words).
 */
function planProcedure(state: IntakeState): string {
  const text = state.packId ?? state.task ?? state.context;
  return text.trim().slice(0, PROCEDURE_MAX) || messages.plan.titleFallback;
}

function firstMessage(start: IntakeStart): string {
  return start.kind === "text"
    ? start.text
    : messages.home.procedures[start.procedure.id].title;
}

/**
 * @param mock Mock mode (CIVICH_MOCK=1): requests without a recording fall
 *   back to the demo script instead of showing an error.
 */
export function IntakeApp({ mock = false }: { mock?: boolean }) {
  const [state, dispatch] = useReducer(intakeReducer, initialIntakeState);
  const threadEnd = useRef<HTMLDivElement>(null);
  // After Start over, home takes focus (the header button is gone).
  const [startedOver, setStartedOver] = useState(false);
  // Facts live in the browser's profile store (#56): a new conversation
  // starts from them, and the chips show what the store holds.
  const profile = useProfileFacts(
    state.facts,
    state.phase !== "home",
    (facts) => dispatch({ type: "factsChanged", facts }),
  );
  const storedFacts = profile.facts;

  const startAction = (
    start: IntakeStart,
    facts: ConfirmedFact[],
  ): IntakeAction => ({
    type: "startLive",
    facts,
    text: firstMessage(start),
    ...(start.kind === "procedure" && { packId: start.procedure.packId }),
    fallback: mock ? demoScript : null,
  });
  // A start picked before the stored facts have loaded waits for them, so
  // no conversation begins without what the user already told us.
  const pendingStart = useRef<IntakeStart | null>(null);
  const { ready } = profile;
  useEffect(() => {
    const start = pendingStart.current;
    if (!ready || !start) return;
    pendingStart.current = null;
    dispatch(startAction(start, storedFacts));
  });

  // Keep the newest message in view; smooth only without reduced motion.
  useEffect(() => {
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    threadEnd.current?.scrollIntoView({
      behavior: reduce ? "auto" : "smooth",
      block: "end",
    });
  }, [state.entries.length]);

  // Send the request the reducer asks for. A newer request or a reset
  // aborts this one, and the reducer ignores answers to stale ids.
  const { request } = state;
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    postIntake(request.body, controller.signal).then(
      (result) =>
        dispatch(
          result.ok
            ? {
                type: "response",
                id: request.id,
                response: result.response,
                today: localToday(),
              }
            : { type: "failed", id: request.id, code: result.code },
        ),
      () => {
        // Aborted: the request is no longer wanted.
      },
    );
    return () => controller.abort();
  }, [request]);

  if (state.phase === "home") {
    return (
      <>
        <SiteHeader />
        <HomeScreen
          focusTitle={startedOver}
          onStart={(start) => {
            if (ready) dispatch(startAction(start, storedFacts));
            else pendingStart.current = start;
          }}
        />
        <SiteFooter />
      </>
    );
  }

  const open = pendingAsk(state);

  return (
    <>
      {/* Start over asks, deletes the local profile, then resets this screen
          (in-memory state, plan and any request in flight). */}
      <SiteHeader
        onStartOver={() => {
          setStartedOver(true);
          dispatch({ type: "reset" });
        }}
      />
      <div className="grid flex-1 grid-cols-1 md:h-[calc(100dvh-4.5rem)] md:flex-none md:grid-cols-2 md:grid-rows-[minmax(0,1fr)]">
        <section
          aria-label={messages.chat.regionLabel}
          className="flex min-h-0 flex-col gap-6 border-r border-border bg-card pb-8"
        >
          <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 pt-10 md:px-12">
            <ol aria-live="polite" className="flex flex-col gap-6">
              {state.entries.map((entry, i) =>
                entry.role === "user" ? (
                  <UserBubble key={entry.id} text={entry.text} />
                ) : (
                  <AssistantMessage
                    key={entry.id}
                    text={entry.text}
                    info={
                      entry.ask?.kind === "question" ? (
                        <WhyPopover why={entry.ask.question.why} />
                      ) : null
                    }
                    continued={state.entries[i - 1]?.role === "assistant"}
                  >
                    {entry === open && entry.ask?.kind === "outsideVaud" ? (
                      <AnswerPills
                        label={entry.text}
                        options={[
                          {
                            key: "yes",
                            label: messages.answers.yes,
                            onSelect: () => dispatch({ type: "confirm" }),
                          },
                          {
                            key: "no",
                            label: messages.answers.no,
                            onSelect: () => dispatch({ type: "reject" }),
                          },
                        ]}
                      />
                    ) : null}
                    {entry === open &&
                    (entry.ask?.kind === "restatement" ||
                      entry.ask?.kind === "understood") ? (
                      <AnswerPills
                        label={entry.text}
                        options={[
                          {
                            key: "yes",
                            label: messages.answers.yes,
                            onSelect: () => dispatch({ type: "confirm" }),
                          },
                          {
                            key: "not-quite",
                            label: messages.answers.notQuite,
                            onSelect: () => dispatch({ type: "reject" }),
                          },
                        ]}
                      />
                    ) : null}
                    {entry === open && entry.ask?.kind === "question" ? (
                      <AnswerWidget
                        question={entry.ask.question}
                        onAnswer={(answer) =>
                          entry.ask?.kind === "question" &&
                          dispatch({
                            type: "answer",
                            factId: entry.ask.question.factId,
                            answer,
                          })
                        }
                      />
                    ) : null}
                    {state.phase === "failed" &&
                    i === state.entries.length - 1 ? (
                      <AnswerPills
                        label={entry.text}
                        options={[
                          {
                            key: "retry",
                            label: messages.chat.tryAgain,
                            onSelect: () => dispatch({ type: "retry" }),
                          },
                          {
                            key: "demo",
                            label: messages.chat.useDemo,
                            onSelect: () =>
                              dispatch({ type: "useDemo", script: demoScript }),
                          },
                        ]}
                      />
                    ) : null}
                  </AssistantMessage>
                ),
              )}
            </ol>
            {/* Always mounted, so screen readers announce the text when it appears. */}
            <p
              role="status"
              className="text-chat text-muted-foreground empty:hidden"
            >
              {state.phase === "thinking" ? messages.chat.thinking : null}
            </p>
            <FactsCard
              chips={factChips(storedFacts, state.seen)}
              questions={state.seen}
              onEdit={(fact) => dispatch({ type: "editFact", fact })}
              onRemove={(ids) => dispatch({ type: "removeFacts", ids })}
            />
            <div ref={threadEnd} />
          </div>
          <div className="px-6 md:px-12">
            {/* Nothing is left to ask in "done", and the reducer has no
                answer for free text there, so the composer is disabled
                instead of swallowing the message (#134). */}
            <PromptInput
              label={messages.chat.inputLabel}
              placeholder={
                state.phase === "done"
                  ? messages.chat.doneDisabled
                  : messages.chat.placeholder
              }
              disabled={state.phase === "done"}
              // A question answered by typing: no pills take focus, so the
              // composer does (#194).
              focusKey={
                open?.role === "assistant" &&
                open.ask?.kind === "question" &&
                open.ask.question.type !== "boolean" &&
                !(
                  open.ask.question.type === "choice" &&
                  open.ask.question.options
                )
                  ? open.id
                  : undefined
              }
              onSubmit={(text) =>
                dispatch({ type: "say", text, today: localToday() })
              }
              busy={state.phase === "thinking"}
            />
          </div>
        </section>
        <section
          aria-label={messages.steps.regionLabel}
          className="overflow-y-auto bg-background px-6 pt-10 pb-14 md:px-12"
        >
          {/* No board until the procedure is known (packId unset); a
              procedure without a pack (null) gets an AI-drafted plan. */}
          {state.mode === "live" &&
          state.packId !== undefined &&
          state.phase === "done" ? (
            <LivePlanBoard
              // A new plan (and commune state) whenever the facts change (#194).
              key={JSON.stringify(state.facts)}
              request={{
                packId: state.packId,
                procedure: planProcedure(state),
                facts: state.facts,
              }}
              // vd-moving's destination and anchor fact.
              to={factText(state.facts, "to_municipality") ?? ""}
              anchorDate={factText(state.facts, "move_date")}
            />
          ) : state.mode === "live" && state.packId !== undefined ? (
            <PlanTimeline items={[]} to="" building />
          ) : state.phase === "done" && state.mode === "demo" ? (
            <PlanBoard
              layout={giuliaPlan.layout}
              cards={giuliaPlan.cards}
              steps={giuliaSteps}
              progress={{}}
              evaluation={giuliaPlan.evaluation}
              offices={giuliaOffices}
              sources={giuliaSources}
              anchorDate={giuliaMoveDate}
              today={localToday()}
              to={giuliaTo}
            />
          ) : null}
        </section>
      </div>
    </>
  );
}

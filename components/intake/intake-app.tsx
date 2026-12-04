// Co-authored-by: Claude Code <noreply@anthropic.com>
// Top-level intake flow: home (full width) → conversation + steps (50/50
// split, Figma v2 36:151). The conversation runs on fixture data
// (demo-script.ts) until /api/intake is wired (#53); once it is done, the
// steps panel shows Giulia's plan from fixtures until /api/plan is wired (#69).
"use client";

import { useEffect, useReducer, useRef } from "react";
import { SiteFooter } from "@/app/(main)/_components/site-footer";
import { SiteHeader } from "@/app/(main)/_components/site-header";
import {
  giuliaMoveDate,
  giuliaPlan,
  giuliaSteps,
  giuliaTo,
} from "@/components/plan/giulia-demo";
import { PlanBoard } from "@/components/plan/plan-board";
import { messages } from "@/lib/i18n/messages";
import { AnswerPills, AnswerWidget } from "./answer-widgets";
import { AssistantMessage, UserBubble } from "./chat-messages";
import { demoScript, questions } from "./demo-script";
import { factChips } from "./fact-chips";
import { FactsCard } from "./facts-card";
import { HomeScreen, type IntakeStart } from "./home-screen";
import { initialIntakeState, intakeReducer, pendingAsk } from "./intake-flow";
import { PromptInput } from "./prompt-input";

function firstMessage(start: IntakeStart): string {
  return start.kind === "text"
    ? start.text
    : messages.home.procedures[start.procedure.id].title;
}

export function IntakeApp() {
  const [state, dispatch] = useReducer(intakeReducer, initialIntakeState);
  const threadEnd = useRef<HTMLDivElement>(null);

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

  if (state.phase === "home") {
    return (
      <>
        <SiteHeader />
        <HomeScreen
          onStart={(start) =>
            dispatch({
              type: "start",
              text: firstMessage(start),
              script: demoScript,
            })
          }
        />
        <SiteFooter />
      </>
    );
  }

  const open = pendingAsk(state);

  return (
    <>
      {/* Nothing is stored yet, so starting over only resets this screen;
          the full wipe with confirmation comes with #57. */}
      <SiteHeader onStartOver={() => dispatch({ type: "reset" })} />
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
                    continued={state.entries[i - 1]?.role === "assistant"}
                  >
                    {entry === open && entry.ask?.kind === "restatement" ? (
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
                  </AssistantMessage>
                ),
              )}
            </ol>
            <FactsCard chips={factChips(state.facts, questions)} />
            <div ref={threadEnd} />
          </div>
          <div className="px-6 md:px-12">
            <PromptInput
              label={messages.chat.inputLabel}
              placeholder={messages.chat.placeholder}
              onSubmit={(text) => dispatch({ type: "say", text })}
            />
          </div>
        </section>
        <section
          aria-label={messages.steps.regionLabel}
          className="overflow-y-auto bg-background px-6 pt-10 pb-14 md:px-12"
        >
          {state.phase === "done" ? (
            <PlanBoard
              layout={giuliaPlan.layout}
              cards={giuliaPlan.cards}
              steps={giuliaSteps}
              progress={{}}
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

/** Today in the user's time zone as YYYY-MM-DD, for "in N weeks" labels. */
function localToday(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

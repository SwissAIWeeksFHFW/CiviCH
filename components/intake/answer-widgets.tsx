// Co-authored-by: Claude Code <noreply@anthropic.com>
// Answer pills for enumerated questions: boolean and choice are the Figma v2
// pill buttons (36:169). Every other answer (dates, communes, text) is typed
// in the chat's composer and read by the intake flow (#194), so those
// questions have no widget. Every pill returns an Answer whose value is a
// valid FactValue (see answer-value.ts).
"use client";

import { useEffect, useRef } from "react";
import type { Question } from "@/lib/schemas";
import { booleanAnswer, choiceAnswer, type Answer } from "./answer-value";

/**
 * Moves focus to the first control of a widget when it appears.
 *
 * Each answer unmounts the widget that was focused, which dropped focus to
 * <body>: a keyboard user then had to tab through the whole thread again to
 * reach the next question (#126). The widget only ever appears in response to
 * something the user just did, so taking focus is expected rather than a
 * surprise.
 */
function useFocusFirstControl<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    ref.current
      ?.querySelector<HTMLElement>(
        "button:not([disabled]), input:not([disabled])",
      )
      ?.focus();
  }, []);
  return ref;
}

const pill =
  "rounded-full border-[1.5px] border-foreground bg-card px-7 py-3.5 text-chat font-semibold transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-card";

export function AnswerPills({
  label,
  options,
}: {
  label: string;
  options: { key: string; label: string; onSelect: () => void }[];
}) {
  const ref = useFocusFirstControl<HTMLDivElement>();
  return (
    <div
      ref={ref}
      role="group"
      aria-label={label}
      className="flex flex-wrap gap-3"
    >
      {options.map((o) => (
        <button key={o.key} type="button" className={pill} onClick={o.onSelect}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Pills for a Yes / No or choice question; null for typed answers. */
export function AnswerWidget({
  question,
  onAnswer,
}: {
  question: Question;
  onAnswer: (answer: Answer) => void;
}) {
  if (question.type === "boolean") {
    return (
      <AnswerPills
        label={question.text}
        options={[false, true].map((v) => ({
          key: String(v),
          label: booleanAnswer(v).label,
          onSelect: () => onAnswer(booleanAnswer(v)),
        }))}
      />
    );
  }
  if (question.type === "choice" && question.options) {
    return (
      <AnswerPills
        label={question.text}
        options={question.options.map((o) => ({
          key: o.value,
          label: o.label,
          onSelect: () => {
            const answer = choiceAnswer(question, o.value);
            if (answer) onAnswer(answer);
          },
        }))}
      />
    );
  }
  return null;
}

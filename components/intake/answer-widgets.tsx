// Co-authored-by: Claude Code <noreply@anthropic.com>
// One answer widget per Question.type. boolean and choice are the Figma v2
// pill buttons (36:169); date, municipality, canton and text use a pill
// input in the same style. Every widget returns an Answer whose value is a
// valid FactValue (see answer-value.ts).
"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { messages } from "@/lib/i18n/messages";
import type { Question } from "@/lib/schemas";
import {
  booleanAnswer,
  choiceAnswer,
  dateAnswer,
  MAX_TEXT_ANSWER,
  textAnswer,
  type Answer,
} from "./answer-value";

const t = messages.answers;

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

function PillForm({
  label,
  type,
  parse,
  invalidMessage,
  onAnswer,
}: {
  label: string;
  type: "date" | "text";
  parse: (raw: string) => Answer | null;
  invalidMessage?: string;
  onAnswer: (answer: Answer) => void;
}) {
  const id = useId();
  const ref = useFocusFirstControl<HTMLFormElement>();
  const [raw, setRaw] = useState("");
  const [invalid, setInvalid] = useState(false);
  return (
    <form
      ref={ref}
      className="flex flex-wrap items-start gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const answer = parse(raw);
        if (!answer) {
          setInvalid(true);
          return;
        }
        onAnswer(answer);
      }}
    >
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="flex flex-col gap-1">
        <input
          id={id}
          type={type}
          value={raw}
          maxLength={type === "text" ? MAX_TEXT_ANSWER : undefined}
          autoComplete="off"
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-error` : undefined}
          onChange={(e) => {
            setRaw(e.target.value);
            setInvalid(false);
          }}
          className="h-[3.4rem] min-w-60 rounded-full border-[1.5px] border-border bg-card px-6 text-chat outline-none focus-visible:border-foreground aria-invalid:border-destructive"
        />
        {invalid && invalidMessage ? (
          <p id={`${id}-error`} className="px-6 text-sm text-destructive">
            {invalidMessage}
          </p>
        ) : null}
      </div>
      <button type="submit" className={pill} disabled={!raw.trim()}>
        {t.ok}
      </button>
    </form>
  );
}

function Why({ why }: { why: string }) {
  return (
    <details className="text-sm text-muted-foreground">
      <summary className="w-fit cursor-pointer rounded-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        {t.why}
      </summary>
      <p className="mt-1">{why}</p>
    </details>
  );
}

export function AnswerWidget({
  question,
  onAnswer,
}: {
  question: Question;
  onAnswer: (answer: Answer) => void;
}) {
  let widget: ReactNode;
  switch (question.type) {
    case "boolean":
      widget = (
        <AnswerPills
          label={question.text}
          options={[false, true].map((v) => ({
            key: String(v),
            label: booleanAnswer(v).label,
            onSelect: () => onAnswer(booleanAnswer(v)),
          }))}
        />
      );
      break;
    case "choice":
      if (question.options) {
        widget = (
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
        break;
      }
      widget = (
        <PillForm
          label={question.text}
          type="text"
          parse={textAnswer}
          onAnswer={onAnswer}
        />
      );
      break;
    case "date":
      widget = (
        <PillForm
          label={question.text}
          type="date"
          parse={dateAnswer}
          invalidMessage={t.invalidDate}
          onAnswer={onAnswer}
        />
      );
      break;
    case "canton":
    case "municipality":
    case "text":
      widget = (
        <PillForm
          label={question.text}
          type="text"
          parse={textAnswer}
          onAnswer={onAnswer}
        />
      );
      break;
  }
  return (
    <div className="flex flex-col gap-3">
      {widget}
      <Why why={question.why} />
    </div>
  );
}

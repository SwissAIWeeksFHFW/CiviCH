// Co-authored-by: Claude Code <noreply@anthropic.com>
// Changing one fact on its chip ("What I know about you", #56). Every value
// goes through the shared validator (#194): communes are picked from the
// Vaud list with a combobox (no free text), a date far from today needs a
// second OK. Yes / No and choices use the chat's pills.
"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { format } from "@/lib/i18n/format";
import { messages } from "@/lib/i18n/messages";
import {
  FUTURE_YEARS,
  PAST_MONTHS,
  VAUD_COMMUNES,
  validateFact,
} from "@/lib/intake/validate-fact";
import type { FactValue, Question } from "@/lib/schemas";
import { localToday } from "@/components/plan/plan-format";
import { MAX_TEXT_ANSWER } from "./answer-value";
import { AnswerWidget } from "./answer-widgets";
import { packFactOf } from "./intake-flow";

const pill =
  "rounded-full border-[1.5px] border-foreground bg-card px-5 py-2 font-semibold transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50";
const field =
  "h-10 min-w-56 rounded-full border-[1.5px] border-border bg-card px-4 outline-none focus-visible:border-foreground aria-invalid:border-destructive";

/** How many communes the combobox lists at once. */
const MAX_OPTIONS = 8;

const plain = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Vaud communes matching what was typed: name starts first. */
function matches(text: string): string[] {
  const q = plain(text.trim());
  if (!q) return VAUD_COMMUNES.slice(0, MAX_OPTIONS);
  const starts = VAUD_COMMUNES.filter((c) => plain(c).startsWith(q));
  const inside = VAUD_COMMUNES.filter(
    (c) => !plain(c).startsWith(q) && plain(c).includes(q),
  );
  return [...starts, ...inside].slice(0, MAX_OPTIONS);
}

export function FactEditor({
  question,
  onSave,
}: {
  question: Question;
  onSave: (value: FactValue) => void;
}) {
  if (
    question.type === "boolean" ||
    (question.type === "choice" && question.options)
  ) {
    return (
      <AnswerWidget question={question} onAnswer={(a) => onSave(a.value)} />
    );
  }
  return <ValueForm question={question} onSave={onSave} />;
}

function ValueForm({
  question,
  onSave,
}: {
  question: Question;
  onSave: (value: FactValue) => void;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const commune = question.type === "municipality";
  const [raw, setRaw] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** The unusual date the user was warned about; a second OK keeps it. */
  const [warned, setWarned] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [active, setActive] = useState(-1);
  const options = commune ? matches(raw) : [];

  const submit = (text: string) => {
    const check = validateFact(packFactOf(question), text, localToday());
    if (check.status === "invalid") {
      setError(
        check.reason === "not_vaud_commune"
          ? messages.chat.notVaudCommune
          : messages.answers.invalidDate,
      );
      return;
    }
    if (check.status === "confirm" && warned !== text) {
      setWarned(text);
      setError(
        check.reason === "date_past"
          ? format(messages.chat.dateUnusualPast, {
              months: String(PAST_MONTHS),
            })
          : format(messages.chat.dateUnusualFuture, {
              years: String(FUTURE_YEARS),
            }),
      );
      return;
    }
    onSave(check.value);
  };

  const pick = (name: string) => {
    setRaw(name);
    setExpanded(false);
    setActive(-1);
    setError(null);
  };

  return (
    <form
      className="flex flex-wrap items-start gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit(raw.trim());
      }}
    >
      <label htmlFor={id} className="sr-only">
        {question.text}
      </label>
      <div className="relative flex flex-col gap-1">
        <input
          id={id}
          type={question.type === "date" ? "date" : "text"}
          value={raw}
          maxLength={MAX_TEXT_ANSWER}
          autoComplete="off"
          className={field}
          aria-invalid={error !== null && warned === null ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          {...(commune && {
            role: "combobox",
            "aria-autocomplete": "list" as const,
            "aria-expanded": expanded && options.length > 0,
            "aria-controls": listId,
            "aria-activedescendant":
              expanded && active >= 0 ? `${id}-opt-${active}` : undefined,
            onBlur: () => setExpanded(false),
            onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setExpanded(true);
                const step = e.key === "ArrowDown" ? 1 : -1;
                setActive((i) =>
                  Math.max(0, Math.min(options.length - 1, i + step)),
                );
              } else if (e.key === "Enter" && expanded && active >= 0) {
                const name = options[active];
                if (name) {
                  e.preventDefault();
                  pick(name);
                }
              } else if (e.key === "Escape" && expanded) {
                // Close the list only, not the popover around it.
                e.preventDefault();
                e.stopPropagation();
                setExpanded(false);
                setActive(-1);
              }
            },
          })}
          onChange={(e) => {
            setRaw(e.target.value);
            setError(null);
            setWarned(null);
            setExpanded(true);
            setActive(-1);
          }}
        />
        {commune && expanded && options.length > 0 ? (
          <ul
            id={listId}
            role="listbox"
            aria-label={messages.facts.communeOptions}
            className="absolute top-11 z-10 max-h-64 w-full overflow-y-auto rounded-panel border border-border bg-card py-1 shadow-card"
          >
            {options.map((name, i) => (
              <li
                key={name}
                id={`${id}-opt-${i}`}
                role="option"
                aria-selected={i === active}
                // Keep focus in the input while picking with the mouse.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(name)}
                className="cursor-pointer px-4 py-1.5 aria-selected:bg-muted"
              >
                {name}
              </li>
            ))}
          </ul>
        ) : null}
        {error ? (
          <p
            id={`${id}-error`}
            role="alert"
            className={
              warned === null
                ? "max-w-64 px-2 text-destructive"
                : "max-w-64 px-2 text-foreground"
            }
          >
            {error}
          </p>
        ) : null}
      </div>
      <button type="submit" className={pill} disabled={!raw.trim()}>
        {messages.answers.ok}
      </button>
    </form>
  );
}

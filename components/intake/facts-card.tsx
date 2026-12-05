// Co-authored-by: Claude Code <noreply@anthropic.com>
// "What I know about you" card from Figma v2 (38:615): confirmed facts as
// chips. Facts read from a document say so in text, not only by style.
// Each chip opens a popover to change or remove its facts (#56, US-4); the
// change goes through the same answer widget as the question did.
"use client";

import { useId, useRef, useState } from "react";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { format } from "@/lib/i18n/format";
import { messages } from "@/lib/i18n/messages";
import type { ConfirmedFact, Question } from "@/lib/schemas";
import { AnswerWidget } from "./answer-widgets";
import type { FactChip } from "./fact-chips";

const t = messages.facts;

type FactsCardProps = {
  chips: FactChip[];
  /** Questions seen so far: a fact with one can be changed in place. */
  questions?: readonly Question[];
  onEdit?: (fact: ConfirmedFact) => void;
  onRemove?: (ids: string[]) => void;
};

export function FactsCard({
  chips,
  questions = [],
  onEdit,
  onRemove,
}: FactsCardProps) {
  const titleId = useId();
  const actionId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  if (chips.length === 0) return null;
  const editable = Boolean(onEdit && onRemove);
  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-3 rounded-panel bg-background px-5 py-4.5"
    >
      <h2
        id={titleId}
        ref={title}
        tabIndex={-1}
        className="text-label font-semibold outline-none"
      >
        {t.title}
      </h2>
      <ul className="flex flex-wrap gap-2">
        {chips.map((chip) => (
          <li key={chip.key}>
            {editable && onEdit && onRemove ? (
              <ChipPopover
                chip={chip}
                describedBy={actionId}
                questions={questions}
                onEdit={onEdit}
                onRemove={(ids) => {
                  onRemove(ids);
                  // The chip is gone: keep focus in the card, not on <body>.
                  title.current?.focus();
                }}
              />
            ) : (
              <span className={chipClass}>
                <ChipLabel chip={chip} />
              </span>
            )}
          </li>
        ))}
      </ul>
      {editable ? (
        <>
          <p className="text-sm text-muted-foreground">{t.hint}</p>
          <span id={actionId} hidden>
            {t.chipAction}
          </span>
        </>
      ) : null}
    </section>
  );
}

const chipClass =
  "inline-flex rounded-full border border-border bg-card px-3 py-1.5 text-sm font-medium";

function ChipLabel({ chip }: { chip: FactChip }) {
  return (
    <span>
      {chip.label}
      {chip.fromDocument ? (
        <span className="font-normal text-muted-foreground">
          {" "}
          · {t.fromDocument}
        </span>
      ) : null}
    </span>
  );
}

function ChipPopover({
  chip,
  describedBy,
  questions,
  onEdit,
  onRemove,
}: {
  chip: FactChip;
  /** Id of the shared "change or remove" text, read after the chip's name. */
  describedBy: string;
  questions: readonly Question[];
  onEdit: (fact: ConfirmedFact) => void;
  onRemove: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const editing = chip.factIds.flatMap((id) => {
    const question = questions.find((q) => q.factId === id);
    return question ? [question] : [];
  });
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-describedby={describedBy}
        className={`${chipClass} transition-colors hover:border-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-[state=open]:border-foreground`}
      >
        <ChipLabel chip={chip} />
      </PopoverTrigger>
      <PopoverContent
        aria-labelledby={titleId}
        align="start"
        sideOffset={8}
        className="w-auto max-w-[calc(100vw-2rem)] min-w-72 gap-4 rounded-panel border border-border p-4 text-sm shadow-card ring-0"
      >
        <PopoverTitle id={titleId} className="font-semibold text-foreground">
          {format(t.editTitle, { label: chip.label })}
        </PopoverTitle>
        {editing.map((question) => (
          <div key={question.factId} className="flex flex-col gap-2">
            <p className="text-muted-foreground">{question.text}</p>
            <AnswerWidget
              question={question}
              onAnswer={(answer) => {
                onEdit({
                  id: question.factId,
                  value: answer.value,
                  source: "user",
                  confirmed: true,
                });
                setOpen(false);
              }}
            />
          </div>
        ))}
        {editing.length === 0 ? (
          <p className="text-muted-foreground">{t.removeOnly}</p>
        ) : null}
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onRemove(chip.factIds);
          }}
          className="w-fit rounded-full px-1 font-semibold text-destructive underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {t.remove}
        </button>
      </PopoverContent>
    </Popover>
  );
}

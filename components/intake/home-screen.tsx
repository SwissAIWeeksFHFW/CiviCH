// Co-authored-by: Claude Code <noreply@anthropic.com>
// Home screen from Figma v2 (36:45): big choices or free text.
"use client";

import { useEffect, useRef } from "react";
import { messages } from "@/lib/i18n/messages";
import { BigChoice } from "./big-choice";
import { PromptInput } from "./prompt-input";
import { procedures, type Procedure } from "./procedures";

export type IntakeStart =
  { kind: "procedure"; procedure: Procedure } | { kind: "text"; text: string };

type HomeScreenProps = {
  onStart: (start: IntakeStart) => void;
  /** Move focus to the title on mount, e.g. after Start over (#57). */
  focusTitle?: boolean;
};

export function HomeScreen({ onStart, focusTitle = false }: HomeScreenProps) {
  const t = messages.home;
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusTitle) title.current?.focus();
  }, [focusTitle]);
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-5 px-6 py-10 text-center">
      <h1
        ref={title}
        tabIndex={-1}
        className="text-4xl font-bold outline-none md:text-hero"
      >
        {t.title}
      </h1>
      <p className="text-lead text-muted-foreground">{t.subtitle}</p>
      <ul
        aria-label={t.choicesLabel}
        className="mt-4 flex w-full max-w-258 flex-wrap justify-center gap-6"
      >
        {procedures.map((procedure) => (
          <li key={procedure.id} className="flex w-full max-w-82 lg:flex-1">
            <BigChoice
              procedure={procedure}
              onSelect={(p) => onStart({ kind: "procedure", procedure: p })}
            />
          </li>
        ))}
      </ul>
      <p className="mt-3 leading-[1.4] font-medium text-subtle-foreground">
        {t.orOwnWords}
      </p>
      <div className="w-full max-w-160 text-left">
        <PromptInput
          label={t.inputLabel}
          placeholder={t.placeholder}
          onSubmit={(text) => onStart({ kind: "text", text })}
        />
      </div>
    </main>
  );
}

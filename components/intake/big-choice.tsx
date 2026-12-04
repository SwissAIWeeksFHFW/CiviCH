// Co-authored-by: Claude Code <noreply@anthropic.com>
// "Big choice" component from Figma v2 (35:194).
import Image from "next/image";
import { cn } from "@/lib/utils";
import { messages } from "@/lib/i18n/messages";
import type { Procedure } from "./procedures";

type BigChoiceProps = {
  procedure: Procedure;
  onSelect: (procedure: Procedure) => void;
};

export function BigChoice({ procedure, onSelect }: BigChoiceProps) {
  const text = messages.home.procedures[procedure.id];
  return (
    <button
      type="button"
      onClick={() => onSelect(procedure)}
      className={cn(
        "flex w-full max-w-82 cursor-pointer flex-col items-start gap-3 rounded-choice p-7 text-left shadow-card transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4",
        procedure.classes.card,
      )}
    >
      <span className="mb-2 flex size-18 items-center justify-center rounded-full bg-card">
        <Image src={procedure.icon} alt="" width={36} height={36} unoptimized />
      </span>
      <span className="text-choice font-bold">{text.title}</span>
      <span className="leading-[1.35] text-muted-foreground">
        {text.subtitle}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "flex items-center gap-2 pt-3 leading-[1.35] font-semibold",
          procedure.classes.cta,
        )}
      >
        {messages.home.cta}
        <Image
          src={procedure.arrow}
          alt=""
          width={18}
          height={18}
          unoptimized
        />
      </span>
    </button>
  );
}

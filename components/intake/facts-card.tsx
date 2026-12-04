// Co-authored-by: Claude Code <noreply@anthropic.com>
// "What I know about you" card from Figma v2 (38:615): confirmed facts as
// chips. Facts read from a document say so in text, not only by style.
import { useId } from "react";
import { messages } from "@/lib/i18n/messages";
import type { FactChip } from "./fact-chips";

export function FactsCard({ chips }: { chips: FactChip[] }) {
  const titleId = useId();
  const t = messages.facts;
  if (chips.length === 0) return null;
  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-3 rounded-panel bg-background px-5 py-4.5"
    >
      <h2 id={titleId} className="text-label font-semibold">
        {t.title}
      </h2>
      <ul className="flex flex-wrap gap-2">
        {chips.map((chip) => (
          <li
            key={chip.key}
            className="rounded-full border border-border bg-card px-3 py-1.5 text-sm font-medium"
          >
            {chip.label}
            {chip.fromDocument ? (
              <span className="font-normal text-muted-foreground">
                {" "}
                · {t.fromDocument}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">{t.hint}</p>
    </section>
  );
}

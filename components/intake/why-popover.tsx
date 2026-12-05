// Co-authored-by: Claude Code <noreply@anthropic.com>
// "Why I need this" (non-negotiable 7): an ⓘ button next to each question
// that opens the pack's `why` for the asked fact. Not in Figma v2; styled
// like the v2 cards (36:163). Radix Popover gives click and keyboard
// opening, Esc to close, focus return and aria-expanded / aria-controls.
"use client";

import { Info } from "lucide-react";
import { useId } from "react";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { messages } from "@/lib/i18n/messages";

const t = messages.answers;

export function WhyPopover({ why }: { why: string }) {
  const titleId = useId();
  return (
    <Popover>
      <PopoverTrigger
        aria-label={t.why}
        className="ml-1.5 inline-flex size-7 translate-y-[0.3125rem] items-center justify-center rounded-full align-baseline text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-[state=open]:bg-muted data-[state=open]:text-foreground"
      >
        <Info aria-hidden className="size-[1.125rem]" strokeWidth={2.25} />
      </PopoverTrigger>
      <PopoverContent
        aria-labelledby={titleId}
        align="start"
        sideOffset={8}
        className="w-80 max-w-[calc(100vw-2rem)] gap-1.5 rounded-panel border border-border p-4 text-sm leading-[1.45] shadow-card ring-0"
      >
        <PopoverTitle id={titleId} className="font-semibold text-foreground">
          {t.why}
        </PopoverTitle>
        <p className="text-muted-foreground">{why}</p>
      </PopoverContent>
    </Popover>
  );
}

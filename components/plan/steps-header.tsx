// Co-authored-by: Claude Code <noreply@anthropic.com>
// Steps header (Figma v2 38:229): title, subtitle, progress, and the
// collapsible "Not needed for you" list from layout.notNeeded (not in Figma,
// same style).
"use client";

import { useId, useState } from "react";
import chevDown from "@/public/icons/chevdown.svg";
import { format } from "@/lib/i18n/format";
import { messages } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils";
import { MaskIcon } from "./mask-icon";
import type { PlanView } from "./plan-view";

const t = messages.plan;

export function StepsHeader({
  title,
  done,
  total,
  notNeeded,
}: {
  title: string;
  done: number;
  total: number;
  notNeeded: PlanView["notNeeded"];
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const progress = format(t.progress, {
    done: String(done),
    total: String(total),
  });
  return (
    <header className="flex flex-col gap-2 pb-6 leading-[1.4]">
      <h2 className="text-[30px] font-bold text-foreground">{title}</h2>
      <p className="text-base text-muted-foreground">{t.subtitle}</p>
      {total > 0 ? (
        <div className="flex items-center gap-3 pt-2">
          <div
            role="progressbar"
            aria-label={t.progressLabel}
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={done}
            aria-valuetext={progress}
            className="h-2 flex-1 overflow-hidden rounded-[4px] bg-border"
          >
            <div
              className="h-full rounded-[4px] bg-success"
              style={{ width: `${(done / total) * 100}%` }}
            />
          </div>
          <p className="text-sm font-semibold text-foreground">{progress}</p>
        </div>
      ) : null}
      {notNeeded.length > 0 ? (
        <div className="pt-2">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {format(t.notNeeded, { n: String(notNeeded.length) })}
            <MaskIcon
              src={chevDown}
              className={cn(
                "size-4 transition-transform motion-reduce:transition-none",
                open && "rotate-180",
              )}
            />
          </button>
          <ul id={listId} hidden={!open} className="mt-3 flex flex-col gap-2">
            {notNeeded.map((n) => (
              <li
                key={n.stepId}
                className="rounded-[16px] border border-border bg-card-done px-4 py-3"
              >
                <p className="text-[15px] font-semibold text-subtle-foreground line-through decoration-1">
                  {n.title}
                </p>
                <p className="text-sm text-muted-foreground">{n.reason}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </header>
  );
}

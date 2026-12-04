// Co-authored-by: Claude Code <noreply@anthropic.com>
// Labels for the board: dates with Intl (en-CH, as in Figma "by 15 Mar 2027"),
// relative "in N weeks" (UI only, never in the plan) and fees in CHF.
import { format } from "@/lib/i18n/format";
import { locale, messages } from "@/lib/i18n/messages";
import type { StepDetail } from "./plan-view";

const t = messages.plan;

/** ISO dates are calendar days: format them in UTC so no time zone shifts them. */
const dateFormat = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    ...options,
  });
  return (iso: string) => formatter.format(new Date(`${iso}T00:00:00Z`));
};

/** "15 Mar 2027" */
export const formatDay = dateFormat({
  day: "numeric",
  month: "short",
  year: "numeric",
});
/** "Mar" */
export const formatMonth = dateFormat({ month: "short" });
/** "Monday, 1 March 2027" */
export const formatLongDay = dateFormat({
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** "Feb – Mar", or "Mar" when the phase sits in one month. */
export function formatRange(range: { from: string; to: string }): string {
  const from = formatMonth(range.from);
  const to = formatMonth(range.to);
  return from === to ? from : format(t.range, { from, to });
}

/** "today", "tomorrow", "in 5 days", "in 11 weeks". */
export function formatWhen(daysLeft: number): string {
  if (daysLeft <= 0) return t.today;
  if (daysLeft === 1) return t.inOneDay;
  if (daysLeft < 14) return format(t.inDays, { n: String(daysLeft) });
  return format(t.inWeeks, { n: String(Math.round(daysLeft / 7)) });
}

const chf = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });

/** "CHF 35". A step without a sourced fee shows no fee pill at all. */
export function formatFee(fee: NonNullable<StepDetail["fee"]>): string {
  return format(t.fee, { chf: chf.format(fee.chf) });
}

/** Today in the user's time zone as YYYY-MM-DD, for "in N weeks" labels. */
export function localToday(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

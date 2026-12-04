// Co-authored-by: Claude Code <noreply@anthropic.com>
// The procedures offered on the home screen and the pack each one uses.
// packId null → no pack, AI-drafted tier (non-negotiable 8: always labelled).
import { messages } from "@/lib/i18n/messages";

export type ProcedureId = keyof typeof messages.home.procedures;

export type Procedure = {
  id: ProcedureId;
  packId: string | null;
  /** Figma icon, coloured in the procedure's accent. */
  icon: string;
  /** Figma arrow for the "Let's start" line, in the same accent. */
  arrow: string;
  /** Tailwind classes built from the procedure's theme tokens. */
  classes: { card: string; cta: string };
};

export const procedures: readonly Procedure[] = [
  {
    id: "moving",
    packId: "vd-moving",
    icon: "/icons/truck.svg",
    arrow: "/icons/arrow-moving.svg",
    classes: { card: "bg-moving-soft", cta: "text-moving-foreground" },
  },
  {
    id: "marriage",
    packId: "marriage",
    icon: "/icons/heart.svg",
    arrow: "/icons/arrow-marriage.svg",
    classes: { card: "bg-marriage-soft", cta: "text-marriage-foreground" },
  },
  {
    id: "citizenship",
    packId: null,
    icon: "/icons/square-plus.svg",
    arrow: "/icons/arrow-citizenship.svg",
    classes: {
      card: "bg-citizenship-soft",
      cta: "text-citizenship-foreground",
    },
  },
];

// Co-authored-by: Claude Code <noreply@anthropic.com>
// The procedures offered on the home screen and the pack each one uses.
// packId null → no pack, AI-drafted tier (non-negotiable 8: always labelled).
import type { StaticImageData } from "next/image";
import arrowCitizenship from "@/public/icons/arrow-citizenship.svg";
import arrowMarriage from "@/public/icons/arrow-marriage.svg";
import arrowMoving from "@/public/icons/arrow-moving.svg";
import heartIcon from "@/public/icons/heart.svg";
import squarePlusIcon from "@/public/icons/square-plus.svg";
import truckIcon from "@/public/icons/truck.svg";
import { messages } from "@/lib/i18n/messages";

export type ProcedureId = keyof typeof messages.home.procedures;

export type Procedure = {
  id: ProcedureId;
  packId: string | null;
  /** Figma icon, coloured in the procedure's accent. */
  icon: StaticImageData;
  /** Figma arrow for the "Let's start" line, in the same accent. */
  arrow: StaticImageData;
  /** Tailwind classes built from the procedure's theme tokens. */
  classes: { card: string; cta: string };
};

export const procedures: readonly Procedure[] = [
  {
    id: "moving",
    packId: "vd-moving",
    icon: truckIcon,
    arrow: arrowMoving,
    classes: { card: "bg-moving-soft", cta: "text-moving-foreground" },
  },
  {
    id: "marriage",
    packId: "marriage",
    icon: heartIcon,
    arrow: arrowMarriage,
    classes: { card: "bg-marriage-soft", cta: "text-marriage-foreground" },
  },
  {
    id: "citizenship",
    packId: null,
    icon: squarePlusIcon,
    arrow: arrowCitizenship,
    classes: {
      card: "bg-citizenship-soft",
      cta: "text-citizenship-foreground",
    },
  },
];

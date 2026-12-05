// Co-authored-by: Claude Code <noreply@anthropic.com>
// Step icons and phase accents for the board (Figma v2, step card v2 35:192).
import type { StaticImageData } from "next/image";
import building from "@/public/icons/building.svg";
import car from "@/public/icons/car.svg";
import coins from "@/public/icons/coins.svg";
import file from "@/public/icons/file.svg";
import heart from "@/public/icons/heart.svg";
import home from "@/public/icons/home.svg";
import logout from "@/public/icons/logout.svg";
import mail from "@/public/icons/mail.svg";
import paw from "@/public/icons/paw.svg";

/**
 * Icon per vd-moving step id. Lives here until packs carry an icon
 * (follow-up schemas issue); unknown steps get the document icon.
 */
const STEP_ICONS: Record<string, StaticImageData> = {
  forward_mail: mail,
  notify_utilities: home,
  health_insurer: heart,
  deregister_morges: logout,
  deregister_other_commune: logout,
  deregister_dog: paw,
  register_lausanne: building,
  register_other_commune: building,
  renew_permit: file,
  update_vehicle: car,
  register_dog: paw,
  pay_dog_tax: coins,
  enrol_school: file,
};

export function stepIcon(stepId: string): StaticImageData {
  return STEP_ICONS[stepId] ?? file;
}

/**
 * Accent per phase position: the procedure colour, then blue, then green.
 * `number` is for small numbered circles (text shades pass 4.5:1 on soft).
 */
const PHASE_ACCENTS = [
  {
    dot: "bg-moving",
    label: "text-moving-foreground",
    tile: "bg-moving-soft text-moving",
    number: "bg-moving-soft text-moving-foreground",
  },
  {
    dot: "bg-arrive",
    label: "text-arrive-foreground",
    tile: "bg-arrive-soft text-arrive",
    number: "bg-arrive-soft text-arrive-foreground",
  },
  {
    dot: "bg-success",
    label: "text-success",
    tile: "bg-success-soft text-success",
    number: "bg-success-soft text-success",
  },
] as const;

export function phaseAccent(phaseIndex: number) {
  return PHASE_ACCENTS[phaseIndex % PHASE_ACCENTS.length] ?? PHASE_ACCENTS[0];
}

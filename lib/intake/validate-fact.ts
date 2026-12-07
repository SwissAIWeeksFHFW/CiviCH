// Co-authored-by: Claude Code <noreply@anthropic.com>
// One fact validator for every place a fact enters (#194): the chat, the
// "What I know about you" chip editor and the server (/api/plan). Pure and
// client-safe: `today` (YYYY-MM-DD) is passed in, no I/O.
//
// - Communes must be Vaud communes from the official BFS list (the same list
//   the live commune fetcher allows) and are stored under their official name.
// - A date far from today is not wrong, but needs the user's confirmation.
// - Everything else follows the pack fact's type (fact-value.ts).
import { officialCommune } from "@/lib/sources/commune-site";
import { VD_COMMUNES } from "@/lib/sources/vd-communes";
import type { Fact, FactValue, PackFact } from "@/lib/schemas";
import { checkFactValue, isIsoDate, nextDate } from "./fact-value";

/** Every Vaud commune by its official name, for the chip editor's combobox. */
export const VAUD_COMMUNES: readonly string[] = VD_COMMUNES;

/** The official name of the Vaud commune `name` refers to, or undefined. */
export function vaudCommune(name: string): string | undefined {
  return officialCommune(name);
}

/** How far a moving date may lie from today before we ask "really?". */
export const PAST_MONTHS = 3;
export const FUTURE_YEARS = 2;

export type FactCheck =
  | { status: "ok"; value: FactValue }
  /** Plausible but unusual: ask the user to confirm before using it. */
  | { status: "confirm"; value: FactValue; reason: "date_past" | "date_future" }
  | { status: "invalid"; reason: "not_vaud_commune" | "bad_value" };

/** `iso` shifted by whole months / years, clamped to the month's last day. */
function shift(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
  ).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

/** Is `date` so far from `today` that the user should confirm it? */
export function unusualDate(
  date: string,
  today: string,
): "date_past" | "date_future" | null {
  if (!isIsoDate(date) || !isIsoDate(today)) return null;
  if (date < shift(today, -PAST_MONTHS)) return "date_past";
  if (date > shift(today, FUTURE_YEARS * 12)) return "date_future";
  return null;
}

/**
 * Check and normalise one value for its pack fact. `invalid` values must
 * never become facts; `confirm` values only after the user said yes.
 */
export function validateFact(
  fact: PackFact,
  value: FactValue,
  today: string,
): FactCheck {
  const checked = checkFactValue(fact, value, today);
  if (!checked.ok) return { status: "invalid", reason: "bad_value" };
  if (fact.type === "municipality") {
    const official = vaudCommune(String(checked.value));
    return official
      ? { status: "ok", value: official }
      : { status: "invalid", reason: "not_vaud_commune" };
  }
  if (fact.type === "date") {
    const reason = unusualDate(String(checked.value), today);
    if (reason) return { status: "confirm", value: checked.value, reason };
  }
  return { status: "ok", value: checked.value };
}

/**
 * Ids of the facts whose value can't be used, so the plan must wait (server
 * and board). Unusual dates pass: by then the user has confirmed them.
 * Facts the pack doesn't define and "I don't know" (null) are left alone.
 */
export function invalidFacts(
  packFacts: readonly PackFact[],
  facts: readonly Fact[],
  today: string,
): string[] {
  const byId = new Map(packFacts.map((f) => [f.id, f]));
  return facts.flatMap((f) => {
    const def = byId.get(f.id);
    if (!def || f.value === null) return [];
    return validateFact(def, f.value, today).status === "invalid" ? [f.id] : [];
  });
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, janvier: 1,
  feb: 2, february: 2, fevrier: 2,
  mar: 3, march: 3, mars: 3,
  apr: 4, april: 4, avril: 4,
  may: 5, mai: 5,
  jun: 6, june: 6, juin: 6,
  jul: 7, july: 7, juillet: 7,
  aug: 8, august: 8, aout: 8,
  sep: 9, sept: 9, september: 9, septembre: 9,
  oct: 10, october: 10, octobre: 10,
  nov: 11, november: 11, novembre: 11,
  dec: 12, december: 12, decembre: 12,
}; // prettier-ignore

const pad = (n: number) => String(n).padStart(2, "0");

function dated(y: number | undefined, m: number, d: number, today: string) {
  if (y === undefined) return nextDate(`--${pad(m)}-${pad(d)}`, today);
  const iso = `${y}-${pad(m)}-${pad(d)}`;
  return isIsoDate(iso) ? iso : null;
}

/**
 * A date typed in the composer as YYYY-MM-DD, or null when it isn't one we
 * read without the model: "2027-03-01", "1.3.2027", "1 March", "March 1st",
 * "1er mars 2027", "today", "tomorrow", "next month" (its 1st). A day and
 * month without a year is the next such date on or after `today`.
 */
export function parseDateText(text: string, today: string): string | null {
  if (!isIsoDate(today)) return null;
  const s = text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/[,]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^(on|le|the) /, "");
  if (isIsoDate(s)) return s;
  if (s === "today" || s === "aujourd'hui") return today;
  if (s === "tomorrow" || s === "demain") return shiftDays(today, 1);
  if (s === "next month" || s === "le mois prochain" || s === "mois prochain") {
    return `${shift(today, 1).slice(0, 7)}-01`;
  }
  const numeric = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{4}))?$/.exec(s);
  if (numeric) {
    const year = numeric[3] === undefined ? undefined : Number(numeric[3]);
    return dated(year, Number(numeric[2]), Number(numeric[1]), today);
  }
  const dayFirst =
    /^(\d{1,2})(?:st|nd|rd|th|er)? (?:of )?([a-z]+)\.?(?: (\d{4}))?$/.exec(s);
  const monthFirst =
    /^([a-z]+)\.? (\d{1,2})(?:st|nd|rd|th)?(?: (\d{4}))?$/.exec(s);
  const [day, month, year] = dayFirst
    ? [dayFirst[1], dayFirst[2], dayFirst[3]]
    : monthFirst
      ? [monthFirst[2], monthFirst[1], monthFirst[3]]
      : [];
  const m = month === undefined ? undefined : MONTHS[month];
  if (day === undefined || m === undefined) return null;
  return dated(
    year === undefined ? undefined : Number(year),
    m,
    Number(day),
    today,
  );
}

function shiftDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Cantons other than Vaud, by name (EN/FR/DE) and abbreviation. */
const OTHER_CANTONS: Record<string, string> = {
  zurich: "ZH", zuerich: "ZH", bern: "BE", berne: "BE", lucerne: "LU",
  luzern: "LU", uri: "UR", schwyz: "SZ", obwalden: "OW", nidwalden: "NW",
  glarus: "GL", glaris: "GL", zug: "ZG", zoug: "ZG", fribourg: "FR",
  freiburg: "FR", solothurn: "SO", soleure: "SO", basel: "BS", bale: "BS",
  basle: "BS", schaffhausen: "SH", schaffhouse: "SH", appenzell: "AI",
  "st gallen": "SG", "st. gallen": "SG", "saint-gall": "SG", graubunden: "GR",
  grisons: "GR", aargau: "AG", argovie: "AG", thurgau: "TG", thurgovie: "TG",
  ticino: "TI", tessin: "TI", valais: "VS", wallis: "VS", neuchatel: "NE",
  geneva: "GE", geneve: "GE", genf: "GE", jura: "JU",
  // Large towns outside Vaud users name instead of their canton.
  sion: "VS", sierre: "VS", martigny: "VS", monthey: "VS", "la chaux-de-fonds": "NE",
  biel: "BE", bienne: "BE", thun: "BE", winterthur: "ZH", lugano: "TI",
  bellinzona: "TI", locarno: "TI", carouge: "GE", vernier: "GE", lancy: "GE",
  bulle: "FR", "st. gallen city": "SG", chur: "GR", aarau: "AG",
  delemont: "JU", "le locle": "NE",
}; // prettier-ignore

const ABBREVIATIONS = new Set(Object.values(OTHER_CANTONS));

/**
 * The canton (abbreviation) of a place outside Vaud named in `text`, or null.
 * A Vaud commune of the same name wins ("Bulle" is in FR, but nothing in VD
 * shares it; "Jura" is not a VD commune either). Used to tell the user this
 * version only handles moves within Vaud, instead of silently dropping it.
 */
export function otherCanton(text: string): string | null {
  if (vaudCommune(text)) return null;
  const s = text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[,;!?()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const padded = ` ${s} `;
  for (const [name, canton] of Object.entries(OTHER_CANTONS)) {
    if (padded.includes(` ${name} `)) return canton;
  }
  for (const word of text.split(/[^A-Za-z]+/)) {
    if (
      word.length === 2 &&
      word === word.toUpperCase() &&
      ABBREVIATIONS.has(word)
    ) {
      return word;
    }
  }
  return null;
}

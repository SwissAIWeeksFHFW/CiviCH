// Co-authored-by: Claude Code <noreply@anthropic.com>
import { z } from "zod";

/** Non-empty identifier (fact, step, rule, source, office or phase id). */
export const IdSchema = z.string().min(1).max(128);

/** Pack id: lowercase kebab-case, also used as a directory name (no path traversal). */
export const PackIdSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "pack id must be lowercase kebab-case");

/** Semantic version, e.g. "1.2.0". */
export const SemverSchema = z
  .string()
  .regex(
    /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/,
    "version must be semver (MAJOR.MINOR.PATCH)",
  );

/** Lowercase hex sha256 digest. */
export const Sha256Schema = z
  .string()
  .regex(/^[0-9a-f]{64}$/, "must be a lowercase hex sha256");

/** Calendar date, "YYYY-MM-DD". */
export const IsoDateSchema = z.iso.date();

/** Timestamp, ISO 8601 with "Z" or an offset. */
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });

/** A JSONLogic expression (any JSON value), evaluated by the engine with json-logic-js. */
export const JsonLogicSchema = z.json();
export type JsonLogic = z.infer<typeof JsonLogicSchema>;

/** Plan tier: structure from pack rules, or drafted by Apertus without a pack. */
export const TierSchema = z.enum(["rule_checked", "ai_drafted"]);
export type Tier = z.infer<typeof TierSchema>;

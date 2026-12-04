// Co-authored-by: Claude Code <noreply@anthropic.com>
import { z } from "zod";
import {
  IdSchema,
  IsoDateSchema,
  JsonLogicSchema,
  PackIdSchema,
  SemverSchema,
  Sha256Schema,
} from "./common";
import { QuestionTypeSchema } from "./question";

// Pack authoring schemas are strict: a typo in pack.yaml (e.g. "aplies_if")
// must fail loading instead of being silently dropped.

/** A named JSONLogic condition, e.g. id "vehicle.applies_if". */
export const RuleSchema = z.strictObject({
  id: IdSchema,
  expr: JsonLogicSchema,
});
export type Rule = z.infer<typeof RuleSchema>;

/** Snapshot path relative to the pack directory, e.g. "sources/vd-spop-arrivee.txt". */
export const SnapshotPathSchema = z
  .string()
  .regex(
    /^sources\/[A-Za-z0-9._-]+\.txt$/,
    'snapshot must be "sources/<name>.txt"',
  )
  .refine((p) => !p.includes(".."), "snapshot path must not contain ..");

/** An official source, snapshotted as plain text; quotes are checked against the snapshot. */
export const SourceSchema = z.strictObject({
  id: IdSchema,
  title: z.string().min(1),
  publisher: z.string().min(1),
  url: z.url({ protocol: /^https$/ }),
  fetched: IsoDateSchema,
  snapshot: SnapshotPathSchema,
  /** sha256 of the snapshot file's raw bytes. */
  sha256: Sha256Schema,
});
export type Source = z.infer<typeof SourceSchema>;

/**
 * An office the user deals with. Provisional shape: ARCHITECTURE.md does not
 * define Office yet; extend via a schemas PR.
 */
export const OfficeSchema = z.strictObject({
  name: z.string().min(1),
  url: z.url({ protocol: /^https$/ }).optional(),
  address: z.string().min(1).optional(),
  phone: z.string().min(1).optional(),
});
export type Office = z.infer<typeof OfficeSchema>;

export const DeadlineSchema = z.strictObject({
  /** Fact id the deadline counts from (usually the pack anchor). */
  relative_to: IdSchema,
  /** Days after (positive) or before (negative) that date. */
  days: z.number().int(),
});
export type Deadline = z.infer<typeof DeadlineSchema>;

export const FeeSchema = z.strictObject({
  chf: z.number().nonnegative(),
  note: z.string().min(1).optional(),
});
export type Fee = z.infer<typeof FeeSchema>;

export const HowSchema = z.enum(["in_person", "online", "either"]);
export type How = z.infer<typeof HowSchema>;

export const StepSchema = z.strictObject({
  id: IdSchema,
  title: z.string().min(1),
  /** Phase id; must be one of the pack's phases. */
  phase: IdSchema,
  applies_if: JsonLogicSchema,
  /** Step ids that must be done first (same or earlier phase). */
  after: z.array(IdSchema),
  deadline: DeadlineSchema.optional(),
  fee: FeeSchema.optional(),
  /** Office id, key of Pack.offices. */
  office: IdSchema,
  how: HowSchema.optional(),
  documents: z.array(z.string().min(1)),
  subtasks: z.array(z.string().min(1)),
  /** Source ids backing this step. */
  sources: z.array(IdSchema),
});
export type Step = z.infer<typeof StepSchema>;

export const PhaseSchema = z.strictObject({
  id: IdSchema,
  label: z.string().min(1),
});
export type Phase = z.infer<typeof PhaseSchema>;

/** A fact the pack may ask about; every fact says why it is needed (non-negotiable 7). */
export const PackFactSchema = z.strictObject({
  id: IdSchema,
  type: QuestionTypeSchema,
  question: z.string().min(1),
  why: z.string().min(1),
  options: z.array(z.string().min(1)).min(1).optional(),
});
export type PackFact = z.infer<typeof PackFactSchema>;

/**
 * A procedure pack (packs/<id>/pack.yaml). Shape only: cross-references
 * (phases, offices, sources, after graph, anchor) are checked by the pack loader.
 */
export const PackSchema = z.strictObject({
  id: PackIdSchema,
  version: SemverSchema,
  title: z.string().min(1),
  /** Anchor fact id for deadlines, e.g. "move_date". */
  anchor: IdSchema,
  /** Column order on the board. */
  phases: z.array(PhaseSchema).min(1),
  facts: z.array(PackFactSchema),
  steps: z.array(StepSchema).min(1),
  offices: z.record(IdSchema, OfficeSchema),
  sources: z.array(SourceSchema),
});
export type Pack = z.infer<typeof PackSchema>;

/** A pack with its hash and source snapshot texts, as loaded and as embedded in bundles. */
export const LoadedPackSchema = z.object({
  pack: PackSchema,
  packHash: Sha256Schema,
  /** Source id → snapshot text. */
  snapshots: z.record(IdSchema, z.string()),
});
export type LoadedPack = z.infer<typeof LoadedPackSchema>;

/** Identifies the exact pack a run used. sha256 is the packHash. */
export const PackRefSchema = z.object({
  id: PackIdSchema,
  version: SemverSchema,
  sha256: Sha256Schema,
});
export type PackRef = z.infer<typeof PackRefSchema>;

// Co-authored-by: Claude Code <noreply@anthropic.com>
import { z } from "zod";
import { IdSchema, IsoDateTimeSchema, PackIdSchema } from "./common";
import { FactSchema } from "./fact";

export const StepProgressSchema = z.enum(["todo", "done"]);
export type StepProgress = z.infer<typeof StepProgressSchema>;

/** The user's profile, stored only in the browser (IndexedDB). */
export const ProfileSchema = z.object({
  facts: z.array(FactSchema),
  procedure: z
    .object({
      /** null → no pack, AI-drafted tier. */
      packId: PackIdSchema.nullable(),
      restatement: z.string(),
    })
    .optional(),
  /** Progress by step id. */
  progress: z.record(IdSchema, StepProgressSchema),
  updatedAt: IsoDateTimeSchema,
});
export type Profile = z.infer<typeof ProfileSchema>;

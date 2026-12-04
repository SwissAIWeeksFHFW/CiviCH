// Co-authored-by: Claude Code <noreply@anthropic.com>
import { z } from "zod";
import { IdSchema, IsoDateSchema } from "./common";
import { PhaseSchema, StepSchema } from "./pack";

/** What layoutSteps needs; built from a pack + evaluation, or from a DraftPlan. */
export const LayoutInputSchema = z.object({
  phases: z.array(PhaseSchema),
  anchor: IdSchema.nullable(),
  steps: z.array(
    StepSchema.pick({
      id: true,
      phase: true,
      after: true,
      deadline: true,
    }).extend({
      status: z.enum(["included", "undecidable"]),
    }),
  ),
});
export type LayoutInput = z.infer<typeof LayoutInputSchema>;

export const LayoutNodeSchema = z.object({
  stepId: IdSchema,
  phase: IdSchema,
  /** Depth among same-phase predecessors. */
  lane: z.number().int().nonnegative(),
  /** Position among parallel steps at the same depth. */
  row: z.number().int().nonnegative(),
  /** Due date, or null if the anchor fact is unknown or the step has no deadline. */
  due: IsoDateSchema.nullable(),
  /** How the due date was derived, for the drawer. */
  dueRule: z.string().optional(),
});
export type LayoutNode = z.infer<typeof LayoutNodeSchema>;

/** Output of layout(): where every card goes on the board. */
export const PlanLayoutSchema = z.object({
  phases: z.array(PhaseSchema.extend({ stepIds: z.array(IdSchema) })),
  nodes: z.array(LayoutNodeSchema),
  edges: z.array(z.object({ from: IdSchema, to: IdSchema })),
  /** Excluded steps with the reason, for "Not needed for you". */
  notNeeded: z.array(z.object({ stepId: IdSchema, reason: z.string() })),
});
export type PlanLayout = z.infer<typeof PlanLayoutSchema>;

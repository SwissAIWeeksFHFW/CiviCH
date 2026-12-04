// Co-authored-by: Claude Code <noreply@anthropic.com>
// Giulia's plan for the board until the /api/plan stream is wired (#69):
// the plan from fixtures/giulia-plan.json plus the pack's step details and
// sources from fixtures/giulia-steps.json (kept equal to packs/vd-moving by
// fixtures/fixtures.test.ts).
import { z } from "zod";
import giuliaPlanJson from "@/fixtures/giulia-plan.json";
import giuliaStepsJson from "@/fixtures/giulia-steps.json";
import {
  OfficeSchema,
  PlanResultSchema,
  SourceSchema,
  StepSchema,
} from "@/lib/schemas";
import type { StepDetail } from "./plan-view";

export const GiuliaStepsSchema = z.object({
  pack: z.object({ id: z.string(), version: z.string() }),
  steps: z.array(StepSchema.omit({ applies_if: true, after: true })),
  offices: z.record(z.string(), OfficeSchema),
  sources: z.array(SourceSchema),
});

const details = GiuliaStepsSchema.parse(giuliaStepsJson);

export const giuliaPlan = PlanResultSchema.parse(giuliaPlanJson);

export const giuliaSteps: Readonly<Record<string, StepDetail>> =
  Object.fromEntries(details.steps.map((s) => [s.id, s]));

export const giuliaSources = details.sources;
export const giuliaOffices = details.offices;

/** The facts the board reads: destination and moving date. */
const fact = (id: string) =>
  giuliaPlan.manifest.facts.find((f) => f.id === id)?.value;
export const giuliaTo = String(fact("to_municipality") ?? "");
export const giuliaMoveDate =
  typeof fact("move_date") === "string" ? String(fact("move_date")) : null;

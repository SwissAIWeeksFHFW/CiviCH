// Co-authored-by: Claude Code <noreply@anthropic.com>
// Giulia's plan for the board until the /api/plan stream is wired (#69):
// fixtures/giulia-plan.json, whose `details` carry the pack's step details,
// offices and cited sources (kept equal to packs/vd-moving by
// fixtures/fixtures.test.ts).
import giuliaPlanJson from "@/fixtures/giulia-plan.json";
import { PlanResultSchema } from "@/lib/schemas";

export const giuliaPlan = PlanResultSchema.parse(giuliaPlanJson);

if (!giuliaPlan.details) {
  throw new Error("fixtures/giulia-plan.json must carry step details");
}
const details = giuliaPlan.details;

export const giuliaSteps = details.steps;
export const giuliaSources = details.sources;
export const giuliaOffices = details.offices;

/** The facts the board reads: destination and moving date. */
const fact = (id: string) =>
  giuliaPlan.manifest.facts.find((f) => f.id === id)?.value;
export const giuliaTo = String(fact("to_municipality") ?? "");
export const giuliaMoveDate =
  typeof fact("move_date") === "string" ? String(fact("move_date")) : null;

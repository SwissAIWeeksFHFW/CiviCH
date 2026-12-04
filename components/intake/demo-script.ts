// Co-authored-by: Claude Code <noreply@anthropic.com>
// Fixture stand-in for /api/intake (#53): whatever the user writes, the demo
// answers as if Giulia (fixtures/giulia-plan.json) had described her move.
import { z } from "zod";
import giuliaPlan from "@/fixtures/giulia-plan.json";
import questionsJson from "@/fixtures/questions.json";
import { messages } from "@/lib/i18n/messages";
import { FactSchema, QuestionSchema } from "@/lib/schemas";
import type { IntakeScript } from "./intake-flow";

/** Facts Giulia's opening sentence states; the rest are asked. */
const MENTIONED = new Set([
  "from_municipality",
  "to_municipality",
  "move_date",
  "has_car",
  "has_dog",
]);

export const questions = z.array(QuestionSchema).parse(questionsJson);

export const demoScript: IntakeScript = {
  restatement: messages.demo.restatement,
  proposed: z
    .array(FactSchema)
    .parse(giuliaPlan.manifest.facts)
    .filter((f) => MENTIONED.has(f.id))
    .map((f) => ({ ...f, source: "user", confirmed: false })),
  questions,
};

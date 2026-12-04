// Evaluation personas (AGENTS.md section 6, "Persona eval"): the fixed set of
// made-up residents we re-run the engine over, each with the steps a human
// decided it should get.
//
// Personas are made up on purpose. They contain no real personal data, and
// the eval never sends them anywhere.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  ConfirmedFactSchema,
  FactSchema,
  IdSchema,
  PackIdSchema,
} from "@/lib/schemas";

/**
 * What a reviewer says the engine should decide for this persona. Step ids are
 * listed per status so a diff shows exactly which step moved.
 */
export const ExpectedStepsSchema = z.strictObject({
  included: z.array(IdSchema),
  excluded: z.array(IdSchema),
  /** Steps a missing fact leaves undecided; they are shown as ⚠ Unverified. */
  undecidable: z.array(IdSchema),
});
export type ExpectedSteps = z.infer<typeof ExpectedStepsSchema>;

export const PersonaSchema = z.strictObject({
  id: IdSchema,
  /** One line a human can read in eval/results.md. */
  title: z.string().min(1),
  pack: PackIdSchema,
  /** Why this persona is in the set: the case it covers. */
  covers: z.string().min(1),
  /**
   * Facts as the user would have confirmed them. A fact left out of this list
   * is unanswered, which is how an `undecidable` expectation is produced; a
   * fact may also be present and unconfirmed, to check that the engine ignores
   * it (non-negotiable 3).
   */
  facts: z.array(FactSchema).min(1),
  expected: ExpectedStepsSchema,
});
export type Persona = z.infer<typeof PersonaSchema>;

/** The only statuses a persona may list, in the order results.md prints them. */
export const PERSONA_STATUSES = [
  "included",
  "excluded",
  "undecidable",
] as const;

const PERSONAS_DIR = path.join(process.cwd(), "eval", "personas");

/** Every persona, by file name, so the eval and the tests cannot drift apart. */
export async function loadPersonas(dir = PERSONAS_DIR): Promise<Persona[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  const personas = await Promise.all(
    files.map(async (file) => {
      const raw: unknown = JSON.parse(
        await readFile(path.join(dir, file), "utf8"),
      );
      const parsed = PersonaSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error(
          `eval/personas/${file} is not a Persona:\n${parsed.error.issues
            .map(
              (issue) =>
                `  ${issue.path.join(".") || "(root)"}: ${issue.message}`,
            )
            .join("\n")}`,
        );
      }
      if (parsed.data.id !== file.replace(/\.json$/, "")) {
        throw new Error(
          `eval/personas/${file} declares id "${parsed.data.id}"; name the file after the id`,
        );
      }
      return parsed.data;
    }),
  );
  return personas;
}

/**
 * The confirmed facts, for the run record (`buildManifest` takes
 * `ConfirmedFact[]`).
 *
 * **Never pass this to the engine.** `evaluate`, `layout` and `nextQuestions`
 * take every fact and do their own filtering through `isAnswered`; handing
 * them a pre-filtered list tests this helper instead, and a persona carrying
 * an unconfirmed fact then proves nothing (#142 review).
 */
export function confirmedFacts(persona: Persona) {
  return persona.facts.filter(
    (fact): fact is z.infer<typeof ConfirmedFactSchema> => fact.confirmed,
  );
}

/** Every step id the persona has an expectation for. */
export function expectedStatuses(persona: Persona): Map<string, string> {
  const byStep = new Map<string, string>();
  for (const status of PERSONA_STATUSES) {
    for (const stepId of persona.expected[status]) {
      byStep.set(stepId, status);
    }
  }
  return byStep;
}
